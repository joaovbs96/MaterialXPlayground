// The gallery "Uses node" index: the build side (scripts/lib/node-uses.mjs, with
// the shipped default WASM) and the runtime helpers in js/shared/node-uses.js.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseAllowlistExamples, galleryCatalog, authoredNodes, buildNodeUses } from '../../scripts/lib/node-uses.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'shared', 'node-uses.js'), 'utf8'), { window, URLSearchParams });
const U = window.MtlxNodeUses;

const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'js', 'gen', 'mtlx-version.json'), 'utf8')).version;
const versionDir = path.join(ROOT, 'js', 'materialx', version);
const mod = await import(pathToFileURL(path.join(versionDir, 'JsMaterialXGenShader.js')).href);
const mx = await mod.default({ locateFile: (p) => path.join(versionDir, p) });
const stdlib = mx.loadStandardLibraries(new mx.GenContext(mx.EsslShaderGenerator.create()));

test('the allowlist parse lists every gallery example, sorted by family then file', () => {
  const list = parseAllowlistExamples('!vendor/materialx/resources/Materials/Examples/B/b_glass_tinted.mtlx\r\n'
    + '!vendor/materialx/resources/Materials/Examples/B/b_glass.mtlx\n!vendor/materialx/resources/Images/x.jpg\n'
    + '!vendor/materialx/resources/Materials/Examples/A/sub/deep.mtlx\n!vendor/materialx/resources/Materials/Examples/A/a.mtlx\n');
  assert.deepEqual(list.map((e) => e.family + '/' + e.fileName), ['A/a.mtlx', 'B/b_glass.mtlx', 'B/b_glass_tinted.mtlx']);
  const real = parseAllowlistExamples(fs.readFileSync(path.join(ROOT, '.vscodeignore'), 'utf8'));
  assert.ok(real.length >= 50);
});

test('the catalog matches the gallery names and appends the playground entries', () => {
  const cat = galleryCatalog([{ family: 'OpenPbr', fileName: 'open_pbr_soap_bubble.mtlx' }], [{ id: 'p', name: 'P', docPath: 'materials/p.mtlx' }],
    { familyPrefixes: { OpenPbr: 'open_pbr_' }, familyLabels: { OpenPbr: 'OpenPBR' }, titleCase: (s) => s.toUpperCase() });
  assert.deepEqual(cat, [
    { id: 'open_pbr_soap_bubble', name: 'SOAP_BUBBLE', family: 'OpenPbr', familyLabel: 'OpenPBR', docPath: 'resources/Materials/Examples/OpenPbr/open_pbr_soap_bubble.mtlx' },
    { id: 'p', name: 'P', family: 'Playground', familyLabel: 'Playground', docPath: 'materials/p.mtlx' },
  ]);
});

test('uses = authored nodes only: library implementation internals never count', async () => {
  const xml = `<materialx version="1.39"><xi:include href="other.mtlx" />
    <nodegraph name="NG"><position name="pos" type="vector3" />
      <multiply name="scale" type="vector3"><input name="in1" type="vector3" nodename="pos" /><input name="in2" type="float" value="2" /></multiply>
      <output name="out" type="vector3" nodename="scale" /></nodegraph>
    <standard_surface name="SR" type="surfaceshader" />
    <surfacematerial name="M" type="material"><input name="surfaceshader" type="surfaceshader" nodename="SR" /></surfacematerial></materialx>`;
  const rows = await authoredNodes(mx, stdlib, xml);
  assert.deepEqual(rows.map((r) => [r.category, r.nd, r.path]).sort(), [
    ['multiply', 'ND_multiply_vector3FA', 'NG/scale'],
    ['position', 'ND_position_vector3', 'NG/pos'],
    ['standard_surface', 'ND_standard_surface_surfaceshader', 'SR'],
    ['surfacematerial', 'ND_surfacematerial', 'M'],
  ]);
});

