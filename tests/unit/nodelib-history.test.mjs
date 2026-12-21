// scripts/lib/nodelib-history.mjs (extraction, delta encoding, version diff)
// and js/docs/history.js (History section and filters) on synthetic libraries.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  extractNodedefs, summarizeVersion, encodeHistory, decodeHistory, serializeHistory, diffHistory, checkHistoryAgainstIndex,
  summarizeFiles, codeHash, gitBlobSha, changeKey, changePath, changeNeedle,
} from '../../scripts/lib/nodelib-history.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'docs', 'history.js'), 'utf8'), { window });
const H = window.MtlxDocsHistory;

const V1 = `<?xml version="1.0"?><materialx version="1.38">
  <nodedef name="ND_foo_float" node="foo" nodegroup="math">
    <input name="in" type="float" value="0.0" uimin="0" />
    <input name="mode" type="string" value="a" enum="a,b" />
    <input name="gone" type="float" value="1" />
    <output name="out" type="float" />
  </nodedef>
  <nodedef name="ND_foo_color3" node="foo" nodegroup="math">
    <input name="in" type="color3" value="0, 0, 0" />
    <input name="mode" type="string" value="a" enum="a,b" />
    <input name="gone" type="float" value="1" />
    <output name="out" type="color3" />
  </nodedef>
  <nodedef name="ND_old" node="old" nodegroup="math"><output name="out" type="float" /></nodedef>
</materialx>`;
const V2 = `<?xml version="1.0"?><materialx version="1.39">
  <nodedef name="ND_foo_float" node="foo" nodegroup="math">
    <input name="in" type="float" value="0.5" uimin="0" uisoftmax="2" />
    <input name="mode" type="string" value="a" enum="a,b,c" uniform="true" />
    <input name="extra" type="integer" value="3" />
    <output name="out" type="float" />
  </nodedef>
  <nodedef name="ND_foo_color3" node="foo" nodegroup="math">
    <input name="in" type="color3" value="0, 0, 0" />
    <input name="mode" type="string" value="a" enum="a,b,c" uniform="true" />
    <input name="extra" type="integer" value="3" />
    <output name="out" type="color3" />
  </nodedef>
  <nodedef name="ND_foo_vector3" node="foo" nodegroup="math" doc="Deprecated, use bar">
    <input name="in" type="vector3" value="0, 0, 0" />
    <output name="out" type="vector3" />
  </nodedef>
  <nodedef name="ND_bar_base" node="bar" nodegroup="math"><input name="a" type="float" value="1" /><output name="out" type="float" /></nodedef>
  <nodedef name="ND_bar" node="bar" nodegroup="math" version="2.0" isdefaultversion="true" inherit="ND_bar_base">
    <input name="a" type="float" value="2" /><input name="b" type="float" />
  </nodedef>
</materialx>`;

const versions = [
  { version: '1.38.0', tag: 'v1.38.0', defs: summarizeVersion(extractNodedefs(V1, 'libraries/stdlib/stdlib_defs.mtlx')) },
  { version: '1.39.0', tag: 'v1.39.0', defs: summarizeVersion(extractNodedefs(V2, 'libraries/stdlib/stdlib_defs.mtlx')) },
];

test('extraction keeps ports and hints, and resolves inherit', () => {
  const d = versions[1].defs;
  assert.deepEqual(d.ND_foo_float.in[0], { n: 'in', t: 'float', v: '0.5', min: '0', smax: '2' });
  assert.equal(d.ND_foo_float.lib, 'stdlib');
  assert.deepEqual(d.ND_bar.in.map((p) => [p.n, p.v]), [['a', '2'], ['b', undefined]]);
  assert.deepEqual(d.ND_bar.out, [{ n: 'out', t: 'float' }]);
  assert.equal(d.ND_bar.def, 1);
  assert.equal(d.ND_foo_vector3.dep, 1);
});

test('delta encoding round-trips through the committed text', () => {
  const text = serializeHistory(encodeHistory(versions, 'test'));
  const json = JSON.parse(text);
  assert.ok(json.versions[0].defs && json.versions[1].changed);
  assert.deepEqual(json.versions[1].removed, ['ND_old']);
  assert.deepEqual(decodeHistory(json).map((v) => v.defs), versions.map((v) => v.defs));
});

