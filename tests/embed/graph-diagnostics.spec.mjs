import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';

// Graph Editor diagnostics (js/graph/diagnostics.js, GraphBottomPanel in graph-app.jsx): card badges and borders for
// errors and warnings, the Issues panel with one row per issue (notes list only), row click frames the node,
// the bottom bar tabs (Issues, Version compatibility, Disclaimer) and the compatibility check against another version.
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

const openGraph = async (page, embedURL, doc = DOC, target = '', firstId = 'n:m1', tab = 'issues') => {
  await page.addInitScript(([t, b]) => {
    try {
      localStorage.setItem('mtlxGraphThumbnails', 'false');
      localStorage.setItem('mtlxGraphBottomTab', b);
      localStorage.setItem('mtlxGraphCheckAgainst', t);
    } catch (e) { /* storage blocked */ }
  }, [target, tab]);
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

const CLEAN = [
  '<?xml version="1.0"?>',
  '<materialx version="1.39">',
  '  <add name="a1" type="color3" xpos="0" ypos="0" />',
  '</materialx>',
].join('\n');
// mincomponent first shipped in MaterialX 1.39.6.
const NEW_NODE = [
  '<?xml version="1.0"?>',
  '<materialx version="1.39">',
  '  <add name="a1" type="color3" xpos="0" ypos="0" />',
  '  <mincomponent name="mc" type="float" xpos="4" ypos="0">',
  '    <input name="in" type="color3" value="0.2, 0.4, 0.6" />',
  '  </mincomponent>',
  '</materialx>',
].join('\n');
const skipWithout1395 = async (request, embedURL) => {
  const probe = await request.get(embedURL + '/js/materialx/1.39.5/JsMaterialXGenShader.js');
  test.skip(!probe.ok(), 'js/materialx/1.39.5/ is not served here');
};

test('the tab row is Issues, Version compatibility, then Disclaimer at the far end, and the chevron reopens the last tab', async ({ page, embedURL }) => {
  await openGraph(page, embedURL, CLEAN, '', 'n:a1');
  const panel = page.locator('#mtlx-graph-issues');
  await expect(panel.locator('[data-issues-list]')).toContainText('No issues.', { timeout: WAIT_TIMEOUT });
  await expect(panel.locator('[data-issues-check]')).toHaveCount(0);
  const ids = await panel.locator('[data-bottom-tab]').evaluateAll((els) => els.map((e) => e.dataset.bottomTab));
  expect(ids).toEqual(['issues', 'compat', 'disclaimer']);
  // Disclaimer sits at the far end, next to the chevron, well apart from the other two.
  const compatBox = await panel.locator('[data-bottom-tab="compat"]').boundingBox();
  const discBox = await panel.locator('[data-bottom-tab="disclaimer"]').boundingBox();
  const chev = await panel.locator('[data-bottom-chevron]').boundingBox();
  expect(discBox.x - (compatBox.x + compatBox.width)).toBeGreaterThan(40);
  expect(chev.x - (discBox.x + discBox.width)).toBeLessThan(16);
  await panel.locator('[data-bottom-tab="compat"]').click();
  await expect(panel.locator('[data-compat-panel]')).toBeVisible();
  await panel.locator('[data-bottom-chevron]').click();
  await expect(panel).toHaveAttribute('data-bottom-open', 'none');
  await panel.locator('[data-bottom-chevron]').click();
  await expect(panel).toHaveAttribute('data-bottom-open', 'compat');
  await panel.locator('[data-bottom-tab="disclaimer"]').click();
  await expect(panel.locator('[data-bottom-disclaimer]')).toBeVisible();
  await panel.locator('[data-bottom-chevron]').click();
  await expect(panel).toHaveAttribute('data-bottom-open', 'none');
  await panel.locator('[data-bottom-chevron]').click();
  await expect(panel.locator('[data-bottom-disclaimer]')).toBeVisible();
  // Flush with the canvas column, chevron inside the panel's own box.
  const box = await panel.boundingBox();
  expect(chev.x + chev.width).toBeLessThanOrEqual(box.x + box.width);
  expect(chev.x).toBeGreaterThanOrEqual(box.x);
});

test('Version compatibility asks for a version, then reports a compatible document', async ({ page, embedURL, request }) => {
  await skipWithout1395(request, embedURL);
  await openGraph(page, embedURL, CLEAN, '', 'n:a1', 'compat');
  const panel = page.locator('#mtlx-graph-issues');
  await expect(panel.locator('[data-compat-state="none"]')).toContainText('Pick a MaterialX version to check this document against', { timeout: WAIT_TIMEOUT });
  await panel.locator('[data-issues-check] button').first().click();
  await page.getByRole('option', { name: 'MaterialX 1.39.5' }).click();
  await expect(panel.locator('[data-compat-state="compatible"]')).toContainText('Compatible: no issues in MaterialX 1.39.5', { timeout: WAIT_TIMEOUT });
  expect(await page.evaluate(() => localStorage.getItem('mtlxGraphCheckAgainst'))).toBe('1.39.5');
});

test('checking against 1.39.5 lists the nodes it lacks in Version compatibility, not in Issues', async ({ page, embedURL, request }) => {
  await skipWithout1395(request, embedURL);
  await openGraph(page, embedURL, NEW_NODE, '1.39.5', 'n:a1', 'compat');
  const panel = page.locator('#mtlx-graph-issues');
  const compatRows = panel.locator('[data-compat-list] [data-issue-row]');
  await expect(compatRows.filter({ hasText: 'Not available in MaterialX 1.39.5: node mincomponent' })).toHaveCount(1, { timeout: WAIT_TIMEOUT });
  await expect(panel.locator('[data-bottom-tab="compat"] [data-issue-count="warning"]')).toContainText('1');
  await expect(card(page, 'n:mc').locator('[data-issue-badge="warning"]')).toHaveCount(1);
  await expect(card(page, 'n:a1').locator('[data-issue-badge]')).toHaveCount(0);
  await compatRows.first().click();
  await expect(card(page, 'n:mc')).toHaveClass(/selected/, { timeout: WAIT_TIMEOUT });
  await panel.locator('[data-bottom-tab="issues"]').click();
  await expect(panel.locator('[data-issues-list]')).toBeVisible();
  await expect(rows(page).filter({ hasText: 'Not available in MaterialX' })).toHaveCount(0);
  await expect(panel.locator('[data-bottom-tab="issues"] [data-issue-count]')).toHaveCount(0);
});

test('a narrow tab row shortens Version compatibility, then shows only its badge, keeping Disclaimer and the chevron', async ({ page, embedURL }) => {
  await openGraph(page, embedURL, CLEAN, '', 'n:a1');
  const panel = page.locator('#mtlx-graph-issues');
  const compat = panel.locator('[data-bottom-tab="compat"]');
  const state = () => panel.evaluate((p) => {
    const r = (el) => el.getBoundingClientRect();
    const list = r(p.querySelector('[role="tablist"]'));
    const c = p.querySelector('[data-bottom-tab="compat"]');
    const d = r(p.querySelector('[data-bottom-tab="disclaimer"]'));
    const chev = r(p.querySelector('[data-bottom-chevron]'));
    return { row: list.width, fit: c.dataset.tabFit, text: c.textContent, aria: c.getAttribute('aria-label'), title: c.title,
      discInside: d.right <= list.right + 0.5, chevInside: chev.left >= r(p).left && chev.right <= r(p).right + 0.5 };
  });
  const seen = [];
  for (const w of [1600, 1280, 1100, 1000, 960, 920, 880]) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.waitForTimeout(150);
    seen.push(await state());
  }
  // The label steps down in order as the row narrows, and each step comes up.
  const order = ['full', 'short', 'badge'];
  const fits = seen.map((s) => order.indexOf(s.fit));
  expect(fits).toEqual([...fits].sort((x, y) => x - y));
  expect(new Set(seen.map((s) => s.fit))).toEqual(new Set(order));
  for (const s of seen) {
    expect(s.chevInside).toBe(true);
    expect(s.title).toBe('Show Version compatibility');
    if (s.fit === 'full') expect(s.text).toBe('Version compatibility');
    if (s.fit === 'short') { expect(s.text).toBe('Compatibility'); expect(s.aria).toBe('Version compatibility'); }
    if (s.fit === 'badge') { expect(s.text).toBe(''); expect(s.aria).toBe('Version compatibility'); }
    if (s.fit !== 'badge') expect(s.discInside).toBe(true);
  }
  // Without a count to show, the badge-only tab keeps an icon, still clickable.
  await page.setViewportSize({ width: 920, height: 800 });
  await expect(compat).toHaveAttribute('data-tab-fit', 'badge');
  await expect(compat.locator('svg')).toHaveCount(1);
  await compat.click();
  await expect(panel).toHaveAttribute('data-bottom-open', 'compat');
  await page.setViewportSize({ width: 1600, height: 800 });
  await expect(compat).toHaveAttribute('data-tab-fit', 'full');
});

