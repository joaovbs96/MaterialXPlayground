import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const file = path.join(root, 'js', 'graph', 'backdrops.js');

const api = (() => {
  const ctx = {};
  vm.runInNewContext(fs.readFileSync(file, 'utf8')
    + '\nthis.api = { backdropsOf, backdropsRenameNode, backdropsRemoveNames, backdropsMoveToGraph, backdropsCopyMapped, backdropsFit, backdropsRead, backdropsPlanDrop, backdropsApplyPlan, backdropsHitTest, backdropsDetach, backdropsBoundsOf, backdropsWrite, backdropsCreate, backdropsRemove, backdropByName, backdropFlowNode, backdropsCollapse, backdropsCollapsedRect, backdropsShownRect, backdropsMinimizedFor };', ctx, { filename: file });
  return ctx.api;
})();

// Minimal stand-in for a MaterialX document or nodegraph.
function el(name, attrs = {}) {
  const e = {
    name, attrs: { ...attrs }, kids: [],
    getName: () => e.name,
    getAttribute: (k) => (k in e.attrs ? e.attrs[k] : ''),
    setAttribute: (k, v) => { e.attrs[k] = String(v); },
    removeAttribute: (k) => { delete e.attrs[k]; },
    getChild: (n) => e.kids.find((k) => k.name === n && !k.isBackdrop) || null,
    getBackdrops: () => e.kids.filter((k) => k.isBackdrop),
    addBackdrop: (n) => { const b = el(n); b.isBackdrop = true; e.kids.push(b); return b; },
    removeBackdrop: (n) => { e.kids = e.kids.filter((k) => !(k.isBackdrop && k.name === n)); },
    createValidChildName: (n) => { let m = n, i = 1; while (e.kids.some((k) => k.name === m)) m = n + (i++); return m; },
  };
  return e;
}
const backdrop = (c, name, attrs) => { const b = c.addBackdrop(name); Object.assign(b.attrs, attrs); return b; };

test('rename follows the node and keeps the separator', () => {
  const c = el('doc');
  const a = backdrop(c, 'bd1', { contains: 'a, b, c' });
  const b = backdrop(c, 'bd2', { contains: 'x,y' });
  assert.equal(api.backdropsRenameNode(c, 'b', 'bb'), 1);
  assert.equal(a.attrs.contains, 'a, bb, c');
  assert.equal(b.attrs.contains, 'x,y');
});

test('remove drops names from every backdrop', () => {
  const c = el('doc');
  const a = backdrop(c, 'bd1', { contains: 'a,b,c' });
  api.backdropsRemoveNames(c, ['a', 'c']);
  assert.equal(a.attrs.contains, 'b');
});

test('encapsulate moves a fully moved backdrop and trims a partial one', () => {
  const doc = el('doc'), g = el('ng');
  backdrop(doc, 'all', { contains: 'a,b', xpos: '1', ypos: '2', width: '3', height: '4' });
  const part = backdrop(doc, 'part', { contains: 'a,z' });
  assert.equal(api.backdropsMoveToGraph(doc, g, ['a', 'b']), 1);
  assert.equal(doc.getBackdrops().length, 1);
  assert.equal(part.attrs.contains, 'z');
  const moved = g.getBackdrops()[0];
  assert.equal(moved.attrs.contains, 'a,b');
  assert.equal(moved.attrs.width, '3');
  assert.equal(moved.attrs.xpos, '1');
});

test('ungroup copies backdrops with mapped names and shifted position', () => {
  const g = el('ng'), doc = el('doc');
  backdrop(g, 'bd', { contains: 'a,b', xpos: '1', ypos: '1', width: '2', height: '2' });
  api.backdropsCopyMapped(g, doc, { a: 'a1', b: 'b' }, 0.5, -1);
  const c = doc.getBackdrops()[0];
  assert.equal(c.attrs.contains, 'a1,b');
  assert.equal(c.attrs.xpos, '1.5');
  assert.equal(c.attrs.ypos, '0');
});

test('fit only grows, and skips backdrops without geometry', () => {
  const c = el('doc');
  const n1 = el('n1', { xpos: '0.5', ypos: '0.5' }), n2 = el('n2', { xpos: '5', ypos: '0.5' });
  c.kids.push(n1, n2);
  const sized = backdrop(c, 'sized', { contains: 'n1,n2', xpos: '0', ypos: '0', width: '2', height: '2' });
  const bare = backdrop(c, 'bare', { contains: 'n1,n2' });
  const big = backdrop(c, 'big', { contains: 'n1', xpos: '-5', ypos: '-5', width: '20', height: '20' });
  api.backdropsFit(c, () => ({ w: 1, h: 0.5 }));
  assert.deepEqual([sized.attrs.xpos, sized.attrs.ypos, sized.attrs.width, sized.attrs.height], ['0', '0', '6', '2']);
  assert.equal(bare.attrs.width, undefined);
  assert.deepEqual([big.attrs.xpos, big.attrs.width, big.attrs.height], ['-5', '20', '20']);
});

