// tests/vscode/webview.spec.mjs: catches "Failed to load this view" (a
// file missing from the vsix, or blocked by CSP) via a whitelist server
// plus a substituted webview.html with a fake acquireVsCodeApi().

import { test as base, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startWhitelistServer, getPackagedFileSet } from './lib/server.mjs';
import { substitutePlaceholders, installFakeVsCodeApi } from './lib/harness.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const WEBVIEW_PATH = '/vscode_extension/media/webview.html';

const test = base.extend({
  vsixFiles: [async ({}, use) => {
    const files = getPackagedFileSet({ repoRoot: REPO_ROOT, spawnSyncFn: spawnSync });
    await use(files);
  }, { scope: 'worker' }],

  vscodeServer: [async ({ vsixFiles }, use) => {
    const { baseURL, close } = await startWhitelistServer({ root: REPO_ROOT, allowedFiles: vsixFiles });
    await use(baseURL);
    await close();
  }, { scope: 'worker' }],
});

// The OpenUSD runtime is fetch-only (npm run vendor), so a clone may lack it.
const HAS_USD_RUNTIME = fs.existsSync(path.join(REPO_ROOT, 'vendor', 'usd-webview-bindings', 'usdWebViewBindingsModule.wasm'));

// A unit cube bound to a UsdPreviewSurface material.
const CUBE_USDA = `#usda 1.0
(
    defaultPrim = "World"
    upAxis = "Y"
    metersPerUnit = 1
)
def Xform "World" {
    def Mesh "Cube" (
        prepend apiSchemas = ["MaterialBindingAPI"]
    ) {
        uniform token subdivisionScheme = "none"
        int[] faceVertexCounts = [4, 4, 4, 4, 4, 4]
        int[] faceVertexIndices = [0, 1, 3, 2, 4, 6, 7, 5, 0, 4, 5, 1, 2, 3, 7, 6, 0, 2, 6, 4, 1, 5, 7, 3]
        point3f[] points = [(-0.5, -0.5, -0.5), (0.5, -0.5, -0.5), (-0.5, 0.5, -0.5), (0.5, 0.5, -0.5), (-0.5, -0.5, 0.5), (0.5, -0.5, 0.5), (-0.5, 0.5, 0.5), (0.5, 0.5, 0.5)]
        rel material:binding = </World/Looks/Red>
    }
    def Scope "Looks" {
        def Material "Red" {
            token outputs:surface.connect = </World/Looks/Red/Preview.outputs:surface>
            def Shader "Preview" {
                uniform token info:id = "UsdPreviewSurface"
                color3f inputs:diffuseColor = (0.8, 0.1, 0.1)
                float inputs:roughness = 0.4
                token outputs:surface
            }
        }
    }
}
`;

const TEMPLATE = fs.readFileSync(path.join(REPO_ROOT, 'vscode_extension', 'media', 'webview.html'), 'utf8');

// Routes the webview.html request to a substituted copy, placeholders
// pinned to this harness server's own origin (a real webview uses a
// vscode-webview:// origin instead; only the same-origin relationship matters here).
async function routeWebview(page, baseURL, { initialHash, docsOnly, sceneOnly }) {
  const html = substitutePlaceholders(TEMPLATE, {
    cspSource: baseURL,
    baseUri: baseURL + '/',
    bootstrapUri: baseURL + '/vscode_extension/media/bootstrap.js',
    initialHash,
    docsOnly,
    sceneOnly,
    extensionVersion: 'test',
    vscodeVersion: 'test',
  });
  await page.route(baseURL + WEBVIEW_PATH + '**', (route) => {
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
  });
}

/** Boots the synthesized webview for one view and returns collected
 * diagnostics: console errors, page errors, and failed/missing (404)
 * requests for script/style/document resources. */
