// scripts/lib/example-usage.mjs: the "Used in examples" catalog parse and
// document scan behind js/gen/nodelib-examples.json.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parsePresetCatalog, scanDocument, buildExampleUsage } from '../../scripts/lib/example-usage.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('the Presets catalog in mtlx-ui.jsx parses completely', () => {
  const cat = parsePresetCatalog(fs.readFileSync(path.join(ROOT, 'js', 'shared', 'mtlx-ui.jsx'), 'utf8'));
  assert.ok(cat.length >= 15);
  assert.ok(cat.every((e) => e.label && (e.path || e.src)));
  assert.ok(cat.some((e) => e.path === 'StandardSurface/standard_surface_jade.mtlx'));
});

test('scanDocument records node types, the first instance and includes', () => {
  const xml = `<materialx version="1.39"><xi:include href="lib.mtlx" />
    <nodegraph name="NG"><mix name="m1" type="color3" /><mix name="m2" type="float" /><input name="x" type="float" /></nodegraph>
    <standard_surface name="SR" type="surfaceshader" /><unknown name="u" type="float" /></materialx>`;
  const { uses, includes } = scanDocument(xml, new Set(['mix', 'standard_surface']));
  assert.deepEqual([...uses.keys()].sort(), ['mix', 'standard_surface']);
  assert.deepEqual([...uses.get('mix').types].sort(), ['color3', 'float']);
  assert.equal(uses.get('mix').first, 'm1');
  assert.deepEqual(includes, ['lib.mtlx']);
});

test('buildExampleUsage follows relative includes and indexes each example once', async () => {
  const files = {
    'A/look.mtlx': '<materialx><xi:include href="mat.mtlx" /><look name="L" /></materialx>',
    'A/mat.mtlx': '<materialx><image name="i1" type="color3" /></materialx>',
  };
  const r = await buildExampleUsage({
    catalog: [{ label: 'Look', path: 'A/look.mtlx' }],
    known: new Set(['image']),
    read: async (kind, rel) => files[rel],
  });
  assert.deepEqual(r, { examples: [{ label: 'Look', path: 'A/look.mtlx' }], uses: { image: [[0, ['color3'], 'i1']] } });
});
