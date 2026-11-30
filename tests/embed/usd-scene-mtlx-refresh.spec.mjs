// @scene: handle.reloadMaterialFiles (js/usd-scene-renderer.js), the in-place
// refresh a watched .mtlx edit takes under VS Code. Fixtures are generated here.
import { test, expect } from './lib/test-base.mjs';

const mtlx = (name, rgb, material = name + '_material') => [
  '<?xml version="1.0"?>',
  '<materialx version="1.39" colorspace="lin_rec709">',
  '  <standard_surface name="' + name + '_surface" type="surfaceshader">',
  '    <input name="base_color" type="color3" value="' + rgb + '" />',
  '  </standard_surface>',
  '  <surfacematerial name="' + material + '" type="material">',
  '    <input name="surfaceshader" type="surfaceshader" nodename="' + name + '_surface" />',
  '  </surfacematerial>',
  '</materialx>',
].join('\n');

const quad = (name, x, material) => [
  '    def Mesh "' + name + '" (',
  '        prepend apiSchemas = ["MaterialBindingAPI"]',
  '    ) {',
  '        uniform token subdivisionScheme = "none"',
  '        int[] faceVertexCounts = [4]',
  '        int[] faceVertexIndices = [0, 1, 2, 3]',
  '        point3f[] points = [(' + (x - 0.4) + ', -0.4, 0), (' + (x + 0.4) + ', -0.4, 0), (' + (x + 0.4) + ', 0.4, 0), (' + (x - 0.4) + ', 0.4, 0)]',
  '        normal3f[] normals = [(0, 0, 1)] ( interpolation = "constant" )',
  '        rel material:binding = <' + material + '>',
  '    }',
];
// m0 takes its values from m0.mtlx; m1 overrides base_color in the USD layer.
const ROOT_USDA = [
  '#usda 1.0', '(', '    defaultPrim = "World"', '    upAxis = "Y"', '    metersPerUnit = 1', ')',
  'def Xform "World" {',
  '    def Scope "Looks" {',
  '        def Material "m0" (',
  '            references = @m0.mtlx@</MaterialX/Materials/m0_material>',
  '        ) {',
  '        }',
  '        def Material "m1" (',
  '            references = @m1.mtlx@</MaterialX/Materials/m1_material>',
  '        ) {',
  '            color3f inputs:base_color = (0.3, 0.3, 0.3)',
  '        }',
  '    }',
  ...quad('Mesh0', -0.5, '/World/Looks/m0'),
  ...quad('Mesh1', 0.5, '/World/Looks/m1'),
  '}', '',
].join('\n');

async function loadScene(page, embedURL) {
  await page.goto(embedURL + '/index.html#!scene');
  await expect(page.getByTestId('usd-scene-viewer')).toBeVisible();
  await page.getByTestId('usd-scene-file-picker').setInputFiles([
    { name: 'root.usda', mimeType: 'text/plain', buffer: Buffer.from(ROOT_USDA) },
    { name: 'm0.mtlx', mimeType: 'application/xml', buffer: Buffer.from(mtlx('m0', '0.8, 0.1, 0.1')) },
    { name: 'm1.mtlx', mimeType: 'application/xml', buffer: Buffer.from(mtlx('m1', '0.1, 0.1, 0.8')) },
  ]);
  await expect(page.getByTestId('usd-scene-status')).toContainText('rendered', { timeout: 150000 });
}

// base_color per mesh, as the live shader uniforms hold it.
const colors = (page) => page.evaluate(() => {
  const out = {};
  window.__mtlxUsdSceneHandle.scene.traverse((o) => {
    const u = o.isMesh && o.material && o.material.uniforms;
    const key = u && Object.keys(u).find((n) => /base_color/.test(n));
    if (key) out[o.name] = ['x', 'y', 'z'].map((c) => Math.round(u[key].value[c] * 100) / 100).join(',');
  });
  return out;
});
const refresh = (page, rel, text) => page.evaluate(([r, t]) => window.__mtlxUsdSceneHandle.reloadMaterialFiles({ [r]: new Blob([t]) }), [rel, text]);

test('@scene a .mtlx edit recompiles only its material on the live scene, and USD overrides still win', async ({ page, embedURL }) => {
  test.setTimeout(240000);
  await loadScene(page, embedURL);
  expect(await colors(page)).toEqual({ Mesh0: '0.8,0.1,0.1', Mesh1: '0.3,0.3,0.3' });
  const pose = [2, 1, 3];
  await page.evaluate((p) => {
    window.__mtlxBefore = window.__mtlxUsdSceneHandle;
    window.__mtlxUsdSceneHandle.camera.position.set(p[0], p[1], p[2]);
  }, pose);

  expect(await refresh(page, 'm0.mtlx', mtlx('m0', '0.2, 0.9, 0.2'))).toEqual({ reload: false, updated: 1 });
  expect(await colors(page)).toEqual({ Mesh0: '0.2,0.9,0.2', Mesh1: '0.3,0.3,0.3' });
  // The USD layer's own base_color keeps winning over the file's.
  expect(await refresh(page, 'm1.mtlx', mtlx('m1', '0.9, 0.9, 0.1'))).toEqual({ reload: false, updated: 1 });
  expect(await colors(page)).toEqual({ Mesh0: '0.2,0.9,0.2', Mesh1: '0.3,0.3,0.3' });
  expect(await page.evaluate(() => window.__mtlxUsdSceneHandle === window.__mtlxBefore)).toBe(true);
  expect(await page.evaluate(() => window.__mtlxUsdSceneHandle.camera.position.toArray().map((v) => Math.round(v * 1000) / 1000))).toEqual(pose);
});

test('@scene an unchanged, broken or renamed .mtlx edit is a no-op, keeps the shader, or asks for a full reload', async ({ page, embedURL }) => {
  test.setTimeout(240000);
  await loadScene(page, embedURL);
  expect(await refresh(page, 'm0.mtlx', mtlx('m0', '0.8, 0.1, 0.1'))).toEqual({ reload: false, updated: 0 });

  // A save mid-edit: the previous shader stays and Diagnostics says why.
  expect(await refresh(page, 'm0.mtlx', mtlx('m0', '0.5, 0.5, 0.5').replace('<standard_surface', '<standard_surface broken'))).toEqual({ reload: false, updated: 0 });
  expect((await colors(page)).Mesh0).toBe('0.8,0.1,0.1');
  const warnings = await page.evaluate(() => window.__mtlxUsdSceneHandle.warnings);
  expect(warnings.some((w) => /kept 1 material\(s\) on their previous shader/.test(w))).toBe(true);
  // Fixing it applies again.
  expect(await refresh(page, 'm0.mtlx', mtlx('m0', '0.4, 0.4, 0.9'))).toEqual({ reload: false, updated: 1 });
  expect((await colors(page)).Mesh0).toBe('0.4,0.4,0.9');

  // A renamed material changes what the stage composes from the file.
  expect(await refresh(page, 'm0.mtlx', mtlx('m0', '0.4, 0.4, 0.9', 'm0_renamed'))).toEqual({ reload: true, updated: 0 });
  // Only .mtlx files refresh in place.
  expect(await refresh(page, 'root.usda', ROOT_USDA)).toEqual({ reload: true, updated: 0 });
});
