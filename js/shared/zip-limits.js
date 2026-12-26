// js/shared/zip-limits.js: unpacks dropped .zip and .ply.gz files under one
// set of limits, so a small hostile archive cannot exhaust memory. Plain JS,
// no DOM: node tests import it too. JSZip and pako are passed in.
(function () {
    'use strict';

    const MIB = 1024 * 1024;
    const GIB = 1024 * MIB;

    // Per load, summed over every zip in it. files matches MAX_FILES in
    // electron/main/scene-file-set.js.
    const LIMITS = Object.freeze({
        material: Object.freeze({ files: 4000, bytes: 1 * GIB }),
        scene: Object.freeze({ files: 4000, bytes: 2 * GIB }),
    });
    // Raw entries also count folders and side files (__MACOSX doubles a zip).
    const ENTRIES_PER_FILE = 4;
    // Many entries can point at one local header, repeating its 64 KB name.
    const MAX_NAME_BYTES = 16 * MIB;

    const formatBytes = (n) => (n >= GIB ? +(n / GIB).toFixed(1) + ' GiB' : +(n / MIB).toFixed(1) + ' MiB');
    const formatCount = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');

    const readError = (name, reason) => new Error('Could not read ' + String(name).replace(/\\/g, '/').split('/').pop() + ': ' + reason + '.');
    const limitError = (name, reason) => {
        const err = readError(name, reason);
        err.name = 'ZipLimitError';
        return err;
    };

    const toBytes = async (data) => {
        try {
            if (data instanceof ArrayBuffer) return new Uint8Array(data);
            if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
            if (data && typeof data.arrayBuffer === 'function') return new Uint8Array(await data.arrayBuffer());
        } catch (e) { /* JSZip reports the unreadable file */ }
        return null;
    };

    // Walks the central directory before JSZip builds an object per entry.
    // Offsets follow JSZip 3.10.1 (zipEntries.js, 32-bit reads included), so both
    // see the same entries. Reads outside the file are left for JSZip to report.
    const scanDirectory = (bytes, maxEntries, maxNameBytes) => {
        const totals = { entries: 0, nameBytes: 0 };
        const read = (at, size) => {
            if (at < 0 || at + size > bytes.length) throw new RangeError('outside the zip');
            let v = 0;
            for (let i = at + size - 1; i >= at; i--) v = (v << 8) + bytes[i];
            return v;
        };
        const isSig = (at, sig) => at >= 0 && at + 4 <= bytes.length && read(at, 4) === sig;
        const lastSig = (sig) => {
            for (let i = bytes.length - 4; i >= 0; i--) if (bytes[i] === 0x50 && isSig(i, sig)) return i;
            throw new RangeError('signature not found');
        };
        // The local header offset, from the ZIP64 extra field when it is saturated.
        const localOffset = (at) => {
            const offset = read(at + 42, 4);
            if (offset !== -1) return offset;
            let field = -1;
            const first = at + 46 + read(at + 28, 2);
            const last = first + read(at + 30, 2);
            for (let i = first; i + 4 < last; i += 4 + read(i + 2, 2)) if (read(i, 2) === 1) field = i + 4;
            if (field < 0) return offset;
            return read(field + (read(at + 24, 4) === -1 ? 8 : 0) + (read(at + 20, 4) === -1 ? 8 : 0), 8);
        };
        try {
            const end = lastSig(0x06054b50);
            let size = read(end + 12, 4);
            let offset = read(end + 16, 4);
            let tail = 0;
            const saturated = [4, 6, 8, 10].some((at) => read(end + at, 2) === 0xffff) || size === -1 || offset === -1;
            if (saturated) {
                let end64 = read(lastSig(0x07064b50) + 8, 8);
                if (!isSig(end64, 0x06064b50)) end64 = lastSig(0x06064b50);
                size = read(end64 + 40, 8);
                offset = read(end64 + 48, 8);
                tail = 32 + read(end64 + 4, 8);
            }
            const zero = Math.max(0, end - (offset + size + tail));
            for (let at = zero + offset; isSig(at, 0x02014b50); at += 46 + read(at + 28, 2) + read(at + 30, 2) + read(at + 32, 2)) {
                totals.entries++;
                const local = zero + localOffset(at);
                if (isSig(local, 0x04034b50) && local + 28 <= bytes.length) totals.nameBytes += read(local + 26, 2);
                if (totals.entries > maxEntries || totals.nameBytes > maxNameBytes) break;
            }
        } catch (e) {
            if (!(e instanceof RangeError)) throw e;
        }
        return totals;
    };

    // Inflates one JSZip entry into a Blob, or resolves to null once more than
    // maxBytes came out. pause() stops JSZip from feeding further input; throwing
    // here would be uncaught, since JSZip runs its stream from a timer.
    const inflateEntry = (entry, maxBytes) => new Promise((resolve, reject) => {
        let chunks = [];
        let size = 0;
        const stream = entry.internalStream('uint8array');
        stream.on('data', (chunk) => {
            if (!chunks) return;
            size += chunk.length;
            if (size > maxBytes) {
                chunks = null;
                stream.pause();
                resolve(null);
                return;
            }
            chunks.push(chunk);
        }).on('error', reject).on('end', () => { if (chunks) resolve(new Blob(chunks)); }).resume();
    });

    // One reader per load. readZip returns [{ name, data: Blob }] in archive
    // order for the entries `wanted(name)` accepts, or throws and returns nothing.
    // loadZip(data) resolves to a JSZip instance.
    const createReader = (limits) => {
        let filesLeft = limits.files;
        let bytesLeft = limits.bytes;
        let zips = 0;
        const readZip = async (path, data, loadZip, wanted) => {
            const together = zips++ ? ' together with the other zip files' : '';
            const tooManyFiles = () => limitError(path, 'it holds more than ' + formatCount(limits.files) + ' files' + together);
            const tooLarge = () => limitError(path, 'it unpacks to more than ' + formatBytes(limits.bytes) + together);

            const bytes = await toBytes(data);
            if (bytes) {
                const maxEntries = limits.files * ENTRIES_PER_FILE;
                const totals = scanDirectory(bytes, maxEntries, MAX_NAME_BYTES);
                if (totals.entries > maxEntries) throw limitError(path, 'it holds more than ' + formatCount(maxEntries) + ' entries');
                if (totals.nameBytes > MAX_NAME_BYTES) throw limitError(path, 'its file names take more than ' + formatBytes(MAX_NAME_BYTES));
            }
            const zip = await loadZip(bytes || data);
            const entries = Object.keys(zip.files).filter((name) => !zip.files[name].dir && wanted(name)).map((name) => [name, zip.files[name]]);
            if (entries.length > filesLeft) throw tooManyFiles();
            // JSZip reads sizes as signed 32-bit values.
            const declared = entries.reduce((sum, [, entry]) => sum + (((entry._data && entry._data.uncompressedSize) || 0) >>> 0), 0);
            if (declared > bytesLeft) throw tooLarge();

            const files = [];
            let left = bytesLeft;
            for (const [name, entry] of entries) {
                const blob = await inflateEntry(entry, left);
                if (!blob) throw tooLarge();
                left -= blob.size;
                files.push({ name, data: blob });
            }
            bytesLeft = left;
            filesLeft -= files.length;
            return files;
        };
        return { readZip };
    };

    // Gunzip with the byte limit, summed over all calls of one load. Unlike
    // pako.ungzip it refuses a cut-off file and reads every gzip member. pako
    // calls onData synchronously, so throwing there stops it.
    const createGunzip = (limits) => {
        let bytesLeft = limits.bytes;
        let calls = 0;
        return (pako, bytes, path) => {
            const together = calls++ ? ' together with the other .gz files' : '';
            const members = [];
            let size = 0;
            let rest = bytes;
            do {
                const inflator = new pako.Inflate();
                const collect = inflator.onData;
                inflator.onData = function (chunk) {
                    size += chunk.length;
                    if (size > bytesLeft) throw limitError(path, 'it unpacks to more than ' + formatBytes(limits.bytes) + together);
                    collect.call(this, chunk);
                };
                // Pushed as not final: pako then ends only at a real stream end.
                inflator.push(rest, false);
                if (inflator.err) throw new Error(inflator.msg || 'buffer error');
                if (!inflator.ended) throw readError(path, 'the file is incomplete');
                members.push(inflator.result);
                rest = rest.subarray(rest.length - inflator.strm.avail_in);
            } while (rest[0] === 0x1f && rest[1] === 0x8b);
            bytesLeft -= size;
            if (members.length === 1) return members[0];
            const out = new Uint8Array(size);
            let at = 0;
            for (const part of members) { out.set(part, at); at += part.length; }
            return out;
        };
    };

    globalThis.MtlxZip = { LIMITS, createReader, createGunzip };
})();
