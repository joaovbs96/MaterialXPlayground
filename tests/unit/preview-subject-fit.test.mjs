// The docs previews show the whole subject at any frame shape, with a margin on
// every side; other callers leave fitSubject off and keep their framing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
const source = read('js', 'shared', 'mtlx-scene-assembly.js');
const start = source.indexOf('const SUBJECT_FILL');
const end = source.indexOf('Math.PI;', start) + 'Math.PI;'.length;
assert.ok(start >= 0 && end > start);
const context = {};
vm.runInNewContext(source.slice(start, end) + '\nthis.subjectFitFov = subjectFitFov;', context);

test('the subject keeps a 6% margin on the limiting side and fits the other', () => {
    for (const extents of [{ x: 0.17, y: 0.187 }, { x: 0.3, y: 0.1 }, { x: 0.1, y: 0.3 }]) {
        for (const aspect of [0.45, 0.9, 1, 1.375, 2.15, 3.5]) {
            const halfV = Math.tan(context.subjectFitFov(extents, aspect) * Math.PI / 360);
            const fillX = extents.x / (halfV * aspect), fillY = extents.y / halfV;
            assert.ok(Math.abs(Math.max(fillX, fillY) - 0.88) < 1e-9, `aspect ${aspect}`);
        }
    }
});

test('only the docs previews opt in', () => {
    assert.match(read('js', 'mtlx-engine.js'), /\n {4}fitSubject = false,/);
    assert.equal(read('js', 'node-preview.jsx').match(/fitSubject: true/g).length, 2);
    for (const file of ['js/viewer-app.jsx', 'js/compare-app.jsx', 'js/graph/preview.jsx']) {
        assert.doesNotMatch(read(file), /fitSubject/, file);
    }
});
