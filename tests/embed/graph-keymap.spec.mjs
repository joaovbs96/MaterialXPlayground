import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';

// Graph Editor keymap (js/graph/keymap.js): the help dialog is generated from the table, every
// stage key still works once, and no key fires while typing in a field or while another view is shown.
const DOC = [
  '<?xml version="1.0"?>',
  '<materialx version="1.39">',
  '  <constant name="c1" type="color3" xpos="0" ypos="0">',
  '    <input name="value" type="color3" value="1, 0, 0" />',
  '  </constant>',
  '  <constant name="c2" type="color3" xpos="0" ypos="2">',
  '    <input name="value" type="color3" value="0, 1, 0" />',
  '  </constant>',
  '</materialx>',
].join('\n');

const card = (page, id) => page.locator('.react-flow__node[data-id="' + id + '"]');
const HEAD = { x: 14, y: 8 };

const openGraphWith = async (page, embedURL, xml) => {
  await page.addInitScript(() => { try { localStorage.setItem('mtlxGraphThumbnails', 'false'); } catch (e) { /* storage blocked */ } });
  await page.goto(embedURL + '/index.html#!graph');
  await page.waitForSelector('.gtb-bar', { timeout: WAIT_TIMEOUT });
  await page.waitForFunction(() => typeof window.parseMtlxDocument === 'function', null, { timeout: WAIT_TIMEOUT });
  await page.evaluate((x) => {
    window.dispatchEvent(new CustomEvent('mtlx-load-document', { detail: { xml: x, name: 'keymap' } }));
  }, xml);
  await card(page, 'n:c1').waitFor({ state: 'visible', timeout: WAIT_TIMEOUT });
  await page.waitForTimeout(500); // fit and layout settle
};

// Element names of the live document's top level, by tag.
const docTags = (page) => page.evaluate(async () => {
  const xml = await window.__mtlxGetGraphXml();
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  return Array.from(doc.documentElement.children).map((e) => e.tagName + ':' + e.getAttribute('name'));
});
const count = async (page, tag) => (await docTags(page)).filter((t) => t.startsWith(tag + ':')).length;
// Records defaultPrevented for every keydown; added after the app's listener, so it runs after it.
const recordKeys = (page) => page.evaluate(() => {
  window.__kmLog = [];
  window.addEventListener('keydown', (e) => window.__kmLog.push({ key: e.key, prevented: e.defaultPrevented }));
});
const lastPrevented = (page) => page.evaluate(() => { const l = window.__kmLog || []; return l.length ? l[l.length - 1].prevented : null; });
const blurAll = (page) => page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());

test('help lists every area and the rows the old dialog missed', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, DOC);
  await page.locator('[aria-label="Help"]').first().click();
  const help = page.locator('[data-graph-help]');
  await help.waitFor({ timeout: WAIT_TIMEOUT });
  for (const g of ['select', 'view', 'edit', 'graph', 'backdrop', 'doc', 'search', 'slx']) {
    await expect(help.locator('[data-help-group="' + g + '"]')).toHaveCount(1);
  }
  const row = (id) => help.locator('[data-help-row="' + id + '"]');
  for (const id of ['duplicate', 'toggleThumbs', 'shiftDrag', 'renameNode', 'bdNote', 'bdTitle', 'bdMinimized', 'frameSel', 'fitAll', 'selectChain']) {
    await expect(row(id)).toHaveCount(1);
  }
  await expect(row('duplicate')).toContainText('Shift + D');
  await expect(row('shiftClick')).toContainText('Add a node to the selection');
  await expect(row('modClick')).toContainText(/(Ctrl|Cmd) \+ Click/);
  await expect(row('modClick')).toContainText('Remove a node from the selection');
  // The browser build has no Save shortcut of its own.
  await expect(row('save')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(help).toHaveCount(0);
});

