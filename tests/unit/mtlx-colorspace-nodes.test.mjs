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

// Every position where MaterialX 1.39.6 throws on an unconvertible colorspace; 1.39.5 only warned.
const SURF = (input) => '<standard_surface name="surf" type="surfaceshader">' + input + '</standard_surface>';
const POSITIONS = {
  usd_uv_texture_file: ['', '<UsdUVTexture name="tx" type="multioutput" nodedef="ND_UsdUVTexture_23"><input name="file" type="filename" value="a.png" colorspace="auto"/></UsdUVTexture>'
    + '<UsdPreviewSurface name="surf" type="surfaceshader"><input name="diffuseColor" type="color3" nodename="tx" output="rgb"/></UsdPreviewSurface>', 'auto'],
  gltf_colorimage_file: ['', '<gltf_colorimage name="g" type="multioutput"><input name="file" type="filename" value="a.png" colorspace="foo_space"/></gltf_colorimage>'
    + SURF('<input name="base_color" type="color3" nodename="g" output="outcolor"/>'), 'foo_space'],
  color_value_input: ['', SURF('<input name="base_color" type="color3" value="0.5, 0.2, 0.1" colorspace="lin_srgb"/>'), 'lin_srgb'],
  node_element: ['', '<image name="im" type="color3" colorspace="foo_space"><input name="file" type="filename" value="a.png"/></image>'
    + SURF('<input name="base_color" type="color3" nodename="im"/>'), 'foo_space'],
  nodegraph_element: ['', '<nodegraph name="NG" colorspace="foo_space"><constant name="c" type="color3"><input name="value" type="color3" value="0.5, 0.2, 0.1"/></constant>'
    + '<output name="out" type="color3" nodename="c"/></nodegraph>' + SURF('<input name="base_color" type="color3" nodegraph="NG" output="out"/>'), 'foo_space'],
  image_default_input: ['', '<image name="im" type="color3"><input name="file" type="filename" value="a.png"/><input name="default" type="color3" value="1, 0, 0" colorspace="foo_space"/></image>'
    + SURF('<input name="base_color" type="color3" nodename="im"/>'), 'foo_space'],
  acescg_root_unknown_file: [' colorspace="acescg"', '<image name="im" type="color3"><input name="file" type="filename" value="a.png" colorspace="foo_space"/></image>'
    + SURF('<input name="base_color" type="color3" nodename="im"/>'), 'foo_space'],
  unknown_root: [' colorspace="Linear"', SURF('<input name="base_color" type="color3" value="0.5, 0.2, 0.1"/>'), 'Linear'],
};

for (const [name, [rootAttr, body, space]] of Object.entries(POSITIONS)) {
  test('unconvertible colorspace (' + name + ') generates with a notice and leaves the document unchanged', async () => {
    const doc = mx.createDocument();
    await mx.readFromXmlString(doc, '<materialx version="1.39"' + rootAttr + '>' + body + '</materialx>');
    doc.setDataLibrary(env.stdlib);
    const before = mx.writeToXmlString(doc);
    const srcs = C.generatePreviewSourcesUnlocked({ mx, gen: env.gen, genContext: env.genContext, renderable: doc.getNode('surf'), label: name, document: doc });
    assert.ok(srcs.notices.some((n) => n.includes('"' + space + '" has no conversion available')), srcs.notices.join(' | '));
    assert.equal(mx.writeToXmlString(doc), before);
  });
}

test('a failing generation (type mismatch) still restores the document byte for byte', async () => {
  const doc = mx.createDocument();
  await mx.readFromXmlString(doc, '<materialx version="1.39"><image name="im" type="color3"><input name="file" type="filename" value="a.png" colorspace="srgb_texture"/></image>'
    + '<image name="bad" type="color3"><input name="file" type="filename" value="b.png" colorspace="foo_space"/></image>'
    + '<standard_surface name="surf" type="surfaceshader"><input name="base_color" type="color3" nodename="im"/><input name="base" type="float" nodename="bad"/></standard_surface></materialx>');
  doc.setDataLibrary(env.stdlib);
  const before = mx.writeToXmlString(doc);
  assert.throws(() => C.generatePreviewSourcesUnlocked({ mx, gen: env.gen, genContext: env.genContext, renderable: doc.getNode('surf'), label: 'mismatch', document: doc }),
    /MaterialX requires matching types/);
  assert.equal(mx.writeToXmlString(doc), before);
});

