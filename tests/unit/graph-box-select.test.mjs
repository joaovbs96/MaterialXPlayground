import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const file = path.join(root, 'js', 'graph', 'box-select.js');

const api = (() => {
  const ctx = {};
  vm.runInNewContext(fs.readFileSync(file, 'utf8')
    + '\nthis.api = { boxSelCubicBounds, boxSelPathBounds, boxSelMapBounds, boxSelClassify, boxSelSamplePath, boxSelTestPoints, boxSelCache, boxSelEntry };',
    ctx, { filename: file });
  return ctx.api;
})();

// Deterministic PRNG so failures reproduce.
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

const cubicAt = (p, t) => {
  const u = 1 - t;
  return [0, 1].map((k) => u * u * u * p[0][k] + 3 * u * u * t * p[1][k] + 3 * u * t * t * p[2][k] + t * t * t * p[3][k]);
};

// Browser-like path measure for one cubic: a flattened polyline with points on the curve.
const measure = (p) => {
  const pts = [];
  for (let i = 0; i <= 256; i++) pts.push(cubicAt(p, i / 256));
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = acc[acc.length - 1];
  const at = (d) => {
    let i = 1;
    while (i < acc.length - 1 && acc[i] < d) i++;
    const seg = acc[i] - acc[i - 1], f = seg > 0 ? Math.min(1, Math.max(0, (d - acc[i - 1]) / seg)) : 0;
    return { x: pts[i - 1][0] + f * (pts[i][0] - pts[i - 1][0]), y: pts[i - 1][1] + f * (pts[i][1] - pts[i - 1][1]) };
  };
  return { len, at };
};

// React Flow's default bezier edge path between two handles.
const rfBezier = (sx, sy, tx, ty) => {
  const off = (d) => (d >= 0 ? 0.5 * d : 0.25 * 25 * Math.sqrt(-d));
  const c1 = [sx + off(tx - sx), sy], c2 = [tx - off(tx - sx), ty];
  return { d: `M${sx},${sy} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${tx},${ty}`, p: [[sx, sy], c1, c2, [tx, ty]] };
};

// The per-frame algorithm edgesInRect used before the cache: sample everything, every frame.
const oldHit = (m, at, len, mat, rect, nodeInBox) => {
  if (!isFinite(len) || len <= 0) return { hit: false, samples: 0 };
  const step = Math.max(6, len / 200);
  let anyIn = false, allIn = true, samples = 0;
  for (let d = 0; d <= len + step; d += step) {
    samples++;
    const p = at(Math.min(d, len));
    const sx = mat.a * p.x + mat.c * p.y + mat.e, sy = mat.b * p.x + mat.d * p.y + mat.f;
    const inside = sx >= rect.left && sx <= rect.right && sy >= rect.top && sy <= rect.bottom;
    anyIn = anyIn || inside; allIn = allIn && inside;
    if (anyIn && !allIn && !nodeInBox) break;
  }
  return { hit: nodeInBox ? allIn : anyIn, samples };
};

// The new per-edge step, as edgesInRect runs it.
const newHit = (cache, id, d, len, at, mat, rect, nodeInBox) => {
  const ent = api.boxSelEntry(cache, id, d);
  let samples = 0;
  if (ent.bounds) {
    const k = api.boxSelClassify(api.boxSelMapBounds(ent.bounds, mat), rect);
    if (k === 'out') return { hit: false, samples };
    if (k === 'in') return { hit: true, samples };
  }
  if (!ent.pts) { ent.pts = api.boxSelSamplePath(len, at); samples = ent.pts.length / 2; }
  if (!ent.pts.length) return { hit: false, samples };
  const r = api.boxSelTestPoints(ent.pts, mat, rect, nodeInBox);
  return { hit: nodeInBox ? r.allIn : r.anyIn, samples };
};

test('cubic bounds are tight: they hold every curve point and touch the extremes', () => {
  const r = rng(1);
  for (let n = 0; n < 200; n++) {
    const p = [0, 1, 2, 3].map(() => [r() * 400 - 200, r() * 400 - 200]);
    const b = api.boxSelCubicBounds(...p);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i <= 4000; i++) {
      const [x, y] = cubicAt(p, i / 4000);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    assert.ok(b.minX <= minX + 1e-9 && b.maxX >= maxX - 1e-9 && b.minY <= minY + 1e-9 && b.maxY >= maxY - 1e-9);
    assert.ok(minX - b.minX < 1e-2 && b.maxX - maxX < 1e-2 && minY - b.minY < 1e-2 && b.maxY - maxY < 1e-2);
  }
});

test('a backward React Flow wire bulges past its endpoints and the bounds follow it', () => {
  const e = rfBezier(300, 0, 0, 100);
  const b = api.boxSelPathBounds(e.d);
  assert.ok(b.maxX > 300 && b.minX < 0);
  const hull = Math.max(...e.p.map((q) => q[0]));
  assert.ok(b.maxX < hull, 'tighter than the control-point hull');
});

