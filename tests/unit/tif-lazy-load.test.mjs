// loadTifTexture loads pako before UTIF on demand, and never loads UTIF after a failed
// pako load (UTIF captures pako when its script runs, so the failure would stick).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function loadThreeMaterial(pakoLoads) {
  const calls = [];
  const ctx = {
    console: { warn: () => {}, log: () => {}, error: () => {}, info: () => {} },
    window: {},
    THREE: {},
    MtlxVendor: {
      ensure: async (id) => {
        calls.push(id);
        if (id === 'pako' && pakoLoads) { ctx.pako = {}; return true; }
        return false;
      },
    },
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'js', 'shared', 'mtlx-gen-core.js'), 'utf8'), ctx);
  vm.runInNewContext(fs.readFileSync(path.join(root, 'js', 'shared', 'mtlx-three-material.js'), 'utf8'), ctx);
  return { tm: ctx.MtlxThreeMaterial, calls };
}

const blob = { arrayBuffer: async () => new ArrayBuffer(0) };

test('a failed pako load does not load UTIF', async () => {
  const { tm, calls } = loadThreeMaterial(false);
  assert.equal(await tm.loadTifTexture(blob, 'a.tif'), null);
  assert.deepEqual(calls, ['pako']);
});

test('pako loads before UTIF', async () => {
  const { tm, calls } = loadThreeMaterial(true);
  assert.equal(await tm.loadTifTexture(blob, 'a.tif'), null); // the stub never defines UTIF
  assert.deepEqual(calls, ['pako', 'utif']);
});
