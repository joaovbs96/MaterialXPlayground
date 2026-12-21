// js/docs/translation-eval.js on the committed translation trees (js/gen/nodelib-translations.json):
// hand-computed outputs for each translation graph, plus the formula and comment extraction.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { formatExpr, extractTranslation } from '../../scripts/lib/translation-tables.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'docs', 'translation-eval.js'), 'utf8'), { window });
const E = window.MtlxDocsTranslationEval;
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'js', 'gen', 'nodelib-translations.json'), 'utf8'));

// Output `target` of translation `id` with the nodedef defaults overridden by `over`.
const run = (id, target, over = {}) => {
  const t = data.translations[id];
  const row = t.rows.find((r) => r.target === target);
  assert.ok(row, id + ' has ' + target);
  const r = E.evaluateRow(row, { ...E.defaultEnv(t.inputs), ...over });
  return r.error ? r : JSON.parse(JSON.stringify(r.value));
};
const near = (got, want, msg) => {
  const g = [].concat(got), w = [].concat(want);
  assert.equal(g.length, w.length, msg);
  g.forEach((v, i) => assert.ok(Math.abs(v - w[i]) < 1e-6, msg + ': ' + JSON.stringify(got) + ' vs ' + JSON.stringify(want)));
};

test('standard_surface to open_pbr_surface', () => {
  const id = 'standard_surface_to_open_pbr_surface';
  near(run(id, 'base_color', { base_color: [0.8, 0.8, 0.8], coat: 0.5, coat_color: [1, 0, 0] }), [0.8, 0.4, 0.4], 'base_color tinted by half a red coat');
  near(run(id, 'specular_weight', { metalness: 1, specular: 0.3 }), 1, 'metals keep full specular');
  near(run(id, 'specular_weight', { metalness: 0, specular: 0.3 }), 0.3, 'dielectrics pass specular');
  near(run(id, 'thin_film_thickness', { thin_film_thickness: 500 }), 0.5, 'nanometres to micrometres');
  near(run(id, 'thin_film_weight', { thin_film_thickness: 0 }), 0, 'no film');
  near(run(id, 'fuzz_roughness', { sheen_roughness: 0.5 }), Math.pow(0.5, 0.4), 'fuzz roughness');
  near(run(id, 'base_weight', { base: 0.7 }), 0.7, 'direct pass-through');
});

test('open_pbr_surface to standard_surface', () => {
  const id = 'open_pbr_surface_to_standard_surface';
  near(run(id, 'sheen_roughness', { fuzz_roughness: 0.5 }), Math.pow(0.5, 2.5), 'sheen roughness');
  near(run(id, 'thin_film_thickness', { thin_film_weight: 1, thin_film_thickness: 0.5 }), 500, 'micrometres to nanometres');
  near(run(id, 'thin_film_thickness', { thin_film_weight: 0, thin_film_thickness: 0.5 }), 0, 'no film weight, no thickness');
  near(run(id, 'specular_roughness', { specular_roughness: 0.2, coat_roughness: 0.6, coat_weight: 0.5 }), 0.4, 'roughness mixed toward the coat');
  near(run(id, 'opacity', { geometry_opacity: 0.25 }), [0.25, 0.25, 0.25], 'scalar opacity to colour');
  near(run(id, 'coat_affect_roughness'), 1, 'fixed value');
});

test('standard_surface to gltf_pbr', () => {
  const id = 'standard_surface_to_gltf_pbr';
  near(run(id, 'dispersion', { transmission_dispersion: 10 }), 2, 'Abbe number to glTF dispersion');
  near(run(id, 'dispersion', { transmission_dispersion: 0 }), 0, 'no dispersion');
  near(run(id, 'sheen_roughness', { sheen: 1, sheen_roughness: 0.25 }), 0.5, 'sheen roughness square root');
  near(run(id, 'roughness', { specular_roughness: 0.5, specular_anisotropy: 0 }), 0.5, 'isotropic roughness round trip');
  // anisotropy 0.5: aspect sqrt(0.5), alpha_y = 0.25 * sqrt(0.5), roughness = sqrt(alpha_y).
  near(run(id, 'roughness', { specular_roughness: 0.5, specular_anisotropy: 0.5 }), Math.sqrt(0.25 * Math.sqrt(0.5)), 'anisotropic roughness');
  near(run(id, 'anisotropy_rotation', { specular_rotation: 0.25 }), 0.25 * -6.283, 'rotation in radians (the graph uses -6.283)');
  near(run(id, 'thickness', { thin_walled: true }), 0, 'thin walled means no thickness');
  near(run(id, 'alpha', { opacity: [1, 1, 1] }), 0.2722287 + 0.6740818 + 0.0536895, 'alpha from luminance');
});