test('path bounds parse the supported commands and refuse the rest', () => {
  const near = (b, exp) => ['minX', 'minY', 'maxX', 'maxY'].forEach((k) => assert.ok(Math.abs(b[k] - exp[k]) < 0.05, k + ' ' + b[k]));
  near(api.boxSelPathBounds('M0,0 L10,20'), { minX: 0, minY: 0, maxX: 10, maxY: 20 });
  near(api.boxSelPathBounds('M 5 5 h 10 v -10 z'), { minX: 5, minY: -5, maxX: 15, maxY: 5 });
  near(api.boxSelPathBounds('M0,0 10,0 10,10'), { minX: 0, minY: 0, maxX: 10, maxY: 10 });
  near(api.boxSelPathBounds('m1,1 l2,2 l-4,0'), { minX: -1, minY: 1, maxX: 3, maxY: 3 });
  near(api.boxSelPathBounds('M0,0 Q10,10 20,0'), { minX: 0, minY: 0, maxX: 20, maxY: 5 });
  near(api.boxSelPathBounds('M0,0 Q5,10 10,0 T20,0'), { minX: 0, minY: -5, maxX: 20, maxY: 5 });
  near(api.boxSelPathBounds('M0,0 C0,10 10,10 10,0 S20,-10 20,0'), { minX: 0, minY: -7.5, maxX: 20, maxY: 7.5 });
  near(api.boxSelPathBounds('M1e2,-.5 L2E2,1.5'), { minX: 100, minY: -0.5, maxX: 200, maxY: 1.5 });
  assert.equal(api.boxSelPathBounds('M0,0 A5,5 0 0 1 10,0'), null, 'arcs fall back to sampling');
  assert.equal(api.boxSelPathBounds('M0,0 L1,1 M5,5 L6,6'), null, 'several subpaths fall back');
  assert.equal(api.boxSelPathBounds('M3,3 L3,3'), null, 'zero size falls back (zero length is never a hit)');
  assert.equal(api.boxSelPathBounds('L1,1'), null);
  assert.equal(api.boxSelPathBounds('M0,0 L1'), null);
  assert.equal(api.boxSelPathBounds('M0,0 L1,NaN'), null);
  assert.equal(api.boxSelPathBounds(''), null);
  assert.equal(api.boxSelPathBounds(null), null);
});

test('bounds map through an affine matrix by all four corners', () => {
  const b = { minX: 0, minY: 0, maxX: 10, maxY: 20 };
  assert.deepEqual({ ...api.boxSelMapBounds(b, { a: 2, b: 0, c: 0, d: 2, e: 5, f: 7 }) }, { minX: 5, minY: 7, maxX: 25, maxY: 47 });
  const rot = api.boxSelMapBounds(b, { a: 0, b: 1, c: -1, d: 0, e: 0, f: 0 });
  assert.deepEqual({ ...rot }, { minX: -20, minY: 0, maxX: 0, maxY: 10 });
});

test('classify: out, in and straddle, with a margin on both sides of the rect edges', () => {
  const rect = { left: 100, right: 200, top: 100, bottom: 200 };
  assert.equal(api.boxSelClassify({ minX: 0, minY: 0, maxX: 50, maxY: 50 }, rect), 'out');
  assert.equal(api.boxSelClassify({ minX: 120, minY: 120, maxX: 180, maxY: 180 }, rect), 'in');
  assert.equal(api.boxSelClassify({ minX: 150, minY: 150, maxX: 250, maxY: 180 }, rect), 'straddle');
  assert.equal(api.boxSelClassify({ minX: 0, minY: 0, maxX: 100, maxY: 150 }, rect), 'straddle', 'touching is not out');
  assert.equal(api.boxSelClassify({ minX: 100, minY: 120, maxX: 180, maxY: 180 }, rect), 'straddle', 'flush is not in');
  assert.equal(api.boxSelClassify({ minX: 0, minY: 0, maxX: 300, maxY: 300 }, rect), 'straddle');
});

test('sampling matches the old loop point for point and keeps the endpoint', () => {
  const { len, at } = measure(rfBezier(0, 0, 400, 120).p);
  const pts = api.boxSelSamplePath(len, at);
  const step = Math.max(6, len / 200);
  let n = 0;
  for (let d = 0; d <= len + step; d += step) {
    const p = at(Math.min(d, len));
    assert.equal(pts[2 * n], p.x); assert.equal(pts[2 * n + 1], p.y);
    n++;
  }
  assert.equal(pts.length, 2 * n);
  assert.ok(n <= 203);
  const end = at(len);
  assert.equal(pts[pts.length - 2], end.x); assert.equal(pts[pts.length - 1], end.y);
  assert.equal(api.boxSelSamplePath(0, at).length, 0);
  assert.equal(api.boxSelSamplePath(NaN, at).length, 0);
});

