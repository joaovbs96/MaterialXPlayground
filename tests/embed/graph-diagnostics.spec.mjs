import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';

// Graph Editor diagnostics (js/graph/diagnostics.js, GraphBottomPanel in graph-app.jsx): card badges and borders for
// errors and warnings, the Issues panel with one row per issue (notes list only), row click frames the node,
// the bottom bar tabs (Issues, Disclaimer) and the "Must also work in" target version.
const DOC = [
  '<?xml version="1.0"?>',
  '<materialx version="1.39">',
  '  <multiply name="m1" type="color3" xpos="0" ypos="0">',
  '    <input name="in1" type="color3" nodename="nope" />',
  '    <input name="in2" type="float" value="0.5" />',
  '  </multiply>',
  '  <frobnicate name="f1" type="color3" xpos="0" ypos="4" />',
  '  <image name="img" type="color3" xpos="4" ypos="0">',
  '    <input name="file" type="filename" value="missing_texture.png" colorspace="bogus_space" />',
  '  </image>',
  '  <nodegraph name="NG_inner" xpos="4" ypos="4">',
  '    <mix name="wide_mix" type="color3" xpos="0" ypos="0">',
  '      <input name="fg" type="color3" value="1, 0, 0" />',
  '      <input name="bg" type="color3" value="0, 0, 1" />',
  '      <input name="mix" type="float" value="1.5" />',
  '    </mix>',
  '    <output name="out" type="color3" nodename="wide_mix" />',
  '  </nodegraph>',
  '</materialx>',
].join('\n');

const card = (page, id) => page.locator('.react-flow__node[data-id="' + id + '"]');
const rows = (page) => page.locator('#mtlx-graph-issues [data-issue-row]');

const openGraph = async (page, embedURL, doc = DOC, target = '', firstId = 'n:m1') => {
  await page.addInitScript((t) => {
    try {
      localStorage.setItem('mtlxGraphThumbnails', 'false');
      localStorage.setItem('mtlxGraphBottomTab', 'issues');
      localStorage.setItem('mtlxGraphCheckAgainst', t);
    } catch (e) { /* storage blocked */ }
  }, target);
  await page.goto(embedURL + '/index.html#!graph');
  await page.waitForSelector('.gtb-bar', { timeout: WAIT_TIMEOUT });
  await page.waitForFunction(() => typeof window.parseMtlxDocument === 'function', null, { timeout: WAIT_TIMEOUT });
  await page.evaluate((x) => {
    window.dispatchEvent(new CustomEvent('mtlx-load-document', { detail: { xml: x, name: 'diagnostics' } }));
  }, doc);
  await card(page, firstId).waitFor({ state: 'visible', timeout: WAIT_TIMEOUT });
};

test('cards show error and warning badges, notes never badge, the panel lists five rows', async ({ page, embedURL }) => {
  await openGraph(page, embedURL);
  await expect(card(page, 'n:m1').locator('[data-issue-badge="error"]')).toHaveCount(1, { timeout: WAIT_TIMEOUT });
  await expect(card(page, 'n:f1').locator('[data-issue-badge="error"]')).toHaveCount(1);
  await expect(card(page, 'n:img').locator('[data-issue-badge="warning"]')).toHaveCount(1);
  // The colour space note on the image card is list only: only the texture warning badges it.
  await expect(card(page, 'n:img').locator('[data-issue-badge]')).toHaveCount(1);
  await expect(page.locator('.react-flow__node[data-id="n:m1"] [data-issue="error"]')).toHaveCount(1);
  await expect(page.locator('#mtlx-graph-issues [data-issue-count="error"]')).toContainText('2');
  await expect(page.locator('#mtlx-graph-issues [data-issue-count="warning"]')).toContainText('1');
  await expect(page.locator('#mtlx-graph-issues [data-issue-count="note"]')).toContainText('2');
  await expect(rows(page)).toHaveCount(5);
  await expect(page.locator('#mtlx-graph-issues [data-issue-row="error"]')).toHaveCount(2);
  await expect(page.locator('#mtlx-graph-issues')).toContainText('Texture not found: missing_texture.png');
});