test('standard_surface to UsdPreviewSurface', () => {
  const id = 'standard_surface_to_UsdPreviewSurface';
  near(run(id, 'opacity', { opacity: [0.3, 0.6, 0.9] }), 0.6, 'mean of the opacity channels');
  near(run(id, 'clearcoat', { coat: 0.5, coat_color: [1, 1, 0.4] }), 0.4, 'clearcoat from coat and its colour');
  near(run(id, 'emissiveColor', { emission: 2, emission_color: [1, 0.5, 0.25], coat: 0 }), [2, 1, 0.5], 'emission');
  near(run(id, 'normal'), [0, 0, 1], 'the default tangent-space normal decodes to +Z');
  const geo = E.evaluateRow({ expr: { op: 'multiply', t: 'vector3', a: { in1: { geom: 'Nworld' }, in2: { v: 2, t: 'float' } } } }, {});
  assert.match(geo.error, /geometric stream Nworld/);
  assert.match(E.evaluateRow({ expr: { op: 'noise3d', t: 'float', a: {} } }, {}).error, /noise3d node/);
});

test('formulas and upstream comments', () => {
  const v = (x) => ({ v: x, t: 'float' });
  const mul = { op: 'multiply', t: 'float', a: { in1: { op: 'add', t: 'float', a: { in1: { i: 'a' }, in2: v(1) } }, in2: { i: 'b' } } };
  assert.equal(formatExpr(mul).text, '(a + 1.0) * b');
  assert.equal(formatExpr({ op: 'mix', t: 'float', a: { bg: { i: 'a' }, fg: { i: 'b' }, mix: { i: 't' } } }).text, 'mix(a, b, t)');
  assert.equal(formatExpr({ op: 'ifgreater', t: 'float', a: { value1: { i: 'w' }, value2: v(0), in1: { i: 'x' }, in2: v(0) } }).text, 'w > 0.0 ? x : 0.0');
  assert.equal(formatExpr({ op: 'convert', t: 'color3', a: { in: { i: 'o' } } }).text, 'color3(o)');
  const xml = `<?xml version="1.0"?><materialx version="1.39">
    <nodedef name="ND_a_to_b" node="a_to_b"><input name="x" type="float" value="0.5" /><output name="p_out" type="float" /></nodedef>
    <nodegraph name="NG_a_to_b" nodedef="ND_a_to_b">
      <!-- Coat -->
      <!-- Squares the input, approximated by eye. -->
      <multiply name="m" type="float"><input name="in1" type="float" interfacename="x" /><input name="in2" type="float" interfacename="x" /></multiply>
      <output name="p_out" type="float" nodename="m" />
    </nodegraph></materialx>`;
  const t = extractTranslation(xml, { sourcePorts: ['x'], targetPorts: ['p'] });
  assert.equal(t.rows[0].formula, 'x * x');
  assert.deepEqual(t.rows[0].notes, ['Squares the input, approximated by eye.']);
  assert.deepEqual(t.inputs, [{ n: 'x', t: 'float', v: 0.5 }]);
});

test('every translated output evaluates at the defaults, with the size of its type', () => {
  for (const [id, t] of Object.entries(data.translations)) {
    const env = E.defaultEnv(t.inputs);
    for (const r of t.rows) {
      const out = E.evaluateRow(r, env);
      if (out.error) { assert.match(out.error, /^input (normal|tangent)$/, id + ' ' + r.target); continue; }
      const len = Array.isArray(out.value) ? out.value.length : 1;
      assert.equal(len, E.SIZES[r.type], id + ' ' + r.target + ' (' + r.type + ')');
    }
  }
});
