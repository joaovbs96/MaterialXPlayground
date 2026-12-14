// COLORSPACE_TO_WORKING_NODE (js/shared/mtlx-gen-core.js) against the shipped default WASM:
// every mapped cmlib category exists, and unknown or no-op texture spaces still generate.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const context = { console, performance, localStorage: { getItem: () => null } };
context.globalThis = context;
context.window = context;
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(root, 'js/shared/mtlx-gen-core.js'), 'utf8'), context);
const C = context.MtlxGenCore;

const defaultVersion = JSON.parse(fs.readFileSync(path.join(root, 'js/gen/mtlx-version.json'), 'utf8')).version;
const versionDir = path.join(root, 'js/materialx', defaultVersion);
const mod = await import(pathToFileURL(path.join(versionDir, 'JsMaterialXGenShader.js')).href);
const mx = await mod.default({ locateFile: (p) => path.join(versionDir, p) });
const env = C.createGenEnv(mx, {});

test('every colorspace maps to a cmlib node the default library defines', () => {
  const categories = new Set(env.stdlib.getNodeDefs().map((d) => d.getNodeString()));
  for (const [space, category] of Object.entries(C.COLORSPACE_TO_WORKING_NODE)) {
    assert.ok(categories.has(category), space + ' -> ' + category);
  }
});

const generate = async (colorspace) => {
  const doc = mx.createDocument();
  await mx.readFromXmlString(doc, '<materialx version="1.39"><image name="im" type="color3"><input name="file" type="filename" value="a.png" colorspace="'
    + colorspace + '"/></image><standard_surface name="surf" type="surfaceshader"><input name="base_color" type="color3" nodename="im"/></standard_surface></materialx>');
  doc.setDataLibrary(env.stdlib);
  const srcs = C.generatePreviewSourcesUnlocked({ mx, gen: env.gen, genContext: env.genContext, renderable: doc.getNode('surf'), label: 'cs', document: doc });
  return { srcs, restored: doc.getNode('im').getInput('file').getAttribute('colorspace') };
};

test('an unknown texture colorspace samples unconverted with a notice instead of failing', async () => {
  const { srcs, restored } = await generate('not_a_space');
  assert.ok(srcs.notices.some((n) => n.includes('"not_a_space" has no conversion available')));
  assert.equal(restored, 'not_a_space');
});

test('interop and no-op names convert or pass through', async () => {
  assert.ok((await generate('srgb_rec709_scene')).srcs.notices.some((n) => n.includes('converted to lin_rec709')));
  assert.equal((await generate('data')).srcs.notices.length, 0);
  assert.equal((await generate('lin_rec709_scene')).srcs.notices.length, 0);
});
