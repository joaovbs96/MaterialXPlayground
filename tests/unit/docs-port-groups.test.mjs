// js/docs/port-groups.js: tabs, "See all" lists and translation tables on node pages.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
const window = {};
vm.runInNewContext(read('js', 'docs', 'port-groups.js'), { window });
const G = window.MtlxDocsPortGroups;
const nodes = JSON.parse(read('js', 'gen', 'nodelib-index.json')).nodes;
const isOut = (n) => /^out/.test(n);
const brief = (groups) => Array.from(groups, (g) => g.label + ': ' + g.names.join(' '));
const names = (n) => Array.from({ length: n }, (_, i) => 'p' + i);

test('grouped ports: one group per folder in library order, then outputs', () => {
  const groups = G.groupPorts(['a', 'c', 'b', 'out'], { a: 'Base', b: 'Base', c: 'Coat' }, isOut);
  assert.deepEqual(brief(groups), ['Base: a b', 'Coat: c', 'Outputs: out']);
});

test('ports without a folder are kept: "General" when they lead, "Other" after a group', () => {
  assert.deepEqual(brief(G.groupPorts(['a', 'b', 'c', 'out'], { b: 'Base' }, isOut)), ['General: a', 'Base: b', 'Other: c', 'Outputs: out']);
});

test('grouped: 8 ports show at once under headings, 9 get tabs', () => {
  const folders = { p0: 'Base', p1: 'Coat' };
  const small = G.portView(names(8), folders, isOut);
  assert.equal(small.mode, 'headings');
  assert.deepEqual(Array.from(small.groups, (g) => g.label), ['Base', 'Coat', 'Other']);
  assert.equal(G.portView(names(9), folders, isOut).mode, 'tabs');
});

test('ungrouped: 8 ports show at once, 9 show the first 6', () => {
  assert.deepEqual([G.portView(names(8), null, isOut).mode, G.portView(names(8), null, isOut).groups.length], ['plain', 1]);
  const v = G.portView(names(9), null, isOut);
  assert.equal(v.mode, 'list');
  assert.deepEqual(Array.from(v.groups, (g) => g.names.length), [6, 3]);
});

test('translation nodes: every port lands in a group of its model, none dropped', () => {
  const found = Object.keys(nodes).filter((n) => G.translationModels(n, nodes));
  assert.deepEqual(found.sort(), ['open_pbr_surface_to_standard_surface', 'standard_surface_to_UsdPreviewSurface',
    'standard_surface_to_gltf_pbr', 'standard_surface_to_open_pbr_surface']);
  for (const name of found) {
    const table = nodes[name].autoTables[0];
    const out = (n) => table.outputs.includes(n);
    const sides = G.translationTables(table, G.translationModels(name, nodes), nodes, out);
    const kept = [...sides].flatMap((s) => {
      const v = G.portView(Object.keys(s.table.ports), s.folderOf, (n) => s.table.outputs.includes(n));
      // UsdPreviewSurface has no folders: its 9 ports follow the ungrouped rules.
      if (s.model === 'UsdPreviewSurface') assert.equal(v.mode, 'list');
      else {
        assert.equal(v.mode, 'tabs', name + ' ' + s.title);
        assert.ok(!v.groups.some((g) => ['Other', 'General', 'Outputs'].includes(g.label)), name + ' ' + s.title);
      }
      return [...v.groups].flatMap((g) => [...g.names]);
    });
    assert.deepEqual(kept.sort(), Object.keys(table.ports).sort());
  }
});

test('a translation port its model does not have goes to "Other"', () => {
  const fake = { a: { specFolders: { x: 'Base' } }, b: { specFolders: { y: 'Coat' } }, a_to_b: {} };
  const table = { ports: { x: {}, extra: {}, y_out: {}, odd_out: {} } };
  const models = G.translationModels('a_to_b', fake);
  assert.deepEqual({ ...models }, { source: 'a', target: 'b' });
  const [inputs, outputs] = G.translationTables(table, models, fake, (n) => /_out$/.test(n));
  const groups = (s) => brief(G.groupPorts(Object.keys(s.table.ports), s.folderOf, (n) => s.table.outputs.includes(n)));
  assert.deepEqual(groups(inputs), ['Base: x', 'Other: extra']);
  assert.deepEqual(groups(outputs), ['Coat: y_out', 'Other: odd_out']);
  assert.equal(G.translationModels('a_to_c', fake), null);
});

test('tab rows: 1 to 12 tabs over 1 to 4 rows, sizes in order and within one of each other', () => {
  for (let count = 1; count <= 12; count++) {
    for (let rows = 1; rows <= 4; rows++) {
      const sizes = [...G.splitRows(count, rows)];
      assert.equal(sizes.length, Math.min(rows, count));
      assert.equal(sizes.reduce((a, b) => a + b, 0), count);
      assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `${count} over ${rows}`);
      assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a));
    }
  }
  assert.deepEqual([...G.splitRows(10, 2)], [5, 5]);
  assert.deepEqual([...G.splitRows(11, 2)], [6, 5]);
});

test('the fewest rows where every label fits', () => {
  assert.equal(G.fitRows([100, 100, 100, 100], 400), 1);
  assert.equal(G.fitRows([100, 100, 100, 100], 399), 2);
  // Tabs share their row's width evenly, so one long label sets it for its row only.
  assert.equal(G.fitRows([150, 60, 60, 60], 330), 2);
  assert.equal(G.fitRows([500, 60], 300), 2);
  assert.equal(G.fitRows([80], 300), 1);
});