test('each stage key runs its command once', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, DOC);
  await recordKeys(page);

  // Tab opens the add-node search; Escape closes it.
  await blurAll(page);
  await page.keyboard.press('Tab');
  const search = page.locator('input[placeholder*="Add a node"]');
  await search.waitFor({ timeout: WAIT_TIMEOUT });
  expect(await lastPrevented(page)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(search).toHaveCount(0);

  // L toggles the node list sidebar both ways.
  const filter = page.locator('input[placeholder="Filter nodes"]');
  const listShown = (await filter.count()) > 0;
  await blurAll(page);
  await page.keyboard.press('l');
  await expect(filter).toHaveCount(listShown ? 0 : 1);
  expect(await lastPrevented(page)).toBe(true);
  await page.keyboard.press('l');
  await expect(filter).toHaveCount(listShown ? 1 : 0);

  // Shift+D duplicates once, Ctrl+Z undoes it, Ctrl+Y redoes it.
  await card(page, 'n:c2').click({ position: HEAD });
  await page.keyboard.press('Shift+D');
  await expect.poll(() => count(page, 'constant')).toBe(3);
  expect(await lastPrevented(page)).toBe(true);
  await page.keyboard.press('Control+z');
  await expect.poll(() => count(page, 'constant')).toBe(2);
  expect(await lastPrevented(page)).toBe(true);
  await page.keyboard.press('Control+y');
  await expect.poll(() => count(page, 'constant')).toBe(3);
  await page.keyboard.press('Control+z');
  await expect.poll(() => count(page, 'constant')).toBe(2);
  await page.keyboard.press('Control+Shift+Z');
  await expect.poll(() => count(page, 'constant')).toBe(3);

  // Ctrl+C then Ctrl+V pastes one copy of the selected node.
  await card(page, 'n:c1').click({ position: HEAD });
  await page.keyboard.press('Control+c');
  expect(await lastPrevented(page)).toBe(false); // native copy stays available
  await page.keyboard.press('Control+v');
  await expect.poll(() => count(page, 'constant')).toBe(4);
  expect(await lastPrevented(page)).toBe(false);

  // Delete removes the selected node.
  await card(page, 'n:c1').click({ position: HEAD });
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await docTags(page)).includes('constant:c1')).toBe(false);
  expect(await lastPrevented(page)).toBe(true);

  // Ctrl+B adds a backdrop around the selection, Ctrl+Shift+B removes it again.
  await card(page, 'n:c2').click({ position: HEAD });
  await page.keyboard.press('Control+b');
  await expect.poll(() => count(page, 'backdrop')).toBe(1);
  await page.keyboard.press('Escape'); // leave the title rename
  await blurAll(page);
  await card(page, 'n:c2').click({ position: HEAD });
  await page.keyboard.press('Control+Shift+B');
  await expect.poll(() => count(page, 'backdrop')).toBe(0);
});

// Two cards side by side, so a Shift+click never lands on a raised selected card.
const DOC_SIDE = DOC.replace('xpos="0" ypos="2"', 'xpos="3" ypos="0"');
const graphCard = (page) => page.locator('.react-flow__node[data-id^="g:"]');
const bdCard = (page) => page.locator('.react-flow__node[data-id^="b:"]');

