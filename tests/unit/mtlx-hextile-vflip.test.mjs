import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = fs.readFileSync(path.join(root, 'js/shared/mtlx-gen-core.js'), 'utf8');
const start = source.indexOf('const HEXTILE_COORD_RE =');
const end = source.indexOf('\n// Hair helper pbrlib nodes', start);
assert.ok(start >= 0 && end > start, 'could not locate patchHextileVerticalFlip in mtlx-gen-core.js');
const context = {};
vm.createContext(context);
vm.runInContext(source.slice(start, end) + '\nthis.patchHextileVerticalFlip = patchHextileVerticalFlip;', context);
const { patchHextileVerticalFlip } = context;

const VFLIP = 'vec2 mx_transform_uv(vec2 uv, vec2 uv_scale, vec2 uv_offset)\n{\n    uv = uv * uv_scale + uv_offset;\n    return vec2(uv.x, 1.0 - uv.y);\n}\n';
const PLAIN = 'vec2 mx_transform_uv(vec2 uv, vec2 uv_scale, vec2 uv_offset)\n{\n    uv = uv * uv_scale + uv_offset;\n    return uv;\n}\n';
const body = (structField) => 'struct HextileData\n{\n    ' + structField + '\n};\n'
  + 'void mx_hextiledimage_color3(sampler2D s, vec2 tex_coord, vec2 tiling, float rotation, out vec3 result)\n{\n'
  + '    vec2 coord = mx_transform_uv(tex_coord, tiling, vec2(0.0));\n\n'
  + '    HextileData tile_data = mx_hextile_coord(coord, rotation, rotation_range, scale, scale_range, offset, offset_range);\n'
  + '    result = vec3(0.0);\n}\n';

test('hex lattice runs on unflipped UVs and only the tile lookups flip (1.39.5+ array fields)', () => {
  const out = patchHextileVerticalFlip(VFLIP + body('vec2 coords[3];'));
  assert.match(out, /vec2 coord = tex_coord \* tiling;/);
  assert.doesNotMatch(out, /mx_transform_uv\(tex_coord, tiling/);
  for (let k = 0; k < 3; k++) {
    assert.ok(out.includes(`tile_data.coords[${k}].y = 1.0 - tile_data.coords[${k}].y;`));
    assert.ok(out.includes(`tile_data.ddx[${k}].y = -tile_data.ddx[${k}].y;`));
    assert.ok(out.includes(`tile_data.ddy[${k}].y = -tile_data.ddy[${k}].y;`));
  }
  assert.ok(out.indexOf('mx_hextile_coord(') < out.indexOf('tile_data.coords[0].y ='));
});

test('1.39.4 numbered fields are flipped too', () => {
  const out = patchHextileVerticalFlip(VFLIP + body('vec2 coord1;'));
  for (let k = 1; k <= 3; k++) {
    assert.ok(out.includes(`tile_data.coord${k}.y = 1.0 - tile_data.coord${k}.y;`));
    assert.ok(out.includes(`tile_data.ddx${k}.y = -tile_data.ddx${k}.y;`));
  }
});

test('no change without the vertical flip transform or without hextiling', () => {
  const plain = PLAIN + body('vec2 coords[3];');
  assert.equal(patchHextileVerticalFlip(plain), plain);
  assert.equal(patchHextileVerticalFlip(VFLIP + 'void main() {}\n'), VFLIP + 'void main() {}\n');
});
