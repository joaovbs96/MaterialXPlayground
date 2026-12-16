import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';

// Graph Editor layout commits (commitLayout): card drag into and out of a backdrop, box header drag with and
// without its members, a drag of a selection that holds a box, and auto layout with a backdrop. Positions and
// `contains` come from the serialized XML; every action is one undo flush and one serialize.
const f = (name, x, y) => '<constant name="' + name + '" type="float" xpos="' + x + '" ypos="' + y + '"><input name="value" type="float" value="1" /></constant>';

// a and b inside backdrop bd (2 x 2.4 units); c and d free, to the right and below.
const DOC = [
  '<?xml version="1.0"?>', '<materialx version="1.39">',
  f('a', 0.2, 0.4), f('b', 0.5, 1.2), f('c', 4, 0.3), f('d', 2.2, 3),
  '<backdrop name="bd" contains="a, b" xpos="0" ypos="0" width="2" height="2.4" />',
  '</materialx>',
].join('\n');

const card = (page, id) => page.locator('.react-flow__node[data-id="' + id + '"]');
const header = (page) => page.locator('.react-flow__node[data-id="b:bd"] .mtlx-bd-header').first();
const HEAD = { x: 14, y: 8 };
const BD_HEAD = { x: 40, y: 10 };

const openGraphWith = async (page, embedURL, xml, firstId = 'n:a') => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.addInitScript(() => {
    try { localStorage.setItem('mtlxGraphThumbnails', 'false'); } catch (e) { /* storage blocked */ }
    window.__mtlxGraphCounters = {};
  });
  await page.goto(embedURL + '/index.html#!graph');
  await page.waitForSelector('.gtb-bar', { timeout: WAIT_TIMEOUT });
  await page.waitForFunction(() => typeof window.parseMtlxDocument === 'function', null, { timeout: WAIT_TIMEOUT });
  await page.evaluate((x) => {
    window.dispatchEvent(new CustomEvent('mtlx-load-document', { detail: { xml: x, name: 'layout_commit' } }));
  }, xml);
  await card(page, firstId).waitFor({ state: 'visible', timeout: WAIT_TIMEOUT });
  await page.waitForTimeout(800);
  // Close the node list so no card or backdrop header sits under its panel.
  const filter = page.locator('input[placeholder="Filter nodes"]');
  if (await filter.count()) { await blurAll(page); await page.keyboard.press('l'); await expect(filter).toHaveCount(0); }
};

// Node positions and backdrop rects (units) plus `contains` of the live document.
const docState = (page) => page.evaluate(async () => {
  const xml = await window.__mtlxGetGraphXml();
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const out = { nodes: {}, backdrops: {} };
  const num = (e, k) => parseFloat(e.getAttribute(k));
  for (const e of Array.from(doc.documentElement.children)) {
    const name = e.getAttribute('name');
    if (e.tagName === 'backdrop') {
      out.backdrops[name] = {
        contains: (e.getAttribute('contains') || '').split(',').map((s) => s.trim()).filter(Boolean).sort(),
        x: num(e, 'xpos'), y: num(e, 'ypos'), w: num(e, 'width'), h: num(e, 'height'),
      };
    } else if (name) out.nodes[name] = { x: num(e, 'xpos'), y: num(e, 'ypos') };
  }
  return out;
});
const counts = (page) => page.evaluate(() => Object.assign({}, window.__mtlxGraphCounters));
const resetCounts = (page) => page.evaluate(() => { for (const k of Object.keys(window.__mtlxGraphCounters)) delete window.__mtlxGraphCounters[k]; });
const blurAll = (page) => page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());

// Waits for the action's debounced undo snapshot, then checks it was one flush and one serialize. Read before
// docState: __mtlxGetGraphXml serializes too.
const expectOneCommit = async (page) => {
  await expect.poll(async () => (await counts(page))['undo.flush'] || 0, { timeout: WAIT_TIMEOUT }).toBeGreaterThanOrEqual(1);
  await page.waitForTimeout(800);
  const c = await counts(page);
  expect(c['undo.flush']).toBe(1);
  expect(c['serialize.calls']).toBe(1);
};
const undo = async (page) => {
  await blurAll(page);
  await page.keyboard.press('Control+Z');
  await page.waitForTimeout(800);
};
// Screen pixels per document unit, from the backdrop's on-screen width (bd is 2 units wide).
const unitPx = async (page) => (await card(page, 'b:bd').boundingBox()).width / 2;

// Presses at grab (page px), moves by (dx, dy) in steps and releases; keys are held for the whole drag.
const drag = async (page, grab, dx, dy, keys) => {
  for (const k of keys || []) await page.keyboard.down(k);
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(grab.x + dx, grab.y + dy, { steps: 20 });
  await page.mouse.up();
  for (const k of (keys || []).slice().reverse()) await page.keyboard.up(k);
  await page.waitForTimeout(300);
};
const cardGrab = async (page, id) => {
  const b = await card(page, id).boundingBox();
  return { x: b.x + HEAD.x, y: b.y + HEAD.y };
};
const headerGrab = async (page) => {
  const b = await header(page).boundingBox();
  return { x: b.x + BD_HEAD.x, y: b.y + BD_HEAD.y };
};
const near = (a, b) => expect(Math.abs(a - b)).toBeLessThan(0.01);

