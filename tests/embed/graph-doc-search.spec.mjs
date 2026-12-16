import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';

// Graph Editor node list search across the whole document (js/graph/doc-index.js, revealCard in graph-app.jsx):
// results from other scopes are grouped under their name with the current scope first, picking one enters its
// scope and selects and frames the card (or shows the minimized backdrop hiding it); Ctrl+F focuses the box.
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

// A pick of a card hidden in a minimized backdrop: the side panel shows the card, the box glows (data-bd-peek), not selected.
const expectPeek = async (page, bd, id) => {
  await expect(bd.locator('[data-bd-peek]')).toHaveAttribute('data-bd-peek', id.slice(2), { timeout: WAIT_TIMEOUT });
  await expect(page.locator('aside[data-panel-node]')).toHaveAttribute('data-panel-node', id);
  await expect(bd).not.toHaveClass(/selected/);
  await expect(page.locator('[data-row-id="' + id + '"]')).toHaveClass(/bg-selection/);
};

// Navigating never opens a box: a pick selects the hidden card for the side panel and glows its minimized backdrop, with
// no document change; double-clicking the row is the explicit expand, one undo step.
test('picking a result enters its scope and shows the minimized backdrop; double-clicking the row expands it', async ({ page, embedURL }) => {
  await openGraph(page, embedURL);
  const xml = () => page.evaluate(() => window.__mtlxGetGraphXml());
  const flushes = () => page.evaluate(() => window.__mtlxGraphCounters['undo.flush'] || 0);
  const minimized = async () => /<backdrop[^>]*name="hidden_box"[^>]*minimized="true"/.test(await xml());
  const before = await xml();
  const flushesBefore = await flushes();
  await openSearch(page);
  await page.keyboard.type('deep_noise');
  const hit = page.locator('[data-find-scope="NG_rings"][data-row-id$="/n:deep_noise"]');
  await expect(hit).toHaveCount(1);
  await hit.click();
  const bd = card(page, 'b:hidden_box');
  const chip = bd.locator('[data-bd-peek]');
  await expect(chip).toHaveAttribute('data-bd-peek', 'deep_noise', { timeout: WAIT_TIMEOUT });
  await expect(page.locator('aside[data-panel-node]')).toHaveAttribute('data-panel-node', 'n:deep_noise');
  await expect(bd).not.toHaveClass(/selected/);
  const target = card(page, 'n:deep_noise');
  await expect(target).toBeHidden();
  await page.waitForTimeout(1000);
  expect(await xml()).toBe(before);
  expect(await flushes()).toBe(flushesBefore);
  // Inside NG_rings the result is a current-scope row; its double-click expands the box, selects and frames the card.
  await page.locator('[data-row-id="n:deep_noise"]').dblclick();
  await target.waitFor({ state: 'visible', timeout: WAIT_TIMEOUT });
  await expect(target).toHaveClass(/selected/);
  await expect(chip).toHaveCount(0);
  await expect.poll(minimized).toBe(false);
  await expect.poll(async () => {
    const pane = await page.locator('.react-flow__pane').boundingBox();
    const b = await target.boundingBox();
    return !!(pane && b && b.x >= pane.x && b.y >= pane.y && b.x + b.width <= pane.x + pane.width && b.y + b.height <= pane.y + pane.height);
  }).toBe(true);
  await page.waitForTimeout(1000);
  expect(await flushes()).toBe(flushesBefore + 1);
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
  // One undo step takes the expand back.
  await blurAll(page);
  await page.keyboard.press('Control+z');
  await expect.poll(minimized, { timeout: WAIT_TIMEOUT }).toBe(true);
});

// Enters NG_rings through a search pick of its visible ring_tint card, then empties the box (the scope's own list).
const enterRings = async (page) => {
  await openSearch(page);
  await page.keyboard.type('ring_tint');
  await page.locator('[data-find-scope="NG_rings"][data-row-id$="/n:ring_tint"]').click();
  await expect(card(page, 'n:ring_tint')).toHaveClass(/selected/, { timeout: WAIT_TIMEOUT });
  await box(page).fill('');
  await expect(page.locator('[data-row-id="n:deep_noise"]')).toHaveCount(1);
};

