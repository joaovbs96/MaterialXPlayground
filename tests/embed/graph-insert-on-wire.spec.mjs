import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';

// Graph Editor B3: dragging a single node with no wires onto a type-compatible wire highlights the wire and the
// drop splices the node in (old source into its first compatible input, its output into the old input), as one
// undo step with the drag. Port choice and the hit test are unit-tested in tests/unit/graph-wire-insert.test.mjs.
const col = (name, x, y, v) => '<constant name="' + name + '" type="color3" xpos="' + x + '" ypos="' + y + '"><input name="value" type="color3" value="' + v + '" /></constant>';
const mul = (name, type, x, y, in1) => '<multiply name="' + name + '" type="' + type + '" xpos="' + x + '" ypos="' + y + '">' + in1 + '</multiply>';
const lit = (type, v) => '<input name="in1" type="' + type + '" value="' + v + '" />';
const wired = (type, from) => '<input name="in1" type="' + type + '" nodename="' + from + '" />';

// c1 -> m1 across the top; x (free, color3), f (free, float) and c2 -> m2 (wired) below it.
const DOC = (extra = '') => [
  '<?xml version="1.0"?>', '<materialx version="1.39">',
  col('c1', 0, 0, '1, 0, 0'), mul('m1', 'color3', 3, 0, wired('color3', 'c1')),
  mul('x', 'color3', 1.5, 2.2, lit('color3', '0.5, 0.5, 0.5')),
  mul('f', 'float', 1.5, 3.4, lit('float', '0.5')),
  col('c2', 0, 4.6, '0, 1, 0'), mul('m2', 'color3', 3, 4.6, wired('color3', 'c2')),
  extra,
  '</materialx>',
].join('\n');
// An empty backdrop around the middle of the c1 -> m1 wire (x 1.2 to 2.8, clear of both cards).
const WITH_BOX = DOC('<backdrop name="bd" xpos="1.2" ypos="-0.6" width="1.6" height="2" />');

const card = (page, id) => page.locator('.react-flow__node[data-id="' + id + '"]');
const HEAD = { x: 14, y: 8 };
const highlighted = (page) => page.locator('.react-flow__edge.mtlx-edge-insert');
// Undo snapshots are debounced at 350 ms in the app; wait past it before pressing undo.
const SNAPSHOT_WAIT = 800;

const blurAll = (page) => page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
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
    window.dispatchEvent(new CustomEvent('mtlx-load-document', { detail: { xml: x, name: 'insert_on_wire' } }));
  }, xml);
  await card(page, 'n:x').waitFor({ state: 'visible', timeout: WAIT_TIMEOUT });
  await page.waitForTimeout(800);
  // Close the node list so no card sits under its panel.
  const filter = page.locator('input[placeholder="Filter nodes"]');
  if (await filter.count()) { await blurAll(page); await page.keyboard.press('l'); await expect(filter).toHaveCount(0); }
  await page.waitForTimeout(300);
};

// Each top-level element of the live document: inputs ({ value, nodename }), position and backdrop list.
const docState = (page) => page.evaluate(async () => {
  const xml = await window.__mtlxGetGraphXml();
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const out = {};
  for (const e of Array.from(doc.documentElement.children)) {
    const inputs = {};
    Array.from(e.children).forEach((i) => { inputs[i.getAttribute('name')] = { value: i.getAttribute('value'), nodename: i.getAttribute('nodename') }; });
    out[e.getAttribute('name')] = {
      inputs, x: parseFloat(e.getAttribute('xpos')), y: parseFloat(e.getAttribute('ypos')),
      contains: (e.getAttribute('contains') || '').split(',').map((s) => s.trim()).filter(Boolean),
    };
  }
  return out;
});
const wire = (s, node, input) => (s[node] && s[node].inputs[input] ? s[node].inputs[input].nodename : null);
const counts = (page) => page.evaluate(() => Object.assign({}, window.__mtlxGraphCounters));
const resetCounts = (page) => page.evaluate(() => { for (const k of Object.keys(window.__mtlxGraphCounters)) delete window.__mtlxGraphCounters[k]; });

// Screen point halfway along the c1 -> m1 wire.
const wireMid = (page) => page.locator('.react-flow__edge[data-testid*="n:c1"] path.react-flow__edge-path').first().evaluate((p) => {
  const pt = p.getPointAtLength(p.getTotalLength() / 2);
  const m = p.getScreenCTM();
  return { x: m.a * pt.x + m.c * pt.y + m.e, y: m.b * pt.x + m.d * pt.y + m.f };
});

// Presses on the card header and moves it so the wire midpoint lands 30 px under the card's top edge,
// centred. Returns release(), so a test can look at the highlight before the drop.
const dragOntoWire = async (page, id, keys) => {
  const b = await card(page, id).boundingBox();
  const mid = await wireMid(page);
  const grab = { x: b.x + HEAD.x, y: b.y + HEAD.y };
  const to = { x: grab.x + (mid.x - (b.x + b.width / 2)), y: grab.y + (mid.y - (b.y + 30)) };
  for (const k of keys || []) await page.keyboard.down(k);
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(grab.x + 10, grab.y - 10, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 20 });
  await page.waitForTimeout(150); // the highlight follows on the next animation frame
  return async () => {
    await page.mouse.up();
    for (const k of (keys || []).slice().reverse()) await page.keyboard.up(k);
    await page.waitForTimeout(300);
  };
};

