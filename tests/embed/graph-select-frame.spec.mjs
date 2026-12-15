import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';

// Graph Editor quick wins: F frames the selection (Shift+F fits all), Select upstream / downstream,
// the highlight of wires between selected cards, and the upgrade bar for older documents.
// Pure chain logic is unit-tested in tests/unit/graph-select.test.mjs.
const f = (name, x, y) => '<constant name="' + name + '" type="float" xpos="' + x + '" ypos="' + y + '"><input name="value" type="float" value="1" /></constant>';
const mul = (name, x, y, a, b) => '<multiply name="' + name + '" type="float" xpos="' + x + '" ypos="' + y + '">'
  + '<input name="in1" type="float" nodename="' + a + '" />' + (b ? '<input name="in2" type="float" nodename="' + b + '" />' : '') + '</multiply>';

// a -> b -> c -> d, e -> c, and z far away on its own.
const CHAIN = [
  '<?xml version="1.0"?>', '<materialx version="1.39">',
  f('a', 0, 0), mul('b', 3, 0, 'a'), mul('c', 6, 0, 'b', 'e'), mul('d', 9, 0, 'c'), f('e', 3, 3), f('z', 0, 14),
  '</materialx>',
].join('\n');

const card = (page, id) => page.locator('.react-flow__node[data-id="' + id + '"]');
const HEAD = { x: 14, y: 8 };

const openGraphWith = async (page, embedURL, xml, first) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.addInitScript(() => { try { localStorage.setItem('mtlxGraphThumbnails', 'false'); } catch (e) { /* storage blocked */ } });
  await page.goto(embedURL + '/index.html#!graph');
  await page.waitForSelector('.gtb-bar', { timeout: WAIT_TIMEOUT });
  await page.waitForFunction(() => typeof window.parseMtlxDocument === 'function', null, { timeout: WAIT_TIMEOUT });
  await loadXml(page, xml);
  await card(page, first).waitFor({ state: 'visible', timeout: WAIT_TIMEOUT });
  await page.waitForTimeout(600);
};
const loadXml = (page, xml) => page.evaluate((x) => {
  window.dispatchEvent(new CustomEvent('mtlx-load-document', { detail: { xml: x, name: 'quick_wins' } }));
}, xml);
const selected = async (page) => (await page.locator('.react-flow__node.selected:not(.react-flow__node-backdrop)')
  .evaluateAll((els) => els.map((e) => e.getAttribute('data-id')))).sort();
const zoom = (page) => page.evaluate(() => {
  const m = new DOMMatrixReadOnly(getComputedStyle(document.querySelector('.react-flow__viewport')).transform);
  return m.a;
});
const blurAll = (page) => page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
const pickMenu = async (page, name, opts) => {
  await page.getByRole('menuitem', { name }).click(opts);
};

test('F frames the selection, Shift+F and an empty selection fit everything', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, CHAIN, 'n:a');
  await blurAll(page);
  await page.keyboard.press('Shift+F');
  await page.waitForTimeout(500);
  const all = await zoom(page);

  await card(page, 'n:d').click({ position: HEAD });
  await blurAll(page);
  await page.keyboard.press('f');
  await page.waitForTimeout(600);
  const one = await zoom(page);
  expect(one).toBeGreaterThan(all * 1.2);
  await expect(card(page, 'n:d')).toBeInViewport();

  // Shift+F fits all even with a selection.
  await page.keyboard.press('Shift+F');
  await page.waitForTimeout(600);
  expect(Math.abs((await zoom(page)) - all)).toBeLessThan(all * 0.05);
  await expect(card(page, 'n:z')).toBeInViewport();
  await expect(card(page, 'n:a')).toBeInViewport();

  // F with nothing selected is the old fit all.
  await card(page, 'n:d').click({ position: HEAD });
  await page.keyboard.press('f');
  await page.waitForTimeout(600);
  await page.locator('.react-flow__pane').click({ position: { x: 5, y: 400 } });
  await blurAll(page);
  await page.keyboard.press('f');
  await page.waitForTimeout(600);
  expect(Math.abs((await zoom(page)) - all)).toBeLessThan(all * 0.05);

  // The menu rows show their keys.
  await card(page, 'n:b').click({ button: 'right', position: HEAD });
  await expect(page.getByRole('menuitem', { name: /Frame Node/ })).toContainText('F');
  await page.keyboard.press('Escape');
});