test('the diff lists every kind of definition change per version', () => {
  const d = diffHistory(versions);
  assert.deepEqual(d.versions, ['1.38.0', '1.39.0']);
  assert.deepEqual(d.removedNodes, ['old']);
  assert.equal(d.nodes.bar.since, '1.39.0');
  assert.equal(d.nodes.foo.since, null);
  assert.deepEqual(d.nodes.foo.sig, { ND_foo_vector3: '1.39.0' });
  const [[v, items]] = d.nodes.foo.changes;
  assert.equal(v, '1.39.0');
  const kinds = (nd) => items.filter((i) => i.nd === nd).map((i) => i.k + (i.port ? ':' + i.port : '')).sort();
  assert.deepEqual(kinds('ND_foo_float'), ['default:in', 'enum:mode', 'input-added:extra', 'input-removed:gone', 'ui:in', 'uniform:mode']);
  assert.deepEqual(kinds('ND_foo_vector3'), ['nd-added']);
  const def = items.find((i) => i.k === 'default');
  assert.deepEqual([def.old, def.new], ['0.0', '0.5']);
  assert.equal(items.find((i) => i.k === 'ui').new, 'min=0 smax=2');
  assert.deepEqual(d.nodes.bar.changes[0][1].map((i) => i.k), ['node-added']);
  assert.deepEqual(JSON.parse(JSON.stringify(d.removed)), [{ node: 'old', last: '1.38.0', lib: 'stdlib', group: 'math' }]);
});

test('History lines group identical changes across nodedefs', () => {
  const d = diffHistory(versions);
  const h = H.entryHistory({ versions: d.versions, nodes: d.nodes }, 'stdlib', 'math', 'foo', false);
  const lines = H.groupItems(h.versions[0].items);
  const extra = lines.find((l) => l.item.k === 'input-added');
  assert.deepEqual(Array.from(extra.nds).sort(), ['ND_foo_color3', 'ND_foo_float']);
  assert.deepEqual(JSON.parse(JSON.stringify(H.describe(extra))), ['Input ', { code: 'extra' }, ' added (integer, default 3)']);
  const added = lines.find((l) => l.item.k === 'nd-added');
  assert.deepEqual(JSON.parse(JSON.stringify(H.describe(added))), ['Signature added: ', '', { code: 'ND_foo_vector3' }, ' (vector3 output)']);
  const ver = H.groupItems([{ k: 'nd-added', nd: 'ND_x_100', ver: '1.0.0', type: 'surfaceshader' }])[0];
  assert.deepEqual(JSON.parse(JSON.stringify(H.describe(ver))), ['Version added: ', '', { code: 'ND_x_100' }, ' (version 1.0.0, surfaceshader output)']);
  assert.equal(H.signatureSince(h, ['ND_foo_vector3']), '1.39.0');
  assert.equal(H.signatureSince(h, ['ND_foo_float']), null);
});

test('filters: New in and Changed in per sidebar entry, homes keep their own items', () => {
  const d = diffHistory(versions);
  const changes = { versions: d.versions, nodes: d.nodes };
  const db = { stdlib: { math: { foo: {}, bar: {} } } };
  const idx = H.buildFilterIndex(changes, db, { nodes: {} });
  assert.equal(idx.get('stdlib/math/bar').since, '1.39.0');
  assert.deepEqual([...idx.get('stdlib/math/foo').changed], ['1.39.0']);
  assert.deepEqual([...idx.get('stdlib/math/bar').changed], []);
  const opts = H.filterOptions(changes, idx);
  assert.deepEqual(JSON.parse(JSON.stringify(opts)), { newIn: [{ value: '1.39.0', label: '1.39.0 (1)' }], changedIn: [{ value: '1.39.0', label: '1.39.0 (1)' }] });
  const other = H.entryHistory(changes, 'pbrlib', 'pbr', 'foo', true);
  assert.equal(other.versions.length, 0);
});