const plain = (v) => JSON.parse(JSON.stringify(v));
const box = (name, x, y, w, h, contains, z) => ({ name, rect: { x, y, w, h }, contains, z });
const nd = (name, x, y, w = 1, h = 0.5) => ({ name, rect: { x, y, w, h } });

test('a node fully inside joins, fully outside leaves, straddling changes nothing', () => {
  const boxes = [box('A', 0, 0, 4, 4, ['out', 'edge'], 0)];
  const plan = api.backdropsPlanDrop(boxes, [nd('in', 1, 1), nd('out', 10, 10), nd('edge', 3.5, 1)]);
  assert.deepEqual(plain(plan), [{ name: 'in', join: 'A', leave: [] }, { name: 'out', join: null, leave: ['A'] }]);
});

test('overlapping boxes: the topmost takes the drop and every other box lets go', () => {
  const boxes = [box('low', 0, 0, 10, 10, ['n'], 0), box('top', 2, 2, 4, 4, [], 1)];
  assert.deepEqual(plain(api.backdropsPlanDrop(boxes, [nd('n', 3, 3)])), [{ name: 'n', join: 'top', leave: ['low'] }]);
});

test('a node listed in two boxes keeps only the one it is dropped inside', () => {
  const boxes = [box('A', 0, 0, 4, 4, ['n'], 0), box('B', 10, 0, 4, 4, ['n'], 1)];
  assert.deepEqual(plain(api.backdropsPlanDrop(boxes, [nd('n', 1, 1)])), [{ name: 'n', join: null, leave: ['B'] }]);
});

test('apply writes the plan into contains and one resize rule covers all nodes', () => {
  const c = el('doc');
  const a = backdrop(c, 'A', { contains: 'x', xpos: '0', ypos: '0', width: '4', height: '4' });
  const b = backdrop(c, 'B', { contains: '', xpos: '10', ypos: '0', width: '4', height: '4' });
  const boxes = api.backdropsRead(c).map((r) => ({ name: r.name, rect: r.rect, contains: r.contains, z: r.index }));
  const plan = api.backdropsPlanDrop(boxes, [nd('x', 11, 1), nd('y', 1, 1)]);
  assert.equal(api.backdropsApplyPlan(c, plan), 2);
  assert.equal(a.attrs.contains, 'y');
  assert.equal(b.attrs.contains, 'x');
});

test('create fits the members with padding, detach pulls them out of other boxes', () => {
  const c = el('doc');
  const old = backdrop(c, 'Backdrop1', { contains: 'a,b' });
  const r = api.backdropsBoundsOf([{ x: 1, y: 1, w: 1, h: 0.5 }, { x: 3, y: 2, w: 1, h: 0.5 }], 0.25, 0.125);
  assert.deepEqual(plain(r), { x: 0.75, y: 0.625, w: 3.5, h: 2.125 });
  const made = api.backdropsCreate(c, 'Backdrop1', { ...r, contains: ['a'] });
  assert.equal(made.name, 'Backdrop11');
  assert.equal(api.backdropsDetach(c, ['a'], made.name), 1);
  assert.equal(old.attrs.contains, 'b');
  assert.equal(made.bd.attrs.width, '3.5');
  api.backdropsWrite(made.bd, { minimized: true, doc: 'note' });
  assert.equal(made.bd.attrs.minimized, 'true');
  api.backdropsWrite(made.bd, { minimized: false, doc: '' });
  assert.equal(made.bd.attrs.minimized, undefined);
  assert.equal(made.bd.attrs.doc, undefined);
  assert.equal(api.backdropsRemove(c, made.name), true);
  assert.equal(api.backdropByName(c, made.name), null);
});

test('backdropsHitTest picks the topmost box under the point', () => {
  const boxes = [
    { name: 'A', rect: { x: 0, y: 0, w: 4, h: 4 }, contains: [], z: 0 },
    { name: 'B', rect: { x: 1, y: 1, w: 2, h: 2 }, contains: [], z: 1 },
    { name: 'C', rect: { x: 0, y: 0, w: 4, h: 4 }, contains: [], z: 1000 },
  ];
  assert.equal(api.backdropsHitTest(boxes.slice(0, 2), { x: 2, y: 2 }), 'B');
  assert.equal(api.backdropsHitTest(boxes.slice(0, 2), { x: 0.5, y: 0.5 }), 'A');
  assert.equal(api.backdropsHitTest(boxes, { x: 2, y: 2 }), 'C');
  assert.equal(api.backdropsHitTest(boxes, { x: 9, y: 9 }), null);
  assert.equal(api.backdropsHitTest([], { x: 0, y: 0 }), null);
});

