import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';

// Graph Editor phase 2 card tools: zoom detail levels, float spinners (one undo per drag),
// the system clipboard as MaterialX XML, and the MaterialX version picker with undo.
const DOC = [
  '<?xml version="1.0"?>',
  '<materialx version="1.39">',
  '  <constant name="tint" type="color3" xpos="0" ypos="0"><input name="value" type="color3" value="0.8, 0.25, 0.1" /></constant>',
  '  <constant name="rough" type="float" xpos="0" ypos="2"><input name="value" type="float" value="0.35" /></constant>',
  '  <standard_surface name="surf" type="surfaceshader" xpos="3" ypos="1">',
  '    <input name="base_color" type="color3" nodename="tint" />',
  '    <input name="specular_roughness" type="float" nodename="rough" />',
  '    <input name="metalness" type="float" value="0.5" />',
  '  </standard_surface>',
  '</materialx>',
].join('\n');

const PASTE = [
  '<?xml version="1.0"?>',
  '<materialx version="1.39">',
  '  <noise2d name="ext_noise" type="float" xpos="1" ypos="4"><input name="amplitude" type="float" value="0.7" /></noise2d>',
  '  <multiply name="ext_mult" type="float" xpos="3" ypos="4"><input name="in1" type="float" nodename="ext_noise" /><input name="in2" type="float" value="2" /></multiply>',
  '</materialx>',
].join('\n');

const card = (page, id) => page.locator('.react-flow__node[data-id="' + id + '"]');
const zoomLevel = (page) => page.evaluate(() => document.querySelector('.mtlx-graph-editor-canvas').getAttribute('data-zoom-level'));
const SNAPSHOT_WAIT = 700;

const openGraph = async (page, embedURL) => {
  await page.addInitScript(() => { try { localStorage.setItem('mtlxGraphThumbnails', 'false'); } catch (e) { /* storage blocked */ } });
  await page.goto(embedURL + '/index.html#!graph');
  await page.waitForSelector('.gtb-bar', { timeout: WAIT_TIMEOUT });
  await page.waitForFunction(() => typeof window.parseMtlxDocument === 'function', null, { timeout: WAIT_TIMEOUT });
  await page.evaluate((x) => window.dispatchEvent(new CustomEvent('mtlx-load-document', { detail: { xml: x, name: 'card-tools' } })), DOC);
  await card(page, 'n:surf').waitFor({ state: 'visible', timeout: WAIT_TIMEOUT });
  await page.waitForTimeout(500);
};

const docXml = (page) => page.evaluate(() => window.__mtlxGetGraphXml());
const metalness = async (page) => /name="metalness"[^>]*value="([^"]+)"/.exec(await docXml(page))[1];

// Ctrl+wheel over the pane until the canvas reports the wanted level.
const zoomTo = async (page, level, dy) => {
  const pane = await page.locator('.react-flow__pane').boundingBox();
  await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2);
  await page.keyboard.down('Control');
  for (let i = 0; i < 80 && (await zoomLevel(page)) !== level; i++) { await page.mouse.wheel(0, dy); await page.waitForTimeout(40); }
  await page.keyboard.up('Control');
};

test('zoom detail levels hide value text in the middle and rows when far, a colour constant fills its card', async ({ page, embedURL }) => {
  await openGraph(page, embedURL);
  await zoomTo(page, 'close', -100);
  const value = card(page, 'n:surf').locator('[data-value-spin="metalness"]');
  await expect(value).toBeVisible();
  await zoomTo(page, 'middle', 40);
  await expect(value).toBeHidden();
  await zoomTo(page, 'far', 40);
  expect(await card(page, 'n:surf').locator('.mtlx-node-rows').evaluate((e) => getComputedStyle(e).visibility)).toBe('hidden');
  const fill = await card(page, 'n:tint').locator('[data-const-fill]').evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(fill).not.toBe('rgba(0, 0, 0, 0)');
});

test('scrubbing a float on a card changes the document without moving the card, one undo restores it', async ({ page, embedURL }) => {
  await openGraph(page, embedURL);
  await zoomTo(page, 'close', -100);
  const spin = card(page, 'n:surf').locator('[data-value-spin="metalness"]');
  const before = await card(page, 'n:surf').boundingBox();
  const b = await spin.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(b.x + b.width / 2 + i * 6, b.y + b.height / 2); await page.waitForTimeout(30); }
  await page.mouse.up();
  await page.waitForTimeout(SNAPSHOT_WAIT);
  expect(Number(await metalness(page))).toBeGreaterThan(0.5);
  const after = await card(page, 'n:surf').boundingBox();
  expect(Math.round(after.x)).toBe(Math.round(before.x));
  const pane = await page.locator('.react-flow__pane').boundingBox();
  await page.mouse.click(pane.x + pane.width - 40, pane.y + 40);
  await page.keyboard.press('Control+z');
  await expect.poll(() => metalness(page)).toBe('0.5');
  await spin.dblclick();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('0.9');
  await page.keyboard.press('Enter');
  await expect.poll(() => metalness(page)).toBe('0.9');
});

test('copy puts MaterialX XML on the system clipboard, pasting external XML adds its nodes with their wire', async ({ page, embedURL }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: embedURL });
  await openGraph(page, embedURL);
  await card(page, 'n:tint').click();
  await page.keyboard.press('Control+c');
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('<constant name="tint"');
  await page.evaluate((x) => navigator.clipboard.writeText(x), PASTE);
  const pane = await page.locator('.react-flow__pane').boundingBox();
  await page.mouse.click(pane.x + pane.width - 40, pane.y + 40);
  await page.keyboard.press('Control+v');
  await expect.poll(async () => /<multiply name="ext_mult"[\s\S]*?nodename="ext_noise"/.test(await docXml(page))).toBe(true);
});

test('the version picker re-reads the document under another version and undo switches back', async ({ page, embedURL }) => {
  const res = await page.request.get(embedURL + '/js/materialx/1.39.5/JsMaterialXGenShader.wasm', { failOnStatusCode: false });
  test.skip(!res.ok(), 'MaterialX 1.39.5 is not fetched here (npm run vendor:versions)');
  await openGraph(page, embedURL);
  const active = () => page.evaluate(() => window.activeGraphVersion() || window.MtlxAssets.MTLX_DEFAULT_VERSION);
  const def = await active();
  await page.locator('.gtb-bar').getByText(def, { exact: true }).click();
  await page.getByRole('menuitem').filter({ hasText: '1.39.5' }).click();
  await expect.poll(active, { timeout: WAIT_TIMEOUT }).toBe('1.39.5');
  await expect(page.locator('.gtb-bar').getByText('1.39.5', { exact: true })).toBeVisible();
  await expect(card(page, 'n:surf')).toBeVisible();
  const pane = await page.locator('.react-flow__pane').boundingBox();
  await page.mouse.click(pane.x + pane.width - 40, pane.y + 40);
  await page.keyboard.press('Control+z');
  await expect.poll(active, { timeout: WAIT_TIMEOUT }).toBe(def);
});
