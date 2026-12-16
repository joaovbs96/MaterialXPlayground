import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const file = path.join(root, 'js', 'graph', 'doc-index.js');

const api = (() => {
  const ctx = {};
  vm.runInNewContext(fs.readFileSync(file, 'utf8') + '\nthis.api = { graphDocIndex, graphDocSearch };', ctx, { filename: file });
  return ctx.api;
})();
// Results come from another realm: copy to plain local values before deepEqual.
const plain = (v) => JSON.parse(JSON.stringify(v));
const graphDocIndex = (...a) => plain(api.graphDocIndex(...a));
const graphDocSearch = (idx, q, o) => plain(api.graphDocSearch(idx, q, o));

// Minimal stand-in for MaterialX elements: children carry a category; typed getters filter them.
function el(category, name, type = '', attrs = {}) {
  const e = {
    kids: [],
    getName: () => name,
    getCategory: () => category,
    getType: () => type,
    getAttribute: (k) => attrs[k] || '',
    getChildren: () => e.kids,
    getNodes: () => e.kids.filter((k) => !['nodegraph', 'nodedef', 'output', 'input', 'backdrop', 'implementation'].includes(k.getCategory())),
    getOutputs: () => e.kids.filter((k) => k.getCategory() === 'output'),
    getInputs: () => e.kids.filter((k) => k.getCategory() === 'input'),
    getBackdrops: () => e.kids.filter((k) => k.getCategory() === 'backdrop'),
    add: (...k) => { e.kids.push(...k); return e; },
  };
  return e;
}

const makeDoc = () => {
  const ng = el('nodegraph', 'NG_wood').add(
    el('input', 'scale', 'float'),
    el('noise3d', 'wood_noise', 'float'),
    el('mix', 'mix_rings', 'color3'),
    el('output', 'out', 'color3'),
    el('output', '__pv_tap', 'color3'),
    el('backdrop', 'Rings'),
  );
  const fn = el('nodegraph', 'NG_myblend', '', { nodedef: 'ND_myblend' }).add(
    el('mix', 'inner_mix', 'color3'),
    el('output', 'out', 'color3'),
  );
  const nd = el('nodedef', 'ND_myblend', '', { node: 'myblend' }).add(el('input', 'amount', 'float'));
  const doc = el('document', '').add(
    el('standard_surface', 'wood_shader', 'surfaceshader'),
    el('surfacematerial', 'wood_mat', 'material'),
    el('image', '__pv_wrap', 'color3'),
    ng, fn, nd,
    el('output', 'final', 'color3'),
    el('backdrop', 'Shading'),
  );
  return {
    doc,
    functionalGraphs: ['NG_myblend'],
    definitions: [{ nodedef: 'ND_myblend', node: 'myblend', outType: 'color3', graphs: ['NG_myblend'] }],
  };
};

test('the index lists every editable scope, root first, with the card id scheme', () => {
  const idx = graphDocIndex(makeDoc());
  assert.deepEqual(idx.scopes.map((s) => s.scope), ['', 'NG_wood', 'NG_myblend']);
  const ids = (scope) => idx.scopes.find((s) => s.scope === scope).rows.map((r) => r.id);
  assert.deepEqual(ids(''), ['n:wood_shader', 'n:wood_mat', 'g:NG_wood', 'g:NG_myblend', 'o:final', 'b:Shading']);
  assert.deepEqual(ids('NG_wood'), ['i:scale', 'n:wood_noise', 'n:mix_rings', 'o:out', 'b:Rings']);
  // A functional graph's interface cards are its nodedef's inputs.
  assert.deepEqual(ids('NG_myblend'), ['i:amount', 'n:inner_mix', 'o:out']);
  assert.equal(idx.rowCount, 14);
  const def = idx.scopes[0].rows.find((r) => r.id === 'g:NG_myblend');
  assert.equal(def.kind, 'def');
  assert.equal(def.category, 'myblend');
  const inst = idx.scopes[0].rows.find((r) => r.id === 'g:NG_wood');
  assert.equal(inst.kind, 'graph');
  assert.deepEqual(inst.outTypes, ['color3']);
});

