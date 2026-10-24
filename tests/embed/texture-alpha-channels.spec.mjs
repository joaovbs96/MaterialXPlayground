// Image channels reach the shader the way MaterialX's own GL renderer delivers them:
// RGBA texels keep their stored RGB whatever the alpha (no premultiply), and 1 or 2
// channel EXRs expand to (v, v, v, 1) and (c0, c1, 0, 1). Fixtures are generated here.
import zlib from 'node:zlib';
import { test, expect } from './lib/test-base.mjs';

// 4x4 images, alpha constant per 2x2 block, so a 2x box resize keeps every block value.
const N = 4;
const ALPHA = [0, 64, 128, 255];
const RGB8 = [128, 128, 255];
const alphaAt = (i) => { const x = i % N, y = Math.floor(i / N); return ALPHA[Math.floor(y / 2) * 2 + Math.floor(x / 2)]; };

function crc32(buf) {
  let crc = 0xffffffff;
  for (const byte of buf) {
    let c = (crc ^ byte) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function png() {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = [];
  for (let y = 0; y < N; y++) { raw.push(0); for (let x = 0; x < N; x++) raw.push(...RGB8, alphaAt(y * N + x)); }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.from(raw))), chunk('IEND', Buffer.alloc(0))]);
}

function tga() {
  const header = Buffer.alloc(18);
  header[2] = 2; header.writeUInt16LE(N, 12); header.writeUInt16LE(N, 14); header[16] = 32; header[17] = 0x28;
  const px = [];
  for (let i = 0; i < N * N; i++) px.push(RGB8[2], RGB8[1], RGB8[0], alphaAt(i));
  return Buffer.concat([header, Buffer.from(px)]);
}

// Uncompressed 8-bit RGBA TIFF with unassociated alpha (ExtraSamples = 2).
function tif() {
  const px = [];
  for (let i = 0; i < N * N; i++) px.push(...RGB8, alphaAt(i));
  const data = Buffer.from(px);
  const tags = [[256, 3, 1, N], [257, 3, 1, N], [258, 3, 4, 'bps'], [259, 3, 1, 1], [262, 3, 1, 2],
    [273, 4, 1, 'data'], [277, 3, 1, 4], [278, 3, 1, N], [279, 4, 1, data.length], [338, 3, 1, 2]];
  const ifd = 8, bps = ifd + 2 + tags.length * 12 + 4, dataOff = bps + 8;
  const b = Buffer.alloc(dataOff + data.length);
  b.write('II', 0); b.writeUInt16LE(42, 2); b.writeUInt32LE(ifd, 4); b.writeUInt16LE(tags.length, ifd);
  tags.forEach(([tag, type, count, v], i) => {
    const o = ifd + 2 + i * 12;
    const value = v === 'bps' ? bps : v === 'data' ? dataOff : v;
    b.writeUInt16LE(tag, o); b.writeUInt16LE(type, o + 2); b.writeUInt32LE(count, o + 4);
    if (type === 3 && count === 1) b.writeUInt16LE(value, o + 8); else b.writeUInt32LE(value, o + 8);
  });
  for (let i = 0; i < 4; i++) b.writeUInt16LE(8, bps + i * 2);
  data.copy(b, dataOff);
  return b;
}

// Uncompressed FLOAT scanline EXR; channels are stored in alphabetical order.
function exr(channels, valueOf) {
  const sorted = [...channels].sort();
  const i32 = (v) => { const b = Buffer.alloc(4); b.writeInt32LE(v); return b; };
  const f32 = (v) => { const b = Buffer.alloc(4); b.writeFloatLE(v); return b; };
  const attr = (name, type, data) => Buffer.concat([Buffer.from(name + '\0' + type + '\0'), i32(data.length), data]);
  const chlist = Buffer.concat([...sorted.map((c) => Buffer.concat([Buffer.from(c + '\0'), i32(2), i32(1), i32(1), i32(1)])), Buffer.from([0])]);
  const box = Buffer.concat([i32(0), i32(0), i32(N - 1), i32(N - 1)]);
  const header = Buffer.concat([Buffer.from([0x76, 0x2f, 0x31, 0x01, 2, 0, 0, 0]),
    attr('channels', 'chlist', chlist), attr('compression', 'compression', Buffer.from([0])),
    attr('dataWindow', 'box2i', box), attr('displayWindow', 'box2i', box),
    attr('lineOrder', 'lineOrder', Buffer.from([0])), attr('pixelAspectRatio', 'float', f32(1)),
    attr('screenWindowCenter', 'v2f', Buffer.concat([f32(0), f32(0)])), attr('screenWindowWidth', 'float', f32(1)), Buffer.from([0])]);
  const lines = [];
  for (let y = 0; y < N; y++) {
    const body = Buffer.concat(sorted.flatMap((c) => Array.from({ length: N }, (_, x) => f32(valueOf(c, y * N + x)))));
    lines.push(Buffer.concat([i32(y), i32(body.length), body]));
  }
  const table = Buffer.alloc(8 * N);
  let offset = header.length + table.length;
  lines.forEach((line, i) => { table.writeBigUInt64LE(BigInt(offset), i * 8); offset += line.length; });
  return Buffer.concat([header, table, ...lines]);
}