test('clicking a row selects and frames the node, including one inside a nodegraph', async ({ page, embedURL }) => {
  await openGraph(page, embedURL);
  await expect(rows(page)).toHaveCount(5, { timeout: WAIT_TIMEOUT });
  await rows(page).filter({ hasText: 'No node definition' }).first().click();
  await expect(card(page, 'n:f1')).toHaveClass(/selected/);
  // Selecting a card can start a preview that adds or drops a row: wait for the list to settle before the next click.
  await expect.poll(async () => { const a = await rows(page).count(); await page.waitForTimeout(400); return a === await rows(page).count(); }, { timeout: WAIT_TIMEOUT }).toBe(true);
  await rows(page).filter({ hasText: 'Mix weight' }).first().click();
  await expect(card(page, 'n:wide_mix')).toHaveClass(/selected/, { timeout: WAIT_TIMEOUT });
  // A note never puts a badge on its card.
  await expect(card(page, 'n:wide_mix').locator('[data-issue-badge]')).toHaveCount(0);
});

test('the Issues tab collapses and remembers it', async ({ page, embedURL }) => {
  await openGraph(page, embedURL);
  await expect(page.locator('#mtlx-graph-issues [data-issues-list]')).toBeVisible();
  await page.locator('#mtlx-graph-issues [data-issues-toggle]').click();
  await expect(page.locator('#mtlx-graph-issues [data-issues-list]')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('mtlxGraphBottomTab'))).toBe('');
});

test('a clean document keeps the version control and the Disclaimer tab, and the chevron reopens the last tab', async ({ page, embedURL }) => {
  await openGraph(page, embedURL, [
    '<?xml version="1.0"?>',
    '<materialx version="1.39">',
    '  <add name="a1" type="color3" xpos="0" ypos="0" />',
    '</materialx>',
  ].join('\n'), '', 'n:a1');
  const panel = page.locator('#mtlx-graph-issues');
  await expect(panel.locator('[data-issues-list]')).toContainText('No issues.', { timeout: WAIT_TIMEOUT });
  await expect(panel.locator('[data-issues-check]')).toBeVisible();
  await panel.locator('[data-bottom-tab="disclaimer"]').click();
  await expect(panel.locator('[data-bottom-disclaimer]')).toBeVisible();
  await expect(panel.locator('[data-issues-check]')).toBeVisible();
  await panel.locator('[data-bottom-chevron]').click();
  await expect(panel).toHaveAttribute('data-bottom-open', 'none');
  await panel.locator('[data-bottom-chevron]').click();
  await expect(panel.locator('[data-bottom-disclaimer]')).toBeVisible();
  // Flush with the canvas column, chevron inside the panel's own box.
  const box = await panel.boundingBox();
  const chev = await panel.locator('[data-bottom-chevron]').boundingBox();
  expect(chev.x + chev.width).toBeLessThanOrEqual(box.x + box.width);
  expect(chev.x).toBeGreaterThanOrEqual(box.x);
});

test('Must also work in 1.39.5 lists nodes that version does not have', async ({ page, embedURL, request }) => {
  const probe = await request.get(embedURL + '/js/materialx/1.39.5/JsMaterialXGenShader.js');
  test.skip(!probe.ok(), 'js/materialx/1.39.5/ is not served here');
  // mincomponent first shipped in MaterialX 1.39.6.
  await openGraph(page, embedURL, [
    '<?xml version="1.0"?>',
    '<materialx version="1.39">',
    '  <add name="a1" type="color3" xpos="0" ypos="0" />',
    '  <mincomponent name="mc" type="float" xpos="4" ypos="0">',
    '    <input name="in" type="color3" value="0.2, 0.4, 0.6" />',
    '  </mincomponent>',
    '</materialx>',
  ].join('\n'), '1.39.5', 'n:a1');
  await expect(rows(page).filter({ hasText: 'Not available in MaterialX 1.39.5: node mincomponent' })).toHaveCount(1, { timeout: WAIT_TIMEOUT });
  await expect(card(page, 'n:mc').locator('[data-issue-badge="warning"]')).toHaveCount(1);
  await expect(card(page, 'n:a1').locator('[data-issue-badge]')).toHaveCount(0);
});