test('a same-release removed and added nodedef pair is a rename, and a second home gets its own since', () => {
  const A = `<?xml version="1.0"?><materialx version="1.38">
  <nodedef name="ND_nm" node="nm" nodegroup="math"><input name="in" type="vector3" /><input name="scale" type="float" /><input name="space" type="string" value="tangent" /><output name="out" type="vector3" /></nodedef>
  <nodedef name="ND_sw_a" node="sw" nodegroup="math"><input name="x" type="float" /><input name="y" type="float" /><output name="out" type="float" /></nodedef>
  <nodedef name="ND_cv_float_color3" node="cv" nodegroup="channel"><input name="in" type="float" /><output name="out" type="color3" /></nodedef>
</materialx>`;
  const B = `<?xml version="1.0"?><materialx version="1.39">
  <nodedef name="ND_nm_float" node="nm" nodegroup="math"><input name="in" type="vector3" /><input name="scale" type="float" /><input name="bitangent" type="vector3" /><output name="out" type="vector3" /></nodedef>
  <nodedef name="ND_sw_b" node="sw" nodegroup="math"><input name="p" type="float" /><input name="q" type="float" /><output name="out" type="float" /></nodedef>
  <nodedef name="ND_cv_float_color3" node="cv" nodegroup="channel"><input name="in" type="float" /><output name="out" type="color3" /></nodedef>
  <nodedef name="ND_cv_float_surfaceshader" node="cv" nodegroup="shader"><input name="in" type="float" /><output name="out" type="surfaceshader" /></nodedef>
</materialx>`;
  const vs = [
    { version: '1.38.0', tag: 'v1.38.0', defs: summarizeVersion(extractNodedefs(A, 'libraries/stdlib/stdlib_defs.mtlx')) },
    { version: '1.39.0', tag: 'v1.39.0', defs: summarizeVersion(extractNodedefs(B, 'libraries/stdlib/stdlib_defs.mtlx')) },
  ];
  const d = diffHistory(vs);
  assert.equal(d.nodes.nm.sig, undefined);
  assert.deepEqual(d.nodes.nm.changes[0][1].map((i) => i.k + (i.port ? ':' + i.port : '')), ['renamed', 'input-added:bitangent', 'input-removed:space']);
  assert.deepEqual(d.nodes.sw.changes[0][1].map((i) => i.k), ['nd-added', 'nd-removed']);
  const changes = { versions: d.versions, nodes: d.nodes };
  const ren = H.groupItems(H.entryHistory(changes, 'stdlib', 'math', 'nm', false).versions[0].items)[0];
  assert.deepEqual(JSON.parse(JSON.stringify(H.describe(ren))), ['Nodedef renamed ', { arrow: ['ND_nm', 'ND_nm_float'] }]);
  assert.deepEqual(d.nodes.cv.homes, { 'stdlib/channel': null, 'stdlib/shader': '1.39.0' });
  assert.equal(d.nodes.cv.sig, undefined);
  const shader = H.entryHistory(changes, 'stdlib', 'shader', 'cv', true);
  assert.equal(shader.since, '1.39.0');
  assert.deepEqual(JSON.parse(JSON.stringify(H.describe(H.groupItems(shader.versions[0].items)[0]))), ['Added to this group']);
  assert.equal(H.entryHistory(changes, 'stdlib', 'channel', 'cv', true).since, null);
  assert.equal(H.entryHistory(changes, 'stdlib', 'channel', 'cv', true).versions.length, 0);
});

test('a nodegroup move keeps the home since and the nodedef items, and each new home counts its own nodedefs', () => {
  const nd = (name, node, group, out) => `<nodedef name="${name}" node="${node}"${group ? ` nodegroup="${group}"` : ''}><input name="in" type="float" /><output name="out" type="${out}" /></nodedef>`;
  const doc = (v, body) => `<?xml version="1.0"?><materialx version="${v}">${body}</materialx>`;
  const vs = [
    ['1.38.0', doc('1.38', nd('ND_t_float', 't', '', 'float'))],
    ['1.38.5', doc('1.38', nd('ND_t_float', 't', 'texture2d', 'float') + nd('ND_t_color3', 't', 'texture2d', 'color3'))],
    ['1.39.0', doc('1.39', nd('ND_t_float', 't', 'texture2d', 'float') + nd('ND_t_color3', 't', 'texture2d', 'color3')
      + nd('ND_m_float', 'm', 'math', 'float') + nd('ND_m_bsdf', 'm', 'pbr', 'BSDF') + nd('ND_m_edf', 'm', 'pbr', 'EDF'))],
  ].map(([version, xml]) => ({ version, tag: 'v' + version, defs: summarizeVersion(extractNodedefs(xml, 'libraries/stdlib/stdlib_defs.mtlx')) }));
  const d = diffHistory(vs);
  assert.equal(d.nodes.t.homes, undefined);
  assert.deepEqual(d.nodes.t.sig, { ND_t_color3: '1.38.5' });
  assert.deepEqual(d.nodes.t.changes.find(([v]) => v === '1.38.5')[1].map((i) => i.k + ':' + (i.nd || '')).sort(), ['nd-added:ND_t_color3', 'nodegroup:ND_t_float']);
  assert.deepEqual(d.nodes.m.homes, { 'stdlib/math': '1.39.0', 'stdlib/pbr': '1.39.0' });
  const changes = { versions: d.versions, nodes: d.nodes };
  const pbr = H.entryHistory(changes, 'stdlib', 'pbr', 'm', true);
  assert.deepEqual(JSON.parse(JSON.stringify(H.describe(H.groupItems(pbr.versions[0].items)[0]))), ['Node added with 2 nodedefs']);
  assert.deepEqual(JSON.parse(JSON.stringify(H.describe(H.groupItems(H.entryHistory(changes, 'stdlib', 'math', 'm', true).versions[0].items)[0]))), ['Node added']);
});

