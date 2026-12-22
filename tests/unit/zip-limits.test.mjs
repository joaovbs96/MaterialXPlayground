// js/shared/zip-limits.js through its two callers, expandZips (engine) and
// expandSceneZips (scene import), on real zips read by the vendored JSZip.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import '../../js/shared/zip-limits.js';
import { expandSceneZips } from '../../js/usd/scene-import-common.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const JSZip = createRequire(import.meta.url)(path.join(ROOT, 'vendor', 'jszip', 'jszip.min.js'));
const { MtlxZip } = globalThis;
const KB = 1024;

const src = fs.readFileSync(path.join(ROOT, 'js', 'mtlx-engine.js'), 'utf8').replace(/\r\n/g, '\n');
const cut = (name, close) => { const at = src.indexOf('const ' + name + ' = '); return src.slice(at, src.indexOf(close, at) + close.length); };
const engine = { JSZip, MtlxZip, window: { JSZip, MtlxZip }, console: { info() {} } };
vm.runInNewContext(cut('isHiddenSideFile', ';\n') + cut('expandZips', '\n};') + '\nthis.expandZips = expandZips;', engine);

const material = async (zips, limits) => {
  const map = await engine.expandZips(Object.fromEntries(zips.map(([name, data]) => [name, new Blob([data])])), limits);
  return Object.entries(map).map(([p, data]) => ({ path: p, data }));
};
const scene = async (zips, limits) => {
  const entries = zips.map(([name, data]) => ({ path: name, data: new Blob([data]) }));
  return (await expandSceneZips(entries, (d) => JSZip.loadAsync(d), MtlxZip.createReader(limits || MtlxZip.LIMITS.scene))).files;
};
const BOTH = [['material', material], ['scene', scene]];

const makeZip = (files, compression = 'DEFLATE') => {
  const zip = new JSZip();
  for (const [name, data] of files) zip.file(name, data, { createFolders: false, dir: name.endsWith('/') });
  return zip.generateAsync({ type: 'uint8array', compression });
};
const centralEntries = (zip) => {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.length - 22;
  const out = [];
  for (let at = view.getUint32(end + 16, true); at < end; at += 46 + view.getUint16(at + 28, true) + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)) out.push(at);
  return { view, out };
};
const declare = (zip, size) => { const { view, out } = centralEntries(zip); for (const at of out) view.setUint32(at + 24, size, true); return zip; };
const zeros = (n) => new Uint8Array(n);

for (const [label, expand] of BOTH) {
  test(label + ': a normal package keeps order, names and bytes, without side files', async () => {
    const zip = await makeZip([['pkg/', null], ['pkg/b.mtlx', '<materialx/>'], ['__MACOSX/pkg/._b.mtlx', 'x'], ['pkg/tex/a.png', zeros(300 * KB)], ['pkg/empty.txt', '']]);
    const files = await expand([['pkg.zip', zip]]);
    assert.deepEqual(files.map((f) => [f.path, f.data.size]), [['pkg/b.mtlx', 12], ['pkg/tex/a.png', 300 * KB], ['pkg/empty.txt', 0]]);
    assert.equal(await files[0].data.text(), '<materialx/>');
    assert.ok(files.every((f) => f.data instanceof Blob && f.data.type === ''));
  });

  test(label + ': exactly at both limits loads, one more file or byte does not', async () => {
    const zip = await makeZip([['a.png', zeros(60 * KB)], ['._a.png', zeros(99 * KB)], ['b.png', zeros(40 * KB)]]);
    assert.equal((await expand([['a.zip', zip]], { files: 2, bytes: 100 * KB })).length, 2);
    await assert.rejects(expand([['dir/a.zip', zip]], { files: 1, bytes: 100 * KB }), { message: 'Could not read a.zip: it holds more than 1 files.' });
    await assert.rejects(expand([['a.zip', zip]], { files: 2, bytes: 100 * KB - 1 }), /^ZipLimitError: Could not read a\.zip: it unpacks to more than 0\.1 MiB\.$/);
  });

  test(label + ': the limits cover all zips of one load', async () => {
    const zip = await makeZip([['a.png', zeros(60 * KB)]]);
    await assert.rejects(expand([['a.zip', zip], ['b.zip', zip]], { files: 9, bytes: 100 * KB }), /b\.zip: it unpacks to more than 0\.1 MiB together with the other zip files\./);
  });

  test(label + ': a false declared size does not get past the byte limit', async () => {
    const zip = declare(await makeZip([['big.png', zeros(8 * KB * KB)]]), 10);
    assert.ok(zip.length < 10 * KB);
    await assert.rejects(expand([['liar.zip', zip]], { files: 9, bytes: KB * KB }), /liar\.zip: it unpacks to more than 1 MiB\./);
  });

  test(label + ': a corrupt zip still reports the JSZip error', async () => {
    await assert.rejects(expand([['bad.zip', new TextEncoder().encode('not a zip')]]), /end of central directory/);
  });
}