test('a card dragged out of a backdrop leaves it, dragged back joins it, undo restores position and membership', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, DOC);
  const before = await docState(page);
  expect(before.backdrops.bd.contains).toEqual(['a', 'b']);
  const u = await unitPx(page);

  // Out: a's left edge lands 0.3 units right of the box (bd ends at x 2; c starts at 4).
  const grab = await cardGrab(page, 'n:a');
  await resetCounts(page);
  await drag(page, grab, (2.3 - before.nodes.a.x) * u, 0);
  await expectOneCommit(page);
  const out = await docState(page);
  expect(out.backdrops.bd.contains).toEqual(['b']);
  expect(out.nodes.a.x).toBeGreaterThan(2);
  near(out.nodes.a.y, before.nodes.a.y);
  expect(out.nodes.b).toEqual(before.nodes.b);

  // Back in: a returns to its start and joins bd again.
  await resetCounts(page);
  await drag(page, await cardGrab(page, 'n:a'), (before.nodes.a.x - out.nodes.a.x) * u, 0);
  await expectOneCommit(page);
  const back = await docState(page);
  expect(back.backdrops.bd.contains).toEqual(['a', 'b']);
  near(back.nodes.a.x, before.nodes.a.x);

  // One undo per drag, each restoring the position and the list together.
  await undo(page);
  let s = await docState(page);
  expect(s.backdrops.bd.contains).toEqual(['b']);
  expect(s.nodes.a).toEqual(out.nodes.a);
  await undo(page);
  s = await docState(page);
  expect(s.backdrops.bd.contains).toEqual(['a', 'b']);
  expect(s.nodes).toEqual(before.nodes);
});

test('a header drag moves the box and its members by the same delta and keeps the list', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, DOC);
  const before = await docState(page);
  const u = await unitPx(page);
  await resetCounts(page);
  await drag(page, await headerGrab(page), 0.5 * u, 0.25 * u);
  await expectOneCommit(page);
  const s = await docState(page);
  const dx = s.backdrops.bd.x - before.backdrops.bd.x, dy = s.backdrops.bd.y - before.backdrops.bd.y;
  near(dx, 0.5);
  near(dy, 0.25);
  for (const n of ['a', 'b']) {
    near(s.nodes[n].x - before.nodes[n].x, dx);
    near(s.nodes[n].y - before.nodes[n].y, dy);
  }
  expect(s.nodes.c).toEqual(before.nodes.c);
  expect(s.nodes.d).toEqual(before.nodes.d);
  expect(s.backdrops.bd.contains).toEqual(['a', 'b']);
  expect(s.backdrops.bd.w).toBe(before.backdrops.bd.w);

  await undo(page);
  const r = await docState(page);
  expect(r.nodes).toEqual(before.nodes);
  expect(r.backdrops.bd).toEqual(before.backdrops.bd);
});

test('an Alt+header drag moves the box alone', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, DOC);
  const before = await docState(page);
  const u = await unitPx(page);
  await resetCounts(page);
  await drag(page, await headerGrab(page), 0.5 * u, 0.25 * u, ['Alt']);
  await expectOneCommit(page);
  const s = await docState(page);
  near(s.backdrops.bd.x - before.backdrops.bd.x, 0.5);
  near(s.backdrops.bd.y - before.backdrops.bd.y, 0.25);
  expect(s.nodes).toEqual(before.nodes);
  // Moving a box never changes membership, even when its members end up outside it.
  expect(s.backdrops.bd.contains).toEqual(['a', 'b']);
});

test('dragging a selection that holds a box writes the box and the card, the members stay', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, DOC);
  const before = await docState(page);
  const u = await unitPx(page);
  await card(page, 'n:c').click({ position: HEAD });
  await header(page).click({ position: BD_HEAD, modifiers: ['Control'] });
  await expect(card(page, 'b:bd')).toHaveClass(/selected/);
  await expect(card(page, 'n:c')).toHaveClass(/selected/);
  await resetCounts(page);
  await drag(page, await cardGrab(page, 'n:c'), 0.5 * u, 0.25 * u);
  await expectOneCommit(page);
  const s = await docState(page);
  near(s.nodes.c.x - before.nodes.c.x, 0.5);
  near(s.nodes.c.y - before.nodes.c.y, 0.25);
  near(s.backdrops.bd.x - before.backdrops.bd.x, 0.5);
  near(s.backdrops.bd.y - before.backdrops.bd.y, 0.25);
  // Unselected members are not carried; c moved with the box, so it stays outside it.
  for (const n of ['a', 'b', 'd']) expect(s.nodes[n]).toEqual(before.nodes[n]);
  expect(s.backdrops.bd.contains).toEqual(['a', 'b']);
});

