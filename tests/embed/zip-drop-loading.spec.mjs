import JSZip from 'jszip';
import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';

// A dropped .zip is expanded by expandZips (js/mtlx-engine.js), which must load
// JSZip on demand: no view preloads it, and a check for a preloaded window.JSZip
// broke .zip drops and ZIP exports once the eager script tags were removed.

test('a dropped .zip expands with JSZip loaded on demand', async ({ page, embedURL }) => {
  const zip = new JSZip();
  zip.file('mat/m.mtlx', '<?xml version="1.0"?>\n<materialx version="1.39" />\n');
  zip.file('mat/textures/a.png', new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
  const b64 = await zip.generateAsync({ type: 'base64' });

  await page.goto(embedURL + '/index.html#!viewer');
  await page.waitForFunction(() => typeof window.expandZips === 'function', null, { timeout: WAIT_TIMEOUT });
  expect(await page.evaluate(() => typeof window.JSZip)).toBe('undefined');

  const keys = await page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const map = { 'drop.zip': new File([bytes], 'drop.zip', { type: 'application/zip' }) };
    await window.expandZips(map);
    return Object.keys(map).sort();
  }, b64);

  expect(keys).not.toContain('drop.zip');
  expect(keys.some((k) => k.endsWith('m.mtlx'))).toBe(true);
  expect(keys.some((k) => k.endsWith('textures/a.png'))).toBe(true);
});
