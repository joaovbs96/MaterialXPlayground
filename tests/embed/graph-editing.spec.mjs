import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';

// Graph Editor core editing, asserted on the serialized document: connect, delete a node, delete a wire,
// box-select, copy and paste, and a side panel edit, each with undo. Copy and paste use the in-page clipboard.
const WIRED = [
  '<?xml version="1.0"?>',
  '<materialx version="1.39">',
  '  <constant name="c1" type="color3" xpos="0" ypos="0">',
  '    <input name="value" type="color3" value="1, 0, 0" />',
  '  </constant>',
  '  <multiply name="m1" type="color3" xpos="2" ypos="0">',
  '    <input name="in1" type="color3" nodename="c1" />',
  '    <input name="in2" type="color3" value="0.5, 0.5, 0.5" />',
  '  </multiply>',
  '  <constant name="c2" type="color3" xpos="0" ypos="2">',
  '    <input name="value" type="color3" value="0, 1, 0" />',
  '  </constant>',
  '</materialx>',
].join('\n');

// Same nodes, nothing wired: m1.in1 holds a literal so its port is shown.
const LOOSE = WIRED.replace('<input name="in1" type="color3" nodename="c1" />', '<input name="in1" type="color3" value="0, 0, 1" />');

const TEXT = [
  '<?xml version="1.0"?>',
  '<materialx version="1.39">',
  '  <constant name="s1" type="string" xpos="0" ypos="0">',
  '    <input name="value" type="string" value="hello" />',
  '  </constant>',
  '</materialx>',
].join('\n');

const card = (page, id) => page.locator('.react-flow__node[data-id="' + id + '"]');
const HEAD = { x: 14, y: 8 };
// Undo snapshots are debounced at 350 ms in the app; wait past it before pressing undo.
const SNAPSHOT_WAIT = 700;

const openGraphWith = async (page, embedURL, xml, firstId) => {
  await page.addInitScript(() => { try { localStorage.setItem('mtlxGraphThumbnails', 'false'); } catch (e) { /* storage blocked */ } });
  await page.goto(embedURL + '/index.html#!graph');
  await page.waitForSelector('.gtb-bar', { timeout: WAIT_TIMEOUT });
  await page.waitForFunction(() => typeof window.parseMtlxDocument === 'function', null, { timeout: WAIT_TIMEOUT });
  await page.evaluate((x) => {
    window.dispatchEvent(new CustomEvent('mtlx-load-document', { detail: { xml: x, name: 'editing' } }));
  }, xml);
  await card(page, firstId).waitFor({ state: 'visible', timeout: WAIT_TIMEOUT });
  await page.waitForTimeout(500); // fit and layout settle
};

// Top-level nodes of the live document: name, category and inputs by name ({ value, nodename }).
const docNodes = (page) => page.evaluate(async () => {
  const xml = await window.__mtlxGetGraphXml();
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  return Array.from(doc.documentElement.children).filter((e) => e.getAttribute('name')).map((e) => {
    const inputs = {};
    Array.from(e.children).forEach((i) => {
      inputs[i.getAttribute('name')] = { value: i.getAttribute('value'), nodename: i.getAttribute('nodename') };
    });
    return { name: e.getAttribute('name'), cat: e.tagName, inputs };
  });
});
const byName = (nodes, name) => nodes.find((n) => n.name === name);
const nodeCount = async (page) => (await docNodes(page)).length;
const wireOf = async (page, node, input) => {
  const n = byName(await docNodes(page), node);
  // null when unwired: a disconnected input with no value is dropped from the document entirely.
  if (!n) return undefined;
  return n.inputs[input] ? n.inputs[input].nodename : null;
};
const nums = (s) => String(s).split(',').map((v) => parseFloat(v));
const selectedIds = (page) => page.locator('.react-flow__node.selected').evaluateAll((els) => els.map((e) => e.getAttribute('data-id')).sort());