test('a definition with no graph is a d: card; nodedefFor overrides the lookup', () => {
  const p = makeDoc();
  p.definitions.push({ nodedef: 'ND_bare', node: 'bare', outType: 'float', graphs: [] });
  const custom = el('nodedef', 'ND_other').add(el('input', 'k', 'float'));
  const idx = graphDocIndex(p, { nodedefFor: () => custom });
  assert.ok(idx.scopes[0].rows.some((r) => r.id === 'd:ND_bare' && r.kind === 'def'));
  assert.deepEqual(idx.scopes.find((s) => s.scope === 'NG_myblend').rows.map((r) => r.id)[0], 'i:k');
});

test('no document gives an empty index; broken elements are skipped, not thrown', () => {
  assert.equal(graphDocIndex(null).rowCount, 0);
  const p = makeDoc();
  p.doc.getOutputs = () => { throw new Error('binding'); };
  const idx = graphDocIndex(p);
  assert.ok(!idx.scopes[0].rows.some((r) => r.kind === 'output'));
});

test('search matches name and category, never the current scope, and groups root first', () => {
  const idx = graphDocIndex(makeDoc());
  const names = (res) => res.groups.map((g) => g.scope + ':' + g.rows.map((r) => r.id).join(','));
  // From inside NG_wood: its own cards are listed live, so only the other scopes appear.
  assert.deepEqual(names(graphDocSearch(idx, 'mix', { scope: 'NG_wood' })), ['NG_myblend:n:inner_mix']);
  // From the root: category match (mix) and name match (mix_rings) both count.
  assert.deepEqual(names(graphDocSearch(idx, 'MIX', { scope: '' })), ['NG_wood:n:mix_rings', 'NG_myblend:n:inner_mix']);
  assert.deepEqual(names(graphDocSearch(idx, 'wood', { scope: 'NG_myblend' })),
    [':n:wood_mat,n:wood_shader,g:NG_wood', 'NG_wood:n:wood_noise']);
  assert.equal(graphDocSearch(idx, '   ', { scope: '' }).groups.length, 0);
  assert.equal(graphDocSearch(null, 'mix').groups.length, 0);
  assert.equal(graphDocSearch(idx, 'zzz', { scope: '' }).total, 0);
});

test('name hits rank before category-only hits inside a group', () => {
  const doc = el('document', '').add(el('mix', 'a1', 'color3'), el('add', 'mixer', 'color3'), el('add', 'mix', 'color3'));
  const idx = graphDocIndex({ doc, functionalGraphs: [], definitions: [] });
  const res = graphDocSearch(idx, 'mix', { scope: 'elsewhere' });
  assert.deepEqual(res.groups[0].rows.map((r) => r.name), ['mix', 'mixer', 'a1']);
});

test('the type filter and the row limit apply across groups', () => {
  const idx = graphDocIndex(makeDoc());
  const typed = graphDocSearch(idx, 'o', { scope: 'x', typeFilter: 'float' });
  assert.deepEqual(typed.groups.flatMap((g) => g.rows.map((r) => r.scope + '/' + r.id)), ['NG_wood/n:wood_noise', 'NG_myblend/i:amount']);
  const capped = graphDocSearch(idx, 'o', { scope: 'x', limit: 3 });
  assert.equal(capped.shown, 3);
  assert.ok(capped.total > 3);
  assert.equal(capped.groups.reduce((s, g) => s + g.rows.length, 0), 3);
  for (const g of capped.groups) assert.ok(g.total >= g.rows.length);
});

test('a caller filter replaces the built-in ranking', () => {
  const idx = graphDocIndex(makeDoc());
  let calls = 0;
  const filter = (items, q, keysOf) => { calls++; return items.filter((r) => keysOf(r)[0] === q); };
  const res = graphDocSearch(idx, 'out', { scope: '', filter });
  assert.ok(calls >= 2);
  assert.deepEqual(res.groups.map((g) => g.scope), ['NG_wood', 'NG_myblend']);
});
