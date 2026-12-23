#!/usr/bin/env node
/* Graph Editor baseline harness: opens each given document (.mtlx, .mxsl, .zip) through
   the editor's own File > Open input on a GPU-backed headless Chromium and reports load
   time, edit-to-pixel latency, undo, box-select and drag frame times, and the work
   counters from js/graph/graph-counters.js. Plain Node/Playwright script, not a spec. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { startServer } from '../embed/lib/server.mjs';
import { makeTreeDoc } from '../embed/lib/graph-fixtures.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DEFAULT_OUT = path.join(process.env.MTLX_TEST_OUT || os.tmpdir(), 'mtlx-playground', 'graph-baseline');

const HELP = `Usage: node tests/perf/graph-baseline.mjs [options] <file> [<file> ...]

  <file>                 A .mtlx, .mxsl or .zip document (read in place, never copied)
  --synthetic N          Also measure a generated N-node tree document (repeatable)
  --samples N            Fresh-browser samples per document (default 1)
  --edit id:input=value  Parameter edit to time instead of the first float input
                          found (id as the card's data-id, e.g. n:noise1)
  --set key=value        localStorage entry applied before any page script (repeatable)
  --allow-network        Let the default document load from GitHub first (default: blocked)
  --swiftshader          Software GL instead of the real GPU (for comparison only)
  --timeout S            Per-step timeout in seconds (default 600)
  --out <dir>            Output dir (default: ${DEFAULT_OUT})
  --help                 Show this help
`;

function parseArgs(argv) {
  const out = { files: [], synthetic: [], samples: 1, edit: null, sets: {}, allowNetwork: false, swiftshader: false, timeout: 600, out: DEFAULT_OUT };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => { if (argv[++i] == null) throw new Error(`${a} requires a value`); return argv[i]; };
    if (a === '--help' || a === '-h') { console.log(HELP); process.exit(0); }
    else if (a === '--synthetic') out.synthetic.push(Number(next()));
    else if (a === '--samples') out.samples = Number(next());
    else if (a === '--edit') {
      const m = /^([^:]+:[^:=]+):([^=]+)=(.*)$/.exec(next());
      if (!m) throw new Error('--edit expects id:input=value, e.g. n:noise1:amplitude=0.5');
      out.edit = { id: m[1], input: m[2], value: m[3] };
    }
    else if (a === '--set') {
      const pair = next();
      const eq = pair.indexOf('=');
      if (eq < 0) throw new Error(`--set expects key=value, got: ${pair}`);
      out.sets[pair.slice(0, eq)] = pair.slice(eq + 1);
    }
    else if (a === '--allow-network') out.allowNetwork = true;
    else if (a === '--swiftshader') out.swiftshader = true;
    else if (a === '--timeout') out.timeout = Number(next());
    else if (a === '--out') out.out = next();
    else if (a.startsWith('--')) throw new Error(`Unknown argument: ${a}`);
    else out.files.push(path.resolve(a));
  }
  for (const f of out.files) if (!fs.existsSync(f)) throw new Error(`No such file: ${f}`);
  if (out.synthetic.some((n) => !Number.isInteger(n) || n < 1)) throw new Error('--synthetic must be a positive integer');
  if (!out.files.length && !out.synthetic.length) throw new Error('give at least one file or --synthetic N');
  if (!Number.isInteger(out.samples) || out.samples < 1) throw new Error('--samples must be a positive integer');
  return out;
}

function backendArgs(swiftshader) {
  // Same real-GPU headless flags as load-timeline.mjs; --swiftshader is software GL.
  if (swiftshader) return ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  return ['--headless=new', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--disable-gpu-shader-disk-cache'];
}

const median = (values) => {
  const v = values.filter((x) => typeof x === 'number' && isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
};
const r1 = (x) => (typeof x === 'number' && isFinite(x) ? Math.round(x * 10) / 10 : x);

// Before any page script: counters on, a React devtools hook stub counting commits.
const INIT = () => {
  window.__mtlxGraphCounters = {};
  window.__reactCommits = 0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    isDisabled: false, supportsFiber: true, renderers: new Map(),
    inject() { return 1; },
    onCommitFiberRoot() { window.__reactCommits++; },
    onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, onScheduleFiberRoot() {}, checkDCE() {},
  };
};

const resetCounts = (page) => page.evaluate(() => {
  const c = window.__mtlxGraphCounters;
  for (const k of Object.keys(c)) if (k.indexOf('t:') !== 0) delete c[k];
  window.__reactCommits = 0;
});
const readCounts = (page) => page.evaluate(() => {
  const out = { reactCommits: window.__reactCommits };
  for (const [k, v] of Object.entries(window.__mtlxGraphCounters)) if (k.indexOf('t:') !== 0) out[k] = v;
  return out;
});
const nextFrame = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));

// Polls every animation frame until one of the marks is newer than t0; resolves with
// { mark, at } one frame after it, or null on timeout.
const waitMarkAfter = (page, marks, t0, timeoutMs) => page.evaluate(([names, start, limit]) => new Promise((resolve) => {
  const tick = () => {
    const c = window.__mtlxGraphCounters;
    const hit = names.find((n) => (c['t:' + n] || 0) > start);
    if (hit) { requestAnimationFrame(() => resolve({ mark: hit, at: performance.now() })); return; }
    if (performance.now() - start > limit) { resolve(null); return; }
    requestAnimationFrame(tick);
  };
  tick();
}), [marks, t0, timeoutMs]);

// Frame intervals while `fn` runs, from a rAF loop in the page.
const withFrameLog = async (page, fn) => {
  await page.evaluate(() => {
    window.__frameLog = [];
    let last = performance.now();
    const loop = (t) => {
      if (!window.__frameLog) return;
      window.__frameLog.push(t - last);
      last = t;
      window.__frameRaf = requestAnimationFrame(loop);
    };
    window.__frameRaf = requestAnimationFrame(loop);
  });
  await fn();
  const log = await page.evaluate(() => {
    const l = window.__frameLog || [];
    window.__frameLog = null;
    cancelAnimationFrame(window.__frameRaf);
    return l.slice(1);
  });
  return { frames: log.length, meanMs: r1(log.reduce((a, b) => a + b, 0) / Math.max(1, log.length)), maxMs: r1(Math.max(0, ...log)) };
};

async function runSample({ server, subject, args }) {
  const browser = await chromium.launch({ headless: false, args: backendArgs(args.swiftshader) });
  const result = { subject: subject.label, errors: [] };
  const limit = args.timeout * 1000;
  try {
    const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    await context.addInitScript((kv) => {
      try { for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v); } catch (e) { /* ignore */ }
    }, args.sets);
    await context.addInitScript(INIT);
    if (!args.allowNetwork) await context.route(/raw\.githubusercontent\.com/, (r) => r.abort());
    const page = await context.newPage();
    page.on('pageerror', (e) => result.errors.push(String(e && e.message || e)));
    const perfLines = [];
    page.on('console', (m) => { const t = m.text(); if (t.startsWith('[mtlx-perf]')) perfLines.push(t); });

    await page.goto(`${server.baseURL}/index.html#!graph`);
    await page.waitForSelector('.gtb-bar', { timeout: limit });
    await page.waitForFunction(() => !!window.__mtlxGraphTest, null, { timeout: limit });
    await page.waitForTimeout(1000);

    // Load through File > Open, the same ingest backend as a drop (.mxsl compiles there).
    const open = page.locator('input[type="file"][accept=".mtlx,.mxsl,.zip"]').first();
    const t0 = await page.evaluate(() => performance.now());
    await open.setInputFiles(subject.files);
    await page.waitForFunction((s) => (window.__mtlxGraphCounters['t:doc.parsed'] || 0) > s, t0, { timeout: limit, polling: 'raf' });
    const parsedAt = await page.evaluate(() => window.__mtlxGraphCounters['t:doc.parsed']);
    await page.waitForFunction(() => document.querySelectorAll('.react-flow__node').length > 0, null, { timeout: limit, polling: 'raf' });
    const cardsAt = await page.evaluate(() => performance.now());
    const firstPreview = await waitMarkAfter(page, ['preview.ready'], t0, limit);
    result.load = {
      parsedMs: r1(parsedAt - t0),
      cardsVisibleMs: r1(cardsAt - t0),
      firstPreviewMs: firstPreview ? r1(firstPreview.at - t0) : null,
    };
    result.cards = await page.locator('.react-flow__node:not(.react-flow__node-backdrop)').count();
    result.edges = await page.locator('.react-flow__edge').count();
    await page.waitForTimeout(2000);

    // Edit to pixel: one parameter edit, until the preview took it (uniform or rebuild) plus a frame.
    const edit = args.edit || await page.evaluate(() => {
      const c = window.__mtlxGraphTest.paramCandidates()[0];
      if (!c) return null;
      const v = parseFloat(c.value);
      const base = isFinite(v) ? v : 0.5;
      return { id: c.id, input: c.input, value: String(Math.round((base > 0.5 ? base - 0.25 : base + 0.25) * 1000) / 1000) };
    });
    if (edit) {
      await resetCounts(page);
      const e0 = await page.evaluate((e) => { const s = performance.now(); window.__mtlxGraphTest.applyParamEdit(e.id, e.input, e.value); return s; }, edit);
      const hit = await waitMarkAfter(page, ['preview.uniform', 'preview.ready'], e0, Math.min(limit, 120000));
      await page.waitForTimeout(2500);
      result.edit = Object.assign({ target: edit.id + '/' + edit.input + '=' + edit.value },
        hit ? { editToPixelMs: r1(hit.at - e0), path: hit.mark === 'preview.uniform' ? 'uniform' : 'rebuild' } : { editToPixelMs: null, path: 'no preview change' },
        { counts: await readCounts(page) });

      // Undo of that edit: time to the preview catching up, and the work it took.
      await resetCounts(page);
      await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
      const u0 = await page.evaluate(() => performance.now());
      await page.keyboard.press('Control+Z');
      const undone = await waitMarkAfter(page, ['preview.ready', 'preview.uniform'], u0, Math.min(limit, 120000));
      await page.waitForTimeout(2000);
      result.undo = { undoToPixelMs: undone ? r1(undone.at - u0) : null, counts: await readCounts(page) };
    } else {
      result.edit = { editToPixelMs: null, path: 'no float input in the root scope; pass --edit' };
    }

    // Box select across the middle of the canvas.
    const pane = await page.locator('.react-flow__pane').first().boundingBox();
    if (pane) {
      await resetCounts(page);
      const from = { x: pane.x + pane.width * 0.3, y: pane.y + pane.height * 0.3 };
      const to = { x: pane.x + pane.width * 0.7, y: pane.y + pane.height * 0.7 };
      const frames = await withFrameLog(page, async () => {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 30 });
        await nextFrame(page);
        await page.mouse.up();
      });
      const c = await readCounts(page);
      result.boxSelect = Object.assign(frames, {
        hitTestFrames: c['boxSelect.frames'] || 0,
        samplesPerFrame: c['boxSelect.frames'] ? Math.round(c['boxSelect.pointSamples'] / c['boxSelect.frames']) : 0,
      });
      await page.mouse.click(pane.x + 5, pane.y + 5);
      await page.waitForTimeout(500);
    }

    // Drag the card nearest the canvas centre.
    const pick = await page.evaluate(() => {
      const pr = document.querySelector('.react-flow__pane').getBoundingClientRect();
      const cx = pr.left + pr.width / 2, cy = pr.top + pr.height / 2;
      let best = null;
      for (const el of document.querySelectorAll('.react-flow__node:not(.react-flow__node-backdrop)')) {
        const b = el.getBoundingClientRect();
        if (b.width < 4 || b.left < pr.left || b.right > pr.right || b.top < pr.top || b.bottom > pr.bottom) continue;
        const d = Math.hypot(b.left + b.width / 2 - cx, b.top + b.height / 2 - cy);
        if (!best || d < best.d) best = { d, x: b.left + b.width / 2, y: b.top + Math.min(6, b.height / 4) };
      }
      return best;
    });
    if (pick) {
      await page.mouse.move(pick.x, pick.y);
      await page.mouse.down();
      await page.mouse.move(pick.x + 8, pick.y + 4);
      await nextFrame(page);
      await resetCounts(page);
      const times = [];
      for (let i = 1; i <= 30; i++) {
        const s = Date.now();
        await page.mouse.move(pick.x + 8 + i * 4, pick.y + 4 + i * 2);
        await nextFrame(page);
        times.push(Date.now() - s);
      }
      const c = await readCounts(page);
      await page.mouse.up();
      const moves = c['drag.moves'] || 0;
      result.drag = {
        moveToFrameMeanMs: r1(times.reduce((a, b) => a + b, 0) / times.length),
        moveToFrameMaxMs: Math.max(...times),
        moves,
        reactCommitsPerMove: moves ? r1(c.reactCommits / moves) : null,
        cardRendersPerMove: moves ? r1((c['card.render'] || 0) / moves) : null,
      };
    }
    result.perfLog = perfLines;
  } catch (e) {
    result.errors.push(String(e && e.message || e).split('\n')[0]);
  } finally {
    await browser.close().catch(() => {});
  }
  return result;
}