test('a nodedef moving out of a group while a new one lands there is a signature added, not a new home', () => {
  const nd = (name, group) => `<nodedef name="${name}" node="s" nodegroup="${group}"><input name="in" type="float" /><output name="out" type="${name.endsWith('_c') ? 'color3' : 'float'}" /></nodedef>`;
  const vs = [
    ['1.38.0', nd('ND_s_a', 'math')],
    ['1.39.0', nd('ND_s_a', 'texture2d') + nd('ND_s_c', 'math')],
  ].map(([version, body]) => ({ version, tag: 'v' + version, defs: summarizeVersion(extractNodedefs(`<?xml version="1.0"?><materialx version="1.39">${body}</materialx>`, 'libraries/stdlib/stdlib_defs.mtlx')) }));
  const d = diffHistory(vs);
  const items = d.nodes.s.changes[0][1];
  assert.deepEqual(items.map((i) => i.k + ':' + (i.nd || '')).sort(), ['nd-added:ND_s_c', 'nodegroup:ND_s_a']);
  assert.ok(!items.some((i) => i.home));
  assert.deepEqual(d.nodes.s.homes, { 'stdlib/math': null, 'stdlib/texture2d': null });
});

// One release of a tiny library: a nodedef with a nodegraph, one with GLSL source in a file.
const release = ({ uiname, folder, graphValue, nodeName, glsl, oslTarget }) => {
  const defs = `<?xml version="1.0"?><materialx version="1.39">
  <nodedef name="ND_g" node="g" nodegroup="pbr"><input name="w" type="float" value="1" uiname="${uiname}" uifolder="${folder}" uiadvanced="true" /><output name="out" type="float" /></nodedef>
  <nodegraph name="NG_g" nodedef="ND_g">
    <!-- a comment -->
    <multiply name="${nodeName}" type="float"><input name="in1" type="float" interfacename="w" /><input name="in2" type="float" value="${graphValue}" /></multiply>
    <output name="out" type="float" nodename="${nodeName}" />
  </nodegraph>
  <nodedef name="ND_s" node="s" nodegroup="math"><input name="in" type="float" /><output name="out" type="float" /></nodedef>
</materialx>`;
  const impl = `<?xml version="1.0"?><materialx version="1.39">
  <implementation name="IM_s_genglsl" nodedef="ND_s" file="mx_s.glsl" function="mx_s" target="genglsl" />
  <implementation name="IM_s_osl" nodedef="ND_s" sourcecode="{{in}} * 2.0" target="${oslTarget}" />
</materialx>`;
  return summarizeFiles([
    { path: 'libraries/bxdf/g.mtlx', text: defs },
    { path: 'libraries/stdlib/genglsl/stdlib_genglsl_impl.mtlx', text: impl },
  ], new Map([['libraries/stdlib/genglsl/mx_s.glsl', codeHash(glsl)]]));
};

