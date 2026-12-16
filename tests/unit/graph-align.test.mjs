import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

// Align and distribute (js/graph/align.js), plus the backdrop membership that follows: the editor commits
// the moved cards like a drag, so backdropsPlanDrop (js/graph/backdrops.js) runs on them alone.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const api = (() => {
  const ctx = {};
  vm.runInNewContext(read('js/graph/backdrops.js') + '\n' + read('js/graph/align.js')
    + '\nthis.api = { graphArrangeRects, graphArrangeCount, graphLayoutUnits, graphAlignRects, graphDistributeRects, graphArrange, graphArrangeMin, backdropsPlanDrop };', ctx);
  return ctx.api;
})();
const plain = (v) => JSON.parse(JSON.stringify(v));

const R = (id, x, y, w, h) => ({ id, x, y, w, h });
// Three cards of different sizes.
const THREE = [R('n:a', 0, 0, 200, 100), R('n:b', 300, 50, 100, 60), R('n:c', 120, 400, 160, 140)];

test('align left, centre and right use the selection bounds and move on x only', () => {
  assert.deepEqual(plain(api.graphAlignRects(THREE, 'left')), { 'n:b': { x: 0, y: 50 }, 'n:c': { x: 0, y: 400 } });
  // bounds x 0..400, centre 200
  assert.deepEqual(plain(api.graphAlignRects(THREE, 'center')), { 'n:a': { x: 100, y: 0 }, 'n:b': { x: 150, y: 50 } });
  assert.deepEqual(plain(api.graphAlignRects(THREE, 'right')), { 'n:a': { x: 200, y: 0 }, 'n:c': { x: 240, y: 400 } });
});

test('align top, middle and bottom move on y only', () => {
  assert.deepEqual(plain(api.graphAlignRects(THREE, 'top')), { 'n:b': { x: 300, y: 0 }, 'n:c': { x: 120, y: 0 } });
  // bounds y 0..540, middle 270
  assert.deepEqual(plain(api.graphAlignRects(THREE, 'middle')), { 'n:a': { x: 0, y: 220 }, 'n:b': { x: 300, y: 240 }, 'n:c': { x: 120, y: 200 } });
  assert.deepEqual(plain(api.graphAlignRects(THREE, 'bottom')), { 'n:a': { x: 0, y: 440 }, 'n:b': { x: 300, y: 480 } });
});

test('align needs two cards and a known op; already aligned cards report no move', () => {
  assert.deepEqual(plain(api.graphAlignRects([R('n:a', 5, 5, 10, 10)], 'left')), {});
  assert.deepEqual(plain(api.graphAlignRects(THREE, 'diagonal')), {});
  assert.deepEqual(plain(api.graphAlignRects([R('n:a', 5, 0, 10, 10), R('n:b', 5, 40, 30, 10)], 'left')), {});
  assert.equal(api.graphArrangeMin('left'), 2);
  assert.equal(api.graphArrangeMin('distribute-vertical'), 3);
});

test('distribute gives equal gaps inside the bounds and keeps the other axis', () => {
  const rects = [R('n:a', 0, 0, 100, 50), R('n:b', 130, 90, 50, 50), R('n:c', 500, 10, 100, 50), R('n:d', 300, 20, 200, 50)];
  // span 0..600, sizes 450, gap 50: a 0, b 150, d 250, c 500
  assert.deepEqual(plain(api.graphDistributeRects(rects, 'horizontal')), { 'n:b': { x: 150, y: 90 }, 'n:d': { x: 250, y: 20 } });
  const v = [R('n:a', 0, 0, 10, 100), R('n:b', 50, 120, 10, 20), R('n:c', 9, 300, 10, 60)];
  // span 0..360, sizes 180, gap 90: b moves to 190
  assert.deepEqual(plain(api.graphDistributeRects(v, 'vertical')), { 'n:b': { x: 50, y: 190 } });
  assert.deepEqual(plain(api.graphArrange(v, 'distribute-vertical')), { 'n:b': { x: 50, y: 190 } });
});

