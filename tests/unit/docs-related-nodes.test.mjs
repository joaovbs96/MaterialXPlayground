// scripts/lib/related-nodes.mjs: the node page's Related strip generator, on
// synthetic entries and on the committed node library.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildRelated, firstSentence, FAMILIES, USED_WITH } from '../../scripts/lib/related-nodes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Every curated family member, so the family table resolves, plus a few extras.
function syntheticEntries() {
  const entries = [];
  const seen = new Set();
  FAMILIES.forEach((f) => f.members.forEach((m) => {
    const slash = m.indexOf('/');
    const group = slash === -1 ? 'g_' + f.id : m.slice(0, slash);
    const name = slash === -1 ? m : m.slice(slash + 1);
    // A name in several families gets one entry, in its first family's group.
    const id = slash === -1 ? name : group + '/' + name;
    if (seen.has(id)) return;
    seen.add(id);
    entries.push({ lib: 'lib', group, name, desc: 'The ' + name + ' node. More text.' });
  }));
  USED_WITH.flat().filter((n) => !entries.some((e) => e.name === n)).forEach((name) => entries.push({ lib: 'lib', group: 'used', name, desc: '' }));
  entries.push({ lib: 'lib', group: 'shapes', name: 'circle', desc: 'A [disk](https://x) pattern[^1]. Second.' });
  entries.push({ lib: 'lib', group: 'shapes', name: 'tiledcircles', desc: '' });
  entries.push({ lib: 'lib', group: 'xf', name: 'transformpoint', desc: 'Point.' });
  entries.push({ lib: 'lib', group: 'xf', name: 'transformvector', desc: 'Vector.' });
  entries.push({ lib: 'lib', group: 'other', name: 'transformnormal', desc: 'Elsewhere.' });
  return entries;
}

test('firstSentence strips links and footnotes and stops at the first sentence', () => {
  assert.equal(firstSentence('A [disk](https://x) pattern[^1]. Second.'), 'A disk pattern.');
  assert.equal(firstSentence('No documentation available.'), '');
  assert.equal(firstSentence('Uses `in1` e.g. here. Then.'), 'Uses `in1` e.g. here.');
});

test('2D/3D twins first, then the family; per-group caps', () => {
  const r = buildRelated(syntheticEntries());
  const noise2d = r['lib/g_noise/noise2d'];
  assert.deepEqual(noise2d.map((x) => [x.name, x.kind]), [['noise3d', 'variant'], ['fractal2d', 'family'], ['cellnoise2d', 'family'], ['worleynoise2d', 'family'], ['unifiednoise2d', 'family']]);
  assert.ok(Object.values(r).every((list) => list.filter((x) => x.kind === 'family').length <= 4));
  const img = r['lib/g_image/image'];
  assert.equal(img.find((x) => x.name === 'tiledimage').line, 'Adds tiling and offsetting of the image across UV space.');
  assert.equal(img.find((x) => x.name === 'tiledimage').curated, 1);
});

test('without a curated family: tiled variants, two spec neighbours in sections of four or fewer, no nodegroup fallback', () => {
  const entries = syntheticEntries();
  entries.push(...['a1', 'a2', 'a3', 'a4'].map((name) => ({ lib: 'lib', group: 'small', name, desc: '', section: 'Small Nodes' })));
  entries.push(...['b1', 'b2', 'b3', 'b4', 'b5'].map((name) => ({ lib: 'lib', group: 'big', name, desc: '', section: 'Big Nodes' })));
  entries.push(...['c1', 'c2'].map((name) => ({ lib: 'lib', group: 'conv', name, desc: '', section: 'Convolution Nodes' })));
  const r = buildRelated(entries);
  assert.equal(r['lib/conv/c1'], undefined);
  assert.deepEqual(r['lib/shapes/circle'].map((x) => [x.name, x.kind]), [['tiledcircles', 'family']]);
  assert.equal(r['lib/shapes/tiledcircles'][0].line, 'A disk pattern.');
  assert.deepEqual(r['lib/small/a2'].map((x) => [x.name, x.kind]), [['a3', 'nearby'], ['a1', 'nearby']]);
  assert.equal(r['lib/big/b3'], undefined);
  assert.equal(r['lib/xf/transformpoint'], undefined);
});