test('display names, folders, UI hints and implementation changes are items, with the defining file per row', () => {
  const a = release({ uiname: 'Weight', folder: 'Base', graphValue: '2', nodeName: 'm1', glsl: '// v1\nvoid mx_s(float i, out float o) { o = i * 2.0; }', oslTarget: 'osl' });
  assert.deepEqual(JSON.parse(JSON.stringify(a.ND_g.in[0])), { n: 'w', t: 'float', v: '1', adv: 'true', un: 'Weight', uf: 'Base' });
  assert.equal(a.ND_g.f, 'bxdf/g.mtlx');
  assert.deepEqual(Object.keys(a.ND_s.im), ['genglsl', 'genosl']);
  assert.equal(a.ND_s.im.genglsl[1], 'stdlib/genglsl/mx_s.glsl');
  // Renamed internal node, comment-only source edit, osl target renamed: no change.
  const same = release({ uiname: 'Weight', folder: 'Base', graphValue: '2', nodeName: 'renamed', glsl: '/* header */ void mx_s(float i, out float o)\n{\n  o = i * 2.0;\n}', oslTarget: 'genosl' });
  assert.deepEqual(same.ND_g.im, a.ND_g.im);
  assert.deepEqual(same.ND_s.im, a.ND_s.im);
  const b = release({ uiname: 'Base Weight', folder: 'Main', graphValue: '3', nodeName: 'm1', glsl: 'void mx_s(float i, out float o) { o = i * 3.0; }', oslTarget: 'genosl' });
  const d = diffHistory([{ version: '1.39.5', tag: 'v1.39.5', defs: a }, { version: '1.39.6', tag: 'v1.39.6', defs: b }]);
  const [[v, gItems, gFiles]] = d.nodes.g.changes;
  assert.equal(v, '1.39.6');
  assert.deepEqual(gFiles, ['bxdf/g.mtlx']);
  assert.deepEqual(gItems.map((i) => i.k + ':' + (i.port || i.target)).sort(), ['impl:graph', 'uifolder:w', 'uiname:w']);
  assert.ok(gItems.every((i) => i.f === undefined && i.fi === undefined && i.file === undefined));
  const changes = { versions: d.versions, nodes: d.nodes };
  const row = H.entryHistory(changes, 'bxdf', 'pbr', 'g', false).versions[0];
  const lines = H.groupItems(row.items);
  const text = (k) => JSON.parse(JSON.stringify(H.describe(lines.find((l) => l.item.k === k))));
  assert.deepEqual(text('uiname'), ['Input ', { code: 'w' }, ' display name ', { arrow: ['"Weight"', '"Base Weight"'] }]);
  assert.deepEqual(text('uifolder'), ['Input ', { code: 'w' }, ' folder ', { arrow: ['"Base"', '"Main"'] }]);
  assert.deepEqual(text('impl'), ['Implementation graph changed']);
  assert.deepEqual(JSON.parse(JSON.stringify(H.rowLinks(row))), [{ file: 'bxdf/g.mtlx', url: 'https://github.com/AcademySoftwareFoundation/MaterialX/blob/v1.39.6/libraries/bxdf/g.mtlx' }]);
  const links = JSON.parse(JSON.stringify(H.implLinks(lines.find((l) => l.item.k === 'impl'), row, '1.39.5')));
  assert.equal(links.compare.url, 'https://github.com/AcademySoftwareFoundation/MaterialX/compare/v1.39.5...v1.39.6');
  assert.equal(links.before.url, 'https://github.com/AcademySoftwareFoundation/MaterialX/blob/v1.39.5/libraries/bxdf/g.mtlx');
  const sRow = H.entryHistory(changes, 'stdlib', 'math', 's', false).versions[0];
  assert.deepEqual(sRow.items.map((i) => [i.k, i.target, i.file]), [['impl', 'genglsl', 'stdlib/genglsl/mx_s.glsl']]);
  assert.deepEqual(JSON.parse(JSON.stringify(H.describe(H.groupItems(sRow.items)[0]))), ['GLSL implementation changed']);
  assert.equal(H.implLinks(H.groupItems(sRow.items)[0], sRow, '1.39.5').compare.file, 'stdlib/genglsl/mx_s.glsl');
  assert.equal(H.implLabel('genmdl:graph'), 'MDL implementation graph');
});

