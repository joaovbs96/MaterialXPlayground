import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const source = fs.readFileSync(path.join(root, 'js', 'mtlx-assets.js'), 'utf8');

// Runs js/mtlx-assets.js against a fake fetch that serves only `present` version entry scripts.
async function loadAssets({ present = [], vscode = false } = {}) {
  const probes = [];
  const fetch = (url, opts) => {
    if (/JsMaterialXGenShader\.js$/.test(url)) {
      probes.push({ url, method: opts && opts.method });
      return Promise.resolve({ ok: present.some((v) => url === 'js/materialx/' + v + '/JsMaterialXGenShader.js') });
    }
    if (/mtlx-versions\.json$/.test(url)) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ default: '1.39.6', versions: [{ version: '1.39.6' }, { version: '1.39.5' }, { version: '1.39.4' }] }) });
    }
    return Promise.resolve({ ok: false });
  };
  const window = { __MTLX_VSCODE__: vscode };
  vm.runInNewContext(source, { window, fetch, document: { baseURI: 'http://localhost/' }, URL, Promise });
  await window.MtlxAssets.ready;
  return { assets: window.MtlxAssets, probes };
}

test('versionAvailable: the default is available without a probe', async () => {
  const { assets, probes } = await loadAssets();
  assert.equal(await assets.versionAvailable('1.39.6'), true);
  assert.equal(probes.length, 0);
});

test('versionAvailable: a non-default version follows one cached HEAD probe', async () => {
  const { assets, probes } = await loadAssets({ present: ['1.39.5'] });
  assert.equal(await assets.versionAvailable('1.39.5'), true);
  assert.equal(await assets.versionAvailable('1.39.4'), false);
  assert.equal(await assets.versionAvailable('1.39.4'), false);
  assert.deepEqual(probes.map((p) => p.method), ['HEAD', 'HEAD']);
});

test('versionAvailable: the VS Code webview never probes, only the default ships there', async () => {
  const { assets, probes } = await loadAssets({ present: ['1.39.5'], vscode: true });
  assert.equal(await assets.versionAvailable('1.39.5'), false);
  assert.equal(probes.length, 0);
});