test('a free node dropped on a wire is spliced in, the wire lights up first, one undo restores everything', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, DOC());
  const before = await docState(page);
  expect(wire(before, 'm1', 'in1')).toBe('c1');
  await expect(page.locator('.react-flow__edge')).toHaveCount(2);
  await expect(highlighted(page)).toHaveCount(0);

  await resetCounts(page);
  const release = await dragOntoWire(page, 'n:x');
  await expect(highlighted(page)).toHaveCount(1);
  await expect(highlighted(page)).toHaveAttribute('data-testid', /n:c1.*n:m1/);
  // The highlight colour is the theme's draft-wire token.
  const look = await highlighted(page).locator('path.react-flow__edge-path').evaluate((p) => ({
    stroke: getComputedStyle(p).stroke,
    token: getComputedStyle(document.documentElement).getPropertyValue('--mtlx-graph-edge-draft').trim().split(/\s+/).join(', '),
  }));
  expect(look.stroke).toBe('rgb(' + look.token + ')');
  await release();
  await expect(highlighted(page)).toHaveCount(0);

  await expect.poll(async () => wire(await docState(page), 'm1', 'in1'), { timeout: WAIT_TIMEOUT }).toBe('x');
  const after = await docState(page);
  expect(wire(after, 'x', 'in1')).toBe('c1');
  expect(after.x.inputs.in1.value).toBeNull();
  expect(after.x.y).toBeLessThan(1.5);
  await expect(page.locator('.react-flow__edge')).toHaveCount(3);
  // The move and both connections are one undo snapshot.
  await page.waitForTimeout(SNAPSHOT_WAIT);
  expect((await counts(page))['undo.flush']).toBe(1);

  await blurAll(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => wire(await docState(page), 'm1', 'in1'), { timeout: WAIT_TIMEOUT }).toBe('c1');
  const undone = await docState(page);
  expect(wire(undone, 'x', 'in1')).toBeNull();
  expect(undone.x.inputs.in1.value).toBe('0.5, 0.5, 0.5');
  expect(undone.x.y).toBe(before.x.y);
  await expect(page.locator('.react-flow__edge')).toHaveCount(2);

  await page.keyboard.press('Control+Shift+z');
  await expect.poll(async () => wire(await docState(page), 'm1', 'in1'), { timeout: WAIT_TIMEOUT }).toBe('x');
  expect(wire(await docState(page), 'x', 'in1')).toBe('c1');
});

test('Alt drags the node over the wire without inserting it', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, DOC());
  const before = await docState(page);
  const release = await dragOntoWire(page, 'n:x', ['Alt']);
  await expect(highlighted(page)).toHaveCount(0);
  await release();
  await expect.poll(async () => (await docState(page)).x.y, { timeout: WAIT_TIMEOUT }).not.toBe(before.x.y);
  const after = await docState(page);
  expect(wire(after, 'm1', 'in1')).toBe('c1');
  expect(wire(after, 'x', 'in1')).toBeNull();
  await expect(page.locator('.react-flow__edge')).toHaveCount(2);
});

test('a node without matching types, or one that already has a wire, never lights up or splices', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, DOC());
  const before = await docState(page);

  // f is a float multiply: no color3 input or output.
  let release = await dragOntoWire(page, 'n:f');
  await expect(highlighted(page)).toHaveCount(0);
  await release();
  await expect.poll(async () => (await docState(page)).f.y, { timeout: WAIT_TIMEOUT }).not.toBe(before.f.y);
  expect(wire(await docState(page), 'm1', 'in1')).toBe('c1');

  // c2 already feeds m2 (the conservative rule: only a node with no wire at all is inserted).
  release = await dragOntoWire(page, 'n:c2');
  await expect(highlighted(page)).toHaveCount(0);
  await release();
  await expect.poll(async () => (await docState(page)).c2.y, { timeout: WAIT_TIMEOUT }).not.toBe(before.c2.y);
  const after = await docState(page);
  expect(wire(after, 'm1', 'in1')).toBe('c1');
  expect(wire(after, 'm2', 'in1')).toBe('c2');
  await expect(page.locator('.react-flow__edge')).toHaveCount(2);
});

test('a splice dropped inside a backdrop also joins it, and one undo reverts both', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, WITH_BOX);
  const before = await docState(page);
  expect(before.bd.contains).toEqual([]);

  await resetCounts(page);
  const release = await dragOntoWire(page, 'n:x');
  await expect(highlighted(page)).toHaveCount(1);
  await release();
  await expect.poll(async () => wire(await docState(page), 'm1', 'in1'), { timeout: WAIT_TIMEOUT }).toBe('x');
  const after = await docState(page);
  expect(after.bd.contains).toEqual(['x']);
  await page.waitForTimeout(SNAPSHOT_WAIT);
  expect((await counts(page))['undo.flush']).toBe(1);

  await blurAll(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => wire(await docState(page), 'm1', 'in1'), { timeout: WAIT_TIMEOUT }).toBe('c1');
  const undone = await docState(page);
  expect(undone.bd.contains).toEqual([]);
  expect(undone.x.y).toBe(before.x.y);
});
