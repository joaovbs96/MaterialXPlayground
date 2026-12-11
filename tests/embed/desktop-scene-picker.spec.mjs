// tests/embed/desktop-scene-picker.spec.mjs: in the desktop app, the Scene
// Viewer's "Choose..." hands a picked scene root to main (electron/preload/
// glue.js's __mtlxDesktopPathDrop + __mtlxOpenPath, as a drop does), which
// reads every file the root references from beside it. Loaded in memory, a
// lone .usda missed its sublayers, references and textures. Runs the real
// glue.js over a stand-in for the preload's mtlxDesktop bridge.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GLUE = fs.readFileSync(path.join(REPO_ROOT, 'electron', 'preload', 'glue.js'), 'utf8');

const USDA = '#usda 1.0\n(\n    subLayers = [@lights.usda@]\n)\ndef Xform "Scene" {\n}\n';
const usda = (name) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(USDA) });

// The bridge: every file has a disk path, openPath is recorded, the rest no-ops.
const installDesktop = async (page) => {
  await page.addInitScript(() => {
    window.__openPathCalls = [];
    const bridge = {
      getPathForFile: (f) => '/disk/' + f.name,
      openPath: (p) => { window.__openPathCalls.push(p); return Promise.resolve({ ok: true }); },
    };
    window.mtlxDesktop = new Proxy(bridge, { get: (t, k) => (k in t ? t[k] : () => undefined) });
  });
  await page.addInitScript({ content: GLUE });
};
// The scene section: its header names the root, its picker field counts the files in memory.
const sceneSection = (page) => page.getByTestId('usd-scene-section-scene');
const sceneHeader = (page) => sceneSection(page).getByTestId('usd-scene-section-header');
const calls = (page) => page.evaluate(() => window.__openPathCalls);

test('desktop: Scene Viewer Choose hands a single picked .usda to main', async ({ page, embedURL }) => {
  await installDesktop(page);
  await page.goto(embedURL + '/index.html#!scene');
  await expect(page.getByTestId('usd-scene-viewer')).toBeVisible({ timeout: WAIT_TIMEOUT });
  const choose = page.getByTestId('usd-scene-file-picker');

  await choose.setInputFiles(usda('scene.usda'));
  await expect.poll(() => calls(page)).toEqual(['/disk/scene.usda']);
  // Main loads it (in this window or a new one): nothing loads in memory here.
  await page.waitForTimeout(500);
  await expect(sceneSection(page)).toContainText('Drop scene files or choose');

  // The one scene root of a multi-file pick goes too, like a multi-file drop.
  await choose.setInputFiles([usda('root.usda'), { name: 'tex.png', mimeType: 'image/png', buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) }]);
  await expect.poll(() => calls(page)).toEqual(['/disk/scene.usda', '/disk/root.usda']);

  // Several roots have no single path: they still load in memory.
  await choose.setInputFiles([usda('a.usda'), usda('b.usda')]);
  await expect(sceneSection(page)).toContainText('2 files', { timeout: WAIT_TIMEOUT });
  expect(await calls(page)).toHaveLength(2);
});

test('desktop: a .mtlx picked in the Scene Viewer still loads in memory there', async ({ page, embedURL }) => {
  await installDesktop(page);
  await page.goto(embedURL + '/index.html#!scene');
  await expect(page.getByTestId('usd-scene-viewer')).toBeVisible({ timeout: WAIT_TIMEOUT });
  await page.getByTestId('usd-scene-file-picker').setInputFiles({
    name: 'look.mtlx', mimeType: 'application/xml',
    buffer: Buffer.from('<?xml version="1.0"?>\n<materialx version="1.39">\n</materialx>\n'),
  });
  await expect(sceneSection(page)).toContainText('1 file', { timeout: WAIT_TIMEOUT });
  expect(await calls(page)).toEqual([]);
});

// No desktop glue (the website): a picked .usda loads in memory, as before.
test('web: Scene Viewer Choose still loads a picked .usda in memory', async ({ page, embedURL }) => {
  await page.goto(embedURL + '/index.html#!scene');
  await expect(page.getByTestId('usd-scene-viewer')).toBeVisible({ timeout: WAIT_TIMEOUT });
  expect(await page.evaluate(() => typeof window.__mtlxDesktopPathDrop)).toBe('undefined');
  await page.getByTestId('usd-scene-file-picker').setInputFiles(usda('scene.usda'));
  await expect(sceneHeader(page)).toContainText('scene.usda', { timeout: WAIT_TIMEOUT });
});
