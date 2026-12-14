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

// colorType 6 is RGBA, 4 gray+alpha (gray GRAY8). 16-bit samples repeat the byte;
// Adam7 rows are written per pass; the filter type cycles so every unfilter runs.
const GRAY8 = 200;
function png(colorType = 6, depth = 8, interlace = 0) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = depth; ihdr[9] = colorType; ihdr[12] = interlace;
  const samples = (i) => (colorType === 6 ? [...RGB8, alphaAt(i)] : [GRAY8, alphaAt(i)]).flatMap((v) => (depth === 16 ? [v, v] : [v]));
  const passes = interlace ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] : [[0, 0, 1, 1]];
  const raw = [];
  let row = 0;
  for (const [x0, y0, dx, dy] of passes) {
    const xs = [], ys = [];
    for (let x = x0; x < N; x += dx) xs.push(x);
    for (let y = y0; y < N; y += dy) ys.push(y);
    if (!xs.length) continue;
    const bpp = samples(0).length;
    let prev = new Array(xs.length * bpp).fill(0);
    for (const y of ys) {
      const line = xs.flatMap((x) => samples(y * N + x));
      const filter = row++ % 5;
      const enc = line.map((v, i) => {
        const a = i >= bpp ? line[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
        return (v - pred + 256) & 255;
      });
      raw.push(filter, ...enc);
      prev = line;
    }
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.from(raw))), chunk('IEND', Buffer.alloc(0))]);
}

// Uncompressed true-color RGBA TGA, or 16-bit grayscale (gray+alpha) with gray=true.
function tga(gray = false) {
  const header = Buffer.alloc(18);
  header[2] = gray ? 3 : 2; header.writeUInt16LE(N, 12); header.writeUInt16LE(N, 14); header[16] = gray ? 16 : 32; header[17] = 0x28;
  const px = [];
  for (let i = 0; i < N * N; i++) px.push(...(gray ? [GRAY8, alphaAt(i)] : [RGB8[2], RGB8[1], RGB8[0], alphaAt(i)]));
  return Buffer.concat([header, Buffer.from(px)]);
}

// Uncompressed little-endian TIFF with unassociated alpha (ExtraSamples = 2):
// 8-bit RGBA by default, or gray+alpha (BlackIsZero) at 8 or 16 bits.
function tif(gray = false, depth = 8) {
  const px = [];
  for (let i = 0; i < N * N; i++) {
    for (const v of gray ? [GRAY8, alphaAt(i)] : [...RGB8, alphaAt(i)]) { if (depth === 16) px.push(v, v); else px.push(v); }
  }
  const data = Buffer.from(px);
  const spp = gray ? 2 : 4;
  const tags = [[256, 3, 1, N], [257, 3, 1, N], [258, 3, spp, 'bps'], [259, 3, 1, 1], [262, 3, 1, gray ? 1 : 2],
    [273, 4, 1, 'data'], [277, 3, 1, spp], [278, 3, 1, N], [279, 4, 1, data.length], [338, 3, 1, 2]];
  const ifd = 8, bps = ifd + 2 + tags.length * 12 + 4, dataOff = bps + 8;
  const b = Buffer.alloc(dataOff + data.length);
  b.write('II', 0); b.writeUInt16LE(42, 2); b.writeUInt32LE(ifd, 4); b.writeUInt16LE(tags.length, ifd);
  tags.forEach(([tag, type, count, v], i) => {
    const o = ifd + 2 + i * 12;
    b.writeUInt16LE(tag, o); b.writeUInt16LE(type, o + 2); b.writeUInt32LE(count, o + 4);
    if (v === 'bps' && spp === 2) { b.writeUInt16LE(depth, o + 8); b.writeUInt16LE(depth, o + 10); return; }
    const value = v === 'bps' ? bps : v === 'data' ? dataOff : v;
    if (type === 3 && count === 1) b.writeUInt16LE(value, o + 8); else b.writeUInt32LE(value, o + 8);
  });
  if (spp === 4) for (let i = 0; i < 4; i++) b.writeUInt16LE(8, bps + i * 2);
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
  'ga.png': png(4),
  'ga16.png': png(4, 16),
  'ga-adam7.png': png(4, 8, 1),
  'ga.tga': tga(true),
  'ga.tif': tif(true),
  'ga16.tif': tif(true, 16),
};