test('language-specific graphs: added, changed and removed against the shared graph, identical ones silent', () => {
  const graph = (v) => `<nodegraph name="NG_x_${v}" nodedef="ND_x"><multiply name="m" type="float"><input name="in1" type="float" interfacename="w" /><input name="in2" type="float" value="${v}" /></multiply><output name="out" type="float" nodename="m" /></nodegraph>`;
  const doc = (body) => `<?xml version="1.0"?><materialx version="1.39">${body}</materialx>`;
  const rel = (version, { glsl, mdl, osl }) => {
    const files = [{ path: 'libraries/bxdf/x.mtlx', text: doc('<nodedef name="ND_x" node="x" nodegroup="pbr"><input name="w" type="float" value="1" /><output name="out" type="float" /></nodedef>' + graph(1)) }];
    if (glsl) files.push({ path: 'libraries/bxdf/genglsl/x.mtlx', text: doc(graph(glsl)) });
    if (mdl) files.push({ path: 'libraries/bxdf/genmdl/x.mtlx', text: doc(graph(mdl)) });
    if (osl) files.push({ path: 'libraries/bxdf/genosl/x.mtlx', text: doc(graph(osl)) });
    return { version, tag: 'v' + version, defs: summarizeFiles(files, new Map()) };
  };
  const vs = [rel('1.39.3', {}), rel('1.39.4', { glsl: 2, mdl: 3, osl: 1 }), rel('1.39.5', { glsl: 4, mdl: 3, osl: 1 }), rel('1.39.6', {})];
  const d = diffHistory(vs);
  const changes = { versions: d.versions, nodes: d.nodes };
  const rows = H.entryHistory(changes, 'bxdf', 'pbr', 'x', false).versions;
  const text = (v) => (rows.find((r) => r.version === v) ? Array.from(H.groupItems(rows.find((r) => r.version === v).items)).map((l) => JSON.parse(JSON.stringify(H.describe(l)))[0]) : []);
  assert.deepEqual(text('1.39.4'), ['GLSL- and MDL-specific graphs added (replace the shared graph for GLSL and MDL)']);
  assert.deepEqual(text('1.39.5'), ['GLSL-specific graph changed']);
  assert.deepEqual(text('1.39.6'), ['GLSL- and MDL-specific graphs removed (GLSL and MDL use the shared graph again)']);
  const line = H.groupItems(rows.find((r) => r.version === '1.39.4').items)[0];
  assert.deepEqual(JSON.parse(JSON.stringify(line.items.map((it) => [it.target, it.file]))), [['genglsl', 'bxdf/genglsl/x.mtlx'], ['genmdl', 'bxdf/genmdl/x.mtlx']]);
  assert.equal(H.implLinks({ item: line.items[1] }, rows.find((r) => r.version === '1.39.4'), '1.39.3').after.url, 'https://github.com/AcademySoftwareFoundation/MaterialX/blob/v1.39.4/libraries/bxdf/genmdl/x.mtlx');
  // A language graph changing together with the shared graph is covered by the shared line.
  const both = diffHistory([rel('1.39.4', { glsl: 2 }), { ...rel('1.39.5', { glsl: 5 }), defs: (() => { const r = rel('1.39.5', { glsl: 5 }).defs; r.ND_x = { ...r.ND_x, im: { ...r.ND_x.im, graph: ['changed', 'bxdf/x.mtlx'] } }; return r; })() }]);
  assert.deepEqual(both.nodes.x.changes[0][1].map((i) => i.k), ['impl']);
});

test('upstream attribution: keys, paths, needles, stored provenance and PR links', () => {
  const it = { k: 'lgraph-added', nd: 'ND_open_pbr_surface_surfaceshader', target: 'genglsl', file: 'bxdf/genglsl/open_pbr_surface.mtlx' };
  assert.equal(changeKey('1.39.4', 'open_pbr_surface', it), '1.39.4|open_pbr_surface|ND_open_pbr_surface_surfaceshader|lgraph-added|genglsl|');
  assert.equal(changePath(it, ['bxdf/open_pbr_surface.mtlx']), 'libraries/bxdf/genglsl/open_pbr_surface.mtlx');
  assert.equal(changePath({ k: 'uiname', fi: 1 }, ['a.mtlx', 'bxdf/open_pbr_surface.mtlx']), 'libraries/bxdf/open_pbr_surface.mtlx');
  assert.deepEqual(changeNeedle(it), { status: 'added' });
  assert.deepEqual(changeNeedle({ k: 'uiname', new: 'Transmission Scatter Anisotropy' }), { plus: 'uiname="Transmission Scatter Anisotropy"' });
  assert.deepEqual(changeNeedle({ k: 'node-added' }, 'open_pbr_surface'), { plus: 'node="open_pbr_surface"' });
  assert.deepEqual(changeNeedle({ k: 'impl', target: 'genglsl' }), { code: true });
  assert.equal(changeNeedle({ k: 'impl', target: 'graph' }), null);
  const prov = { commits: { '50cee47': [2539, 'Restrict optimized BSDF graphs to hardware targets (#2539)'], c86d69c: [2215, 'Refactor MDL graph'] },
    attrib: { 'k|b': ['c86d69c'], 'k|a': ['50cee47', 'c86d69c'] } };
  const text = serializeHistory(encodeHistory(versions, 'test', prov));
  const json = JSON.parse(text);
  assert.deepEqual(Object.keys(json.attrib), ['k|a', 'k|b']);
  assert.equal(serializeHistory(encodeHistory(decodeHistory(json), 'test', { commits: json.commits, attrib: json.attrib })), text);
  const line = { item: { c: ['50cee47'] }, items: [{ c: ['50cee47'] }, { c: ['c86d69c', 'abc1234'] }] };
  assert.deepEqual(JSON.parse(JSON.stringify(H.commitLinks(line, prov.commits))), [
    { sha: '50cee47', pr: 2539, title: 'Restrict optimized BSDF graphs to hardware targets (#2539)', label: '#2539', url: 'https://github.com/AcademySoftwareFoundation/MaterialX/pull/2539' },
    { sha: 'c86d69c', pr: 2215, title: 'Refactor MDL graph', label: '#2215', url: 'https://github.com/AcademySoftwareFoundation/MaterialX/pull/2215' },
    { sha: 'abc1234', pr: null, title: '', label: 'abc1234', url: 'https://github.com/AcademySoftwareFoundation/MaterialX/commit/abc1234' },
  ]);
});