test('a node list click on a card in a minimized backdrop shows the card in the side panel and glows the box, without editing the document', async ({ page, embedURL }) => {
  await openGraph(page, embedURL);
  const xml = () => page.evaluate(() => window.__mtlxGetGraphXml());
  const flushes = () => page.evaluate(() => window.__mtlxGraphCounters['undo.flush'] || 0);
  await enterRings(page);
  const before = await xml();
  const flushesBefore = await flushes();
  await page.locator('[data-row-id="n:deep_noise"]').click();
  const bd = card(page, 'b:hidden_box');
  await expectPeek(page, bd, 'n:deep_noise');
  await expect(card(page, 'n:deep_noise')).toBeHidden();
  await page.waitForTimeout(1000);
  expect(await xml()).toBe(before);
  expect(await flushes()).toBe(flushesBefore);
});

test('hovering a node list row glows its card, or the minimized backdrop hiding it', async ({ page, embedURL }) => {
  await openGraph(page, embedURL);
  await enterRings(page);
  const glowing = () => page.locator('.react-flow__node[data-hover-glow]');
  await page.locator('[data-row-id="n:deep_noise"]').hover();
  await expect(card(page, 'b:hidden_box')).toHaveAttribute('data-hover-glow', 'n:deep_noise');
  await expect(glowing()).toHaveCount(1);
  await page.locator('[data-row-id="n:ring_tint"]').hover();
  await expect(card(page, 'n:ring_tint')).toHaveAttribute('data-hover-glow', 'n:ring_tint');
  await expect(glowing()).toHaveCount(1);
  await page.mouse.move(2, 2);
  await expect(glowing()).toHaveCount(0);
  // The keyboard highlight glows its row's target too; closing the list clears it.
  await box(page).focus();
  await page.keyboard.press('ArrowDown');
  await expect(glowing()).toHaveCount(1);
  await blurAll(page);
  await page.keyboard.press('l');
  await expect(box(page)).toHaveCount(0);
  await expect(glowing()).toHaveCount(0);
});

// Hovering a hidden card's row shows the box's chip too (data-hover-peek, CSS), without selecting anything.
test('hovering the row of a card in a minimized backdrop shows the chip on the box until the hover ends', async ({ page, embedURL }) => {
  await openGraph(page, embedURL);
  await enterRings(page);
  const bd = card(page, 'b:hidden_box');
  const slot = bd.locator('[data-bd-hover-slot]');
  await page.locator('[data-row-id="n:deep_noise"]').hover();
  await expect(bd).toHaveAttribute('data-hover-peek', 'deep_noise');
  await expect(slot).toHaveAttribute('data-hover-peek', 'deep_noise');
  await expect(slot).toBeVisible();
  await expect(bd).not.toHaveClass(/selected/);
  await page.mouse.move(2, 2);
  await expect(bd).not.toHaveAttribute('data-hover-peek', /./);
  await expect(slot).toBeHidden();
  // A click shows no chip of its own: the box glows, and the still-hovered row keeps its hover chip.
  await page.locator('[data-row-id="n:deep_noise"]').click();
  await expectPeek(page, bd, 'n:deep_noise');
  await expect(slot).toBeVisible();
  await page.mouse.move(2, 2);
  await expect(slot).toBeHidden();
  await expect(bd.locator('[data-bd-peek]')).toHaveAttribute('data-bd-peek', 'deep_noise');
});

// Any focus change ends a click peek: the glow goes.
test('a click peek ends when another row, the empty pane or the box itself is clicked', async ({ page, embedURL }) => {
  await openGraph(page, embedURL);
  await enterRings(page);
  const bd = card(page, 'b:hidden_box');
  const chip = bd.locator('[data-bd-peek]');
  const peek = async () => {
    await page.locator('[data-row-id="n:deep_noise"]').click();
    await expectPeek(page, bd, 'n:deep_noise');
  };
  // Another row: its card is selected alone, like a canvas click on it.
  await peek();
  await page.locator('[data-row-id="n:ring_tint"]').click();
  await expect(card(page, 'n:ring_tint')).toHaveClass(/selected/, { timeout: WAIT_TIMEOUT });
  await expect(chip).toHaveCount(0);
  await expect(bd).not.toHaveClass(/selected/);
  // The empty pane: a point checked to hit the pane itself, once the pan to the box has settled.
  await peek();
  await page.waitForTimeout(500);
  const at = await page.evaluate(() => {
    const r = document.querySelector('.react-flow__pane').getBoundingClientRect();
    for (let y = r.top + 10; y < r.bottom - 10; y += 20) {
      for (let x = r.left + 10; x < r.right - 10; x += 20) {
        const el = document.elementFromPoint(x, y);
        if (el && el.classList.contains('react-flow__pane')) return { x, y };
      }
    }
    return null;
  });
  expect(at).not.toBeNull();
  await page.mouse.click(at.x, at.y);
  await expect(chip).toHaveCount(0);
  await expect(bd).not.toHaveClass(/selected/);
  // The box's own row: a plain box selection, no glow.
  await peek();
  await page.locator('[data-row-id="b:hidden_box"]').click();
  await expect(chip).toHaveCount(0);
  await expect(bd).toHaveClass(/selected/);
});