const RGBA_EXR = { R: 0.5, G: 0.5, B: 1 };
const FILES = {
  'rgba.png': png(),
  'rgba.tga': tga(),
  'rgba.tif': tif(),
  'rgba.exr': exr(['R', 'G', 'B', 'A'], (c, i) => (c === 'A' ? alphaAt(i) / 255 : RGBA_EXR[c])),
  'y.exr': exr(['Y'], () => 0.25),
  'rg.exr': exr(['R', 'G'], (c) => (c === 'R' ? 0.25 : 0.75)),
};

// Each case: in-page loader expression, then the RGB every texel must sample to.
const LDR = RGB8.map((v) => v / 255);
const CASES = [
  ['PNG, scene bounded path', 'bounded("rgba.png")', LDR],
  ['PNG, viewer TextureLoader path', 'viaLoader("rgba.png")', LDR],
  ['TGA', 'loadTgaTexture(blob("rgba.tga"), "rgba.tga")', LDR],
  ['TGA, scene tier step', 'bound(loadTgaTexture(blob("rgba.tga"), "rgba.tga"))', LDR],
  ['TIF', 'loadTifTexture(blob("rgba.tif"), "rgba.tif")', LDR],
  ['TIF, scene tier step', 'bound(loadTifTexture(blob("rgba.tif"), "rgba.tif"))', LDR],
  ['RGBA EXR', 'loadExrTexture(blob("rgba.exr"))', [0.5, 0.5, 1]],
  ['RGBA EXR, scene tier step', 'bound(loadExrTexture(blob("rgba.exr")))', [0.5, 0.5, 1]],
  ['1-channel EXR replicates', 'loadExrTexture(blob("y.exr"))', [0.25, 0.25, 0.25]],
  ['2-channel EXR in R, G order', 'loadExrTexture(blob("rg.exr"))', [0.25, 0.75, 0]],
];

for (const tier of [4096, 2]) {
  test(`texture channels reach the shader raw (tier ${tier})`, async ({ page, embedURL }) => {
    test.setTimeout(180000);
    await page.goto(embedURL + '/index.html#!viewer');
    await page.waitForFunction(() => typeof window.loadBoundedBitmapTexture === 'function' && typeof window.boundDecodedTexture === 'function'
      && window.THREE && THREE.EXRLoader && typeof UTIF !== 'undefined', null, { timeout: 120000 });
    const payload = Object.fromEntries(Object.entries(FILES).map(([k, v]) => [k, Array.from(v)]));
    const results = await page.evaluate(async ({ payload, tier, cases }) => {
      if (typeof THREE.TGALoader === 'undefined' && typeof MtlxVendor !== 'undefined' && MtlxVendor.has('three-tga')) await MtlxVendor.load('three-tga');
      const blob = (name) => new Blob([new Uint8Array(payload[name])]);
      const bounded = (name) => loadBoundedBitmapTexture(blob(name), tier);
      const bound = async (pending) => boundDecodedTexture(await pending, tier);
      const viaLoader = (name) => new Promise((resolve) => {
        const url = URL.createObjectURL(blob(name));
        new THREE.TextureLoader().load(url, (t) => { configureLoadedTexture(t); resolve(t); }, undefined, () => resolve(null));
      });
      const renderer = new THREE.WebGLRenderer({ canvas: document.createElement('canvas') });
      const size = tier < 4 ? tier : 4;
      const target = new THREE.WebGLRenderTarget(size, size, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      const material = new THREE.ShaderMaterial({ uniforms: { t: { value: null } },
        vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: 'uniform sampler2D t; varying vec2 v; void main() { gl_FragColor = vec4(texture2D(t, v).rgb, 1.0); }' });
      const scene = new THREE.Scene();
      scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      const out = [];
      for (const [label, expr, want] of cases) {
        let tex = null, error = null;
        try { tex = await eval(expr); } catch (e) { error = String(e); }
        if (!tex) { out.push({ label, want, error: error || 'no texture' }); continue; }
        tex.minFilter = THREE.NearestFilter; tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
        material.uniforms.t.value = tex;
        renderer.setRenderTarget(target); renderer.render(scene, camera); renderer.setRenderTarget(null);
        const px = new Float32Array(size * size * 4);
        renderer.readRenderTargetPixels(target, 0, 0, size, size, px);
        const texels = [];
        for (let i = 0; i < size * size; i++) texels.push(Array.from(px.slice(i * 4, i * 4 + 3)));
        out.push({ label, want, texels });
      }
      return out;
    }, { payload, tier, cases: CASES });
    for (const r of results) {
      expect(r.error, r.label).toBeUndefined();
      for (const [i, texel] of r.texels.entries()) {
        for (let c = 0; c < 3; c++) expect(Math.abs(texel[c] - r.want[c]), `${r.label} texel ${i} channel ${c}: ${texel}`).toBeLessThan(1.5 / 255);
      }
    }
  });
}
