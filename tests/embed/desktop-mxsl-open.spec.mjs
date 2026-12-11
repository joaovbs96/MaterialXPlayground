// tests/embed/desktop-mxsl-open.spec.mjs: the desktop app's .mxsl documents,
// page side. main (electron/main/main.js's openMxslFromDisk) sends the
// uncompiled sources; electron/preload/glue.js compiles them with the page's
// own compiler and hands the graph an ordinary document. Runs the real
// glue.js over a stand-in for the preload's mtlxDesktop bridge.
// vendor/mxslc/ is gitignored (fetched by `npm run vendor`), so the compile
// cases skip cleanly when it isn't on disk.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GLUE = fs.readFileSync(path.join(REPO_ROOT, 'electron', 'preload', 'glue.js'), 'utf8');
const HAS_MXSLC = fs.existsSync(path.join(REPO_ROOT, 'vendor', 'mxslc', 'JsMxslc.wasm'));

const slx = (g) => `surfaceshader surf = standard_surface();\nsurf.base_color = color3{0.2, ${g}, 0.2};\nmaterial mat = surfacematerial(surf);\n`;

// The bridge: records opens, keeps the callbacks glue registers so the test
// can play main's side; everything else is a no-op.
const installDesktop = async (page) => {
  await page.addInitScript(() => {
    window.__openPathCalls = [];
    window.__scanCalls = [];
    // What glue reports to js/shell.jsx's DesktopNoticeBar (which only mounts in the real app).
    window.__notices = [];
    window.addEventListener('mtlx-desktop-notice', (e) => window.__notices.push(e.detail));
    const bridge = {
      getPathForFile: (f) => '/disk/' + f.name,
      openPath: (p, route) => { window.__openPathCalls.push([p, route]); return Promise.resolve({ ok: true }); },
      onOpenFile: (cb) => { window.__mainOpenFile = cb; },
      // main's mtlx-scan-document: the compiled XML in, its textures out.
      scanDocument: (xml) => { window.__scanCalls.push(xml); return Promise.resolve({ files: {} }); },
    };
    window.mtlxDesktop = new Proxy(bridge, { get: (t, k) => (k in t ? t[k] : () => undefined) });
  });
  await page.addInitScript({ content: GLUE });
};
const openGraph = async (page, embedURL) => {
  await page.goto(embedURL + '/index.html#!graph');
  await page.waitForSelector('.gtb-bar', { timeout: WAIT_TIMEOUT });
  await page.waitForFunction(() => typeof window.parseMtlxDocument === 'function', null, { timeout: WAIT_TIMEOUT });
};
// What main's openMxslFromDisk sends for hot.mxsl.
const sendMxsl = (page, source, reload) => page.evaluate(([s, r]) => {
  window.__mainOpenFile({ name: 'hot', xml: null, mxslRoot: 'hot.mxsl', files: { 'hot.mxsl': new TextEncoder().encode(s) }, reload: r });
}, [source, reload]);
const green = (page) => page.evaluate(async () => {
  try {
    const m = /base_color" type="color3" value="0\.2, ([0-9.]+), 0\.2"/.exec(await window.__mtlxGetGraphXml());
    return m ? m[1] : null;
  } catch (e) { return null; }
});
// The compile notice as the bar would show it now: its text, or null once retracted.
const notice = (page) => page.evaluate(() => {
  let text = null;
  for (const n of window.__notices) if (n.kind === 'mxsl-compile') text = n.clear ? null : n.text;
  return text;
});

test('a picked .mxsl opens through main, like a .mtlx', async ({ page, embedURL }) => {
  await installDesktop(page);
  await openGraph(page, embedURL);
  await page.locator('input[type="file"][accept=".mtlx,.mxsl,.zip"]').first()
    .setInputFiles({ name: 'hot.mxsl', mimeType: 'text/plain', buffer: Buffer.from(slx('0.4')) });
  await expect.poll(() => page.evaluate(() => window.__openPathCalls)).toEqual([['/disk/hot.mxsl', 'graph']]);
});

test('main\'s .mxsl sources compile into the graph, and a broken reload keeps the last good one', async ({ page, embedURL }) => {
  test.skip(!HAS_MXSLC, 'vendor/mxslc not on disk (gitignored, run npm run vendor first)');
  await installDesktop(page);
  await openGraph(page, embedURL);

  await sendMxsl(page, slx('0.4'), false);
  await expect.poll(() => green(page), { timeout: WAIT_TIMEOUT }).toBe('0.4');
  // Main scans the compiled document (not the SLX) for its textures.
  expect(await page.evaluate(() => window.__scanCalls.length)).toBe(1);
  expect(await page.evaluate(() => window.__scanCalls[0])).toMatch(/<materialx[\s\S]*value="0\.2, 0\.4, 0\.2"/);

  await sendMxsl(page, slx('0.6'), true);
  await expect.poll(() => green(page), { timeout: WAIT_TIMEOUT }).toBe('0.6');

  // Mid-edit: the source doesn't compile. The graph keeps 0.6 and says why.
  await sendMxsl(page, 'surfaceshader surf = standard_surface(;\n', true);
  await expect.poll(() => notice(page), { timeout: WAIT_TIMEOUT }).toMatch(/^Could not compile hot\.mxsl after its latest change/);
  expect(await green(page)).toBe('0.6');

  // Fixed: it reloads and the notice goes away.
  await sendMxsl(page, slx('0.8'), true);
  await expect.poll(() => green(page), { timeout: WAIT_TIMEOUT }).toBe('0.8');
  expect(await notice(page)).toBeNull();
});

// The browser build reloads by reopening, so this covers what glue hands the
// page (the as-authored source), not Electron's in-place reload, which keeps
// code typed into the view; that path needs the real app (IN_ELECTRON).
test('the code view shows the .mxsl source, and the new source after a reload', async ({ page, embedURL }) => {
  test.skip(!HAS_MXSLC, 'vendor/mxslc not on disk (gitignored, run npm run vendor first)');
  await page.addInitScript(() => window.localStorage.setItem('mtlxGraphCodeViewOpen', 'true'));
  await installDesktop(page);
  await openGraph(page, embedURL);
  const code = page.getByLabel('ShadingLanguageX code');

  await sendMxsl(page, '// v1\n' + slx('0.4'), false);
  await expect(code).toHaveValue(/^\/\/ v1\n/, { timeout: WAIT_TIMEOUT });

  await sendMxsl(page, '// v2\n' + slx('0.6'), true);
  await expect.poll(() => green(page), { timeout: WAIT_TIMEOUT }).toBe('0.6');
  await expect(code).toHaveValue(/^\/\/ v2\n/);
});
