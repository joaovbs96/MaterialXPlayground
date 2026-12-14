// Hand-computed expectations for the glTF -> UsdLux light conversion and the
// camera/light/doubleSided parts of the USD export job.
import assert from 'node:assert/strict';
import test from 'node:test';

import { buildExportJob, gltfLightToUsdLux } from '../../js/usd/usd-stage-export.js';
import { gltfLightToRecord } from '../../js/usd/gltf-stage-loader.js';

const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

test('directional: lux maps 1:1 to nits with normalize and angle 0', () => {
  const out = gltfLightToUsdLux(gltfLightToRecord({ type: 'directional', intensity: 3.5, color: [1, 0.5, 0.25] }, I, '/l/sun', 'sun'));
  assert.deepEqual(out, { color: [1, 0.5, 0.25], exposure: 0, normalize: true, type: 'distant', intensity: 3.5, angle: 0 });
});

test('point: candela times 4 (sphere normalize), treated as point', () => {
  const out = gltfLightToUsdLux(gltfLightToRecord({ type: 'point', intensity: 100 }, I, '/l/p', 'p'));
  // L = I / (4 pi r^2); candela = L * pi r^2 = I / 4, so I = 4 * 100.
  assert.equal(out.type, 'sphere');
  assert.equal(out.intensity, 400);
  assert.equal(out.treatAsPoint, true);
  assert.equal(out.normalize, true);
  assert.equal(out.radius, 0.01);
  assert.equal(out.shaping, undefined);
});

test('spot: same 4x factor, cone outer angle in degrees, softness kept', () => {
  const spot = { innerConeAngle: 0, outerConeAngle: Math.PI / 4 };
  const record = gltfLightToRecord({ type: 'spot', intensity: 10, spot }, I, '/l/s', 's');
  const out = gltfLightToUsdLux(record);
  assert.equal(out.intensity, 40);
  assert.ok(Math.abs(out.shaping.coneAngle - 45) < 1e-9);
  // inner 0 -> angle-space softness 1 - 0/outer = 1.
  assert.ok(Math.abs(out.shaping.coneSoftness - 1) < 1e-9);
});

test('spot: softness is angle space, 1 - inner/outer (0.3, 0.6 rad -> 0.5)', () => {
  const spot = { innerConeAngle: 0.3, outerConeAngle: 0.6 };
  const out = gltfLightToUsdLux(gltfLightToRecord({ type: 'spot', intensity: 1, spot }, I, '/l/s', 's'));
  assert.ok(Math.abs(out.shaping.coneSoftness - 0.5) < 1e-9);
});

test('export job: cameras, lights, doubleSided, skipped records warn, default dome kept', async () => {
  const payload = {
    rootPath: 'a.glb', meshes: [
      { primPath: '/m', positions: new Float32Array(9), indices: new Uint32Array(3), doubleSided: true },
      { primPath: '/n', positions: new Float32Array(9), indices: new Uint32Array(3) },
    ],
    materials: [],
    cameras: [
      { primPath: '/c', name: 'cam 1', matrix: I, projection: 'perspective', focalLength: 50, horizontalAperture: 36, verticalAperture: 24, clippingRange: [0.1, 100] },
      { primPath: '/bad', name: 'bad', matrix: [1], focalLength: 50, horizontalAperture: 36, verticalAperture: 24, clippingRange: [0.1, 100] },
    ],
    lights: [
      gltfLightToRecord({ type: 'point', intensity: 2 }, I, '/l/p', 'p'),
      { primPath: '/l/x', type: 'domelight', matrix: I },
    ],
  };
  const { spec, warnings } = await buildExportJob(payload, { stem: 's' });
  assert.deepEqual(spec.meshes.map((m) => m.doubleSided), [true, false]);
  assert.equal(spec.cameras.length, 1);
  assert.equal(spec.cameras[0].primPath, '/Root/Cameras/cam_1');
  assert.deepEqual(spec.cameras[0].clippingRange, [0.1, 100]);
  assert.equal(spec.lights.length, 1);
  assert.equal(spec.lights[0].primPath, '/Root/Lights/p');
  assert.equal(spec.lights[0].intensity, 8);
  // Only the bad camera warns; the bare dome still lights the scene, so it is written.
  assert.equal(warnings.length, 1);
  assert.deepEqual(spec.extraPrims, [{ path: '/Root/Lights/x', typeName: 'DomeLight', attributes: [], matrix: I }]);
});

