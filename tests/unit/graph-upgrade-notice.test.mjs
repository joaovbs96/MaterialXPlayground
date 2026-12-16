import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const file = path.join(root, 'js', 'graph', 'mtlx-preview-build.js');

// The builder destructures its engine helpers at load; none is called by the two helpers under test.
const api = (() => {
  const ctx = { globalThis: null };
  ctx.globalThis = ctx;
  ctx.MtlxGenCore = new Proxy({}, { get: () => () => undefined });
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
  return ctx.MtlxPreviewBuild;
})();
const { mtlxSourceVersion, mtlxUpgradeInfo } = api;

test('the source version is read from the root tag only', () => {
  assert.equal(mtlxSourceVersion('<?xml version="1.0"?>\n<materialx version="1.38">'), '1.38');
  assert.equal(mtlxSourceVersion("<materialx colorspace='srgb_texture' version='1.39' xmlns:xi=\"x\">"), '1.39');
  assert.equal(mtlxSourceVersion('<!-- <materialx version="1.30"> -->\n<materialx version="1.38.1">'), '1.38.1');
  assert.equal(mtlxSourceVersion('<materialx>\n<nodegraph version="1.20"/>'), '');
  assert.equal(mtlxSourceVersion('<materialx xversion="1.10" version="1.37">'), '1.37');
  assert.equal(mtlxSourceVersion(''), '');
  assert.equal(mtlxSourceVersion(null), '');
});

test('a notice is offered only when the reader upgraded an older document', () => {
  assert.deepEqual({ ...mtlxUpgradeInfo('<materialx version="1.38">', '1.39') }, { from: '1.38', to: '1.39' });
  assert.deepEqual({ ...mtlxUpgradeInfo('<materialx version="1.36.2">', '1.39') }, { from: '1.36', to: '1.39' });
  assert.equal(mtlxUpgradeInfo('<materialx version="1.39">', '1.39'), null);
  assert.equal(mtlxUpgradeInfo('<materialx version="1.39.4">', '1.39'), null);
  assert.equal(mtlxUpgradeInfo('<materialx version="1.40">', '1.39'), null);
  assert.equal(mtlxUpgradeInfo('<materialx version="2.0">', '1.39'), null);
  assert.deepEqual({ ...mtlxUpgradeInfo('<materialx version="0.9">', '1.39') }, { from: '0.9', to: '1.39' });
  assert.equal(mtlxUpgradeInfo('<materialx>', '1.39'), null);
  assert.equal(mtlxUpgradeInfo('<materialx version="1.38">', ''), null);
  assert.equal(mtlxUpgradeInfo('<materialx version="beta">', '1.39'), null);
});