test('auto layout fits the backdrop around its members and keeps the list, as one undo step', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, DOC);
  const before = await docState(page);
  await resetCounts(page);
  await blurAll(page);
  await page.keyboard.press('a');
  await page.waitForTimeout(500); // layout glide
  await expectOneCommit(page);
  const s = await docState(page);
  expect(s.backdrops.bd.contains).toEqual(['a', 'b']);
  const bd = s.backdrops.bd;
  // Page px per layout unit from the viewport zoom now: the view may refit around the laid-out graph.
  const u = 240 * await page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.react-flow__viewport')).transform).a);
  for (const n of ['a', 'b']) {
    const r = await card(page, 'n:' + n).boundingBox();
    const p = s.nodes[n];
    expect(p.x).toBeGreaterThanOrEqual(bd.x - 0.01);
    expect(p.y).toBeGreaterThanOrEqual(bd.y - 0.01);
    expect(p.x + r.width / u).toBeLessThanOrEqual(bd.x + bd.w + 0.01);
    expect(p.y + r.height / u).toBeLessThanOrEqual(bd.y + bd.h + 0.01);
  }

  await undo(page);
  const r = await docState(page);
  expect(r.nodes).toEqual(before.nodes);
  expect(r.backdrops.bd).toEqual(before.backdrops.bd);
});

// Two boxes whose members sit mid-chain; T is minimized in the second variant and stored where the layout
// starts, so a box left out of the layout collides with the first column. Auto layout places each box as one block.
const add = (name, x, y, a, b) => '<add name="' + name + '" type="float" xpos="' + x + '" ypos="' + y + '">'
  + '<input name="in1" type="float" nodename="' + a + '" />' + (b ? '<input name="in2" type="float" nodename="' + b + '" />' : '') + '</add>';
const BOXES_DOC = (minimized) => [
  '<?xml version="1.0"?>', '<materialx version="1.39">',
  f('u', 0, 0), add('p1', 1.2, 0, 'u'), add('p2', 2.4, 0, 'p1'), f('t1', 0.1, 0.3), f('t2', 0.1, 1.1),
  add('m', 3.6, 1, 'p2', 't1'), add('m2', 4.8, 1, 'm', 't2'), f('free', 3.6, 2.6),
  '<backdrop name="P" contains="p1, p2" xpos="1.1" ypos="-0.3" width="2.4" height="1" />',
  '<backdrop name="T" contains="t1, t2"' + (minimized ? ' minimized="true"' : '') + ' xpos="0" ypos="0" width="1.4" height="1.6" />',
  '</materialx>',
].join('\n');
const CARDS = ['u', 'p1', 'p2', 't1', 't2', 'm', 'm2', 'free'];
const overlaps = (a, b) => a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;
const inside = (a, b) => a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.width <= b.x + b.width + 1 && a.y + a.height <= b.y + b.height + 1;

test('auto layout keeps open boxes apart, holding exactly their own members', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, BOXES_DOC(false), 'n:u');
  await resetCounts(page);
  await blurAll(page);
  await page.keyboard.press('a');
  await page.waitForTimeout(500); // layout glide
  await expectOneCommit(page);
  const s = await docState(page);
  expect(s.backdrops.P.contains).toEqual(['p1', 'p2']);
  expect(s.backdrops.T.contains).toEqual(['t1', 't2']);
  const P = await card(page, 'b:P').boundingBox(), T = await card(page, 'b:T').boundingBox();
  expect(overlaps(P, T)).toBe(false);
  for (const n of CARDS) {
    const r = await card(page, 'n:' + n).boundingBox();
    expect(inside(r, P), n + ' in P').toBe(['p1', 'p2'].includes(n));
    expect(inside(r, T), n + ' in T').toBe(['t1', 't2'].includes(n));
    if (!['p1', 'p2'].includes(n)) expect(overlaps(r, P), n + ' over P').toBe(false);
    if (!['t1', 't2'].includes(n)) expect(overlaps(r, T), n + ' over T').toBe(false);
  }
});

test('auto layout places a minimized box clear of the cards, its hidden members moving with it', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, BOXES_DOC(true), 'n:u');
  const before = await docState(page);
  await resetCounts(page);
  await blurAll(page);
  await page.keyboard.press('a');
  await page.waitForTimeout(500); // layout glide
  await expectOneCommit(page);
  const s = await docState(page);
  const dx = s.backdrops.T.x - before.backdrops.T.x, dy = s.backdrops.T.y - before.backdrops.T.y;
  for (const n of ['t1', 't2']) {
    near(s.nodes[n].x - before.nodes[n].x, dx);
    near(s.nodes[n].y - before.nodes[n].y, dy);
  }
  expect(s.backdrops.T.w).toBe(before.backdrops.T.w);
  expect(s.backdrops.T.h).toBe(before.backdrops.T.h);
  const T = await card(page, 'b:T').boundingBox(), P = await card(page, 'b:P').boundingBox();
  expect(overlaps(P, T)).toBe(false);
  for (const n of CARDS.filter((x) => x !== 't1' && x !== 't2')) {
    expect(overlaps(await card(page, 'n:' + n).boundingBox(), T), n + ' over T').toBe(false);
  }
});