// Feeds a JSZip whose entries count how many bytes they were asked to inflate.
const counting = (seen) => async (data) => {
  const zip = await JSZip.loadAsync(data);
  for (const entry of Object.values(zip.files)) {
    const open = entry.internalStream.bind(entry);
    entry.internalStream = (type) => { const s = open(type); s.on('data', (c) => { seen.bytes += c.length; }); return s; };
  }
  return zip;
};

test('a too large declared size is refused before anything is inflated', async () => {
  const seen = { bytes: 0 };
  const zip = await makeZip([['a.png', zeros(200 * KB)]]);
  const reader = MtlxZip.createReader({ files: 9, bytes: 100 * KB });
  await assert.rejects(reader.readZip('a.zip', zip, counting(seen), () => true), { name: 'ZipLimitError' });
  assert.equal(seen.bytes, 0);
  // Sizes of 2 GiB and up are negative in JSZip.
  await assert.rejects(reader.readZip('a.zip', declare(zip, 0xc0000000), counting(seen), () => true), { name: 'ZipLimitError' });
  assert.equal(seen.bytes, 0);
});

test('inflating stops once the limit is passed', async () => {
  const seen = { bytes: 0 };
  const full = 64 * KB * KB;
  const zip = declare(await makeZip([['a.png', zeros(full)]]), 10);
  await assert.rejects(MtlxZip.createReader({ files: 9, bytes: KB * KB }).readZip('a.zip', zip, counting(seen), () => true), { name: 'ZipLimitError' });
  await new Promise((resolve) => setTimeout(resolve, 100));
  // JSZip feeds 16 KB of input at a time, about 16 MB of output here.
  assert.ok(seen.bytes > KB * KB && seen.bytes < full / 2, String(seen.bytes));
});

test('too many entries or repeated long names are refused before JSZip parses them', async () => {
  const never = () => assert.fail('JSZip must not run');
  const reader = MtlxZip.createReader({ files: 2, bytes: KB });
  const folders = await makeZip(Array.from({ length: 9 }, (_, i) => ['d' + i + '/', null]));
  await assert.rejects(reader.readZip('d.zip', folders, never, () => true), /d\.zip: it holds more than 8 entries\./);
  const prefixed = new Uint8Array(folders.length + 500);
  prefixed.set(folders, 500);
  await assert.rejects(reader.readZip('d.zip', prefixed, never, () => true), /more than 8 entries/);

  // 300 central entries that all point at one local header with a 60 KB name.
  const one = await makeZip([['n'.repeat(60000), 'x']], 'STORE');
  const { view, out: [at] } = centralEntries(one);
  const local = one.slice(0, at);
  const build = (zip64) => {
    const extra = zip64 ? new Uint8Array([1, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0]) : new Uint8Array(0);
    const header = new Uint8Array(46 + extra.length);
    header.set(one.subarray(at, at + 46));
    header.set(extra, 46);
    const h = new DataView(header.buffer);
    h.setUint16(28, 0, true);
    h.setUint16(30, extra.length, true);
    if (zip64) h.setUint32(42, 0xffffffff, true);
    const end = one.slice(one.length - 22);
    const e = new DataView(end.buffer);
    e.setUint16(8, 300, true);
    e.setUint16(10, 300, true);
    e.setUint32(12, 300 * header.length, true);
    e.setUint32(16, view.getUint32(one.length - 22 + 16, true), true);
    return Buffer.concat([local, ...Array(300).fill(header), end]);
  };
  for (const zip64 of [false, true]) {
    const zip = build(zip64);
    assert.equal(Object.keys((await JSZip.loadAsync(zip)).files)[0].length, 60000);
    await assert.rejects(MtlxZip.createReader(MtlxZip.LIMITS.scene).readZip('n.zip', zip, never, () => true), /n\.zip: its file names take more than 16 MiB\./);
  }
});

test('the file count matches the desktop app', () => {
  const { MAX_FILES, MAX_TOTAL_BYTES } = createRequire(import.meta.url)(path.join(ROOT, 'electron', 'main', 'scene-file-set.js'));
  for (const limits of Object.values(MtlxZip.LIMITS)) {
    assert.equal(limits.files, MAX_FILES);
    assert.ok(limits.bytes < MAX_TOTAL_BYTES);
  }
});
