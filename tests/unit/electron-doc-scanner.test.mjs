// electron/main/doc-scanner.js: what the desktop app reads from beside a
// document, and the `paths` it reports for main's file watcher (a texture
// or xi:include edited on disk reloads the document). Fixtures in a temp dir.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const docScanner = require('../../electron/main/doc-scanner.js');
const TEMP_DIRS = [];
test.after(() => { for (const dir of TEMP_DIRS) fs.rmSync(dir, { recursive: true, force: true }); });

function write(file, content) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
}
const input = (value) => `<image name="i" type="color3"><input name="file" type="filename" value="${value}"/></image>`;

test('scan reports the path of every file it read: xi:includes and textures, not missing or unsafe refs', async () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'doc-scanner-')));
    TEMP_DIRS.push(dir);
    const root = path.join(dir, 'mat', 'root.mtlx');
    write(path.join(dir, 'mat', 'tex', 'albedo.png'), 'png');
    write(path.join(dir, 'shared', 'rough.png'), 'png');
    write(path.join(dir, 'mat', 'lib', 'inc.mtlx'), `<materialx>${input('../tex/albedo.png')}</materialx>`);
    const xml = `<materialx><xi:include href="lib/inc.mtlx"/>${input('tex/albedo.png')}${input('../shared/rough.png')}`
        + `${input('tex/missing.png')}${input('/etc/hosts')}</materialx>`;
    write(root, xml);

    const { files, paths } = await docScanner.scan(root, xml);
    // Keyed by each ref as written, so the include's own ref to albedo.png is a second key.
    assert.deepEqual(Object.keys(files).sort(), ['../shared/rough.png', '../tex/albedo.png', 'lib/inc.mtlx', 'tex/albedo.png']);
    assert.deepEqual([...new Set(paths)].sort(), [
        path.join(dir, 'mat', 'lib', 'inc.mtlx'),
        path.join(dir, 'mat', 'tex', 'albedo.png'),
        path.join(dir, 'shared', 'rough.png'),
    ].sort());
});
