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
    + '\nthis.api = { backdropsOf, backdropsRenameNode, backdropsRemoveNames, backdropsMoveToGraph, backdropsCopyMapped, backdropsFit };', ctx, { filename: file });
  return ctx.api;
})();

// Minimal stand-in for a MaterialX document or nodegraph.
function el(name, attrs = {}) {
  const e = {
    name, attrs: { ...attrs }, kids: [],
    getName: () => e.name,
    getAttribute: (k) => (k in e.attrs ? e.attrs[k] : ''),
    setAttribute: (k, v) => { e.attrs[k] = String(v); },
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
