import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';

// Graph Editor node list search across the whole document (js/graph/doc-index.js, revealCard in graph-app.jsx):
// results from other scopes are grouped under their name with the current scope first, picking one enters its
// scope, expands a minimized backdrop holding the card, selects and frames it; Ctrl+F focuses the box.
const DOC = [
  '<?xml version="1.0"?>',
  '<materialx version="1.39">',
  '  <constant name="root_tint" type="color3" xpos="0" ypos="0">',
  '    <input name="value" type="color3" value="1, 0, 0" />',
  '  </constant>',
  '  <nodegraph name="NG_rings" xpos="2" ypos="0">',
  '    <noise3d name="deep_noise" type="float" xpos="0" ypos="0" />',
  '    <constant name="ring_tint" type="color3" xpos="0" ypos="2">',
  '      <input name="value" type="color3" value="0, 1, 0" />',
  '    </constant>',
  '    <backdrop name="hidden_box" contains="deep_noise" minimized="true" xpos="-0.5" ypos="-0.5" width="2" height="1.5" />',
  '    <output name="out" type="float" nodename="deep_noise" />',
  '  </nodegraph>',
  '  <nodegraph name="NG_other" xpos="4" ypos="0">',
  '    <constant name="other_tint" type="color3" xpos="0" ypos="0">',
  '      <input name="value" type="color3" value="0, 0, 1" />',
  '    </constant>',
  '    <output name="out" type="color3" nodename="other_tint" />',
  '  </nodegraph>',
  '</materialx>',
].join('\n');

const card = (page, id) => page.locator('.react-flow__node[data-id="' + id + '"]');
const box = (page) => page.locator('input[data-graph-search]');
const groups = (page) => page.locator('[data-find-group]').evaluateAll((els) => els.map((e) => e.getAttribute('data-find-group')));
const blurAll = (page) => page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());

const openGraph = async (page, embedURL) => {
  await page.addInitScript(() => {
    try { localStorage.setItem('mtlxGraphThumbnails', 'false'); } catch (e) { /* storage blocked */ }
    window.__mtlxGraphCounters = {};
  });
  await page.goto(embedURL + '/index.html#!graph');
  await page.waitForSelector('.gtb-bar', { timeout: WAIT_TIMEOUT });
  await page.waitForFunction(() => typeof window.parseMtlxDocument === 'function', null, { timeout: WAIT_TIMEOUT });
  await page.evaluate((x) => {
    window.dispatchEvent(new CustomEvent('mtlx-load-document', { detail: { xml: x, name: 'doc_search' } }));
  }, DOC);
  await card(page, 'n:root_tint').waitFor({ state: 'visible', timeout: WAIT_TIMEOUT });
  await page.waitForTimeout(500);
};

const openSearch = async (page) => {
  await blurAll(page);
  await page.keyboard.press('Control+f');
  await expect(box(page)).toBeFocused();
};

test('Ctrl+F focuses the search box, and is left to the browser while typing in a field', async ({ page, embedURL }) => {
  await openGraph(page, embedURL);
  await page.evaluate(() => {
    window.__findLog = [];
    window.addEventListener('keydown', (e) => { if (e.key === 'f' || e.key === 'F') window.__findLog.push(e.defaultPrevented); });
  });
  await openSearch(page);
  expect(await page.evaluate(() => window.__findLog[window.__findLog.length - 1])).toBe(true);
  // Inside the box itself (a text field) Ctrl+F is not taken.
  await page.keyboard.press('Control+f');
  expect(await page.evaluate(() => window.__findLog[window.__findLog.length - 1])).toBe(false);
  // L closes the list; Ctrl+F opens it again and focuses the box.
  await blurAll(page);
  await page.keyboard.press('l');
  await expect(box(page)).toHaveCount(0);
  await openSearch(page);
});

test('the index is built lazily, once per document state', async ({ page, embedURL }) => {
  await openGraph(page, embedURL);
  expect(await page.evaluate(() => window.__mtlxGraphCounters['docIndex.builds'] || 0)).toBe(0);
  await openSearch(page);
  await page.keyboard.type('tint', { delay: 30 });
  await expect(page.locator('[data-find-scope="NG_rings"]')).toHaveCount(1);
  const builds = () => page.evaluate(() => window.__mtlxGraphCounters['docIndex.builds'] || 0);
  const first = await builds();
  expect(first).toBeGreaterThanOrEqual(1);
  // More keystrokes reuse the index (a late document change may rebuild it once, never per key).
  for (const k of ['s', 'Backspace', 'Backspace', 't', 'x', 'Backspace']) await page.keyboard.press(k);
  await page.waitForTimeout(400);
  expect((await builds()) - first).toBeLessThanOrEqual(1);
  // An empty box shows the current scope as before, with no other groups.
  await box(page).fill('');
  await expect(page.locator('[data-find-group]')).toHaveCount(0);
  await expect(page.locator('[data-find-scope]')).toHaveCount(0);
});