test('F, A, grouping, scope and backdrop keys run and prevent as the table says', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, DOC_SIDE);
  await recordKeys(page);
  const url = page.url();
  // Close the node list so no card or backdrop header sits under its panel.
  const filter = page.locator('input[placeholder="Filter nodes"]');
  if (await filter.count()) { await blurAll(page); await page.keyboard.press('l'); await expect(filter).toHaveCount(0); }

  // F fits and A re-runs the layout; both take the key from the browser.
  await blurAll(page);
  await page.keyboard.press('f');
  expect(await lastPrevented(page)).toBe(true);
  await page.keyboard.press('a');
  expect(await lastPrevented(page)).toBe(true);
  await page.waitForTimeout(500); // layout glide

  // Ctrl+G groups c1 and c2 into a nodegraph.
  await card(page, 'n:c1').click({ position: HEAD });
  await card(page, 'n:c2').click({ position: HEAD, modifiers: ['Shift'] });
  await page.keyboard.press('Control+g');
  await expect.poll(() => count(page, 'nodegraph')).toBe(1);
  expect(await lastPrevented(page)).toBe(true);

  // Backspace leaves the nodegraph after entering it, without browser back-navigation.
  await graphCard(page).first().waitFor({ state: 'visible', timeout: WAIT_TIMEOUT });
  await page.locator('button[aria-label="Edit nodegraph"]').first().click();
  await expect(graphCard(page)).toHaveCount(0, { timeout: WAIT_TIMEOUT });
  await blurAll(page);
  await page.keyboard.press('Backspace');
  expect(await lastPrevented(page)).toBe(true);
  await graphCard(page).first().waitFor({ state: 'visible', timeout: WAIT_TIMEOUT });
  expect(page.url()).toBe(url);

  // Ctrl+Shift+G dissolves the selected nodegraph again.
  await graphCard(page).first().click({ position: HEAD });
  await page.keyboard.press('Control+Shift+G');
  await expect.poll(() => count(page, 'nodegraph')).toBe(0);
  await expect.poll(() => count(page, 'constant')).toBe(2);
  expect(await lastPrevented(page)).toBe(true);

  // F2 with a node selected does nothing and leaves the key alone.
  const first = await page.evaluate(() => Array.from(document.querySelectorAll('.react-flow__node[data-id^="n:"]')).map((e) => e.getAttribute('data-id'))[0]);
  await card(page, first).click({ position: HEAD });
  await page.keyboard.press('F2');
  expect(await lastPrevented(page)).toBe(false);

  // Ctrl+B wraps the node in a backdrop; F2 on the selected backdrop renames it.
  await page.keyboard.press('Control+b');
  await expect.poll(() => count(page, 'backdrop')).toBe(1);
  await page.keyboard.press('Escape'); // leave the title rename
  await blurAll(page);
  await page.keyboard.press('f'); // bring the new backdrop into view
  await page.waitForTimeout(500);
  // Fit can leave the header under the toolbar; zoom out around the canvas centre.
  const pane = await page.locator('.react-flow__pane').boundingBox();
  await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2);
  await page.mouse.wheel(0, 400);
  const header = bdCard(page).first().locator('.mtlx-bd-header').first();
  // Wait until the fit animation has settled: two equal reads 100 ms apart.
  await expect.poll(async () => {
    const a = JSON.stringify(await header.boundingBox()); await page.waitForTimeout(100);
    return a === JSON.stringify(await header.boundingBox());
  }, { timeout: WAIT_TIMEOUT }).toBe(true);
  // Clear the selection on empty canvas first, so only the backdrop ends up selected.
  await page.mouse.click(pane.x + 8, pane.y + pane.height - 8);
  await expect.poll(() => page.locator('.react-flow__node.selected').count()).toBe(0);
  await header.click({ position: { x: 60, y: 6 } });
  await blurAll(page);
  await page.keyboard.press('F2');
  expect(await lastPrevented(page)).toBe(true);
  await expect(bdCard(page).first().locator('input')).toHaveCount(1, { timeout: WAIT_TIMEOUT });
  await page.keyboard.press('Escape');
  await expect(bdCard(page).first().locator('input')).toHaveCount(0);

  // Shift+Delete on the selected backdrop removes it together with its node.
  await blurAll(page);
  await header.click({ position: { x: 60, y: 6 } });
  await blurAll(page);
  await page.keyboard.press('Shift+Delete');
  await expect.poll(() => count(page, 'backdrop')).toBe(0);
  await expect.poll(() => count(page, 'constant')).toBe(1);
  expect(await lastPrevented(page)).toBe(true);
});

test('@smoke no key fires while typing in a field', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, DOC);
  await card(page, 'n:c2').click({ position: HEAD });
  const filter = page.locator('input[placeholder="Filter nodes"]');
  if (!(await filter.count())) { await blurAll(page); await page.keyboard.press('l'); }
  await filter.waitFor({ timeout: WAIT_TIMEOUT });
  await filter.click();
  await page.keyboard.press('Shift+D');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(400);
  expect(await count(page, 'constant')).toBe(2);
  expect(await count(page, 'backdrop')).toBe(0);
  await expect(page.locator('input[placeholder*="Add a node"]')).toHaveCount(0);
});

test('no key fires while another view is shown', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, DOC);
  await card(page, 'n:c2').click({ position: HEAD });
  await page.evaluate(() => { window.location.hash = '#!roadmap'; });
  await expect(page.locator('.gtb-bar').first()).toBeHidden({ timeout: WAIT_TIMEOUT });
  await blurAll(page);
  await page.keyboard.press('Shift+D');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+b');
  await page.waitForTimeout(400);
  expect(await count(page, 'constant')).toBe(2);
  expect(await count(page, 'backdrop')).toBe(0);
  // Back in the graph the same key works again.
  await page.evaluate(() => { window.location.hash = '#!graph'; });
  await card(page, 'n:c2').waitFor({ state: 'visible', timeout: WAIT_TIMEOUT });
  await card(page, 'n:c2').click({ position: HEAD });
  await page.keyboard.press('Shift+D');
  await expect.poll(() => count(page, 'constant')).toBe(3);
});