function printTable(rows, keys) {
  const widths = keys.map((k) => Math.max(k.length, ...rows.map((r) => String(r[k] == null ? '-' : r[k]).length)));
  const line = (cells) => cells.map((c, i) => String(c == null ? '-' : c).padEnd(widths[i])).join('  ');
  console.log(line(keys));
  console.log(line(widths.map((w) => '-'.repeat(w))));
  for (const r of rows) console.log(line(keys.map((k) => r[k])));
}

async function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) { console.error(`Argument error: ${e.message}`); console.error(HELP); process.exitCode = 2; return; }
  const outDir = path.resolve(args.out);
  fs.mkdirSync(outDir, { recursive: true });
  // Synthetic documents are written to the output dir, never into the repo.
  const subjects = args.files.map((f) => ({ label: path.basename(f), files: [f] }));
  for (const n of args.synthetic) {
    const f = path.join(outDir, `synthetic-${n}.mtlx`);
    fs.writeFileSync(f, makeTreeDoc(n));
    subjects.push({ label: path.basename(f), files: [f] });
  }
  const server = await startServer({ root: ROOT });
  const report = { at: new Date().toISOString(), gpu: args.swiftshader ? 'swiftshader' : 'd3d11', settings: args.sets, subjects: [] };
  try {
    for (const subject of subjects) {
      const samples = [];
      for (let i = 1; i <= args.samples; i += 1) {
        console.log(`[graph-baseline] ${subject.label}: sample ${i}/${args.samples}`);
        samples.push(await runSample({ server, subject, args }));
      }
      const pick = (fn) => median(samples.map((s) => { try { return fn(s); } catch (e) { return null; } }));
      report.subjects.push({
        label: subject.label,
        samples,
        median: {
          document: subject.label,
          cards: pick((s) => s.cards),
          parsedMs: pick((s) => s.load.parsedMs),
          cardsMs: pick((s) => s.load.cardsVisibleMs),
          previewMs: pick((s) => s.load.firstPreviewMs),
          editToPixelMs: pick((s) => s.edit.editToPixelMs),
          serializePerEdit: pick((s) => s.edit.counts['serialize.calls'] || 0),
          undoToPixelMs: pick((s) => s.undo.undoToPixelMs),
          cardRendersPerUndo: pick((s) => s.undo.counts['card.render'] || 0),
          boxFrameMeanMs: pick((s) => s.boxSelect.meanMs),
          boxSamplesPerFrame: pick((s) => s.boxSelect.samplesPerFrame),
          dragFrameMeanMs: pick((s) => s.drag.moveToFrameMeanMs),
          commitsPerMove: pick((s) => s.drag.reactCommitsPerMove),
          errors: samples.reduce((a, s) => a + s.errors.length, 0),
        },
      });
    }
    const file = path.join(outDir, `graph-baseline-${report.at.replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(file, JSON.stringify(report, null, 2));
    console.log('');
    printTable(report.subjects.map((s) => s.median), Object.keys(report.subjects[0].median));
    for (const s of report.subjects) {
      for (const smp of s.samples) if (smp.errors.length) console.log(`\n${s.label} errors: ${smp.errors.join(' | ')}`);
    }
    console.log(`\nReport: ${file}`);
  } finally {
    await server.close();
  }
}

main();