// Each case: in-page loader expression, then the RGB every texel must sample to;
// 'A' stands for that texel's alpha (gray+alpha files read as (gray, alpha, 0)).
const LDR = RGB8.map((v) => v / 255);
const GA = [GRAY8 / 255, 'A', 0];
const CASES = [
  ['PNG, scene bounded path', 'bounded("rgba.png")', LDR],
  ['PNG, viewer TextureLoader path', 'viaLoader("rgba.png")', LDR],
  ['gray+alpha PNG, bounded path', 'bounded("ga.png")', GA],
  ['gray+alpha PNG, viewer path', 'loadGrayAlphaPngTexture(blob("ga.png"), Infinity)', GA],
  ['16-bit gray+alpha PNG', 'bounded("ga16.png")', GA],
  ['interlaced gray+alpha PNG', 'bounded("ga-adam7.png")', GA],
  ['gray+alpha TGA', 'bound(loadTgaTexture(blob("ga.tga"), "ga.tga"))', GA],
  ['gray+alpha TIF', 'bound(loadTifTexture(blob("ga.tif"), "ga.tif"))', GA],
  ['16-bit gray+alpha TIF', 'bound(loadTifTexture(blob("ga16.tif"), "ga16.tif"))', GA],
  ['TGA', 'loadTgaTexture(blob("rgba.tga"), "rgba.tga")', LDR],
  ['TGA, scene tier step', 'bound(loadTgaTexture(blob("rgba.tga"), "rgba.tga"))', LDR],
  ['TIF', 'loadTifTexture(blob("rgba.tif"), "rgba.tif")', LDR],
  ['TIF, scene tier step', 'bound(loadTifTexture(blob("rgba.tif"), "rgba.tif"))', LDR],
  ['RGBA EXR', 'loadExrTexture(blob("rgba.exr"))', [0.5, 0.5, 1]],
  ['RGBA EXR, scene tier step', 'bound(loadExrTexture(blob("rgba.exr")))', [0.5, 0.5, 1]],
  // RRR mirrors the MaterialX 1.39.5 GL renderer; 1.39.6's gives (R, 0, 0), kept RRR by owner decision.
  ['1-channel EXR replicates (1.39.5 GL renderer convention)', 'loadExrTexture(blob("y.exr"))', [0.25, 0.25, 0.25]],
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
      const size = Math.sqrt(r.texels.length);
      for (const [i, texel] of r.texels.entries()) {
        // A 2x2 tier holds one texel per constant-alpha block; the browser's
        // high-quality resize blends neighbouring blocks a little there.
        const alpha = (size === N ? alphaAt(i) : ALPHA[i]) / 255;
        for (let c = 0; c < 3; c++) {
          const want = r.want[c] === 'A' ? alpha : r.want[c];
          const tol = r.want[c] === 'A' && size < N ? 24 / 255 : 1.5 / 255;
          expect(Math.abs(texel[c] - want), `${r.label} texel ${i} channel ${c}: ${texel}`).toBeLessThan(tol);
        }
      }
    }
  });
}

// The graph's zip export "Texture format" conversion keeps stored RGB under any alpha.
test('texture format conversion keeps channels raw', async ({ page, embedURL }) => {
  test.setTimeout(180000);
  await page.goto(embedURL + '/index.html#!graph');
  await page.waitForFunction(() => typeof window.convertTextureBlob === 'function' && window.THREE && THREE.EXRLoader, null, { timeout: 120000 });
  const result = await page.evaluate(async (bytes) => {
    const src = new Blob([new Uint8Array(bytes)], { type: 'image/png' });
    const toExr = await convertTextureBlob(src, 'png', 'exr');
    const exr = new THREE.EXRLoader().setDataType(THREE.FloatType).parse(await toExr.blob.arrayBuffer());
    const back = await convertTextureBlob(toExr.blob, 'exr', 'png');
    const png = await decodeToRGBA8(back.blob);
    const jpg = await convertTextureBlob(src, 'png', 'jpeg');
    const jpgPx = await decodeToRGBA8(jpg.blob);
    const stride = exr.data.length / (exr.width * exr.height);
    const raw = await decodeToRGBA8(src);
    const again = await decodeToRGBA8(await encodePng(raw.data, raw.width, raw.height));
    return { exrOk: toExr.ok, exr: Array.from(exr.data.slice(0, stride)), png: Array.from(png.data.slice(0, 4)),
      raw: Array.from(raw.data), again: Array.from(again.data), jpg: Array.from(jpgPx.data.slice(0, 4)) };
  }, Array.from(FILES['rgba.png']));
  expect(result.exrOk).toBe(true);
  // Texel 0 has alpha 0: its RGB must survive every step.
  expect(result.raw.slice(0, 4)).toEqual([...RGB8, 0]);
  expect(result.again).toEqual(result.raw);
  for (let c = 0; c < 3; c++) expect(Math.abs(result.exr[c] - RGB8[c] / 255), `exr channel ${c}`).toBeLessThan(1e-3);
  expect(result.png.slice(0, 3)).toEqual(RGB8);
  for (let c = 0; c < 3; c++) expect(Math.abs(result.jpg[c] - RGB8[c]), `jpeg channel ${c}`).toBeLessThan(8);
});