test('stripUnconvertibleColorspaces leaves every tag alone when the document has no library', async () => {
  const doc = mx.createDocument();
  await mx.readFromXmlString(doc, '<materialx version="1.39"><image name="im" type="color3"><input name="file" type="filename" value="a.png" colorspace="srgb_texture"/></image></materialx>');
  const result = C.stripUnconvertibleColorspaces(doc);
  assert.equal(result.stripped.size, 0);
  assert.equal(doc.getNode('im').getInput('file').getAttribute('colorspace'), 'srgb_texture');
});

// An unconvertible tag is retagged "none", so the element never inherits a convertible
// ancestor tag and gets converted after all, including under the Scene's ACEScg working space.
const U = 'not_a_space';
const conversions = (fsrc) => [...new Set(fsrc.match(/\w+_to_lin_rec709\w*(?=\s*\()/g) || [])];
const IMG = (fileCs, nodeAttr = '') => '<image name="im" type="color3"' + nodeAttr + '><input name="file" type="filename" colorspace="' + fileCs + '" value="a.png"/></image>'
  + SURF('<input name="base_color" type="color3" nodename="im"/>');
const INHERITED = {
  root_acescg_value: [' colorspace="acescg"', SURF('<input name="base_color" type="color3" colorspace="' + U + '" value="0.5, 0.2, 0.1" doc="x"/>')],
  root_srgb_value: [' colorspace="srgb_texture"', SURF('<input name="base_color" type="color3" colorspace="' + U + '" value="0.5, 0.2, 0.1"/>')],
  root_acescg_image_file: [' colorspace="acescg"', IMG(U)],
  root_srgb_image_file: [' colorspace="srgb_texture"', IMG(U)],
  root_acescg_usd_uv_texture: [' colorspace="acescg"', '<UsdUVTexture name="tx" type="multioutput" nodedef="ND_UsdUVTexture_23"><input name="file" type="filename" value="a.png" colorspace="' + U + '"/></UsdUVTexture>'
    + '<UsdPreviewSurface name="surf" type="surfaceshader"><input name="diffuseColor" type="color3" nodename="tx" output="rgb"/></UsdPreviewSurface>'],
  nodegraph_srgb_inner_value: ['', '<nodegraph name="ng" colorspace="srgb_texture"><constant name="c" type="color3"><input name="value" type="color3" colorspace="' + U + '" value="0.5, 0.2, 0.1"/></constant>'
    + '<output name="out" type="color3" nodename="c"/></nodegraph>' + SURF('<input name="base_color" type="color3" nodegraph="ng" output="out"/>')],
  node_srgb_file: ['', IMG(U, ' colorspace="srgb_texture"')],
  node_acescg_file: ['', IMG(U, ' colorspace="acescg"')],
  root_acescg_nodegraph: [' colorspace="acescg"', '<nodegraph name="ng" colorspace="' + U + '" doc="x"><constant name="c" type="color3"><input name="value" type="color3" value="0.5, 0.2, 0.1"/></constant>'
    + '<output name="out" type="color3" nodename="c"/></nodegraph>' + SURF('<input name="base_color" type="color3" nodegraph="ng" output="out"/>')],
  scene_acescg_workspace_value: ['', SURF('<input name="base_color" type="color3" colorspace="' + U + '" value="0.5, 0.2, 0.1" doc="x"/>'), { materialWorkspace: 'acescg' }],
};
const preview = async (rootAttr, body, sceneFeatureOptions) => {
  const doc = mx.createDocument();
  await mx.readFromXmlString(doc, '<materialx version="1.39"' + rootAttr + '>' + body + '</materialx>');
  doc.setDataLibrary(env.stdlib);
  const before = mx.writeToXmlString(doc);
  const srcs = C.generatePreviewSourcesUnlocked({ mx, gen: env.gen, genContext: env.genContext, renderable: doc.getNode('surf'), label: 'inh', document: doc, sceneFeatureOptions });
  return { srcs, before, after: mx.writeToXmlString(doc) };
};
for (const [name, [rootAttr, body, opts]] of Object.entries(INHERITED)) {
  test('a stripped tag under a convertible ancestor stays unconverted: ' + name, async () => {
    const { srcs, before, after } = await preview(rootAttr, body, opts);
    assert.equal(conversions(srcs.fs).length, 0, conversions(srcs.fs).join(', '));
    assert.ok(srcs.notices.some((n) => n.includes('"' + U + '" has no conversion available')), JSON.stringify(srcs.notices));
    assert.equal(after, before);
  });
}

test('a tagged texture under a stripped root or node tag still converts', async () => {
  for (const [rootAttr, nodeAttr] of [[' colorspace="' + U + '"', ''], ['', ' colorspace="' + U + '"']]) {
    const { srcs, before, after } = await preview(rootAttr, IMG('srgb_texture', nodeAttr));
    assert.ok(conversions(srcs.fs).some((c) => c.includes('srgb_texture_to_lin_rec709')), conversions(srcs.fs).join(', '));
    assert.equal(after, before);
  }
});

test('converted textures and ACEScg working-space literals restore in their authored attribute order', async () => {
  const converted = await preview('', IMG('srgb_texture'));
  assert.ok(conversions(converted.srcs.fs).length > 0);
  assert.equal(converted.after, converted.before);
  const literal = await preview('', SURF('<input name="base_color" type="color3" value="0.5, 0.2, 0.1" doc="x"/>'), { materialWorkspace: 'acescg' });
  assert.ok(conversions(literal.srcs.fs).some((c) => c.includes('acescg_to_lin_rec709')));
  assert.equal(literal.after, literal.before);
});

test('an ACEScg document converts its tagged textures without a false "document works in" notice', async () => {
  const { srcs } = await preview(' colorspace="acescg"', IMG('srgb_texture'));
  assert.ok(conversions(srcs.fs).some((c) => c.includes('srgb_texture_to_lin_rec709')));
  assert.equal(srcs.notices.some((n) => n.includes('document works in')), false, JSON.stringify(srcs.notices));
});

test('a material with displacement reports each strip notice once', async () => {
  const { srcs } = await preview('', IMG(U).replace('<standard_surface', '<displacement name="disp" type="displacementshader"><input name="displacement" type="float" value="0.1"/></displacement><standard_surface')
    + '<surfacematerial name="mat" type="material"><input name="surfaceshader" type="surfaceshader" nodename="surf"/><input name="displacementshader" type="displacementshader" nodename="disp"/></surfacematerial>');
  const hits = srcs.notices.filter((n) => n.includes('"' + U + '" has no conversion available'));
  assert.equal(hits.length, 1, JSON.stringify(srcs.notices));
});

// The Scene's ACEScg working space converts untagged literals only under a linear Rec.709
// (or no) root; a none, data or stripped root leaves them unconverted, as the notice says.
const LITERAL = SURF('<input name="base_color" type="color3" value="0.5, 0.2, 0.1"/>');
for (const [rootCs, expected] of [['none', false], ['data', false], ['Linear', false], ['lin_rec709', true], ['lin_rec709_scene', true], [null, true]]) {
  test('ACEScg working space under root ' + (rootCs || '(untagged)') + (expected ? ' converts' : ' leaves') + ' untagged literals', async () => {
    const { srcs, before, after } = await preview(rootCs ? ' colorspace="' + rootCs + '"' : '', LITERAL, { materialWorkspace: 'acescg' });
    assert.equal(conversions(srcs.fs).some((c) => c.includes('acescg_to_lin_rec709')), expected, conversions(srcs.fs).join(', '));
    if (rootCs === 'Linear') assert.ok(srcs.notices.some((n) => n.includes('"Linear" has no conversion available')), JSON.stringify(srcs.notices));
    assert.equal(after, before);
  });
}
