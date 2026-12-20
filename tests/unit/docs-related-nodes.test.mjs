// scripts/lib/related-nodes.mjs: the node page's Related strip generator, on
// synthetic entries and on the committed node library.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildRelated, firstSentence, FAMILIES } from '../../scripts/lib/related-nodes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Every curated family member, so the family table resolves, plus a few extras.
function syntheticEntries() {
  const entries = [];
  const seen = new Set();
  FAMILIES.forEach((f) => f.members.forEach((m) => {
    const slash = m.indexOf('/');
    const group = slash === -1 ? 'g_' + f.id : m.slice(0, slash);
    const name = slash === -1 ? m : m.slice(slash + 1);
    if (seen.has(group + '/' + name)) return;
    seen.add(group + '/' + name);
    entries.push({ lib: 'lib', group, name, desc: 'The ' + name + ' node. More text.' });
  }));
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

test('families come first, type variants rank highest, the cap is five', () => {
  const r = buildRelated(syntheticEntries());
  const noise2d = r['lib/g_noise/noise2d'].map((x) => x.name);
  assert.equal(noise2d[0], 'noise3d');
  assert.deepEqual(noise2d.slice(1), ['fractal2d', 'cellnoise2d', 'worleynoise2d', 'unifiednoise2d']);
  assert.equal(r['lib/g_noise/noise2d'][0].kind, 'variant');
  assert.ok(Object.values(r).every((list) => list.length <= 5));
  const img = r['lib/g_image/image'];
  assert.equal(img.find((x) => x.name === 'tiledimage').line, 'Adds tiling and offsetting of the image across UV space.');
  assert.equal(img.find((x) => x.name === 'tiledimage').curated, 1);
});

test('uncurated targets show their own first sentence; neighbours need a strong name match in the same group', () => {
  const r = buildRelated(syntheticEntries());
  const circle = r['lib/shapes/circle'];
  assert.deepEqual(circle.map((x) => [x.name, x.kind]), [['tiledcircles', 'variant']]);
  assert.equal(r['lib/shapes/tiledcircles'][0].line, 'A disk pattern.');
  assert.deepEqual(r['lib/xf/transformpoint'].map((x) => x.name), ['transformvector']);
  assert.equal(r['lib/xf/transformpoint'][0].kind, 'group');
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
  assert.ok(rel['stdlib/math/transformpoint'].some((x) => x.name === 'transformvector'));
});
