// tests/embed/desktop-picker-routing.spec.mjs: in the desktop app, the
// Graph Editor's File > Open and the Viewer's Choose hand a single .mtlx to
// main through electron/preload/glue.js's __mtlxDesktopOpenFiles, with the
// view it was picked in, so main opens it like Cmd+O or a drop and watches
// the file for external edits. Runs the real glue.js over a stand-in for the
// preload's mtlxDesktop bridge.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GLUE = fs.readFileSync(path.join(REPO_ROOT, 'electron', 'preload', 'glue.js'), 'utf8');

const MTLX = '<?xml version="1.0"?>\n<materialx version="1.39">\n</materialx>\n';
const file = (name) => ({ name, mimeType: 'application/xml', buffer: Buffer.from(MTLX) });

// The bridge: every file has a disk path, openPath is recorded, the rest no-ops.
const installDesktop = async (page) => {
  await page.addInitScript(() => {
    window.__openPathCalls = [];
    const bridge = {
      getPathForFile: (f) => '/disk/' + f.name,
      openPath: (p, route) => { window.__openPathCalls.push([p, route]); return Promise.resolve({ ok: true }); },
    };
    window.mtlxDesktop = new Proxy(bridge, { get: (t, k) => (k in t ? t[k] : () => undefined) });
  });
  await page.addInitScript({ content: GLUE });
};
const calls = (page) => page.evaluate(() => window.__openPathCalls);

test('Graph Editor File > Open hands a single .mtlx to the desktop app, in the graph view', async ({ page, embedURL }) => {
  await installDesktop(page);
  await page.goto(embedURL + '/index.html#!graph');
  await page.waitForSelector('.gtb-bar', { timeout: WAIT_TIMEOUT });
  const open = page.locator('input[type="file"][accept=".mtlx,.mxsl,.zip"]').first();

  await open.setInputFiles(file('picked.mtlx'));
  await expect.poll(() => calls(page)).toEqual([['/disk/picked.mtlx', 'graph']]);

  // Several files have no single document path: they still load in memory.
  await open.setInputFiles([file('a.mtlx'), file('b.mtlx')]);
  await page.waitForTimeout(500);
  expect(await calls(page)).toHaveLength(1);
});

test('Viewer Choose hands a single .mtlx to the desktop app, in the viewer', async ({ page, embedURL }) => {
  await installDesktop(page);
  await page.goto(embedURL + '/index.html#!viewer');
  await page.waitForFunction(() => !!window.__mtlxViewerHandle, null, { timeout: WAIT_TIMEOUT });
  const choose = page.getByTestId('viewer-section-document').locator('input[type="file"]:not([webkitdirectory])').first();

  await choose.setInputFiles(file('picked.mtlx'));
  await expect.poll(() => calls(page)).toEqual([['/disk/picked.mtlx', 'viewer']]);
});

// A drop of one .mtlx onto the page, as a user's would arrive.
const dropFile = (page, name, xml) => page.evaluate(([n, x]) => {
  const dt = new DataTransfer();
  dt.items.add(new File([x], n, { type: 'application/xml' }));
  for (const type of ['dragenter', 'dragover', 'drop']) {
    window.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
  }
}, [name, xml]);
const NAMED = '<?xml version="1.0"?>\n<materialx version="1.39">\n  <constant name="picked_marker" type="float"><input name="value" type="float" value="0.5" /></constant>\n</materialx>\n';
const graphHasMarker = (page) => page.evaluate(async () => {
  try { return /picked_marker/.test(await window.__mtlxGetGraphXml()); } catch (e) { return false; }
});

test('desktop: a drop of one .mtlx goes through the same helper, in the default view', async ({ page, embedURL }) => {
  await installDesktop(page);
  await page.goto(embedURL + '/index.html#!graph');
  await page.waitForSelector('.gtb-bar', { timeout: WAIT_TIMEOUT });
  await dropFile(page, 'dropped.mtlx', NAMED);
  await expect.poll(() => calls(page)).toEqual([['/disk/dropped.mtlx', undefined]]);
});

// No desktop glue (the website, VS Code): nothing changes, files load in memory.
test('web: File > Open and a drop still load the document in memory', async ({ page, embedURL }) => {
  await page.goto(embedURL + '/index.html#!graph');
  await page.waitForSelector('.gtb-bar', { timeout: WAIT_TIMEOUT });
  await page.waitForFunction(() => typeof window.parseMtlxDocument === 'function', null, { timeout: WAIT_TIMEOUT });
  expect(await page.evaluate(() => typeof window.__mtlxDesktopOpenFiles)).toBe('undefined');

  await page.locator('input[type="file"][accept=".mtlx,.mxsl,.zip"]').first()
    .setInputFiles({ name: 'picked.mtlx', mimeType: 'application/xml', buffer: Buffer.from(NAMED) });
  await expect.poll(() => graphHasMarker(page), { timeout: WAIT_TIMEOUT }).toBe(true);

  await page.goto(embedURL + '/index.html#!graph');
  await page.waitForSelector('.gtb-bar', { timeout: WAIT_TIMEOUT });
  await page.waitForFunction(() => typeof window.parseMtlxDocument === 'function', null, { timeout: WAIT_TIMEOUT });
  await dropFile(page, 'dropped.mtlx', NAMED);
  await expect.poll(() => graphHasMarker(page), { timeout: WAIT_TIMEOUT }).toBe(true);
});

test('web: the Viewer\'s Choose still loads the document in memory', async ({ page, embedURL }) => {
  await page.goto(embedURL + '/index.html#!viewer');
  await page.waitForFunction(() => !!window.__mtlxViewerHandle, null, { timeout: WAIT_TIMEOUT });
  const mat = '<?xml version="1.0"?>\n<materialx version="1.39">\n  <standard_surface name="SR_pick" type="surfaceshader"><input name="base_color" type="color3" value="0.2, 0.6, 0.2" /></standard_surface>\n  <surfacematerial name="M_pick" type="material"><input name="surfaceshader" type="surfaceshader" nodename="SR_pick" /></surfacematerial>\n</materialx>\n';
  await page.getByTestId('viewer-section-document').locator('input[type="file"]:not([webkitdirectory])').first()
    .setInputFiles({ name: 'picked.mtlx', mimeType: 'application/xml', buffer: Buffer.from(mat) });
  await expect.poll(() => page.evaluate(() => {
    const u = window.__mtlxViewerHandle && window.__mtlxViewerHandle.uniforms;
    return u && u.base_color ? Math.round(u.base_color.value.y * 100) / 100 : null;
  }), { timeout: WAIT_TIMEOUT }).toBe(0.6);
});
