// recent-thumbs.js: the start screen's thumbnails and "last opened" times
// for the recent-files list (main.js's recentFiles, capped at 10).
//
// Layout, under the app's userData folder (never next to the user's own
// files, never in the OS temp/cache folders that are purged at will):
//   thumbnails/index.json        { "<path>": { file, openedAt, capturedAt } }
//   thumbnails/<sha1 of path>.jpg  128x128 JPEG, a few KB each
//
// The index only ever holds paths that are still in recentFiles: prune()
// runs on every recents change and deletes the rest, thumbnails included,
// so at most 10 thumbnails exist at any time.
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const THUMB_SIZE = 128;
const JPEG_QUALITY = 80;

function createRecentThumbs(baseDir) {
    const dir = path.join(baseDir, 'thumbnails');
    const indexPath = path.join(dir, 'index.json');

    // Tolerant like the recents/settings stores: a missing or corrupt index
    // just means "no thumbnails yet".
    function readIndex() {
        try {
            const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
        } catch (e) {
            return {};
        }
    }

    function writeIndex(index) {
        try {
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(indexPath, JSON.stringify(index), 'utf8');
        } catch (e) {
            console.error('[main] failed to save thumbnail index: ' + (e && e.message ? e.message : String(e)));
        }
    }

    // Keyed on the normalized path, so one file always maps to one name.
    function fileNameFor(filePath) {
        return crypto.createHash('sha1').update(path.normalize(filePath)).digest('hex') + '.jpg';
    }

    function removeFile(name) {
        // Only ever a name this module generated: 40 hex chars + .jpg.
        if (typeof name !== 'string' || !/^[0-9a-f]{40}\.jpg$/.test(name)) return;
        try { fs.unlinkSync(path.join(dir, name)); } catch (e) { /* already gone */ }
    }

    // Records "opened now" for a path that was just added to recents.
    function touch(filePath) {
        const index = readIndex();
        const prev = index[filePath] || {};
        index[filePath] = { ...prev, openedAt: Date.now() };
        writeIndex(index);
    }

    // Drops every entry (and its thumbnail) whose path left the recents
    // list, plus any stray .jpg in the folder the index doesn't name.
    function prune(recentFiles) {
        const keep = new Set(recentFiles);
        const index = readIndex();
        let changed = false;
        for (const p of Object.keys(index)) {
            if (keep.has(p)) continue;
            removeFile(index[p] && index[p].file);
            delete index[p];
            changed = true;
        }
        if (changed) writeIndex(index);
        const named = new Set(Object.values(index).map((e) => e && e.file));
        let entries = [];
        try { entries = fs.readdirSync(dir); } catch (e) { return; }
        entries.forEach((name) => {
            if (/^[0-9a-f]{40}\.jpg$/.test(name) && !named.has(name)) removeFile(name);
        });
    }

    function clear() {
        const index = readIndex();
        Object.values(index).forEach((e) => removeFile(e && e.file));
        writeIndex({});
        prune([]);
    }

    // Stores `image` (an Electron NativeImage) as filePath's thumbnail:
    // the largest centered square, scaled down to THUMB_SIZE.
    function save(filePath, image) {
        if (!image || image.isEmpty()) return false;
        const { width, height } = image.getSize();
        if (width < 8 || height < 8) return false;
        const side = Math.min(width, height);
        const square = image.crop({
            x: Math.floor((width - side) / 2),
            y: Math.floor((height - side) / 2),
            width: side,
            height: side,
        });
        const small = square.resize({ width: THUMB_SIZE, height: THUMB_SIZE, quality: 'good' });
        const name = fileNameFor(filePath);
        try {
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(path.join(dir, name), small.toJPEG(JPEG_QUALITY));
        } catch (e) {
            console.error('[main] failed to save thumbnail: ' + (e && e.message ? e.message : String(e)));
            return false;
        }
        const index = readIndex();
        index[filePath] = { ...(index[filePath] || {}), file: name, capturedAt: Date.now() };
        writeIndex(index);
        return true;
    }

    // The start screen's rows, in recents order. thumb is a data: URL (the
    // page can't read userData itself), or null when none was captured.
    function details(recentFiles) {
        const index = readIndex();
        return recentFiles.map((p) => {
            const entry = index[p] || {};
            let exists = false;
            try { exists = fs.statSync(p).isFile(); } catch (e) { exists = false; }
            let thumb = null;
            if (exists && entry.file && /^[0-9a-f]{40}\.jpg$/.test(entry.file)) {
                try {
                    thumb = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(dir, entry.file)).toString('base64');
                } catch (e) { thumb = null; }
            }
            return {
                path: p,
                name: path.basename(p),
                ext: path.extname(p).toLowerCase(),
                exists,
                openedAt: typeof entry.openedAt === 'number' ? entry.openedAt : null,
                thumb,
            };
        });
    }

    return { touch, prune, clear, save, details, dir };
}

module.exports = { createRecentThumbs, THUMB_SIZE };