test('distribute ends on the far bound, orders ties stably and allows a negative gap', () => {
  // A wide first card that reaches furthest right: the last card in order ends on the bound instead.
  const wide = [R('n:a', 0, 0, 500, 50), R('n:b', 100, 0, 50, 50), R('n:c', 200, 0, 50, 50)];
  const m = plain(api.graphDistributeRects(wide, 'horizontal'));
  // span 0..500, sizes 600, gap -50: a 0, b 450, c 450
  assert.deepEqual(m, { 'n:b': { x: 450, y: 0 }, 'n:c': { x: 450, y: 0 } });
  const tie = [R('n:b', 0, 0, 10, 10), R('n:a', 0, 0, 10, 10), R('n:c', 100, 0, 10, 10)];
  // a and b tie on x and centre, so a (id order) stays first: span 0..110, gap 40, b moves to 50.
  assert.deepEqual(plain(api.graphDistributeRects(tie, 'horizontal')), { 'n:b': { x: 50, y: 0 } });
  assert.deepEqual(plain(api.graphDistributeRects(tie.slice(0, 2), 'horizontal')), {});
});

test('only selected, stored, visible cards take part', () => {
  const nodes = [
    { id: 'n:a', selected: true, position: { x: 0, y: 0 }, width: 100, height: 50 },
    { id: 'g:ng', selected: true, position: { x: 10, y: 0 }, width: 100, height: 50 },
    { id: 'i:in1', selected: true, position: { x: 20, y: 0 }, width: 100, height: 50 },
    { id: 'o:out', selected: true, position: { x: 30, y: 0 }, width: 100, height: 50 },
    { id: 'n:off', selected: false, position: { x: 0, y: 0 }, width: 100, height: 50 },
    { id: 'n:hid', selected: true, position: { x: 0, y: 0 }, width: 100, height: 50 },
    { id: 'n:flag', selected: true, hidden: true, position: { x: 0, y: 0 }, width: 100, height: 50 },
    { id: 'b:box', type: 'backdrop', selected: true, position: { x: 0, y: 0 }, width: 300, height: 300 },
    { id: 'd:ND_x', selected: true, position: { x: 0, y: 0 }, width: 100, height: 50 },
    { id: 'x:n:a', selected: true, position: { x: 0, y: 0 }, width: 100, height: 50 },
    { id: 'n:unmeasured', selected: true, position: { x: 40, y: 0 }, data: {} },
  ];
  const rects = plain(api.graphArrangeRects(nodes, new Set(['n:hid']), () => ({ w: 240, h: 90 })));
  assert.deepEqual(rects.map((r) => r.id), ['n:a', 'g:ng', 'i:in1', 'o:out', 'n:unmeasured']);
  assert.deepEqual(rects[4], { id: 'n:unmeasured', x: 40, y: 0, w: 240, h: 90 });
  // No hidden set: n:hid takes part; no sizeOf: the unmeasured card is skipped.
  assert.deepEqual(plain(api.graphArrangeRects(nodes, null, null)).map((r) => r.id), ['n:a', 'g:ng', 'i:in1', 'o:out', 'n:hid']);
  // The menu's count stops at the cap and agrees with the rects below it.
  const sizeOf = () => ({ w: 240, h: 90 });
  assert.equal(api.graphArrangeCount(nodes, new Set(['n:hid']), sizeOf, 3), 3);
  assert.equal(api.graphArrangeCount(nodes, new Set(['n:hid']), sizeOf, 99), 5);
  assert.equal(api.graphArrangeCount(nodes.slice(4), new Set(['n:hid']), null, 3), 0);
});

// S2: positions come back from the document on the writer's grid (graphLayoutUnits). Repeating any op on
// them must report no move at all, so the editor writes nothing and records no undo step.
test('repeating an op after positions round-trip through the document moves nothing', () => {
  const trip = (rects) => rects.map((r) => Object.assign({}, r, { x: api.graphLayoutUnits(r.x) * 240, y: api.graphLayoutUnits(r.y) * 240 }));
  const start = [R('n:a', 13.37, 7.1, 239.99, 131.5), R('n:b', 400.123, 260.77, 263.33, 97.25), R('n:c', 151.9, 611.41, 240, 180.75),
    R('n:d', 977.7, 95.3, 211.17, 143.33)];
  const ops = ['left', 'center', 'right', 'top', 'middle', 'bottom', 'distribute-horizontal', 'distribute-vertical'];
  for (const op of ops) {
    let rects = start;
    for (let pass = 0; pass < 4; pass++) {
      const moves = api.graphArrange(rects, op);
      if (pass > 0) assert.deepEqual(plain(moves), {}, op + ': pass ' + (pass + 1) + ' after a document round trip');
      rects = trip(rects.map((r) => (moves[r.id] ? Object.assign({}, r, moves[r.id]) : r)));
    }
  }
});

