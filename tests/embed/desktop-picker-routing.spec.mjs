// tests/embed/desktop-picker-routing.spec.mjs: in the desktop app, the
// Graph Editor's File > Open and the Viewer's Choose hand a single .mtlx to
// main (window.__mtlxOpenPath, electron/preload/glue.js) with the view it was
// picked in, so main opens it like Cmd+O or a drop and watches the file for
// external edits. Simulated here: the two glue helpers are stand-ins.
import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';

const MTLX = '<?xml version="1.0"?>\n<materialx version="1.39">\n</materialx>\n';
const file = (name) => ({ name, mimeType: 'application/xml', buffer: Buffer.from(MTLX) });

// Stand-ins for glue.js: a single .mtlx resolves to a disk path; opens are recorded.
const stubDesktop = (page) => page.addInitScript(() => {
  window.__openPathCalls = [];
  window.__mtlxDesktopPathDrop = (dt) => {
    const files = Array.from((dt && dt.files) || []);
    return files.length === 1 && /\.mtlx$/i.test(files[0].name) ? '/disk/' + files[0].name : null;
  };
  window.__mtlxOpenPath = (path, route) => { window.__openPathCalls.push([path, route]); };
});
const calls = (page) => page.evaluate(() => window.__openPathCalls);

test('Graph Editor File > Open hands a single .mtlx to the desktop app, in the graph view', async ({ page, embedURL }) => {
  await stubDesktop(page);
  await page.goto(embedURL + '/index.html#!graph');
  await page.waitForSelector('.gtb-bar', { timeout: WAIT_TIMEOUT });
  const open = page.locator('input[type="file"][accept=".mtlx,.mxsl,.zip"]').first();

  await open.setInputFiles(file('picked.mtlx'));
  await expect.poll(() => calls(page)).toEqual([['/disk/picked.mtlx', 'graph']]);

  // Several files have no single disk path: they still load in memory.
  await open.setInputFiles([file('a.mtlx'), file('b.mtlx')]);
  await page.waitForTimeout(500);
  expect(await calls(page)).toHaveLength(1);
});

test('Viewer Choose hands a single .mtlx to the desktop app, in the viewer', async ({ page, embedURL }) => {
  await stubDesktop(page);
  await page.goto(embedURL + '/index.html#!viewer');
  await page.waitForFunction(() => !!window.__mtlxViewerHandle, null, { timeout: WAIT_TIMEOUT });
  const choose = page.getByTestId('viewer-section-document').locator('input[type="file"]:not([webkitdirectory])').first();

  await choose.setInputFiles(file('picked.mtlx'));
  await expect.poll(() => calls(page)).toEqual([['/disk/picked.mtlx', 'viewer']]);
});