test('double-clicking a minimized backdrop row expands the box, one undo step', async ({ page, embedURL }) => {
  await openGraph(page, embedURL);
  const xml = () => page.evaluate(() => window.__mtlxGetGraphXml());
  const minimized = async () => /<backdrop[^>]*name="hidden_box"[^>]*minimized="true"/.test(await xml());
  await enterRings(page);
  expect(await minimized()).toBe(true);
  await page.locator('[data-row-id="b:hidden_box"]').dblclick();
  await expect.poll(minimized, { timeout: WAIT_TIMEOUT }).toBe(false);
  await expect(card(page, 'n:deep_noise')).toBeVisible({ timeout: WAIT_TIMEOUT });
  await expect(card(page, 'b:hidden_box')).toHaveClass(/selected/);
  await blurAll(page);
  await page.keyboard.press('Control+z');
  await expect.poll(minimized, { timeout: WAIT_TIMEOUT }).toBe(true);
});

test('Delete on a card picked inside a minimized backdrop expands the box and deletes it, one undo step', async ({ page, embedURL }) => {
  await openGraph(page, embedURL);
  const xml = () => page.evaluate(() => window.__mtlxGetGraphXml());
  const minimized = async () => /<backdrop[^>]*name="hidden_box"[^>]*minimized="true"/.test(await xml());
  const present = async () => /name="deep_noise"/.test(await xml());
  await enterRings(page);
  await page.locator('[data-row-id="n:deep_noise"]').click();
  await expectPeek(page, card(page, 'b:hidden_box'), 'n:deep_noise');
  await blurAll(page);
  await page.keyboard.press('Delete');
  await expect.poll(present, { timeout: WAIT_TIMEOUT }).toBe(false);
  expect(await minimized()).toBe(false);
  await page.waitForTimeout(1000);
  await page.keyboard.press('Control+z');
  await expect.poll(present, { timeout: WAIT_TIMEOUT }).toBe(true);
  expect(await minimized()).toBe(true);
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

// VS Code host select ('pan', the text caret or Outline) never edits the document: a card hidden in a minimized
// backdrop shows the card in the side panel and glows the box. Expanding the box selects the card.
test('host select of a card in a minimized backdrop shows the box without editing the document', async ({ page, embedURL }) => {
  await openGraph(page, embedURL);
  const xml = () => page.evaluate(() => window.__mtlxGetGraphXml());
  const flushes = () => page.evaluate(() => window.__mtlxGraphCounters['undo.flush'] || 0);
  const before = await xml();
  const flushesBefore = await flushes();
  await page.evaluate(() => window.__mtlxGraphTest.hostSelect({ scope: 'NG_rings', id: 'n:deep_noise' }));
  const bd = card(page, 'b:hidden_box');
  const chip = bd.locator('[data-bd-peek]');
  await expect(chip).toHaveAttribute('data-bd-peek', 'deep_noise', { timeout: WAIT_TIMEOUT });
  await expect(page.locator('aside[data-panel-node]')).toHaveAttribute('data-panel-node', 'n:deep_noise');
  await expect(bd).not.toHaveClass(/selected/);
  await expect(card(page, 'n:deep_noise')).toBeHidden();
  // No document change and no undo step, after the undo debounce has had time to run.
  await page.waitForTimeout(1000);
  expect(await xml()).toBe(before);
  expect(await flushes()).toBe(flushesBefore);
  // A host select in the same scope behaves the same; selecting something else clears the chip.
  // The pan to the box can leave ring_tint's centre under the minimap (bottom right), so click its header corner.
  await card(page, 'n:ring_tint').click({ position: { x: 14, y: 8 } });
  await expect(chip).toHaveCount(0);
  await page.evaluate(() => window.__mtlxGraphTest.hostSelect({ scope: 'NG_rings', id: 'n:deep_noise' }));
  await expect(chip).toHaveAttribute('data-bd-peek', 'deep_noise', { timeout: WAIT_TIMEOUT });
  expect(await xml()).toBe(before);
  // Expanding the box (a deliberate edit) shows and selects the card, and the chip goes.
  await page.getByRole('button', { name: 'Expand', exact: true }).click();
  await expect(card(page, 'n:deep_noise')).toHaveClass(/selected/, { timeout: WAIT_TIMEOUT });
  await expect(chip).toHaveCount(0);
  expect(await xml()).not.toBe(before);
});