const selectCard = (page, id) => card(page, id).click({ position: HEAD });
const edgeCount = (page) => page.locator('.react-flow__edge').count();

// A handle's centre once its card stopped moving (fit view animates).
const handleCentre = async (page, id, handleId) => {
  const h = card(page, id).locator('.react-flow__handle[data-handleid="' + handleId + '"]');
  let last = null;
  for (let i = 0; i < 20; i++) {
    const b = await h.boundingBox();
    if (b && last && Math.abs(b.x - last.x) < 0.5 && Math.abs(b.y - last.y) < 0.5) return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    last = b;
    await page.waitForTimeout(100);
  }
  return { x: last.x + last.width / 2, y: last.y + last.height / 2 };
};

// Screen point halfway along the first wire.
const wireMidpoint = (page) => page.locator('.react-flow__edge path.react-flow__edge-path').first().evaluate((p) => {
  const pt = p.getPointAtLength(p.getTotalLength() / 2);
  const m = p.getScreenCTM();
  return { x: m.a * pt.x + m.c * pt.y + m.e, y: m.b * pt.x + m.d * pt.y + m.f };
});

test('dragging from an output port to an input port connects them, undo removes it, redo restores it', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, LOOSE, 'n:c1');
  expect(await wireOf(page, 'm1', 'in1')).toBeNull();
  expect(await edgeCount(page)).toBe(0);

  const from = await handleCentre(page, 'n:c1', 'out:out');
  const to = await handleCentre(page, 'n:m1', 'in:in1');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 12, from.y + 8, { steps: 6 });
  await page.mouse.move(to.x, to.y, { steps: 15 });
  await page.mouse.up();

  await expect.poll(() => wireOf(page, 'm1', 'in1'), { timeout: WAIT_TIMEOUT }).toBe('c1');
  await expect.poll(() => edgeCount(page)).toBe(1);

  await page.waitForTimeout(SNAPSHOT_WAIT);
  await page.keyboard.press('Control+z');
  await expect.poll(() => wireOf(page, 'm1', 'in1'), { timeout: WAIT_TIMEOUT }).toBeNull();
  await expect.poll(() => edgeCount(page)).toBe(0);

  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => wireOf(page, 'm1', 'in1'), { timeout: WAIT_TIMEOUT }).toBe('c1');
  await expect.poll(() => edgeCount(page)).toBe(1);
});

test('Delete removes the selected node and its wires, undo brings both back', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, WIRED, 'n:c1');
  expect(await edgeCount(page)).toBe(1);

  await selectCard(page, 'n:c1');
  await page.keyboard.press('Delete');
  await expect.poll(() => nodeCount(page), { timeout: WAIT_TIMEOUT }).toBe(2);
  const after = await docNodes(page);
  expect(byName(after, 'c1')).toBeUndefined();
  expect(await wireOf(page, 'm1', 'in1')).toBeNull();
  await expect(card(page, 'n:c1')).toHaveCount(0);
  expect(await edgeCount(page)).toBe(0);

  await page.waitForTimeout(SNAPSHOT_WAIT);
  await page.keyboard.press('Control+z');
  await expect.poll(() => nodeCount(page), { timeout: WAIT_TIMEOUT }).toBe(3);
  expect(await wireOf(page, 'm1', 'in1')).toBe('c1');
  await expect(card(page, 'n:c1')).toBeVisible();
  await expect.poll(() => edgeCount(page)).toBe(1);
});

