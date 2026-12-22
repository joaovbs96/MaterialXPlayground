// js/docs/xml-snippet.js: the node page's "Copy XML" element, built from
// the committed nodelib-index data and parsed back as XML to check it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);
const xmlParserXo = require('xml-parser-xo');
const parseXml = xmlParserXo.default || xmlParserXo;
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'docs', 'xml-snippet.js'), 'utf8'), { window });
const { buildNodeXml } = window.MtlxDocsXmlSnippet;
const gen = JSON.parse(fs.readFileSync(path.join(ROOT, 'js', 'gen', 'nodelib-index.json'), 'utf8'));

const sig = (category, type) => {
  const group = gen.nodes[category].sigGroups.find((g) => g.type === type);
  assert.ok(group, `${category} has a ${type} signature`);
  return { group, version: group.versions.find((v) => v.isDefaultVersion) || group.versions[0] };
};
// Root element as { tag: attributes + input: [attributes...] }, so a
// malformed snippet fails to parse instead of passing a regex.
const parse = (xml) => {
  const root = parseXml(xml).root;
  const el = { ...root.attributes, input: (root.children || []).filter((c) => c.type === 'Element' && c.name === 'input').map((c) => c.attributes) };
  return { [root.name]: el };
};
const inputsOf = (el) => el.input;

test('single-output node: typed by its output, one input per default', () => {
  const { group, version } = sig('noise2d', 'float');
  const xml = buildNodeXml('noise2d', group, version);
  const el = parse(xml).noise2d;
  assert.equal(el.name, 'noise2d1');
  assert.equal(el.type, 'float');
  assert.deepEqual(inputsOf(el).map((i) => [i.name, i.type, i.value]), [['amplitude', 'float', '1.0'], ['pivot', 'float', '0.0']]);
  // texcoord has a defaultgeomprop, no value: an instance leaves it out.
  assert.ok(!/texcoord/.test(xml));
});

test('multi-output node: type multioutput, outputs listed, nodedef pinned when ambiguous', () => {
  const { group, version } = sig('separate3', 'multioutput');
  const xml = buildNodeXml('separate3', group, version);
  const el = parse(xml).separate3;
  assert.equal(el.type, 'multioutput');
  assert.equal(el.name, 'separate3_1');
  assert.equal(el.nodedef, version.name);
  assert.match(xml, /<!-- outputs: outr \(float\), outg \(float\), outb \(float\) -->/);
  assert.ok(!/<output/.test(xml));
});

test('color3 default keeps its comma-separated value', () => {
  const { group, version } = sig('standard_surface', 'surfaceshader');
  const el = parse(buildNodeXml('standard_surface', group, version)).standard_surface;
  const base = inputsOf(el).find((i) => i.name === 'base_color');
  assert.deepEqual([base.type, base.value], ['color3', version.defaults.base_color]);
  assert.match(base.value, /^[\d.]+, [\d.]+, [\d.]+$/);
});

test('filename input: empty default omitted, a real default escaped', () => {
  const { group, version } = sig('image', 'color3');
  assert.ok(!/name="file"/.test(buildNodeXml('image', group, version)));
  const withFile = { ...version, defaults: { ...version.defaults, file: 'tex/a&b <1>"x".png' } };
  const xml = buildNodeXml('image', group, withFile);
  assert.match(xml, /<input name="file" type="filename" value="tex\/a&amp;b &lt;1&gt;&quot;x&quot;\.png" \/>/);
  assert.equal(inputsOf(parse(xml).image).find((i) => i.name === 'file').value, 'tex/a&amp;b &lt;1&gt;&quot;x&quot;.png');
});

test('uniform inputs are written like any input, without a uniform attribute', () => {
  const defs = fs.readFileSync(path.join(ROOT, 'libraries', 'stdlib', 'stdlib_defs.mtlx'), 'utf8');
  const nd = defs.slice(defs.indexOf('<nodedef name="ND_image_color3"'), defs.indexOf('</nodedef>', defs.indexOf('<nodedef name="ND_image_color3"')));
  assert.match(nd, /name="uaddressmode"[^>]*uniform="true"/);
  const { group, version } = sig('image', 'color3');
  const xml = buildNodeXml('image', group, version);
  assert.match(xml, /<input name="uaddressmode" type="string" value="periodic" \/>/);
  assert.match(xml, /<input name="filtertype" type="string" value="linear" \/>/);
  assert.ok(!/uniform=/.test(xml));
});

test('a node without defaults is a self-closing element', () => {
  const { group, version } = sig('position', 'vector3');
  const xml = buildNodeXml('position', group, { ...version, defaults: {} });
  assert.equal(xml, '<position name="position1" type="vector3" />');
});