test('the committed attribution matches the known open_pbr_surface pull requests', () => {
  const json = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'data', 'nodelib-history.json'), 'utf8'));
  const pr = (key) => (json.attrib[key] || []).map((sha) => json.commits[sha][0]);
  const nd = 'ND_open_pbr_surface_surfaceshader';
  assert.deepEqual(pr('1.39.4|open_pbr_surface|' + nd + '|lgraph-added|genglsl|'), [2539]);
  assert.deepEqual(pr('1.39.4|open_pbr_surface|' + nd + '|lgraph-added|genmdl|'), [2215]);
  assert.deepEqual(pr('1.39.5|open_pbr_surface|' + nd + '|lgraph-removed|genglsl|'), [2832]);
  assert.deepEqual(pr('1.39.5|open_pbr_surface|' + nd + '|lgraph-removed|genmdl|'), [2832]);
  assert.equal(json.attrib['1.39.4|open_pbr_surface|' + nd + '|lgraph-added|genglsl|'][0], '50cee47');
});

test('git blob ids match git for LF and CRLF text', () => {
  assert.equal(gitBlobSha('hello\n'), 'ce013625030ba8dba906f756967f9e9ca394464a');
  assert.equal(gitBlobSha(Buffer.from('hello\r\n')), 'ce013625030ba8dba906f756967f9e9ca394464a');
});

test('the committed history matches the committed node index', () => {
  const hist = decodeHistory(JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'data', 'nodelib-history.json'), 'utf8')));
  const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'js', 'gen', 'nodelib-index.json'), 'utf8'));
  assert.deepEqual(checkHistoryAgainstIndex(hist, index, index.meta.version), []);
  assert.ok(hist[0].version === '1.38.0' && hist.length >= 18);
});

test('splitRow: one implementation line per change and language across nodedefs, definition changes apart', () => {
  const items = [
    { k: 'impl', target: 'genosl', nd: 'ND_i_float', file: 'stdlib/genosl/mx_i_float.osl', c: ['a'] },
    { k: 'impl', target: 'genosl', nd: 'ND_i_color3', file: 'stdlib/genosl/mx_i_color3.osl', c: ['b'] },
    { k: 'impl', target: 'genglsl', nd: 'ND_i_float', file: 'stdlib/genglsl/mx_i.glsl' },
    { k: 'input-added', io: 'input', port: 'x', type: 'float', nd: 'ND_i_float' },
  ];
  const { defs, impl } = JSON.parse(JSON.stringify(H.splitRow(items)));
  assert.deepEqual(defs.map((l) => l.item.k), ['input-added']);
  assert.deepEqual(impl.map((l) => [l.item.target, l.nds.length]), [['genosl', 2], ['genglsl', 1]]);
  assert.deepEqual(JSON.parse(JSON.stringify(H.describe(impl[0]))), ['OSL implementation changed']);
  assert.deepEqual(JSON.parse(JSON.stringify(H.commitLinks(impl[0], {}).map((l) => l.sha))), ['a', 'b']);
});