const domeJob = (lights, extra = {}) => buildExportJob({ rootPath: 'a.pbrt', meshes: [], materials: [], lights, ...extra }, { stem: 's' });
const attrsOf = (prim) => Object.fromEntries(prim.attributes.map((a) => [a.name, [a.sdfType, a.value]]));

test('dome export: textured dome becomes a DomeLight extra prim with its texture packaged', async () => {
  const m = [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1];
  const { spec, files, warnings } = await domeJob(
    [{ primPath: '/Lights/sky dome', name: 'sky dome', type: 'domelight', matrix: m, textureFile: 'env/sky.hdr', textureFormat: 'latlong',
      intensity: 2, exposure: 0.5, diffuse: 1, specular: 0.25, color: [1, 0.5, 0.25] }],
    { assets: [{ path: 'env/sky.hdr', data: new Uint8Array([1, 2, 3]) }] });
  assert.deepEqual(warnings, []);
  assert.equal(spec.lights.length, 0);
  assert.equal(spec.extraPrims.length, 1);
  const prim = spec.extraPrims[0];
  assert.equal(prim.path, '/Root/Lights/sky_dome');
  assert.equal(prim.typeName, 'DomeLight');
  assert.deepEqual(prim.matrix, m);
  assert.deepEqual(prim.assets, ['textures/sky.hdr']);
  // Values equal to the UsdLux defaults (diffuse 1) are left unauthored.
  assert.deepEqual(attrsOf(prim), {
    'inputs:texture:file': ['asset', 'textures/sky.hdr'],
    'inputs:texture:format': ['token', 'latlong'],
    'inputs:intensity': ['float', 2],
    'inputs:exposure': ['float', 0.5],
    'inputs:specular': ['float', 0.25],
    'inputs:color': ['color3f', [1, 0.5, 0.25]],
  });
  assert.deepEqual(files.map((f) => f.path), ['textures/sky.hdr']);
  assert.deepEqual(Array.from(files[0].bytes), [1, 2, 3]);
});

test('dome export: unknown format falls back to latlong, missing texture warns and keeps the dome', async () => {
  const odd = await domeJob(
    [{ primPath: '/d', type: 'domelight', matrix: I, textureFile: 'sky.hdr', textureFormat: 'cubeMapVerticalCross' }],
    { assets: [{ path: 'sky.hdr', data: new Uint8Array(1) }] });
  assert.equal(attrsOf(odd.spec.extraPrims[0])['inputs:texture:format'][1], 'latlong');

  const lost = await domeJob([{ primPath: '/d', type: 'domelight', matrix: I, textureFile: 'gone.hdr', intensity: 3 }]);
  assert.equal(lost.spec.extraPrims.length, 1);
  assert.deepEqual(attrsOf(lost.spec.extraPrims[0]), { 'inputs:intensity': ['float', 3] });
  assert.equal(lost.spec.extraPrims[0].assets, undefined);
  assert.ok(lost.warnings.some((w) => /Texture not found.*gone\.hdr/.test(w)));
  assert.ok(lost.warnings.some((w) => /Dome light texture unavailable.*gone\.hdr/.test(w)));
});

test('dome export: only the first dome is written, a bad matrix drops the transform', async () => {
  const { spec, warnings } = await domeJob([
    { primPath: '/a', type: 'DomeLight', matrix: [1, 2], intensity: 2 },
    { primPath: '/b', type: 'domelight', matrix: I, intensity: 4 },
  ]);
  assert.equal(spec.extraPrims.length, 1);
  assert.equal(spec.extraPrims[0].path, '/Root/Lights/a');
  assert.equal(spec.extraPrims[0].matrix, undefined);
  assert.ok(warnings.some((w) => /More than one dome light.*\/b/.test(w)));
});

test('dome export: no dome means no extraPrims key in the spec', async () => {
  const { spec } = await domeJob([gltfLightToRecord({ type: 'point', intensity: 1 }, I, '/l/p', 'p')]);
  assert.equal('extraPrims' in spec, false);
});