test('results are grouped by scope with the current one first, and match names and categories only', async ({ page, embedURL }) => {
  await openGraph(page, embedURL);
  await openSearch(page);
  await page.keyboard.type('tint');
  await expect(page.locator('[data-find-group]')).toHaveCount(3);
  expect(await groups(page)).toEqual(['', 'NG_rings', 'NG_other']);
  // Category match: noise3d finds deep_noise inside NG_rings.
  await box(page).fill('noise3d');
  await expect(page.locator('[data-find-scope="NG_rings"]')).toHaveCount(1);
  // Input values are not searched.
  await box(page).fill('0, 0, 1');
  await expect(page.locator('[data-find-scope]')).toHaveCount(0);
});

test('picking a result enters its scope, expands the minimized backdrop, selects and frames the card', async ({ page, embedURL }) => {
  await openGraph(page, embedURL);
  await openSearch(page);
  await page.keyboard.type('deep_noise');
  const hit = page.locator('[data-find-scope="NG_rings"][data-row-id$="/n:deep_noise"]');
  await expect(hit).toHaveCount(1);
  await hit.click();
  const target = card(page, 'n:deep_noise');
  await target.waitFor({ state: 'visible', timeout: WAIT_TIMEOUT });
  await expect(target).toHaveClass(/selected/);
  await expect.poll(async () => {
    const xml = await page.evaluate(() => window.__mtlxGetGraphXml());
    return /<backdrop[^>]*name="hidden_box"[^>]*minimized="true"/.test(xml);
  }).toBe(false);
  // Framed: the card sits inside the canvas.
  await expect.poll(async () => {
    const pane = await page.locator('.react-flow__pane').boundingBox();
    const b = await target.boundingBox();
    return !!(pane && b && b.x >= pane.x && b.y >= pane.y && b.x + b.width <= pane.x + pane.width && b.y + b.height <= pane.y + pane.height);
  }).toBe(true);
  // Now inside NG_rings: its own group comes first and the root group follows.
  await box(page).fill('tint');
  await expect(page.locator('[data-find-group]')).toHaveCount(3);
  expect(await groups(page)).toEqual(['NG_rings', '', 'NG_other']);
  // Keyboard: Down to the root's result and Enter goes back up to the root.
  const rootHit = page.locator('[data-find-scope=""][data-row-id$="/n:root_tint"]');
  await expect(rootHit).toHaveCount(1);
  await box(page).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(card(page, 'n:root_tint')).toHaveClass(/selected/, { timeout: WAIT_TIMEOUT });
});

test('renaming a backdrop refreshes its scope in the results of other scopes', async ({ page, embedURL }) => {
  await openGraph(page, embedURL);
  await openSearch(page);
  await page.keyboard.type('_box');
  const row = (name) => page.locator('[data-find-scope="NG_rings"][data-row-id$="/b:' + name + '"]');
  await expect(row('hidden_box')).toHaveCount(1);
  await row('hidden_box').click();
  const bd = card(page, 'b:hidden_box');
  await expect(bd).toHaveClass(/selected/, { timeout: WAIT_TIMEOUT });
  // Rename it inside NG_rings with F2; the search text stays in the box.
  await blurAll(page);
  await page.keyboard.press('F2');
  const field = bd.locator('input');
  await expect(field).toHaveCount(1, { timeout: WAIT_TIMEOUT });
  await field.fill('moved_box');
  await field.press('Enter');
  await expect(card(page, 'b:moved_box')).toHaveCount(1, { timeout: WAIT_TIMEOUT });
  // Back at the root, the NG_rings group lists the new name and not the old one.
  await blurAll(page);
  await page.keyboard.press('Backspace');
  await expect(card(page, 'n:root_tint')).toBeVisible({ timeout: WAIT_TIMEOUT });
  await expect(row('moved_box')).toHaveCount(1, { timeout: WAIT_TIMEOUT });
  await expect(row('hidden_box')).toHaveCount(0);
});
