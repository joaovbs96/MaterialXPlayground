// tests/embed/graph-add-node-type.spec.mjs: the type a node added from the
// Tab palette starts with. Library order lists add/mix/multiply's closure
// variants (BSDF/EDF/VDF) first; a new one must default to float instead.

import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';

const EMPTY = '<?xml version="1.0"?>\n<materialx version="1.39">\n</materialx>';

for (const category of ['add', 'mix', 'multiply']) {
  test(`a new ${category} node defaults to float, not a closure type`, async ({ page, embedURL }) => {
    await page.goto(embedURL + '/index.html#!graph');
    await page.waitForSelector('.gtb-bar', { timeout: WAIT_TIMEOUT });
    await page.waitForFunction(() => typeof window.parseMtlxDocument === 'function', null, { timeout: WAIT_TIMEOUT });
    await page.evaluate((x) => {
      window.dispatchEvent(new CustomEvent('mtlx-load-document', { detail: { xml: x, name: 'addtype' } }));
    }, EMPTY);

    await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
    await page.keyboard.press('Tab');
    await page.getByPlaceholder(/Add a node/).fill(category);
    await page.keyboard.press('Enter');

    const xml = () => page.evaluate(async () => { try { return await window.__mtlxGetGraphXml(); } catch (e) { return ''; } });
    const typeOf = async () => ((new RegExp('<' + category + ' name="[^"]*" type="([^"]+)"').exec(await xml())) || [])[1] || null;
    await expect.poll(typeOf, { timeout: 10000 }).toBe('float');
  });
}
