import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';

// Graph Editor align and distribute (Edit menu icon buttons): positions, one undo step, and backdrop membership that
// follows the drag rule for the moved cards only. Geometry and membership are unit-tested in
// tests/unit/graph-align.test.mjs.
const f = (name, x, y) => '<constant name="' + name + '" type="float" xpos="' + x + '" ypos="' + y + '"><input name="value" type="float" value="1" /></constant>';

// a and b inside backdrop bd; c and d free, to the right and below.
const DOC = [
  '<?xml version="1.0"?>', '<materialx version="1.39">',
  f('a', 0.2, 0.4), f('b', 0.5, 1.2), f('c', 4, 0.3), f('d', 2.2, 3),
  '<backdrop name="bd" contains="a, b" xpos="0" ypos="0" width="2" height="2.4" />',
  '</materialx>',
].join('\n');

const card = (page, id) => page.locator('.react-flow__node[data-id="' + id + '"]');
const HEAD = { x: 14, y: 8 };

const openGraphWith = async (page, embedURL, xml) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.addInitScript(() => {
    try { localStorage.setItem('mtlxGraphThumbnails', 'false'); } catch (e) { /* storage blocked */ }
    window.__mtlxGraphCounters = {};
  });
  await page.goto(embedURL + '/index.html#!graph');
  await page.waitForSelector('.gtb-bar', { timeout: WAIT_TIMEOUT });
  await page.waitForFunction(() => typeof window.parseMtlxDocument === 'function', null, { timeout: WAIT_TIMEOUT });
  await page.evaluate((x) => {
    window.dispatchEvent(new CustomEvent('mtlx-load-document', { detail: { xml: x, name: 'align' } }));
  }, xml);
  await card(page, 'n:a').waitFor({ state: 'visible', timeout: WAIT_TIMEOUT });
  await page.waitForTimeout(800);
};

// Node positions (units) and backdrop lists of the live document.
const docState = (page) => page.evaluate(async () => {
  const xml = await window.__mtlxGetGraphXml();
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const out = { nodes: {}, backdrops: {} };
  for (const e of Array.from(doc.documentElement.children)) {
    const name = e.getAttribute('name');
    if (e.tagName === 'backdrop') out.backdrops[name] = (e.getAttribute('contains') || '').split(',').map((s) => s.trim()).filter(Boolean).sort();
    else if (name) out.nodes[name] = { x: parseFloat(e.getAttribute('xpos')), y: parseFloat(e.getAttribute('ypos')) };
  }
  return out;
});
const flushes = (page) => page.evaluate(() => window.__mtlxGraphCounters['undo.flush'] || 0);
const resetCounts = (page) => page.evaluate(() => { for (const k of Object.keys(window.__mtlxGraphCounters)) delete window.__mtlxGraphCounters[k]; });
const blurAll = (page) => page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
const select = async (page, ids) => {
  await card(page, ids[0]).click({ position: HEAD });
  for (const id of ids.slice(1)) await card(page, id).click({ position: HEAD, modifiers: ['Shift'] });
};
const editRow = async (page, name) => {
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  return page.getByRole('menuitem', { name, exact: true });
};
const serializes = (page) => page.evaluate(() => window.__mtlxGraphCounters['serialize.calls'] || 0);
// Resets the counters first, so the flush poll waits for this action and not an earlier one.
const arrange = async (page, name) => {
  await resetCounts(page);
  await (await editRow(page, name)).click();
  await expect.poll(() => flushes(page), { timeout: WAIT_TIMEOUT }).toBeGreaterThanOrEqual(1);
  await page.waitForTimeout(400);
};
const undo = async (page) => {
  await blurAll(page);
  await page.keyboard.press('Control+Z');
  await page.waitForTimeout(800);
};

test('align rows need two cards and distribute three; a backdrop alone enables nothing', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, DOC);
  await select(page, ['n:c']);
  await expect(await editRow(page, 'Align left')).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');

  await select(page, ['n:c', 'n:d']);
  await expect(await editRow(page, 'Align left')).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('menuitem', { name: 'Distribute horizontally', exact: true })).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');

  // Selecting the backdrop deselects the cards: nothing to align.
  await page.locator('.react-flow__node-backdrop .mtlx-bd-header').first().click({ position: { x: 40, y: 10 } });
  await expect(await editRow(page, 'Align top')).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
});

test('align top moves only the y of the others, one undo step restores every position', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, DOC);
  const before = await docState(page);
  await select(page, ['n:c', 'n:d']);
  await arrange(page, 'Align top');
  await page.waitForTimeout(800);
  expect(await serializes(page)).toBe(1); // read before docState, which serializes too
  const after = await docState(page);
  expect(after.nodes.d).toEqual({ x: before.nodes.d.x, y: before.nodes.c.y });
  expect(after.nodes.c).toEqual(before.nodes.c);
  await page.waitForTimeout(1200);
  expect(await flushes(page)).toBe(1); // one serialize, one undo step
  const box = (id) => card(page, id).boundingBox();
  expect(Math.abs((await box('n:c')).y - (await box('n:d')).y)).toBeLessThan(1);

  await undo(page);
  expect((await docState(page)).nodes).toEqual(before.nodes);
});

test('distribute horizontally gives equal gaps between four cards', async ({ page, embedURL }) => {
  const four = ['<?xml version="1.0"?>', '<materialx version="1.39">',
    f('a', 0, 0), f('q', 1.3, 0.5), f('r', 6, 0.2), f('s', 2.1, 1), '</materialx>'].join('\n');
  await openGraphWith(page, embedURL, four);
  await select(page, ['n:a', 'n:q', 'n:r', 'n:s']);
  await arrange(page, 'Distribute horizontally');
  const rects = [];
  for (const id of ['n:a', 'n:q', 'n:s', 'n:r']) rects.push(await card(page, id).boundingBox());
  const gaps = rects.slice(1).map((r, i) => r.x - (rects[i].x + rects[i].width));
  for (const g of gaps) expect(Math.abs(g - gaps[0])).toBeLessThan(1.5);
  const s = await docState(page);
  expect(s.nodes.a.x).toBe(0);
  expect(s.nodes.r.x).toBe(6);
});

test('a card aligned out of a backdrop leaves it, one aligned in joins it, undo restores membership', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, DOC);
  const before = await docState(page);
  expect(before.backdrops.bd).toEqual(['a', 'b']);

  // Align right with c: a moves fully out of bd and leaves it; b stays (it was not selected).
  await select(page, ['n:a', 'n:c']);
  await arrange(page, 'Align right');
  let s = await docState(page);
  expect(s.backdrops.bd).toEqual(['b']);
  expect(s.nodes.a.y).toBe(before.nodes.a.y);
  await undo(page);
  s = await docState(page);
  expect(s.backdrops.bd).toEqual(['a', 'b']);
  expect(s.nodes).toEqual(before.nodes);

  // Align left with a: c lands fully inside bd and joins it; the box itself never moves.
  await page.locator('.react-flow__pane').first().click({ position: { x: 5, y: 400 } });
  await select(page, ['n:a', 'n:c']);
  await arrange(page, 'Align left');
  s = await docState(page);
  expect(s.backdrops.bd).toEqual(['a', 'b', 'c']);
  expect(s.nodes.c.x).toBe(before.nodes.a.x);
  const bdXml = await page.evaluate(async () => (await window.__mtlxGetGraphXml()).match(/<backdrop[^>]*>/)[0]);
  expect(bdXml).toContain('xpos="0"');
  await undo(page);
  expect((await docState(page)).backdrops.bd).toEqual(['a', 'b']);
});
