// scripts/lib/translation-tables.mjs: shading-model translation tables from
// library translation graphs, on a synthetic graph and the real OpenPBR one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { extractTranslation, formatExpr, splitTranslationName } from '../../scripts/lib/translation-tables.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const SYNTH = `<?xml version="1.0"?><materialx version="1.39">
  <nodedef name="ND_a_to_b" node="a_to_b" nodegroup="translation">
    <input name="x" type="float" value="0" /><input name="y" type="float" value="1" /><input name="z" type="float" value="1" />
    <output name="p_out" type="float" /><output name="q_out" type="float" /><output name="r_out" type="float" />
    <output name="s_out" type="float" /><output name="t_out" type="float" />
  </nodedef>
  <nodegraph name="NG_a_to_b" nodedef="ND_a_to_b">
    <dot name="d1" type="float"><input name="in" type="float" interfacename="x" /></dot>
    <dot name="d2" type="float"><input name="in" type="float" nodename="d1" /></dot>
    <multiply name="m" type="float"><input name="in1" type="float" interfacename="x" /><input name="in2" type="float" interfacename="y" /></multiply>
    <ifgreater name="g" type="float"><input name="value1" type="float" nodename="m" /><input name="value2" type="float" value="0" /><input name="in1" type="float" value="1" /><input name="in2" type="float" value="0" /></ifgreater>
    <constant name="c" type="float"><input name="value" type="float" value="0.5" /></constant>
    <output name="p_out" type="float" nodename="d2" />
    <output name="q_out" type="float" interfacename="y" />
    <output name="r_out" type="float" nodename="g" />
    <output name="s_out" type="float" nodename="c" />
    <output name="t_out" type="float" nodename="m" />
  </nodegraph>
</materialx>`;

test('direct, computed and constant rows, unmapped targets and unused sources', () => {
  const t = extractTranslation(SYNTH, { sourcePorts: ['x', 'y', 'z', 'w'], targetPorts: ['p', 'q', 'r', 's', 't', 'u'] });
  const row = (n) => t.rows.find((r) => r.target === n);
  assert.deepEqual([row('p').how, row('p').sources], ['direct', ['x']]);
  assert.deepEqual([row('q').how, row('q').sources], ['direct', ['y']]);
  assert.deepEqual([row('r').how, row('r').sources, row('r').via], ['computed', ['x', 'y'], ['ifgreater', 'multiply']]);
  assert.deepEqual([row('s').how, row('s').sources, row('s').via, row('s').value], ['constant', [], ['constant'], '0.5']);
  assert.equal(row('t').how, 'computed');
  assert.deepEqual(t.unmappedTargets, ['u']);
  assert.deepEqual(t.unusedSources, ['z', 'w']);
  assert.deepEqual([t.nodedef, t.node, t.graph], ['ND_a_to_b', 'a_to_b', 'NG_a_to_b']);
});

test('translation node names split into known models', () => {
  const models = ['standard_surface', 'open_pbr_surface', 'UsdPreviewSurface'];
  assert.deepEqual(splitTranslationName('standard_surface_to_open_pbr_surface', models), { source: 'standard_surface', target: 'open_pbr_surface' });
  assert.deepEqual(splitTranslationName('standard_surface_to_UsdPreviewSurface', models), { source: 'standard_surface', target: 'UsdPreviewSurface' });
  assert.equal(splitTranslationName('srgb_texture_to_lin_rec709', models), null);
});

test('the real standard_surface_to_open_pbr graph: base and metalness are direct, coat is computed', () => {
  const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'js', 'gen', 'nodelib-index.json'), 'utf8'));
  const ports = (m) => {
    const g = index.nodes[m].sigGroups[0];
    return Object.keys((g.versions.find((v) => v.isDefaultVersion) || g.versions[0]).inputTypes);
  };
  const xml = fs.readFileSync(path.join(ROOT, 'libraries', 'bxdf', 'translation', 'standard_surface_to_open_pbr.mtlx'), 'utf8');
  const t = extractTranslation(xml, { sourcePorts: ports('standard_surface'), targetPorts: ports('open_pbr_surface') });
  const row = (n) => t.rows.find((r) => r.target === n);
  assert.deepEqual([row('base_weight').how, row('base_weight').sources], ['direct', ['base']]);
  assert.deepEqual([row('base_metalness').how, row('base_metalness').sources], ['direct', ['metalness']]);
  assert.equal(row('coat_weight').how, 'computed');
  assert.ok(row('coat_weight').sources.includes('coat'));
  assert.ok(row('coat_weight').via.includes('ifgreater'));
  assert.ok(t.rows.every((r) => !r.unknownTarget));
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