async function bootWebview(page, baseURL, { initialHash, docsOnly, sceneOnly, globalName }) {
  const consoleErrors = [];
  const pageErrors = [];
  const badResponses = [];
  const embedRequests = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.on('request', (req) => {
    if (/\/embed\//.test(req.url())) embedRequests.push(req.url());
  });
  page.on('requestfailed', (req) => {
    badResponses.push(`${req.url()} - ${req.failure()?.errorText || 'failed'}`);
  });
  page.on('response', (res) => {
    const url = res.url();
    if (res.status() === 404 && /\.(js|css|html|wasm|data)(\?|$)/.test(url)) {
      badResponses.push(`${url} - HTTP ${res.status()}`);
    }
  });

  await page.addInitScript(installFakeVsCodeApi);
  await routeWebview(page, baseURL, { initialHash, docsOnly, sceneOnly });
  await page.goto(baseURL + WEBVIEW_PATH);

  // Success: window[globalName] defined, the same condition
  // js/shell.jsx's loadViewDeps() itself requires before marking a view
  // "ready". Failure: ViewErrorBoundary's "Failed to load this view" text.
  const outcome = await Promise.race([
    page.waitForFunction((name) => !!window[name], globalName, { timeout: 45000 }).then(() => 'ready'),
    page.getByText('Failed to load this view', { exact: false }).waitFor({ timeout: 45000 }).then(() => 'error'),
  ]).catch(() => 'timeout');

  let errorText = null;
  if (outcome === 'error') {
    errorText = await page.getByText('Failed to load this view', { exact: false }).first().textContent();
  }

  return { outcome, errorText, consoleErrors, pageErrors, badResponses, embedRequests };
}

// A canvas as the page shows it: its centre pixel and mean colour. Never
// view.snapshot(): that draws a frame itself, so it hides a stopped render loop.
async function shownColours(page, canvas) {
  const png = await canvas.screenshot();
  return page.evaluate(async (b64) => {
    const img = new Image();
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = 'data:image/png;base64,' + b64; });
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const centre = g.getImageData(Math.floor(img.width / 2), Math.floor(img.height / 2), 1, 1).data;
    const all = g.getImageData(0, 0, img.width, img.height).data;
    const sum = [0, 0, 0];
    for (let i = 0; i < all.length; i += 4) { sum[0] += all[i]; sum[1] += all[i + 1]; sum[2] += all[i + 2]; }
    const n = all.length / 4;
    return { centre: [centre[0], centre[1], centre[2]], mean: sum.map((s) => s / n) };
  }, png.toString('base64'));
}

