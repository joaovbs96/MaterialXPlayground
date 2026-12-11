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
    + '\nthis.api = { backdropsOf, backdropsRenameNode, backdropsRemoveNames, backdropsMoveToGraph, backdropsCopyMapped, backdropsFit, backdropsRead, backdropsPlanDrop, backdropsApplyPlan, backdropsHitTest, backdropsDetach, backdropsBoundsOf, backdropsWrite, backdropsCreate, backdropsRemove, backdropByName };', ctx, { filename: file });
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