test('often connected needs three examples and skips hubs; translations list the partner models', () => {
  const entries = syntheticEntries();
  const homeOf = (name) => { const [g, n] = name.includes('/') ? name.split('/') : [null, name]; const e = entries.find((x) => x.name === n && (!g || x.group === g)); return e ? e.lib + '/' + e.group + '/' + e.name : null; };
  const links = {
    'image:color3>standard_surface:surfaceshader': [0, 3], 'image:float>standard_surface:surfaceshader': [3, 5],
    'noise2d:float>standard_surface:surfaceshader': [1, 1, 2], 'math/multiply:float>standard_surface:surfaceshader': [1, 2, 3, 4],
  };
  const translations = { models: { standard_surface: [{ id: 'standard_surface_to_gltf_pbr', dir: 'to', other: 'gltf_pbr' }] }, translations: {} };
  const r = buildRelated(entries, { links, homeOf, translations });
  const ss = r['lib/g_shading-models/standard_surface'];
  // Union over type pairs: image reaches 3 examples, noise2d only 2; multiply is a hub.
  assert.deepEqual(ss.filter((x) => x.kind === 'often').map((x) => [x.name, x.n]), [['image', 3]]);
  assert.deepEqual(ss.filter((x) => x.kind === 'translates').map((x) => x.name), ['gltf_pbr']);
  assert.ok(!ss.some((x) => x.kind === 'family' && x.name === 'gltf_pbr'));
  assert.equal(ss[ss.length - 1].kind, 'translates');
  assert.ok(r['lib/g_image/image'].some((x) => x.kind === 'often' && x.name === 'standard_surface'));
});

test('names filed in several groups resolve per group', () => {
  const r = buildRelated(syntheticEntries());
  assert.ok(r['lib/compositing/mix'].some((x) => x.name === 'over'));
  assert.ok(r['lib/pbr/mix'].some((x) => x.name === 'layer'));
  assert.ok(!r['lib/pbr/mix'].some((x) => x.name === 'over'));
});

test('the committed Related data covers the common families', () => {
  const rel = JSON.parse(fs.readFileSync(path.join(ROOT, 'js', 'gen', 'nodelib-related.json'), 'utf8'));
  assert.ok(rel['stdlib/texture2d/image'].some((x) => x.name === 'hextiledimage'));
  assert.ok(rel['bxdf/pbr/standard_surface'].some((x) => x.name === 'open_pbr_surface'));
  assert.ok(rel['pbrlib/pbr/mix'].some((x) => x.name === 'layer'));
  assert.ok(!(rel['stdlib/math/normalize'] || []).some((x) => x.name === 'normalmap'));
  assert.ok(!rel['stdlib/math/invertmatrix'].some((x) => x.name === 'invert'));
  assert.ok(rel['stdlib/math/sqrt'].some((x) => x.name === 'power'));
  assert.ok(rel['bxdf/texture2d/UsdUVTexture'].some((x) => x.name === 'image'));
  assert.ok(!(rel['stdlib/math/multiply'] || []).some((x) => x.kind === 'often'));
  assert.ok(rel['bxdf/pbr/standard_surface'].some((x) => x.kind === 'translates' && x.name === 'gltf_pbr'));
  assert.ok(rel['bxdf/pbr/standard_surface'].some((x) => x.kind === 'often' && x.name === 'surfacematerial'));
  assert.ok(Object.keys(rel).length >= 180);
  assert.ok(rel['bxdf/lama/pbr/LamaLayer'].some((x) => x.name === 'LamaMix'));
  // Same colour space first.
  assert.deepEqual(rel['cmlib/colortransform/lin_displayp3_to_lin_rec709'][0].name, 'srgb_displayp3_to_lin_rec709');
});

test('every curated family member is listed as a target on at least one page', () => {
  const rel = JSON.parse(fs.readFileSync(path.join(ROOT, 'js', 'gen', 'nodelib-related.json'), 'utf8'));
  const targets = new Set(Object.values(rel).flat().map((r) => r.group + '/' + r.name).concat(Object.values(rel).flat().map((r) => r.name)));
  const missing = FAMILIES.flatMap((f) => f.members).filter((m) => !targets.has(m));
  assert.deepEqual(missing, []);
  // No spec-less nodegroup fallback: the OpenPBR helper is not paired with disney_principled.
  assert.ok(!(rel['bxdf/pbr/open_pbr_anisotropy'] || []).some((x) => x.name === 'disney_principled'));
  assert.deepEqual(rel['pbrlib/pbr/displacement'].map((x) => [x.name, x.kind]), [['surfacematerial', 'usedwith']]);
  assert.deepEqual(rel['stdlib/channel/combine3'].map((x) => x.name).slice(0, 1), ['separate3']);
});
