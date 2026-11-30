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
    const rotation = pop.locator('input[type="number"]').first();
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

  // A watched .mtlx under an open scene changes (sceneProvider.js resends the
  // same files with `changed`): the Scene Viewer recompiles that material on
  // the live scene, and only a material rename falls back to a full reload.
  test('Scene Viewer applies a referenced .mtlx edit in place', async ({ page, vscodeServer }) => {
    test.setTimeout(300000);
    const mtlx = (name, rgb, material = name + '_material') => `<?xml version="1.0"?>
<materialx version="1.39" colorspace="lin_rec709">
  <standard_surface name="${name}_surface" type="surfaceshader"><input name="base_color" type="color3" value="${rgb}" /></standard_surface>
  <surfacematerial name="${material}" type="material"><input name="surfaceshader" type="surfaceshader" nodename="${name}_surface" /></surfacematerial>
</materialx>`;
    const quad = (name, x, material) => [
      '    def Mesh "' + name + '" (',
      '        prepend apiSchemas = ["MaterialBindingAPI"]',
      '    ) {',
      '        uniform token subdivisionScheme = "none"',
      '        int[] faceVertexCounts = [4]',
      '        int[] faceVertexIndices = [0, 1, 2, 3]',
      '        point3f[] points = [(' + (x - 0.4) + ', -0.4, 0), (' + (x + 0.4) + ', -0.4, 0), (' + (x + 0.4) + ', 0.4, 0), (' + (x - 0.4) + ', 0.4, 0)]',
      '        normal3f[] normals = [(0, 0, 1)] ( interpolation = "constant" )',
      '        rel material:binding = <' + material + '>',
      '    }',
    ];
    const usda = [
      '#usda 1.0', '(', '    defaultPrim = "World"', '    upAxis = "Y"', '    metersPerUnit = 1', ')',
      'def Xform "World" {',
      '    def Scope "Looks" {',
      ...['m0', 'm1'].flatMap((n) => [
        '        def Material "' + n + '" (',
        '            references = @' + n + '.mtlx@</MaterialX/Materials/' + n + '_material>',
        '        ) {',
        '        }',
      ]),
      '    }',
      ...quad('Mesh0', -0.5, '/World/Looks/m0'),
      ...quad('Mesh1', 0.5, '/World/Looks/m1'),
      '}', '',
    ].join('\n');
    const served = { 'root.usda': usda, 'm0.mtlx': mtlx('m0', '0.8, 0.1, 0.1'), 'm1.mtlx': mtlx('m1', '0.1, 0.1, 0.8') };
    const stamps = { 'root.usda': 1, 'm0.mtlx': 1, 'm1.mtlx': 1 };
    await page.route(vscodeServer + '/scene-fixture/**', (route) => {
      const rel = new URL(route.request().url()).pathname.replace('/scene-fixture/', '');
      route.fulfill({ status: 200, contentType: 'application/octet-stream', body: served[rel] });
    });
    // What sceneProvider.js posts: versioned URLs, mtimes, and on a watch resend `changed`.
    const post = (seq, changed) => page.evaluate((msg) => window.postMessage(msg, '*'), {
      type: 'mtlx-open-scene', seq, round: 0, name: 'root.usda', root: 'root.usda',
      fileUrls: Object.fromEntries(Object.keys(served).map((rel) => [rel, vscodeServer + '/scene-fixture/' + rel + '?v=' + stamps[rel]])),
      mtimes: Object.fromEntries(Object.keys(served).map((rel) => [rel, 1700000000000 + stamps[rel]])),
      sizes: Object.fromEntries(Object.keys(served).map((rel) => [rel, served[rel].length])),
      totalBytes: Object.values(served).reduce((sum, text) => sum + text.length, 0),
      changed,
    });
    const edit = (rel, text) => { served[rel] = text; stamps[rel] += 1; };
    const colors = () => page.evaluate(() => {
      const out = {};
      const handle = window.__mtlxUsdSceneHandle;
      if (handle) handle.scene.traverse((o) => {
        const u = o.isMesh && o.material && o.material.uniforms;
        const key = u && Object.keys(u).find((n) => /base_color/.test(n));
        if (key) out[o.name] = ['x', 'y', 'z'].map((c) => Math.round(u[key].value[c] * 100) / 100).join(',');
      });
      return out;
    });
    const status = page.getByTestId('usd-scene-status');

    await bootWebview(page, vscodeServer, { initialHash: '#!scene', docsOnly: false, sceneOnly: true, globalName: 'SceneViewerApp' });
    await post(1);
    await expect(status).toHaveText('rendered', { timeout: 150000 });
    expect(await colors()).toEqual({ Mesh0: '0.8,0.1,0.1', Mesh1: '0.1,0.1,0.8' });
    const pose = [2, 1, 3];
    await page.evaluate((p) => {
      window.__mtlxBefore = window.__mtlxUsdSceneHandle;
      window.__mtlxUsdSceneHandle.camera.position.set(p[0], p[1], p[2]);
      // Every status the view passes through from here on.
      window.__mtlxStatuses = [];
      const el = document.querySelector('[data-testid="usd-scene-status"]');
      new MutationObserver(() => window.__mtlxStatuses.push(el.textContent)).observe(el, { childList: true, characterData: true, subtree: true });
    }, pose);
    // On screen too: the red quad turning green must raise the frame's mean green.
    await page.waitForTimeout(1000);
    const shownGreen = async () => (await shownColours(page, page.getByTestId('usd-scene-canvas').locator('canvas').first())).mean[1];
    const greenBefore = await shownGreen();

    edit('m0.mtlx', mtlx('m0', '0.2, 0.9, 0.2'));
    await post(2, ['m0.mtlx']);
    await expect.poll(colors, { timeout: 120000 }).toEqual({ Mesh0: '0.2,0.9,0.2', Mesh1: '0.1,0.1,0.8' });
    await expect.poll(shownGreen, { timeout: 15000, message: 'the updated material is drawn' }).toBeGreaterThan(greenBefore + 3);
    expect(await page.evaluate(() => window.__mtlxUsdSceneHandle === window.__mtlxBefore), 'the scene is not reloaded').toBe(true);
    expect(await page.evaluate(() => window.__mtlxUsdSceneHandle.camera.position.toArray().map((v) => Math.round(v * 1000) / 1000))).toEqual(pose);
    expect(await page.evaluate(() => window.__mtlxStatuses)).toEqual([]);

    // Renaming the material changes what the stage composes: a full reload.
    edit('m0.mtlx', mtlx('m0', '0.5, 0.5, 0.5', 'm0_renamed'));
    await post(3, ['m0.mtlx']);
    await expect.poll(() => page.evaluate(() => !!window.__mtlxUsdSceneHandle && window.__mtlxUsdSceneHandle !== window.__mtlxBefore), { timeout: 150000 }).toBe(true);
    await expect(status).toHaveText('rendered', { timeout: 150000 });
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