const LONG = NEW_NODE.replace('</materialx>', [
  '  <image name="img" type="color3" xpos="0" ypos="4">',
  '    <input name="file" type="filename" value="textures/a_rather_long_folder_name/missing_texture_basecolor.png" />',
  '  </image>',
  '</materialx>',
].join('\n'));
// Every element passed is fully shown: nothing clipped sideways, nothing ellipsized.
const unclipped = (loc) => loc.evaluateAll((els) => els.map((e) => ({ text: e.textContent, ok: e.scrollWidth <= e.clientWidth && getComputedStyle(e).textOverflow !== 'ellipsis', lines: Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)) })));

test('a narrow panel wraps issue messages and the Check against row instead of truncating them', async ({ page, embedURL, request }) => {
  await skipWithout1395(request, embedURL);
  await page.setViewportSize({ width: 920, height: 800 });
  await openGraph(page, embedURL, LONG, '1.39.5', 'n:a1', 'issues');
  const panel = page.locator('#mtlx-graph-issues');
  const issueMsg = panel.locator('[data-issues-list] [data-issue-message]').filter({ hasText: 'missing_texture_basecolor.png' });
  await expect(issueMsg).toHaveCount(1, { timeout: WAIT_TIMEOUT });
  const [im] = await unclipped(issueMsg);
  expect(im.ok).toBe(true);
  expect(im.lines).toBeGreaterThan(1);
  await panel.locator('[data-bottom-tab="compat"]').click();
  const compatMsg = panel.locator('[data-compat-list] [data-issue-message]');
  await expect(compatMsg).toContainText('Not available in MaterialX 1.39.5: node mincomponent', { timeout: WAIT_TIMEOUT });
  const [cm] = await unclipped(compatMsg);
  expect(cm.ok).toBe(true);
  expect(cm.lines).toBeGreaterThan(1);
  const [label] = await unclipped(panel.locator('[data-check-label]'));
  expect(label).toMatchObject({ text: 'Check against:', ok: true, lines: 1 });
  // The dropdown drops under the label rather than squeezing it, and shows its whole value.
  const trigger = panel.locator('[data-issues-check] button').first();
  await expect(trigger).toContainText('MaterialX 1.39.5');
  // MtlxSelect keeps a truncate class on its label as a guard; only an actual overflow would clip it.
  const clipped = await trigger.locator('span').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent));
  expect(clipped).toEqual([]);
  const lb = await panel.locator('[data-check-label]').boundingBox();
  const tb = await trigger.boundingBox();
  const pb = await panel.boundingBox();
  expect(tb.y).toBeGreaterThanOrEqual(lb.y + lb.height - 0.5);
  expect(tb.x + tb.width).toBeLessThanOrEqual(pb.x + pb.width + 0.5);
});
