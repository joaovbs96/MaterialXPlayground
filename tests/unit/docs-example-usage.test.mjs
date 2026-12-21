// scripts/lib/example-usage.mjs: the Presets catalog parse and document
// scan behind the Related strip's example connections.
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
  assert.deepEqual(uses.get('mix').first, { color3: 'NG/m1', float: 'NG/m2' });
  assert.deepEqual(uses.get('standard_surface').first, { surfaceshader: 'SR' });
  assert.deepEqual(includes, ['lib.mtlx']);
});

test('scanDocument skips comments and leaves a nodegraph scope at its closing tag', () => {
  const xml = `<materialx><!-- <mix name="c1" type="float" /> -->
    <nodegraph name="A"><mix name="a1" type="color3" /></nodegraph><nodegraph name="E" />
    <mix name="r1" type="float" /></materialx>`;
  const { uses } = scanDocument(xml, new Set(['mix']));
  assert.deepEqual(uses.get('mix').first, { color3: 'A/a1', float: 'r1' });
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
  assert.deepEqual(r, { examples: [{ label: 'Look', path: 'A/look.mtlx' }], uses: { image: [[0, ['color3'], { color3: 'i1' }]] }, links: {} });
});

test('scanDocument records connections, through nodegraph outputs and per graph scope', () => {
  const xml = `<materialx>
    <nodegraph name="NG"><image name="tex" type="color3" /><multiply name="m" type="color3"><input name="in1" type="color3" nodename="tex" /></multiply>
      <output name="out" type="color3" nodename="m" /></nodegraph>
    <image name="m" type="float" />
    <standard_surface name="ss" type="surfaceshader"><input name="base_color" type="color3" nodegraph="NG" output="out" /><input name="base" type="float" nodename="m" /></standard_surface>
    <surfacematerial name="mat" type="material"><input name="surfaceshader" type="surfaceshader" nodename="ss" /></surfacematerial>
  </materialx>`;
  const { links } = scanDocument(xml, new Set(['image', 'multiply', 'standard_surface', 'surfacematerial']));
  assert.deepEqual([...links].sort(), [
    'image:color3>multiply:color3', 'image:float>standard_surface:surfaceshader',
    'multiply:color3>standard_surface:surfaceshader', 'standard_surface:surfaceshader>surfacematerial:material',
  ]);
});