test('selecting a wire and pressing Delete removes only the connection, undo restores it', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, WIRED, 'n:c1');
  expect(await edgeCount(page)).toBe(1);

  const mid = await wireMidpoint(page);
  await page.mouse.click(mid.x, mid.y);
  await expect(page.locator('.react-flow__edge.selected')).toHaveCount(1);
  await page.keyboard.press('Delete');

  await expect.poll(() => wireOf(page, 'm1', 'in1'), { timeout: WAIT_TIMEOUT }).toBeNull();
  expect(await nodeCount(page)).toBe(3);
  expect(byName(await docNodes(page), 'c1')).toBeTruthy();
  await expect.poll(() => edgeCount(page)).toBe(0);

  await page.waitForTimeout(SNAPSHOT_WAIT);
  await page.keyboard.press('Control+z');
  await expect.poll(() => wireOf(page, 'm1', 'in1'), { timeout: WAIT_TIMEOUT }).toBe('c1');
  expect(await nodeCount(page)).toBe(3);
  await expect.poll(() => edgeCount(page)).toBe(1);
});

test('dragging a box on empty canvas selects exactly the nodes inside it', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, LOOSE, 'n:c1');
  const a = await card(page, 'n:c1').boundingBox();
  const b = await card(page, 'n:c2').boundingBox();
  const m = await card(page, 'n:m1').boundingBox();
  const pane = await page.locator('.react-flow__pane').first().boundingBox();
  const pad = 14;
  const x0 = Math.min(a.x, b.x) - pad, y0 = Math.min(a.y, b.y) - pad;
  const x1 = Math.max(a.x + a.width, b.x + b.width) + pad, y1 = Math.max(a.y + a.height, b.y + b.height) + pad;
  // The box must start on bare pane and leave m1 outside.
  expect(x0).toBeGreaterThan(pane.x);
  expect(y0).toBeGreaterThan(pane.y);
  expect(x1).toBeLessThan(m.x);

  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 8 });
  await page.mouse.move(x1, y1, { steps: 8 });
  await page.mouse.up();

  await expect.poll(() => selectedIds(page)).toEqual(['n:c1', 'n:c2']);
  expect(await nodeCount(page)).toBe(3);
});

test('copy and paste adds a node with a new unique name and the same values, undo removes it', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, LOOSE, 'n:c1');
  await selectCard(page, 'n:c2');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');

  await expect.poll(() => nodeCount(page), { timeout: WAIT_TIMEOUT }).toBe(4);
  const nodes = await docNodes(page);
  const names = nodes.map((n) => n.name);
  expect(new Set(names).size).toBe(4);
  const copy = nodes.find((n) => n.cat === 'constant' && n.name !== 'c1' && n.name !== 'c2');
  expect(copy).toBeTruthy();
  expect(nums(copy.inputs.value.value)).toEqual([0, 1, 0]);
  expect(nums(byName(nodes, 'c2').inputs.value.value)).toEqual([0, 1, 0]);
  await expect(card(page, 'n:' + copy.name)).toBeVisible();

  await page.waitForTimeout(SNAPSHOT_WAIT);
  await page.keyboard.press('Control+z');
  await expect.poll(() => nodeCount(page), { timeout: WAIT_TIMEOUT }).toBe(3);
  expect((await docNodes(page)).map((n) => n.name).sort()).toEqual(['c1', 'c2', 'm1']);
  await expect(card(page, 'n:' + copy.name)).toHaveCount(0);
});

test('editing a value in the side panel changes the document, undo restores the old value', async ({ page, embedURL }) => {
  await openGraphWith(page, embedURL, TEXT, 'n:s1');
  await selectCard(page, 'n:s1');
  // The string input's field is the one text box with this placeholder.
  const field = page.locator('input[placeholder="(no value)"]').first();
  await expect(field).toHaveValue('hello', { timeout: WAIT_TIMEOUT });
  await field.fill('world');
  await page.keyboard.press('Enter');

  const valueOf = async () => byName(await docNodes(page), 's1').inputs.value.value;
  await expect.poll(valueOf, { timeout: WAIT_TIMEOUT }).toBe('world');

  await page.waitForTimeout(SNAPSHOT_WAIT);
  await page.keyboard.press('Control+z');
  await expect.poll(valueOf, { timeout: WAIT_TIMEOUT }).toBe('hello');
});
