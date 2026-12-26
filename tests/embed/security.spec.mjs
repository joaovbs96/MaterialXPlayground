// tests/embed/security.spec.mjs: the embed's hardening (docs/EMBEDDING.md, Security
// and Input limits): sandboxed element iframe, a CSP that the normal boot never trips,
// input limits on fetched textures, and a message listener that only obeys its parent.

import {
  test, expect, gotoHarness, WAIT_TIMEOUT,
  createViewer, createRawIframe, waitForReady, waitForEventCount, getEvents, waitForMsg, getMsgs,
} from './lib/test-base.mjs';

const TEXTURED_MTLX_PATH = '/tests/embed/fixtures/textured.mtlx';
const TEXTURE_PNG_PATH = '/tests/embed/fixtures/textures/uv-test.png';

test('sandboxed element boots under the CSP and enforces maxfilesize on crawled textures', async ({ page, embedURL }) => {
  const cspViolations = [];
  page.on('console', (msg) => { if (/Content Security Policy/i.test(msg.text())) cspViolations.push(msg.text()); });

  await gotoHarness(page, embedURL);
  // 2 MB texture against a 1 MB limit: the crawl must refuse it, not decode it.
  await page.route(embedURL + TEXTURE_PNG_PATH, (route) => route.fulfill({
    status: 200, contentType: 'image/png', body: Buffer.alloc(2 * 1024 * 1024),
  }));

  const idx = await createViewer(page, {
    base: embedURL + '/embed/',
    src: embedURL + TEXTURED_MTLX_PATH,
    geometry: 'sphere',
    maxfilesize: '1',
    eager: true,
  });

  const sandbox = await page.evaluate((i) => window.__viewers[i].shadowRoot.querySelector('iframe').getAttribute('sandbox'), idx);
  expect(sandbox).toBe('allow-scripts allow-same-origin allow-downloads');

  await waitForReady(page, idx);
  await waitForEventCount(page, idx, 'mtlx-renderables', 1);
  await waitForEventCount(page, idx, 'mtlx-error', 1);

  const errors = await getEvents(page, idx, 'mtlx-error');
  expect(errors.some((e) => /file size limit/.test(e.detail.message))).toBe(true);
  const renderables = await getEvents(page, idx, 'mtlx-renderables');
  expect(renderables[0].detail.map((r) => r.name)).toEqual(['Textured']);
  expect(cspViolations).toEqual([]);
});

test('plain iframe replies to its parent without `origin` and ignores a sibling frame', async ({ page, embedURL }) => {
  await gotoHarness(page, embedURL);
  await createRawIframe(page, embedURL + '/embed/viewer.html?geometry=sphere');
  await waitForMsg(page, 'mtlx-embed:ready', WAIT_TIMEOUT);

  // A sibling frame on the same page sends a command first: it must be dropped.
  await page.evaluate(() => new Promise((resolve) => {
    const f = document.createElement('iframe');
    f.onload = () => resolve();
    f.srcdoc = '<script>parent.__iframes[0].contentWindow.postMessage({ type: "mtlx-embed:getCamera", id: "sibling" }, "*");<\/script>';
    document.body.appendChild(f);
  }));
  await page.evaluate(() => window.__iframes[0].contentWindow.postMessage({ type: 'mtlx-embed:getCamera', id: 'parent' }, '*'));

  await page.waitForFunction(() => window.__msgs.some((m) => m.data.id === 'parent'), null, { timeout: WAIT_TIMEOUT });
  await page.waitForTimeout(500); // a beat for any late sibling reply to land
  const answered = (await getMsgs(page, 'mtlx-embed:camera')).concat(await getMsgs(page, 'mtlx-embed:error'));
  expect(answered.some((m) => m.data.id === 'parent')).toBe(true);
  expect(answered.some((m) => m.data.id === 'sibling')).toBe(false);
});
