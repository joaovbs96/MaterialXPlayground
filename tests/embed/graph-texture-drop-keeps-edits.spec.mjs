import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';

// Graph Editor: dropping or importing only texture files onto a loaded document binds them
// by name and leaves the document alone. It used to re-read the original file, which reset
// undo and silently dropped every unsaved edit.
const DOC = [
  '<?xml version="1.0"?>',
  '<materialx version="1.39">',
  '  <image name="im1" type="color3" xpos="0" ypos="0">',
  '    <input name="file" type="filename" value="tex.png" />',
  '  </image>',
  '  <constant name="c1" type="color3" xpos="0" ypos="2">',
  '    <input name="value" type="color3" value="1, 0, 0" />',
  '  </constant>',
  '</materialx>',
].join('\n');

// A valid 1x1 RGBA PNG.
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const card = (page, id) => page.locator('.react-flow__node[data-id="' + id + '"]');
const HEAD = { x: 14, y: 8 };

const openGraphWith = async (page, embedURL, xml) => {
  await page.addInitScript(() => { try { localStorage.setItem('mtlxGraphThumbnails', 'false'); } catch (e) { /* storage blocked */ } });
  await page.goto(embedURL + '/index.html#!graph');
  await page.waitForSelector('.gtb-bar', { timeout: WAIT_TIMEOUT });
  await page.waitForFunction(() => typeof window.parseMtlxDocument === 'function', null, { timeout: WAIT_TIMEOUT });
  await page.evaluate((x) => {
    window.dispatchEvent(new CustomEvent('mtlx-load-document', { detail: { xml: x, name: 'dropreload' } }));
  }, xml);
  await card(page, 'n:c1').waitFor({ state: 'visible', timeout: WAIT_TIMEOUT });
  await page.waitForTimeout(500);
};

const nodeNames = (page) => page.evaluate(async () => {
  const xml = await window.__mtlxGetGraphXml();
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  return Array.from(doc.documentElement.children).map((e) => e.getAttribute('name')).filter(Boolean).sort();
});

// One unsaved edit (a duplicate of c1), settled past the undo debounce.
const makeEdit = async (page) => {
  await card(page, 'n:c1').click({ position: HEAD });
  await page.keyboard.press('Shift+D');
  await expect.poll(async () => (await nodeNames(page)).length).toBe(3);
  await page.waitForTimeout(800);
};

const dropPng = (page, name) => page.evaluate(([n, b64]) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const dt = new DataTransfer();
  dt.items.add(new File([bytes], n, { type: 'image/png' }));
  for (const type of ['dragenter', 'dragover', 'drop']) {
    window.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
  }
}, [name, PNG_B64]);

const expectEditKeptAndUndoable = async (page) => {
  // Give a (buggy) reload ample time to land before asserting it did not.
  await page.waitForTimeout(1500);
  expect(await nodeNames(page)).toHaveLength(3);
  // The undo stack still holds the edit: one Ctrl+Z removes the duplicate.
  await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
  await page.keyboard.press('Control+Z');
  await expect.poll(() => nodeNames(page)).toEqual(['c1', 'im1']);
};

test('dropping a texture onto an edited document keeps the edit and the undo stack', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, DOC);
  await makeEdit(page);
  await dropPng(page, 'tex.png');
  await expectEditKeptAndUndoable(page);
});

test('File > Import of a texture onto an edited document keeps the edit and the undo stack', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, DOC);
  await makeEdit(page);
  const importInput = page.locator('input[type="file"][accept^=".mtlx,.mxsl,.zip,"]').first();
  await importInput.setInputFiles({ name: 'tex.png', mimeType: 'image/png', buffer: Buffer.from(PNG_B64, 'base64') });
  await expectEditKeptAndUndoable(page);
});
