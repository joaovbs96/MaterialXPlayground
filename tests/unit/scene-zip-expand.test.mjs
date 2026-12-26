// expandSceneZips (js/usd/scene-import-common.js): zip paths are kept, .usdz
// is never expanded, nested zips and side files are skipped.
import assert from 'node:assert/strict';
import test from 'node:test';

import JSZip from 'jszip';
import '../../js/shared/zip-limits.js';
import { expandSceneZips } from '../../js/usd/scene-import-common.js';

const reader = () => globalThis.MtlxZip.createReader(globalThis.MtlxZip.LIMITS.scene);
const fakeZip = (names) => {
  const zip = new JSZip();
  for (const n of names) zip.file(n, n.endsWith('/') ? null : n, { dir: n.endsWith('/'), createFolders: false });
  return zip;
};
const loader = (zips) => async (data) => { if (!zips[data]) throw new Error('bad zip'); return fakeZip(zips[data]); };

test('keeps inner paths and leaves non-zip entries and .usdz alone', async () => {
  const entries = [{ path: 'a.zip', data: 'a' }, { path: 'pkg.usdz', data: 'u' }, { path: 'x.obj', data: 'o' }];
  const { files, warnings } = await expandSceneZips(entries, loader({
    a: ['coffee/', 'coffee/scene-v4.pbrt', 'coffee/models/m.ply', '__MACOSX/coffee/._m.ply', 'inner.usdz', 'deep.zip'],
  }), reader());
  assert.deepEqual(files.map((f) => f.path), ['coffee/scene-v4.pbrt', 'coffee/models/m.ply', 'inner.usdz', 'pkg.usdz', 'x.obj']);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /deep\.zip/);
});

test('a corrupt zip reports its name', async () => {
  await assert.rejects(expandSceneZips([{ path: 'dir/bad.zip', data: 'z' }], loader({}), reader()), /bad\.zip.*bad zip/);
});