test.describe('VS Code webview simulation', () => {
  test('Graph Editor view boots without requesting embed/ (not packaged)', async ({ page, vscodeServer }) => {
    const result = await bootWebview(page, vscodeServer, {
      initialHash: '#!graph',
      docsOnly: false,
      globalName: 'NodeGraphApp',
    });
    expect(result.errorText, 'Graph Editor view failed to load').toBeNull();
    expect(result.outcome, `Graph Editor view never reached ready (console: ${result.consoleErrors.join(' | ')})`).toBe('ready');
    expect(result.badResponses, 'requests for a packaged file must not fail/404').toEqual([]);
    expect(result.embedRequests, 'the webview must skip embed/ (unshipped, unused there)').toEqual([]);
    const cspViolations = result.consoleErrors.filter((t) => /Content Security Policy/i.test(t));
    expect(cspViolations, 'CSP must not block anything the webview needs').toEqual([]);
    expect(result.pageErrors).toEqual([]);
  });

  // The worker runs from a blob: URL here, which cannot resolve MaterialX's relative paths.
  test('Graph Editor node thumbnails render in the webview worker', async ({ page, vscodeServer }) => {
    await page.addInitScript(() => { try { localStorage.setItem('mtlxGraphThumbnails', 'true'); } catch (e) { /* storage blocked */ } });
    const result = await bootWebview(page, vscodeServer, { initialHash: '#!graph', docsOnly: false, globalName: 'NodeGraphApp' });
    expect(result.outcome).toBe('ready');
    await page.waitForFunction(() => typeof window.parseMtlxDocument === 'function', null, { timeout: 45000 });
    const xml = '<?xml version="1.0"?><materialx version="1.39"><constant name="c1" type="color3"><input name="value" type="color3" value="1, 0, 0" /></constant></materialx>';
    await page.evaluate((x) => window.dispatchEvent(new CustomEvent('mtlx-load-document', { detail: { xml: x, name: 'thumbs' } })), xml);
    const thumb = page.locator('.react-flow__node[data-id="n:c1"] [data-mtlx-thumb]');
    await expect(thumb).toHaveAttribute('data-mtlx-thumb', 'ready', { timeout: 60000 });
  });

  test('Viewer view boots', async ({ page, vscodeServer }) => {
    const result = await bootWebview(page, vscodeServer, {
      initialHash: '#!viewer',
      docsOnly: false,
      globalName: 'MaterialViewerApp',
    });
    expect(result.errorText).toBeNull();
    expect(result.outcome, `Viewer view never reached ready (console: ${result.consoleErrors.join(' | ')})`).toBe('ready');
    expect(result.badResponses).toEqual([]);
    const cspViolations = result.consoleErrors.filter((t) => /Content Security Policy/i.test(t));
    expect(cspViolations).toEqual([]);
    expect(result.pageErrors).toEqual([]);
  });

  test('Viewer canvas fills its pane at several pane sizes', async ({ page, vscodeServer }) => {
    await page.setViewportSize({ width: 776, height: 700 });
    await bootWebview(page, vscodeServer, { initialHash: '#!viewer', docsOnly: false, globalName: 'MaterialViewerApp' });
    await page.waitForSelector('canvas', { timeout: 30000 });
    for (const [w, h] of [[776, 700], [541, 776], [388, 500], [1082, 719]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(1500);
      await expect.poll(() => page.evaluate(() => {
        const c = document.querySelector('canvas');
        const b = c.getBoundingClientRect();
        const p = c.parentElement.getBoundingClientRect();
        return b.width === p.width && b.height === p.height && p.height > 0.5 * window.innerHeight ? 'fill' : JSON.stringify({ b: [b.width, b.height], p: [p.width, p.height] });
      })).toBe('fill');
    }
  });

  // An external .mtlx edit re-sends the document (editorProvider.js live
  // reload): the Viewer re-renders in place instead of resetting the scene.
  test('Viewer keeps camera, environment, backdrop and material across a live reload', async ({ page, vscodeServer }) => {
    await bootWebview(page, vscodeServer, { initialHash: '#!viewer', docsOnly: false, globalName: 'MaterialViewerApp' });
    const doc = (g) => `<?xml version="1.0"?><materialx version="1.39">
<standard_surface name="sA" type="surfaceshader"><input name="base_color" type="color3" value="0.8, 0.2, 0.2" /></standard_surface>
<surfacematerial name="mA" type="material"><input name="surfaceshader" type="surfaceshader" nodename="sA" /></surfacematerial>
<standard_surface name="sB" type="surfaceshader"><input name="base_color" type="color3" value="0.2, ${g}, 0.2" /></standard_surface>
<surfacematerial name="mB" type="material"><input name="surfaceshader" type="surfaceshader" nodename="sB" /></surfacematerial>
</materialx>`;
    const send = (xml) => page.evaluate((x) => window.postMessage({ type: 'mtlx-open', mode: 'both', name: 'reload', xml: x, filesB64: {}, fileUrls: {} }, '*'), xml);
    // Green channel of the live material's base_color: only mB varies it.
    const green = () => page.evaluate(() => {
      const u = window.__mtlxViewerHandle && window.__mtlxViewerHandle.uniforms;
      return u && u.base_color ? Math.round(u.base_color.value.y * 100) / 100 : null;
    });
    const handleSwaps = () => page.evaluate(() => window.__mtlxViewerHandle !== window.__mtlxBefore);
    const markHandle = () => page.evaluate(() => { window.__mtlxBefore = window.__mtlxViewerHandle; });

    await send(doc(0.8));
    await page.waitForFunction(() => !!window.__mtlxViewerHandle, null, { timeout: 60000 });
    // The default room scene ignores the backdrop, so move to a sphere first.
    await markHandle();
    await page.evaluate(() => window.setGlobalGeom('sphere'));
    await expect.poll(handleSwaps, { timeout: 60000 }).toBe(true);
    await page.getByText('mA', { exact: true }).first().click();
    await page.locator('[role="option"]').filter({ hasText: 'mB' }).first().click();
    await expect.poll(green, { timeout: 60000 }).toBe(0.8);

    await page.getByTestId('hud-env-pill').click();
    const pop = page.getByTestId('hud-env-popover');
    const rotation = pop.locator('input[inputmode="decimal"]').first();
    await rotation.fill('90');
    await rotation.press('Enter');
    await pop.getByText('Studio', { exact: true }).click();
    await page.locator('[role="option"]').filter({ hasText: /^None$/ }).first().click();
    await page.getByTestId('hud-env-pill').click();
    const pose = { position: [3, 1, 2], target: [0, 0.2, 0] };
    await page.evaluate((p) => window.__mtlxViewerHandle.setCamera(p), pose);
    await markHandle();
    // What the page shows, not just the uniforms: an in-place reload must
    // also keep the view drawing.
    await page.waitForTimeout(1000);
    const shownGreen = async () => (await shownColours(page, page.locator('canvas').first())).centre[1];
    const shown08 = await shownGreen();

    await send(doc(0.5));
    await expect.poll(green, { timeout: 60000 }).toBe(0.5);
    await expect.poll(shownGreen, { timeout: 15000, message: 'the reloaded material is drawn' }).toBeLessThan(shown08 - 20);
    const shown05 = await shownGreen();
    expect(await handleSwaps(), 'the view is reused, not rebuilt').toBe(false);
    expect(await page.evaluate(() => window.__mtlxViewerHandle.getCamera())).toEqual(pose);
    expect(await page.evaluate(() => window.__mtlxViewerHandle.getBackdrop())).toBe('none');
    await expect(page.getByText('mB', { exact: true }).first()).toBeVisible();
    await page.getByTestId('hud-env-pill').click();
    await expect(pop).toContainText('90°');
    await expect(pop).toContainText('None');
    await page.getByTestId('hud-env-pill').click();

    // A mid-edit broken file keeps the current material up behind an error banner.
    await send('<materialx version="1.39"><standard_surface name="sB"');
    await expect(page.getByText(/could not parse/i)).toBeVisible({ timeout: 60000 });
    expect(await green()).toBe(0.5);
    await send(doc(0.3));
    await expect.poll(green, { timeout: 60000 }).toBe(0.3);
    await expect.poll(shownGreen, { timeout: 15000, message: 'the second reload is drawn too' }).toBeLessThan(shown05 - 15);
    await expect(page.getByText(/could not parse/i)).toHaveCount(0);
    expect(await handleSwaps()).toBe(false);
  });

  // A live reload is decided in place before ingest's awaits: if another
  // document loads meanwhile, the reload must load fresh, not swap onto that
  // document's view or inherit its material pick.
  test('Viewer live reload parked behind another document loads fresh', async ({ page, vscodeServer }) => {
    await bootWebview(page, vscodeServer, { initialHash: '#!viewer', docsOnly: false, globalName: 'MaterialViewerApp' });
    const mat = (m, c) => `<standard_surface name="s_${m}" type="surfaceshader"><input name="base_color" type="color3" value="${c}" /></standard_surface>
<surfacematerial name="${m}" type="material"><input name="surfaceshader" type="surfaceshader" nodename="s_${m}" /></surfacematerial>`;
    const mtlx = (...mats) => `<?xml version="1.0"?><materialx version="1.39">\n${mats.join('\n')}\n</materialx>`;
    const docA = (g) => mtlx(mat('mA1', '0.8, 0.2, 0.2'), mat('mA2', `0.2, ${g}, 0.2`));
    const docB = mtlx(mat('mB1', '0.2, 0.2, 0.8'), mat('mB2', '0.6, 0.6, 0.1'));
    const send = (name, xml) => page.evaluate(([n, x]) => window.postMessage({ type: 'mtlx-open', mode: 'both', name: n, xml: x, filesB64: {}, fileUrls: {} }, '*'), [name, xml]);
    const baseColor = () => page.evaluate(() => {
      const u = window.__mtlxViewerHandle && window.__mtlxViewerHandle.uniforms;
      if (!u || !u.base_color) return null;
      const v = u.base_color.value;
      return [v.x, v.y, v.z].map((n) => Math.round(n * 100) / 100).join(',');
    });

    await send('docA', docA(0.8));
    await page.waitForFunction(() => !!window.__mtlxViewerHandle, null, { timeout: 60000 });
    await expect.poll(baseColor, { timeout: 60000 }).toBe('0.8,0.2,0.2');

    // Park the next ingest at its expandMxsl await: a docA reload, decided in place.
    await page.evaluate(() => {
      const orig = window.expandMxsl;
      let hold = true;
      window.expandMxsl = async function (...args) {
        if (hold) { hold = false; await new Promise((resolve) => { window.__releaseIngest = resolve; }); }
        return orig ? orig.apply(this, args) : undefined;
      };
    });
    await send('docA', docA(0.5));
    await page.waitForFunction(() => typeof window.__releaseIngest === 'function', null, { timeout: 10000 });

    // Meanwhile docB loads and its second material is picked.
    await send('docB', docB);
    await expect.poll(baseColor, { timeout: 60000 }).toBe('0.2,0.2,0.8');
    await page.getByText('mB1', { exact: true }).first().click();
    await page.locator('[role="option"]').filter({ hasText: 'mB2' }).first().click();
    await expect.poll(baseColor, { timeout: 60000 }).toBe('0.6,0.6,0.1');

    await page.evaluate(() => { window.__mtlxBefore = window.__mtlxViewerHandle; });
    await page.evaluate(() => window.__releaseIngest());
    await expect.poll(baseColor, { timeout: 60000, message: 'docA opens on its first material, not mB2\'s slot' }).toBe('0.8,0.2,0.2');
    expect(await page.evaluate(() => window.__mtlxViewerHandle !== window.__mtlxBefore), 'docA gets its own view').toBe(true);
  });

  // sceneProvider.js opens a .usda as '#!scene' (sceneOnly) and, on 'ready',
  // posts 'mtlx-open-scene' with webview URLs; the webview's OpenUSD worker is
  // blob-linked from every import it reaches, so an unshipped one 404s here.
  test('Scene Viewer opens a .usda sent the way the extension sends it', async ({ page, vscodeServer }) => {
    test.skip(!HAS_USD_RUNTIME, 'vendor/usd-webview-bindings is fetch-only and absent (run npm run vendor)');
    test.setTimeout(300000);
    // Stands in for webview.asWebviewUri(): same origin as the packaged files, outside the whitelist.
    const sceneUrl = vscodeServer + '/__scene/cube.usda?v=1-' + CUBE_USDA.length;
    await page.route(vscodeServer + '/__scene/**', (route) => route.fulfill({ status: 200, contentType: 'text/plain; charset=utf-8', body: CUBE_USDA }));
    const result = await bootWebview(page, vscodeServer, { initialHash: '#!scene', docsOnly: false, sceneOnly: true, globalName: 'SceneViewerApp' });
    expect(result.errorText).toBeNull();
    expect(result.outcome, `Scene Viewer never reached ready (console: ${result.consoleErrors.join(' | ')})`).toBe('ready');

    const size = Buffer.byteLength(CUBE_USDA);
    await page.evaluate((msg) => window.postMessage(msg, '*'), {
      type: 'mtlx-open-scene', seq: 1, round: 0, name: 'cube.usda', root: 'cube.usda',
      fileUrls: { 'cube.usda': sceneUrl }, mtimes: { 'cube.usda': 1 }, sizes: { 'cube.usda': size }, totalBytes: size, throttleMs: 0,
    });

    const status = page.getByTestId('usd-scene-status');
    await expect(status).toHaveText(/^(rendered|error)$/, { timeout: 240000 });
    const sceneError = page.getByTestId('usd-scene-error');
    const shownError = (await sceneError.count()) ? await sceneError.first().textContent() : '';
    const hostErrors = await page.evaluate(() => window.__mtlxHarness.errors.slice());
    expect(shownError, 'the scene must load without an error banner').toBe('');
    await expect(page.getByText('OpenUSD worker could not be prepared', { exact: false })).toHaveCount(0);
    expect(result.badResponses, 'every .js/.wasm the worker linker fetches must be packaged').toEqual([]);
    expect(hostErrors, 'no errors forwarded to the host').toEqual([]);
    await expect(status).toHaveText('rendered');
    const cubeRow = page.locator('[data-testid="usd-scene-tree-row"][data-path="/World/Cube"]');
    await expect(cubeRow, 'the hierarchy lists the stage prim').toBeVisible({ timeout: 30000 });
    await expect(cubeRow).toContainText('Cube');
  });

  test('Docs (standalone node-documentation) panel boots', async ({ page, vscodeServer }) => {
    const result = await bootWebview(page, vscodeServer, {
      initialHash: '#!docs',
      docsOnly: true,
      globalName: 'App',
    });
    expect(result.errorText).toBeNull();
    expect(result.outcome, `Docs view never reached ready (console: ${result.consoleErrors.join(' | ')})`).toBe('ready');
    expect(result.badResponses).toEqual([]);
    const cspViolations = result.consoleErrors.filter((t) => /Content Security Policy/i.test(t));
    expect(cspViolations).toEqual([]);
    expect(result.pageErrors).toEqual([]);
  });
});
