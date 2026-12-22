// buildPreviewRenderable (js/graph/mtlx-preview-build.js) against the shipped default WASM: a document
// nodegraph named like a library nodegraph must preview its own interface values, not the library graph's.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const context = {};
context.globalThis = context;
vm.createContext(context);
for (const f of ['js/shared/mtlx-gen-core.js', 'js/graph/mtlx-preview-build.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), context, { filename: f });
}
const { vecToArray } = context.MtlxGenCore;
const { parseMtlxDocumentWith, buildPreviewRenderable } = context.MtlxPreviewBuild;

const defaultVersion = JSON.parse(fs.readFileSync(path.join(root, 'js/gen/mtlx-version.json'), 'utf8')).version;
const versionDir = path.join(root, 'js/materialx', defaultVersion);
const mod = await import(pathToFileURL(path.join(versionDir, 'JsMaterialXGenShader.js')).href);
const mx = await mod.default({ locateFile: (p) => path.join(versionDir, p) });
const gen = mx.EsslShaderGenerator.create();
const stdlib = mx.loadStandardLibraries(new mx.GenContext(gen));

const LIBRARY_GRAPH = 'NG_open_pbr_surface_to_standard_surface';
assert.ok(stdlib.getNodeGraph(LIBRARY_GRAPH), 'the library defines the clashing nodegraph');

// mix(fg = b, bg = a, mix = m) with m = 0 is a = 0.3 grey; the root multiply reads the graph by name.
const docXml = (ng) => `<?xml version="1.0"?>
<materialx version="1.39">
  <nodegraph name="${ng}">
    <input name="a" type="color3" value="0.3, 0.3, 0.3"/>
    <input name="b" type="color3" value="0, 0, 0"/>
    <input name="m" type="float" value="0"/>
    <mix name="mix1" type="color3">
      <input name="fg" type="color3" interfacename="b"/>
      <input name="bg" type="color3" interfacename="a"/>
      <input name="mix" type="float" interfacename="m"/>
    </mix>
    <output name="out" type="color3" nodename="mix1"/>
  </nodegraph>
  <multiply name="root1" type="color3">
    <input name="in1" type="color3" nodegraph="${ng}" output="out"/>
    <input name="in2" type="color3" value="1, 1, 1"/>
  </multiply>
</materialx>`;

// Value of the mix node's bg uniform in a fresh generation of the target's preview, or null.
const mixBackground = async (ng, target) => {
  const parsed = await parseMtlxDocumentWith(mx, stdlib, docXml(ng));
  const built = buildPreviewRenderable(parsed, target, {});
  assert.ok(built.renderable, built.notice || 'a renderable is built');
  let value = null;
  try {
    const shader = gen.generate('probe', built.renderable, new mx.GenContext(gen));
    const blocks = shader.getStage('pixel').getUniformBlocks();
    for (const k of Object.keys(blocks)) {
      for (let i = 0; i < blocks[k].size(); i++) {
        const v = blocks[k].get(i);
        if (v.getVariable() === 'mix1_bg' && v.getValue()) value = v.getValue().getValueString();
      }
    }
  } finally {
    built.cleanup();
  }
  const graphs = vecToArray(parsed.doc.getChildren()).filter((el) => el.getCategory() === 'nodegraph').map((el) => el.getName());
  assert.deepEqual(graphs, [ng], 'cleanup restores the document graph name');
  assert.equal(parsed.doc.getNode('root1').getInput('in1').getAttribute('nodegraph'), ng, 'cleanup restores the link');
  return value;
};

for (const ng of ['my_graph', LIBRARY_GRAPH]) {
  test(`previews inside ${ng} read the document's interface values`, async () => {
    assert.equal(await mixBackground(ng, { id: 'n:mix1', scope: ng }), '0.3, 0.3, 0.3');
    assert.equal(await mixBackground(ng, { id: 'o:out', scope: ng }), '0.3, 0.3, 0.3');
    assert.equal(await mixBackground(ng, { id: 'g:' + ng }), '0.3, 0.3, 0.3');
    assert.equal(await mixBackground(ng, { id: 'n:root1' }), '0.3, 0.3, 0.3');
  });
}

test('a build that throws after the rename restores graph names and links', async () => {
  const parsed = await parseMtlxDocumentWith(mx, stdlib, docXml(LIBRARY_GRAPH));
  const target = { id: 'n:mix1', scope: LIBRARY_GRAPH, get originId() { throw new Error('bad target'); } };
  assert.throws(() => buildPreviewRenderable(parsed, target, {}), /bad target/);
  const graphs = vecToArray(parsed.doc.getChildren()).filter((el) => el.getCategory() === 'nodegraph').map((el) => el.getName());
  assert.deepEqual(graphs, [LIBRARY_GRAPH]);
  assert.equal(parsed.doc.getNode('root1').getInput('in1').getAttribute('nodegraph'), LIBRARY_GRAPH);
});
