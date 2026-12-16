import { test, expect, WAIT_TIMEOUT } from './lib/test-base.mjs';
import { makeTreeDoc } from './lib/graph-fixtures.mjs';

// Graph Editor work counts on a generated 500-node document: counts, never timings.
// Counters come from js/graph/graph-counters.js (on only when the init script below
// creates window.__mtlxGraphCounters); React commits come from a devtools hook stub.
// Full suite only, not @smoke.

const N = 500;

// Ceilings only ever tighten. Every test prints its measured value as a 'count' annotation.
// Before A1 (first GPU run, 2026-12-14): box 20105 per frame both ways, serialize 1,
// commits per drag move 3.05, card renders per undo 6 per card (3012 for 502 cards).
const BUDGETS = {
  // A1: edges whose bounds miss the box are never sampled, so an empty box samples nothing.
  boxEmptySamplesPerFrame: 0,
  // A1: only wires whose bounds straddle the box are sampled, once per drag (at most 203
  // points each): n0's two outputs and two long wires into row 1, about 500 in total.
  boxClusterSamplesPerFrame: 1000,
  // Measured 1 before A1: one serialize per settled edit.
  serializeCallsPerSettledEdit: 1,
  // Measured 3.05 before A1, rounded up.
  reactCommitsPerDragMove: 4,
  // Measured 6 before A1; a later change makes undo cheaper and tightens this.
  cardRendersPerUndoPerCard: 6,
};

const report = (name, value) => {
  test.info().annotations.push({ type: 'count', description: name + ' = ' + value });
  console.log('[graph-perf-counts] ' + name + ' = ' + value);
};

const openFixture = async (page, embedURL) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.addInitScript(() => {
    try { localStorage.setItem('mtlxGraphThumbnails', 'false'); } catch (e) { /* storage blocked */ }
    window.__mtlxGraphCounters = {};
    window.__reactCommits = 0;
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      isDisabled: false, supportsFiber: true, renderers: new Map(),
      inject() { return 1; },
      onCommitFiberRoot() { window.__reactCommits++; },
      onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, onScheduleFiberRoot() {}, checkDCE() {},
    };
  });
  await page.goto(embedURL + '/index.html#!graph');
  await page.waitForSelector('.gtb-bar', { timeout: WAIT_TIMEOUT });
  await page.waitForFunction(() => typeof window.parseMtlxDocument === 'function', null, { timeout: WAIT_TIMEOUT });
  await page.evaluate((x) => {
    window.dispatchEvent(new CustomEvent('mtlx-load-document', { detail: { xml: x, name: 'perf_counts' } }));
  }, makeTreeDoc(N));
  await page.waitForFunction((k) => document.querySelectorAll('.react-flow__node:not(.react-flow__node-backdrop)').length >= k,
    N, { timeout: WAIT_TIMEOUT * 2 });
  await page.waitForFunction(() => !!window.__mtlxGraphTest && !!window.__mtlxGraphCounters['t:preview.ready'],
    null, { timeout: WAIT_TIMEOUT * 2 });
  await page.waitForTimeout(1500);
};

const resetCounts = (page) => page.evaluate(() => {
  const c = window.__mtlxGraphCounters;
  for (const k of Object.keys(c)) delete c[k];
  window.__reactCommits = 0;
});
const counts = (page) => page.evaluate(() => Object.assign({ reactCommits: window.__reactCommits }, window.__mtlxGraphCounters));
const cardCount = (page) => page.locator('.react-flow__node:not(.react-flow__node-backdrop)').count();
const blurStage = (page) => page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });

const boxDrag = async (page, from, to) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.waitForTimeout(100);
  await page.mouse.up();
  await page.waitForTimeout(200);
};

// A 100 x 70 px pane-only rectangle (no card, no panel) after zooming far out.
const emptyPaneRect = (page) => page.evaluate(() => {
  const pane = document.querySelector('.react-flow__pane');
  const r = pane.getBoundingClientRect();
  const isPane = (x, y) => {
    const el = document.elementFromPoint(x, y);
    return !!el && (el === pane || el.classList.contains('react-flow__pane'));
  };
  for (let y = r.top + 20; y < r.bottom - 90; y += 30) {
    for (let x = r.left + 20; x < r.right - 120; x += 30) {
      let ok = true;
      for (let dy = 0; dy <= 70 && ok; dy += 10) for (let dx = 0; dx <= 100 && ok; dx += 10) ok = isPane(x + dx, y + dy);
      if (ok) {
        const cards = Array.from(document.querySelectorAll('.react-flow__node')).some((n) => {
          const b = n.getBoundingClientRect();
          return b.right >= x && b.left <= x + 100 && b.bottom >= y && b.top <= y + 70;
        });
        if (!cards) return { x, y };
      }
    }
  }
  return null;
});

