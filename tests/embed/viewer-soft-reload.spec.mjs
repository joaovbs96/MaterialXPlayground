// tests/embed/viewer-soft-reload.spec.mjs: the desktop app's in-place reload
// (file watcher, payload.reload) racing a normal load. Simulated in the web
// app: IN_ELECTRON plus the mtlx-view-document event electron/preload/glue.js fires.
import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';

const mat = (m, c) => `<standard_surface name="s_${m}" type="surfaceshader"><input name="base_color" type="color3" value="${c}" /></standard_surface>
<surfacematerial name="${m}" type="material"><input name="surfaceshader" type="surfaceshader" nodename="s_${m}" /></surfacematerial>`;
const mtlx = (...mats) => `<?xml version="1.0"?><materialx version="1.39">\n${mats.join('\n')}\n</materialx>`;

// The live material's base_color, rounded: identifies which material is drawn.
const baseColor = (page) => page.evaluate(() => {
  const u = window.__mtlxViewerHandle && window.__mtlxViewerHandle.uniforms;
  if (!u || !u.base_color) return null;
  const v = u.base_color.value;
  return [v.x, v.y, v.z].map((n) => Math.round(n * 100) / 100).join(',');
});

// What glue.js does with main's 'mtlx-open-file' payload.
const desktopOpen = (page, name, xml, files, reload) => page.evaluate(([n, x, f, r]) => {
  const blobs = {};
  for (const k of Object.keys(f || {})) blobs[k] = new Blob([f[k]]);
  window.dispatchEvent(new CustomEvent('mtlx-view-document', { detail: { xml: x, name: n, files: blobs, reload: r, host: true } }));
}, [name, xml, files, reload]);

test('a watcher reload superseding a Files-panel pick clears the loading veil', async ({ page, embedURL }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.addInitScript(() => { window.__MTLX_ELECTRON__ = true; });
  await page.goto(embedURL + '/index.html#!viewer');
  // The default material is up, so the viewer is listening for documents.
  await page.waitForFunction(() => !!window.__mtlxViewerHandle, null, { timeout: WAIT_TIMEOUT });
  const veil = page.locator('.mtlx-loading-overlay');

  await desktopOpen(page, 'doc', mtlx(mat('mA', '0.2, 0.8, 0.2')), { 'other.mtlx': mtlx(mat('mO', '0.1, 0.1, 0.9')) }, false);
  await expect.poll(() => baseColor(page), { timeout: WAIT_TIMEOUT }).toBe('0.2,0.8,0.2');
  await expect(veil).toHaveCount(0);

  // Park the next Blob.text() (the pick's readMtlxText) so the pick's normal,
  // veiled load is still in flight when the reload arrives.
  await page.evaluate(() => {
    const orig = Blob.prototype.text;
    let hold = true;
    Blob.prototype.text = function () {
      if (!hold) return orig.call(this);
      hold = false;
      const self = this;
      return new Promise((resolve) => { window.__releasePick = () => resolve(orig.call(self)); });
    };
  });
  await page.getByTestId('viewer-section-document').locator('button[role="combobox"][title="doc.mtlx"]').click();
  await page.locator('[role="option"]').filter({ hasText: 'other.mtlx' }).first().click();
  await page.waitForFunction(() => typeof window.__releasePick === 'function');
  await expect(veil).toHaveCount(1);

  await page.evaluate(() => { window.__handleBefore = window.__mtlxViewerHandle; });
  await desktopOpen(page, 'doc', mtlx(mat('mA', '0.2, 0.5, 0.2')), null, true);
  await expect.poll(() => baseColor(page), { timeout: WAIT_TIMEOUT }).toBe('0.2,0.5,0.2');
  expect(await page.evaluate(() => window.__mtlxViewerHandle === window.__handleBefore), 'reload applied in place').toBe(true);

  await page.evaluate(() => window.__releasePick()); // the superseded pick returns early
  await expect(veil, 'no veil left over the rendered view').toHaveCount(0, { timeout: 15000 });
});
