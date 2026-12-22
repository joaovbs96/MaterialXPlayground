// VS Code hover docs (vscode_extension/src/specDocs.js): shading models from
// the "# Shading Models" chapter, a regular node, cleanText, and parity with
// scripts/lib/spec-parser.js on the vendored spec files when present.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const specDocs = require('../../vscode_extension/src/specDocs.js');
const nodeSignature = require('../../vscode_extension/src/nodeSignature.js');
const P = require('../../scripts/lib/spec-parser.js');

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
P.SPEC_TAG = require('../../js/gen/mtlx-version.json').tag;

const TABLE_HEAD = [
  '|Port|Description|Type|Default|Accepted Values|',
  '|----|-----------|----|-------|---------------|',
];
const PBR_MD = [
  '# Shading Models',
  '',
  '## Shading Model Notation',
  '',
  '```',
  'surfaceshader model_name(',
  '    float input_a)',
  '```',
  '',
  '<a id="node-standard-surface"> </a>',
  '',
  '## Autodesk Standard Surface',
  '',
  'An *über-shader* for `*.mtlx` files.',
  '',
  ...TABLE_HEAD,
  '|`base`|Weight of the diffuse reflection|float|1.0|[0, 1]|',
  '|`base_color`|Color of the diffuse reflection|color3|0.8, 0.8, 0.8||',
  '|`out`|Output: the shader|surfaceshader|||',
  '',
  'Notes after the table.',
  '',
  '### Autodesk Standard Surface Shader Definition',
  '',
  '```',
  'surfaceshader standard_surface(',
  '    float base, color3 base_color)',
  '```',
  '',
  '<a id="node-open-pbr-surface"> </a>',
  '',
  '## OpenPBR Surface',
  '',
  'An open surface shading model.',
  '',
  ...TABLE_HEAD,
  '|`base_weight`|Weight of the diffuse and metallic base|float|1.0|[0, 1]|',
  '',
  '### OpenPBR Surface Shader Definition',
  '',
  '```',
  'surfaceshader open_pbr_surface(',
  '    float base_weight)',
  '```',
  '',
  '## Khronos glTF PBR',
  '',
  'Khronos model, no code signature.',
  '',
  ...TABLE_HEAD,
  '|`base_color`|Base color|color3|1, 1, 1||',
  '',
  '# Shading Translation Graphs',
  '',
].join('\n');
const STD_MD = [
  '# Texture Nodes',
  '',
  '<a id="node-image"> </a>',
  '',
  '### `image`',
  '',
  'Samples data from a single image, see [libraries](../../libraries/README.md).',
  '',
  ...TABLE_HEAD,
  '|`file`|The URI of an image file|filename|__empty__||',
  '|`out`|Output: the sampled value|color3|||',
  '',
  '<a id="node-burn"> </a>',
  '',
  '### `burn`',
  '',
  'Apply the same operator to all channels[^Ref1]:',
  '',
  '```',
  'F+B    if f+b<=1',
  'F+B(1-f)/b  if f+b>1',
  '```',
  '',
  ...TABLE_HEAD,
  '|`fg`|The foreground input stream|float|0||',
  '',
  '[^Ref1]: A citation.',
  '',
].join('\n');

// One temp repo root for the whole file: getNodeDoc keeps its first root.
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'mxpt-specdocs-'));
const SPEC = path.join(ROOT, 'vendor', 'materialx', 'documents', 'Specification');
fs.mkdirSync(SPEC, { recursive: true });
fs.writeFileSync(path.join(SPEC, 'MaterialX.StandardNodes.md'), STD_MD);
fs.writeFileSync(path.join(SPEC, 'MaterialX.PBRSpec.md'), PBR_MD);
fs.writeFileSync(path.join(SPEC, 'MaterialX.NPRSpec.md'), '# NPR\n');
test.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));
const BLOB = 'https://github.com/AcademySoftwareFoundation/MaterialX/blob/' + P.SPEC_TAG + '/';

test('hover doc: standard_surface is named by its code signature', () => {
  const doc = specDocs.getNodeDoc(ROOT, 'standard_surface');
  assert.ok(doc, 'standard_surface has a hover doc');
  assert.equal(doc.description, 'An über-shader for `*.mtlx` files.');
  assert.equal(doc.specUrl, BLOB + 'documents/Specification/MaterialX.PBRSpec.md#node-standard-surface');
  assert.deepEqual(Object.keys(doc.port_tables[0].ports), ['base', 'base_color', 'out']);
  const md = nodeSignature.renderPortsMarkdown(doc.port_tables[0]);
  assert.match(md, /- \*\*base\*\* `float` = 1\.0: Weight of the diffuse reflection/);
});

test('hover doc: open_pbr_surface, and gltf_pbr via the title fallback', () => {
  const doc = specDocs.getNodeDoc(ROOT, 'open_pbr_surface');
  assert.ok(doc, 'open_pbr_surface has a hover doc');
  assert.equal(doc.description, 'An open surface shading model.');
  assert.equal(doc.specUrl, BLOB + 'documents/Specification/MaterialX.PBRSpec.md#node-open-pbr-surface');
  assert.deepEqual(Object.keys(doc.port_tables[0].ports), ['base_weight']);
  const gltf = specDocs.getNodeDoc(ROOT, 'gltf_pbr');
  assert.equal(gltf.specUrl, BLOB + 'documents/Specification/MaterialX.PBRSpec.md#khronos-gltf-pbr');
  // The notation section has no port table, so "model_name" is not a node.
  assert.equal(specDocs.getNodeDoc(ROOT, 'model_name'), null);
});