// Membership as the editor commits it: px rects into position units, the drop rule for moved cards only.
const U = 240;
const box = (name, x, y, w, h, contains, z) => ({ name, rect: { x, y, w, h }, contains, z: z || 0 });
const membership = (boxes, rects, moves) => api.backdropsPlanDrop(boxes, Object.keys(moves).map((id) => {
  const r = rects.find((q) => q.id === id);
  return { name: id.slice(2), rect: { x: moves[id].x / U, y: moves[id].y / U, w: r.w / U, h: r.h / U } };
}));

test('a card aligned fully out of its backdrop leaves it; one still straddling stays', () => {
  const boxes = [box('bd', 0, 0, 2, 2, ['a', 'b'])];
  const rects = [R('n:a', 24, 24, 192, 96), R('n:b', 120, 300, 192, 96), R('n:far', 1200, 24, 192, 96)];
  const right = api.graphAlignRects(rects, 'right');
  assert.deepEqual(plain(membership(boxes, rects, right)), [{ name: 'a', join: null, leave: ['bd'] }, { name: 'b', join: null, leave: ['bd'] }]);
  // Top: a stays put (not re-planned), b moves up inside the box and stays a member.
  const top = api.graphAlignRects(rects.slice(0, 2), 'top');
  assert.deepEqual(Object.keys(plain(top)), ['n:b']);
  assert.deepEqual(plain(membership(boxes, rects, top)), []);
  // Straddling the box edge after the move: membership does not change.
  const straddle = api.graphAlignRects([R('n:a', 24, 24, 192, 96), R('n:z', 900, 24, 192, 96)], 'center');
  assert.equal(straddle['n:a'].x, 462); // 1.925 to 2.725 units across the box's right edge at 2
  assert.deepEqual(plain(membership(boxes, [R('n:a', 24, 24, 192, 96)], { 'n:a': straddle['n:a'] })), []);
});

test('a card aligned fully into a backdrop joins it, and moving between backdrops is one plan', () => {
  const boxes = [box('left', 0, 0, 2, 3, ['a']), box('right', 3, 0, 2, 3, ['c'])];
  const rects = [R('n:a', 24, 100, 192, 96), R('n:c', 760, 400, 192, 96)];
  // Align left pulls c into the left box: it joins left and leaves right.
  assert.deepEqual(plain(membership(boxes, rects, api.graphAlignRects(rects, 'left'))), [{ name: 'c', join: 'left', leave: ['right'] }]);
  // Overlapping boxes: the topmost one wins.
  const over = [box('low', 0, 0, 4, 4, [], 0), box('high', 0, 0, 4, 4, [], 5)];
  const free = [R('n:q', 24, 24, 100, 50), R('n:p', 2000, 24, 100, 50)];
  assert.deepEqual(plain(membership(over, free, api.graphAlignRects(free, 'left'))), [{ name: 'p', join: 'high', leave: [] }]);
});

test('R3: every layout commit goes through commitLayout', () => {
  const src = read('js/graph-app.jsx');
  const count = (re) => (src.match(re) || []).length;
  // commitLayout, and the pin inside duplicate/paste (a structural edit with its own markDirty).
  const fix = ' A new layout writer must go through commitLayout (one markDirty, the drop rule, one undo step);'
    + ' when it does, raise this count. Only a structural edit with its own markDirty may call the helper directly.';
  assert.equal(count(/writeLayoutToDoc\(/g), 2, 'writeLayoutToDoc is called from commitLayout and the paste pin only.' + fix);
  assert.equal(count(/bdApplyDrop\(/g), 1, 'the drop rule runs only from commitLayout.' + fix);
  assert.equal(count(/commitLayout\(/g), 4, 'commitLayout callers: auto layout, drag, align and box drag.' + fix);
  assert.match(src, /const arrangeSelection = [\s\S]{0,900}commitLayout\(nodes\.map\(at\), \{ moved: ids, flash: true \}\)/);
  assert.match(read('js/shell.jsx'), /'js\/graph\/align\.js'/);
});