test('the index merges includes, keeps library nodedefs only and records the first instance', async () => {
  const docs = { 'a/root.mtlx': '<xi:include href="part.mtlx" />', 'a/part.mtlx': '' };
  const nodes = {
    'a/root.mtlx': [{ category: 'image', nd: 'ND_image_color3', path: 'NG/img1' }, { category: 'image', nd: 'ND_image_color3', path: 'NG/img2' },
      { category: 'custom', nd: 'ND_custom', path: 'c' }, { category: 'unknown', nd: null, path: 'u' }],
    'a/part.mtlx': [{ category: 'image', nd: 'ND_image_float', path: 'rough' }],
  };
  const order = [];
  const { uses } = await buildNodeUses({
    materials: [{ docPath: 'a/root.mtlx' }, { docPath: 'a/part.mtlx' }],
    read: async (p) => { order.push(p); return docs[p]; },
    nodesOf: async (text) => nodes[Object.keys(docs).find((k) => docs[k] === text)],
    libraryNodeDefs: new Set(['ND_image_color3', 'ND_image_float']),
  });
  assert.deepEqual(order, ['a/root.mtlx', 'a/part.mtlx', 'a/part.mtlx']);
  assert.deepEqual(uses, { image: { ND_image_color3: [[0, 'NG/img1']], ND_image_float: [[0, 'rough'], [1, 'rough']] } });
});

test('the hash filter parses node and nd, drops malformed values and round-trips', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(U.parseUsesFilter('#!gallery?node=image&nd=ND_image_color3&q=x'))), { node: 'image', nds: ['ND_image_color3'] });
  assert.deepEqual(JSON.parse(JSON.stringify(U.parseUsesFilter('node=mix&nd=ND_mix_float&nd=ND_mix_float&nd=bad'))), { node: 'mix', nds: ['ND_mix_float'] });
  assert.equal(U.parseUsesFilter('nd=ND_image_color3').node, null);
  assert.equal(U.parseUsesFilter('node=%3Cscript%3E').node, null);
  const hash = U.usesFilterHash('mix', ['ND_mix_color3', 'ND_mix_float']);
  assert.equal(hash, '#!gallery?node=mix&nd=ND_mix_color3&nd=ND_mix_float');
  assert.deepEqual(JSON.parse(JSON.stringify(U.parseUsesFilter(hash))), { node: 'mix', nds: ['ND_mix_color3', 'ND_mix_float'] });
});

test('the seeded pick takes one per family first, then tops up without repeats', () => {
  const items = ['A', 'A', 'A', 'B', 'B', 'C', 'D', 'E', 'F', 'F'].map((family, i) => ({ id: i, family }));
  const pick = (list, seed) => U.pickPerFamily(list, 5, U.seededRandom(seed), (it) => it.family);
  assert.deepEqual(pick(items, 7).map((it) => it.id), pick(items, 7).map((it) => it.id));
  for (const seed of [1, 2, 3, 42]) {
    const got = pick(items, seed);
    assert.equal(got.length, 5);
    assert.equal(new Set(got.map((it) => it.family)).size, 5, 'six families: five distinct');
  }
  const seen = new Set();
  for (let seed = 1; seed < 40; seed++) seen.add(pick(items, seed).map((it) => it.id).join());
  assert.ok(seen.size > 5, 'different seeds give different picks');
  // Two families, seven items: both families lead, then three top-ups, no repeats.
  const two = ['A', 'A', 'A', 'A', 'A', 'B', 'B'].map((family, i) => ({ id: i, family }));
  for (const seed of [1, 5, 9]) {
    const got = pick(two, seed);
    assert.equal(got.length, 5);
    assert.equal(new Set(got.map((it) => it.id)).size, 5);
    assert.equal(got.slice(0, 2).map((it) => it.family).sort().join(), 'A,B');
  }
  // Fewer than five in total: all of them.
  assert.equal(pick(items.slice(0, 3), 1).length, 3);
  const plain = U.pickPerFamily(items, 4, U.seededRandom(3), () => null);
  assert.equal(plain.length, 4);
  assert.equal(new Set(plain.map((it) => it.id)).size, 4);
});

test('the committed index: node and per-signature filters agree', () => {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'js', 'gen', 'nodelib-gallery-uses.json'), 'utf8'));
  const all = U.materialsUsing(data, 'image', null);
  assert.ok(all.length >= 3);
  const union = new Set();
  U.usedNodeDefs(data, 'image').forEach(({ nd, count }) => {
    const one = U.materialsUsing(data, 'image', [nd]);
    assert.equal(one.length, count);
    one.forEach((h) => union.add(h.material.docPath));
  });
  assert.equal(union.size, all.length);
  // standard_surface is built from math nodes; a plain shader example uses none of them.
  const jade = data.materials.findIndex((m) => m.id === 'standard_surface_jade');
  assert.ok(!U.materialsUsing(data, 'multiply', null).some((h) => h.material === data.materials[jade]));
  assert.equal(U.materialsUsing(data, 'no_such_node', null).length, 0);
  assert.equal(U.materialsUsing(data, 'hasOwnProperty', null).length, 0);
});
