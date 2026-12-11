// electron/main/recent-thumbs.js: the desktop start screen's thumbnails
// and last-opened times. Runs against a temp userData folder and a fake
// NativeImage (the module only calls isEmpty/getSize/crop/resize/toJPEG).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createRecentThumbs, THUMB_SIZE } = require('../../electron/main/recent-thumbs.js');
const TEMP_DIRS = [];
const tempDir = (prefix) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix)); TEMP_DIRS.push(dir); return dir; };
test.after(() => { for (const dir of TEMP_DIRS) fs.rmSync(dir, { recursive: true, force: true }); });

// Records the crop and resize it was asked for; toJPEG returns a few bytes.
function fakeImage(width, height, log = {}) {
    return {
        isEmpty: () => width === 0 || height === 0,
        getSize: () => ({ width, height }),
        crop: (rect) => { log.crop = rect; return fakeImage(rect.width, rect.height, log); },
        resize: (opts) => { log.resize = opts; return fakeImage(opts.width, opts.height, log); },
        toJPEG: () => Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
    };
}

function docs(dir, names) {
    return names.map((n) => { const p = path.join(dir, n); fs.writeFileSync(p, '<materialx/>'); return p; });
}

const jpgs = (thumbs) => (fs.existsSync(thumbs.dir) ? fs.readdirSync(thumbs.dir).filter((n) => n.endsWith('.jpg')) : []);

test('save crops the centered square, scales it down and lists it as a data URL', () => {
    const thumbs = createRecentThumbs(tempDir('mtlx-thumbs-'));
    const [a] = docs(tempDir('mtlx-docs-'), ['a.mtlx']);
    const log = {};
    assert.equal(thumbs.save(a, fakeImage(800, 600, log)), true);
    assert.deepEqual(log.crop, { x: 100, y: 0, width: 600, height: 600 });
    assert.equal(log.resize.width, THUMB_SIZE);
    assert.equal(log.resize.height, THUMB_SIZE);
    const [row] = thumbs.details([a]);
    assert.equal(row.name, 'a.mtlx');
    assert.equal(row.ext, '.mtlx');
    assert.equal(row.exists, true);
    assert.match(row.thumb, /^data:image\/jpeg;base64,/);
});

test('touch records the opened time; empty or tiny images are not saved', () => {
    const thumbs = createRecentThumbs(tempDir('mtlx-thumbs-'));
    const [a] = docs(tempDir('mtlx-docs-'), ['a.mtlx']);
    const before = Date.now();
    thumbs.touch(a);
    const [row] = thumbs.details([a]);
    assert.ok(row.openedAt >= before);
    assert.equal(row.thumb, null);
    assert.equal(thumbs.save(a, fakeImage(0, 0)), false);
    assert.equal(thumbs.save(a, fakeImage(4, 4)), false);
    assert.equal(jpgs(thumbs).length, 0);
});

test('prune keeps only the recents, and clear removes everything', () => {
    const thumbs = createRecentThumbs(tempDir('mtlx-thumbs-'));
    const files = docs(tempDir('mtlx-docs-'), ['a.mtlx', 'b.mtlx', 'c.mtlx']);
    files.forEach((p) => { thumbs.touch(p); thumbs.save(p, fakeImage(64, 64)); });
    assert.equal(jpgs(thumbs).length, 3);
    thumbs.prune(files.slice(0, 2));
    assert.equal(jpgs(thumbs).length, 2);
    assert.equal(thumbs.details([files[2]])[0].thumb, null);
    // A stray file the index doesn't name goes too; other files are left alone.
    fs.writeFileSync(path.join(thumbs.dir, 'f'.repeat(40) + '.jpg'), 'x');
    fs.writeFileSync(path.join(thumbs.dir, 'notes.txt'), 'x');
    thumbs.prune(files.slice(0, 2));
    assert.equal(jpgs(thumbs).length, 2);
    assert.ok(fs.existsSync(path.join(thumbs.dir, 'notes.txt')));
    thumbs.clear();
    assert.equal(jpgs(thumbs).length, 0);
    assert.equal(thumbs.details(files.slice(0, 2)).every((r) => r.thumb === null && r.openedAt === null), true);
});

test('a deleted file is listed as missing, without its thumbnail', () => {
    const thumbs = createRecentThumbs(tempDir('mtlx-thumbs-'));
    const [a] = docs(tempDir('mtlx-docs-'), ['a.mtlx']);
    thumbs.save(a, fakeImage(64, 64));
    fs.unlinkSync(a);
    const [row] = thumbs.details([a]);
    assert.equal(row.exists, false);
    assert.equal(row.thumb, null);
});

test('a corrupt index reads as empty instead of throwing', () => {
    const base = tempDir('mtlx-thumbs-');
    const thumbs = createRecentThumbs(base);
    fs.mkdirSync(thumbs.dir, { recursive: true });
    fs.writeFileSync(path.join(thumbs.dir, 'index.json'), '{not json');
    const [a] = docs(tempDir('mtlx-docs-'), ['a.mtlx']);
    assert.equal(thumbs.details([a])[0].openedAt, null);
    thumbs.touch(a);
    assert.ok(thumbs.details([a])[0].openedAt > 0);
});