test('Select upstream and downstream take the whole chain, Shift adds, nothing else is selected', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, CHAIN, 'n:a');

  await card(page, 'n:b').click({ button: 'right', position: HEAD });
  await pickMenu(page, 'Select downstream');
  expect(await selected(page)).toEqual(['n:b', 'n:c', 'n:d']);

  await card(page, 'n:d').click({ button: 'right', position: HEAD });
  await pickMenu(page, 'Select upstream');
  expect(await selected(page)).toEqual(['n:a', 'n:b', 'n:c', 'n:d', 'n:e']);

  // A card with no wire in that direction has the row disabled.
  await card(page, 'n:z').click({ position: HEAD });
  await card(page, 'n:a').click({ button: 'right', position: HEAD });
  await expect(page.getByRole('menuitem', { name: 'Select upstream' })).toBeDisabled();
  await page.keyboard.press('Escape');

  // Sidebar buttons: replace, then Shift adds to what is selected.
  await card(page, 'n:e').click({ position: HEAD });
  await page.getByRole('button', { name: 'Select downstream' }).click();
  expect(await selected(page)).toEqual(['n:c', 'n:d', 'n:e']);
  await card(page, 'n:z').click({ position: HEAD });
  await card(page, 'n:e').click({ position: HEAD, modifiers: ['Shift'] });
  // The sidebar shows the buttons for one card only, so the adding case goes through the menu.
  await card(page, 'n:e').click({ button: 'right', position: HEAD });
  await pickMenu(page, 'Select downstream', { modifiers: ['Shift'] });
  const withShift = await selected(page);
  expect(withShift).toEqual(expect.arrayContaining(['n:z', 'n:e', 'n:c', 'n:d']));
});

test('wires between selected cards are thicker and keep their type colour', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, CHAIN, 'n:a');
  const between = page.locator('.react-flow__edge.mtlx-edge-between');
  await expect(between).toHaveCount(0);

  await card(page, 'n:a').click({ position: HEAD });
  await card(page, 'n:b').click({ position: HEAD, modifiers: ['Shift'] });
  await card(page, 'n:c').click({ position: HEAD, modifiers: ['Shift'] });
  await expect(between).toHaveCount(2); // a to b and b to c, not e to c or c to d

  const look = (sel) => page.locator(sel).first().locator('path.react-flow__edge-path').evaluate((p) => {
    const cs = getComputedStyle(p);
    return { stroke: cs.stroke, width: parseFloat(cs.strokeWidth) };
  });
  const hi = await look('.react-flow__edge.mtlx-edge-between');
  const plain = await look('.react-flow__edge:not(.mtlx-edge-between)');
  expect(hi.stroke).toBe(plain.stroke); // both float wires
  expect(hi.width).toBeGreaterThan(plain.width);

  await page.locator('.react-flow__pane').click({ position: { x: 5, y: 400 } });
  await expect(between).toHaveCount(0);
});

const V138 = '<?xml version="1.0"?>\n<materialx version="1.38">\n' + f('k', 0, 0) + '\n</materialx>';
const V139 = '<?xml version="1.0"?>\n<materialx version="1.39">\n' + f('k', 0, 0) + '\n</materialx>';

test('an older document shows the upgrade bar once per load and undo does not bring it back', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, V138, 'n:k');
  const bar = page.getByText(/Opened as MaterialX 1\.38 and upgraded to 1\.39/);
  await expect(bar).toBeVisible();

  await page.getByRole('button', { name: 'Dismiss' }).click();
  await expect(bar).toHaveCount(0);
  await card(page, 'n:k').click({ position: HEAD });
  await page.keyboard.press('Shift+D');
  await page.waitForTimeout(500);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(500);
  await expect(bar).toHaveCount(0);

  await loadXml(page, V139);
  await page.waitForTimeout(800);
  await expect(bar).toHaveCount(0);

  await loadXml(page, V138);
  await expect(bar).toBeVisible();
});

test('undo keeps a visible upgrade bar and does not add a second one', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, V138, 'n:k');
  const bar = page.getByText(/Opened as MaterialX 1\.38 and upgraded to 1\.39/);
  await card(page, 'n:k').click({ position: HEAD });
  await page.keyboard.press('Shift+D');
  await page.waitForTimeout(500);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(500);
  await expect(bar).toHaveCount(1);
});