test('box select over empty canvas: point samples per frame', async ({ page, embedURL }) => {
  await openFixture(page, embedURL);
  const pane = await page.locator('.react-flow__pane').first().boundingBox();
  await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2);
  for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 400); await page.waitForTimeout(150); }
  await page.waitForTimeout(500);
  const at = await emptyPaneRect(page);
  expect(at, 'an empty stretch of canvas').toBeTruthy();
  await resetCounts(page);
  await boxDrag(page, at, { x: at.x + 100, y: at.y + 70 });
  const c = await counts(page);
  expect(c['boxSelect.frames'] || 0).toBeGreaterThan(0);
  const perFrame = Math.round((c['boxSelect.pointSamples'] || 0) / c['boxSelect.frames']);
  report('boxEmptySamplesPerFrame', perFrame);
  expect(perFrame).toBeLessThanOrEqual(BUDGETS.boxEmptySamplesPerFrame);
});

test('box select around a small cluster: point samples per frame', async ({ page, embedURL }) => {
  await openFixture(page, embedURL);
  const a = await page.locator('.react-flow__node[data-id="n:n0"]').boundingBox();
  await resetCounts(page);
  await boxDrag(page, { x: a.x - 12, y: a.y - 12 }, { x: a.x + a.width + 12, y: a.y + a.height + 12 });
  const c = await counts(page);
  expect(c['boxSelect.frames'] || 0).toBeGreaterThan(0);
  const perFrame = Math.round((c['boxSelect.pointSamples'] || 0) / c['boxSelect.frames']);
  report('boxClusterSamplesPerFrame', perFrame);
  expect(perFrame).toBeLessThanOrEqual(BUDGETS.boxClusterSamplesPerFrame);
});

test('one settled parameter edit: serializeDocXml calls', async ({ page, embedURL }) => {
  await openFixture(page, embedURL);
  await resetCounts(page);
  await page.evaluate(() => window.__mtlxGraphTest.applyParamEdit('n:n1', 'in2', '0.7'));
  await page.waitForFunction(() => (window.__mtlxGraphCounters['undo.flush'] || 0) >= 1, null, { timeout: WAIT_TIMEOUT });
  await page.waitForTimeout(2500);
  const c = await counts(page);
  const calls = c['serialize.calls'] || 0;
  report('serializeCallsPerSettledEdit', calls);
  expect(calls).toBeGreaterThanOrEqual(1);
  expect(calls).toBeLessThanOrEqual(BUDGETS.serializeCallsPerSettledEdit);
});

test('dragging one card: React commits per move', async ({ page, embedURL }) => {
  await openFixture(page, embedURL);
  const b = await page.locator('.react-flow__node[data-id="n:n5"]').boundingBox();
  const x0 = b.x + b.width / 2, y0 = b.y + Math.min(6, b.height / 4);
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x0 + 8, y0 + 4); // past the drag slop
  await page.waitForTimeout(100);
  await resetCounts(page);
  for (let i = 1; i <= 20; i++) {
    await page.mouse.move(x0 + 8 + i * 4, y0 + 4 + i * 2);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
  }
  const c = await counts(page);
  await page.mouse.up();
  const moves = c['drag.moves'] || 0;
  expect(moves).toBeGreaterThanOrEqual(10);
  const perMove = Math.round((c.reactCommits / moves) * 100) / 100;
  report('reactCommitsPerDragMove', perMove);
  expect(perMove).toBeLessThanOrEqual(BUDGETS.reactCommitsPerDragMove);
});

test('one undo: card renders', async ({ page, embedURL }) => {
  await openFixture(page, embedURL);
  await page.evaluate(() => window.__mtlxGraphTest.applyParamEdit('n:n2', 'in2', '0.6'));
  await page.waitForFunction(() => (window.__mtlxGraphCounters['undo.flush'] || 0) >= 1, null, { timeout: WAIT_TIMEOUT });
  await page.waitForTimeout(1500);
  const cards = await cardCount(page);
  await resetCounts(page);
  await blurStage(page);
  await page.keyboard.press('Control+Z');
  await page.waitForFunction(() => (window.__mtlxGraphCounters['undo.restore'] || 0) >= 1, null, { timeout: WAIT_TIMEOUT });
  await page.waitForTimeout(2000);
  const c = await counts(page);
  const renders = c['card.render'] || 0;
  report('cardRendersPerUndo', renders + ' (' + cards + ' cards)');
  expect(renders).toBeGreaterThan(0);
  expect(renders / cards).toBeLessThanOrEqual(BUDGETS.cardRendersPerUndoPerCard);
});