test('every sampled point lies inside the path bounds', () => {
  const r = rng(7);
  for (let n = 0; n < 200; n++) {
    const e = rfBezier(r() * 2000 - 1000, r() * 2000 - 1000, r() * 2000 - 1000, r() * 2000 - 1000);
    const b = api.boxSelPathBounds(e.d);
    const { len, at } = measure(e.p);
    const pts = api.boxSelSamplePath(len, at);
    for (let k = 0; k < pts.length; k += 2) {
      assert.ok(pts[k] >= b.minX && pts[k] <= b.maxX && pts[k + 1] >= b.minY && pts[k + 1] <= b.maxY);
    }
  }
});

test('the cache keeps samples per edge and drops them when the path changes', () => {
  const cache = api.boxSelCache();
  const e1 = rfBezier(0, 0, 300, 50), e2 = rfBezier(0, 0, 300, 80);
  const a = api.boxSelEntry(cache, 'x', e1.d);
  assert.equal(a.pts, null);
  a.pts = new Float64Array([1, 2]);
  assert.equal(api.boxSelEntry(cache, 'x', e1.d), a, 'same d, same entry');
  const b = api.boxSelEntry(cache, 'x', e2.d);
  assert.notEqual(b, a);
  assert.equal(b.pts, null, 'new geometry, samples taken again');
  assert.ok(b.bounds.maxY > a.bounds.maxY);
  assert.notEqual(api.boxSelEntry(cache, 'y', e1.d), b, 'entries are per edge id');
});

test('selection is identical to the old per-frame sampling for random wires, rects and zooms', () => {
  const r = rng(42);
  const edges = [];
  for (let i = 0; i < 60; i++) {
    const e = rfBezier(r() * 1600 - 200, r() * 1000 - 100, r() * 1600 - 200, r() * 1000 - 100);
    edges.push({ id: 'e' + i, ...e, ...measure(e.p) });
  }
  edges.push({ id: 'arc', d: 'M0,0 A5,5 0 0 1 10,0', ...measure([[0, 0], [0, 6], [10, 6], [10, 0]]) });
  let compared = 0, hitsSeen = 0;
  for (let drag = 0; drag < 40; drag++) {
    const cache = api.boxSelCache();
    let newSamples = 0, oldSamples = 0;
    for (let frame = 0; frame < 15; frame++) {
      const z = 0.2 + r() * 2; // zoom may change mid-drag (wheel during a box drag)
      const mat = { a: z, b: 0, c: 0, d: z, e: r() * 200 - 100, f: r() * 200 - 100 };
      const x0 = r() * 1400, y0 = r() * 900, w = 2 + r() * (frame + 1) * 60, h = 2 + r() * (frame + 1) * 40;
      const rect = { left: x0, right: x0 + w, top: y0, bottom: y0 + h };
      for (const nodeInBox of [false, true]) {
        for (const e of edges) {
          const o = oldHit(e.d, e.at, e.len, mat, rect, nodeInBox);
          const n = newHit(cache, e.id, e.d, e.len, e.at, mat, rect, nodeInBox);
          assert.equal(n.hit, o.hit, `${e.id} frame ${frame} nodeInBox ${nodeInBox}`);
          if (o.hit) hitsSeen++;
          oldSamples += o.samples; newSamples += n.samples;
          compared++;
        }
      }
    }
    assert.ok(newSamples <= edges.reduce((s, e) => s + Math.ceil(e.len / Math.max(6, e.len / 200)) + 2, 0), 'each edge sampled at most once per drag');
    assert.ok(newSamples < oldSamples);
  }
  assert.ok(compared > 1000 && hitsSeen > 50, 'the comparison saw real hits');
});

test('a box over empty canvas samples nothing; the second frame of a drag samples nothing', () => {
  const edges = [rfBezier(0, 0, 200, 50), rfBezier(0, 100, 200, 150), rfBezier(250, 0, 0, 150)].map((e, i) => ({ id: 'e' + i, ...e, ...measure(e.p) }));
  const mat = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const cache = api.boxSelCache();
  const sum = (rect) => edges.reduce((s, e) => s + newHit(cache, e.id, e.d, e.len, e.at, mat, rect, false).samples, 0);
  assert.equal(sum({ left: 1000, right: 1100, top: 1000, bottom: 1070 }), 0);
  const straddle = { left: 90, right: 110, top: -10, bottom: 200 };
  assert.ok(sum(straddle) > 0);
  assert.equal(sum(straddle), 0);
  assert.equal(sum({ left: -500, right: 800, top: -500, bottom: 800 }), 0, 'fully inside needs no samples');
});