const mini = (name, contains, minimized, rect) => ({ name, index: 0, contains, doc: '', minimized, rect: rect || { x: 1, y: 2, w: 4, h: 3 } });

test('a minimized box draws as its header at its position; the stored size stays', () => {
  const b = mini('bd', ['a'], true);
  const n = api.backdropFlowNode(b);
  assert.equal(n.width, 240);
  assert.equal(n.height, 40);
  assert.equal(n.position.x, 240);
  assert.equal(n.position.y, 480);
  assert.equal(api.backdropsCollapsedRect(b.rect).h, 40 / 240);
  assert.equal(api.backdropFlowNode(mini('bd', ['a'], false)).width, 960);
  assert.equal(api.backdropFlowNode(b).data.members[0], 'a');
});

test('collapse hides members, drops inner edges and reroutes crossing ones to the box', () => {
  const bds = [mini('bd', ['a', 'b'], true), mini('open', ['d'], false)];
  const edges = [
    { id: 'e1', source: 'n:a', target: 'n:b', sourceHandle: 'out:out', targetHandle: 'in:in', data: { type: 'float' }, style: { stroke: 'x' } },
    { id: 'e2', source: 'n:x', target: 'n:a', sourceHandle: 'out:out', targetHandle: 'in:in' },
    { id: 'e3', source: 'n:b', target: 'n:y', sourceHandle: 'out:out', targetHandle: 'in:in' },
    { id: 'e4', source: 'n:x', target: 'n:d', sourceHandle: 'out:out', targetHandle: 'in:in' },
  ];
  const r = api.backdropsCollapse(bds, ['n:a', 'n:b', 'n:x', 'n:y', 'n:d'], edges);
  assert.equal([...r.hidden].sort().join(), 'n:a,n:b');
  assert.equal(r.edges[0].hidden, true);
  assert.equal(r.edges[1].target, 'b:bd');
  assert.equal(r.edges[1].targetHandle, 'bd-in');
  assert.equal(r.edges[1].source, 'n:x');
  assert.equal(r.edges[2].source, 'b:bd');
  assert.equal(r.edges[2].sourceHandle, 'bd-out');
  assert.equal(r.edges[1].deletable, false);
  assert.equal(r.edges[1].updatable, false);
  assert.equal(r.edges[1].style.strokeDasharray, '5 4');
  assert.equal(r.edges[3], edges[3]);
  assert.equal([...r.rerouted].sort().join(), 'e2,e3');
  assert.equal(edges[1].target, 'n:a');
});

test('an edge between two minimized boxes is rerouted at both ends', () => {
  const bds = [mini('p', ['a'], true), mini('q', ['b'], true)];
  const r = api.backdropsCollapse(bds, ['n:a', 'n:b'], [{ id: 'e', source: 'n:a', target: 'n:b' }]);
  assert.equal(r.edges[0].source, 'b:p');
  assert.equal(r.edges[0].target, 'b:q');
  assert.notEqual(r.edges[0].hidden, true);
});

test('nothing minimized leaves nodes and edges alone; minimizedFor finds the owners', () => {
  const edges = [{ id: 'e', source: 'n:a', target: 'n:b' }];
  const r = api.backdropsCollapse([mini('p', ['a'], false)], ['n:a', 'n:b'], edges);
  assert.equal(r.hidden.size, 0);
  assert.equal(r.edges[0], edges[0]);
  assert.equal(api.backdropsMinimizedFor([mini('p', ['a'], true), mini('q', ['a'], false)], 'n:a').join(), 'p');
  assert.equal(api.backdropsMinimizedFor([mini('p', ['a'], true)], 'n:z').length, 0);
});

test('uicolor reads, writes, clears, ignores bad values and follows encapsulate', () => {
  const c = el('doc'), g = el('graph');
  const a = backdrop(c, 'bd1', { contains: 'a', uicolor: '0.2, 0.6, 1.5' });
  const b = backdrop(c, 'bd2', { uicolor: 'green' });
  assert.equal(JSON.stringify(api.backdropsRead(c).map((x) => x.color)), '[[0.2,0.6,1],null]');
  api.backdropsWrite(b, { w: 2 });
  assert.equal(b.attrs.uicolor, 'green');
  api.backdropsWrite(b, { color: [1 / 3, 0, 1] });
  assert.equal(b.attrs.uicolor, '0.3333, 0, 1');
  api.backdropsWrite(b, { color: null });
  assert.ok(!('uicolor' in b.attrs));
  api.backdropsMoveToGraph(c, g, ['a']);
  assert.equal(g.getBackdrops()[0].attrs.uicolor, a.attrs.uicolor);
});