test('hover doc: a regular node is unchanged, relative links land on the repo path', () => {
  const doc = specDocs.getNodeDoc(ROOT, 'image');
  assert.equal(doc.description, 'Samples data from a single image, see [libraries](' + BLOB + 'libraries/README.md).');
  assert.equal(doc.specUrl, BLOB + 'documents/Specification/MaterialX.StandardNodes.md#node-image');
  assert.deepEqual(doc.port_tables[0].ports.file, { description: 'The URI of an image file', type: 'filename', default: '', accepted_values: '' });
});

test('hover doc: plain fences stay code blocks, footnote markers are dropped', () => {
  const doc = specDocs.getNodeDoc(ROOT, 'burn');
  assert.equal(doc.description, 'Apply the same operator to all channels:\n\n```\nF+B    if f+b<=1\nF+B(1-f)/b  if f+b>1\n```');
});

test('cleanText keeps code span contents and strips single-asterisk emphasis', () => {
  assert.equal(specDocs.cleanText('use `*.mtlx` or `*.exr`, *not* x * y', 'MaterialX.PBRSpec.md'), 'use *.mtlx or *.exr, not x * y');
});

test('named and numeric character references decode the same on web and hover, unknown names stay literal', () => {
  const src = '(&alpha;<sub>x</sub>, &Omega;, &sigmaf; &#945; &#x3B1; &deg; &times; &le; &apos; &bogus; &amp;lt;)';
  const want = '(\u03B1<sub>x</sub>, \u03A9, \u03C2 \u03B1 \u03B1 \u00B0 \u00D7 \u2264 \' &bogus; &lt;)';
  assert.equal(P.cleanText(src), want);
  assert.equal(specDocs.cleanText(src, 'MaterialX.PBRSpec.md'), want);
});

test('out-of-range and surrogate numeric references stay literal on web and hover', () => {
  const src = 'a &#x110000; b &#55296; c &#99999999999; d &#65;';
  assert.equal(P.cleanText(src), 'a &#x110000; b &#55296; c &#99999999999; d A');
  assert.equal(specDocs.cleanText(src, 'MaterialX.PBRSpec.md'), 'a &#x110000; b &#55296; c &#99999999999; d A');
});

test('keepCode keeps code-span backticks on web and hover, default strips them', () => {
  const src = 'set `useSpecularWorkflow` to *1*';
  assert.equal(P.cleanText(src, true), 'set `useSpecularWorkflow` to 1');
  assert.equal(specDocs.cleanText(src, 'MaterialX.PBRSpec.md', true), 'set `useSpecularWorkflow` to 1');
  assert.equal(P.cleanText(src), 'set useSpecularWorkflow to 1');
});

// Hovers keep plain fences as code blocks and drop footnote markers; fold
// both sides to spec-parser.js's one-line form before comparing.
const FENCE_RE = /```\n([\s\S]*?)\n```/g;
const norm = (v) => String(v).replace(/\s*\[\^[^\]\s]+\]/g, '')
  .replace(FENCE_RE, (m, body) => body.split('\n').map((l) => l.trim()).filter(Boolean).join(' '));
const normEntry = (e) => ({
  description: norm(e.description), anchor: e.anchor,
  port_tables: e.port_tables.map((t) => ({ headers: t.headers, ports: Object.fromEntries(Object.entries(t.ports)
    .map(([p, row]) => [p, Object.fromEntries(Object.entries(row).map(([k, v]) => [k, norm(v)]))])) })),
});
const assertParity = (text, file) => {
  const web = P.parseMdDocs(text, file);
  const hover = specDocs.parseSpecFile(text, file);
  for (const n of new Set([...Object.keys(web), ...Object.keys(hover)])) {
    const want = (web[n] || []).filter((e) => e.description || e.port_tables.length).map(normEntry);
    assert.deepEqual((hover[n] || []).map(normEntry), want, file + ': ' + n);
  }
  return Object.keys(hover);
};

test('parity with spec-parser.js on the inline fixtures (no vendor, no network)', () => {
  const pbr = assertParity(PBR_MD, 'MaterialX.PBRSpec.md');
  const std = assertParity(STD_MD, 'MaterialX.StandardNodes.md');
  assert.deepEqual(pbr.sort(), ['gltf_pbr', 'open_pbr_surface', 'standard_surface']);
  assert.deepEqual(std.sort(), ['burn', 'image']);
});

const VENDOR_SPEC = path.join(REPO_ROOT, 'vendor', 'materialx', 'documents', 'Specification');
const FILES = ['MaterialX.StandardNodes.md', 'MaterialX.PBRSpec.md', 'MaterialX.NPRSpec.md'];
const haveVendor = FILES.every((f) => fs.existsSync(path.join(VENDOR_SPEC, f)));

test('parity with spec-parser.js on the vendored spec files', { skip: !haveVendor && 'vendor/materialx spec files not present' }, () => {
  const names = new Set();
  for (const f of FILES) {
    assertParity(fs.readFileSync(path.join(VENDOR_SPEC, f), 'utf8'), f).forEach((n) => names.add(n));
  }
  for (const n of ['standard_surface', 'open_pbr_surface', 'gltf_pbr', 'UsdPreviewSurface', 'image']) {
    assert.ok(names.has(n), n + ' parsed from the vendored spec');
  }
});
