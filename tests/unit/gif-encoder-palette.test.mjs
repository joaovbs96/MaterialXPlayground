import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENCODER_PATH = path.join(ROOT, 'js', 'shared', 'gif-encoder.js');

function loadCore() {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(ENCODER_PATH, 'utf8'), context, { filename: ENCODER_PATH });
  return context.mtlxGifCore;
}

// Minimal GIF89a reader: global/local color tables, graphic control
// extension, LZW image data, frames composited onto a running canvas.
function decodeGif(bytes) {
  let p = 0;
  const u8 = () => bytes[p++];
  const u16 = () => { const v = bytes[p] | (bytes[p + 1] << 8); p += 2; return v; };
  const table = (flags) => {
    const out = [];
    for (let i = 0, n = 1 << ((flags & 7) + 1); i < n; i++) out.push([u8(), u8(), u8()]);
    return out;
  };
  assert.equal(String.fromCharCode(...bytes.subarray(0, 6)), 'GIF89a');
  p = 6;
  const width = u16(), height = u16(), screenFlags = u8();
  p += 2;
  const globalTable = screenFlags & 0x80 ? table(screenFlags) : null;
  const canvas = new Uint8ClampedArray(width * height * 4);
  const frames = [];
  let gce = null;
  for (;;) {
    const block = u8();
    if (block === 0x3B) break;
    if (block === 0x21) {
      const label = u8();
      if (label === 0xF9) {
        p++;
        const f = u8();
        gce = { disposal: (f >> 2) & 7, transparent: !!(f & 1), delay: u16(), index: u8() };
        p++;
      } else {
        for (let s = u8(); s; s = u8()) p += s;
      }
      continue;
    }
    assert.equal(block, 0x2C, 'unexpected block 0x' + block.toString(16));
    p += 8;
    const f = u8();
    const localTable = f & 0x80 ? table(f) : null;
    const palette = localTable || globalTable;
    const minCode = u8();
    const chunks = [];
    for (let s = u8(); s; s = u8()) { chunks.push(bytes.subarray(p, p + s)); p += s; }
    const indices = lzwDecode(Buffer.concat(chunks), minCode, width * height);
    for (let i = 0; i < indices.length; i++) {
      const q = i * 4;
      if (gce && gce.transparent && indices[i] === gce.index) { canvas[q] = canvas[q + 1] = canvas[q + 2] = canvas[q + 3] = 0; continue; }
      const c = palette[indices[i]];
      canvas[q] = c[0]; canvas[q + 1] = c[1]; canvas[q + 2] = c[2]; canvas[q + 3] = 255;
    }
    frames.push({ palette, usesGlobal: !localTable, indices, gce, rgba: new Uint8ClampedArray(canvas) });
    gce = null;
  }
  return { width, height, globalTable, frames };
}

function lzwDecode(data, minCode, count) {
  const out = new Uint8Array(count);
  const clear = 1 << minCode, eoi = clear + 1;
  const prefix = new Int32Array(4096), suffix = new Uint8Array(4096), first = new Uint8Array(4096), stack = new Uint8Array(4097);
  for (let i = 0; i < clear; i++) { suffix[i] = i; first[i] = i; }
  let size = minCode + 1, next = eoi + 1, prev = -1, o = 0, bits = 0, acc = 0, d = 0;
  while (o < count) {
    while (bits < size && d < data.length) { acc |= data[d++] << bits; bits += 8; }
    if (bits < size) break;
    const code = acc & ((1 << size) - 1);
    acc >>>= size; bits -= size;
    if (code === clear) { size = minCode + 1; next = eoi + 1; prev = -1; continue; }
    if (code === eoi) break;
    if (prev < 0) { out[o++] = code; prev = code; continue; }
    let c = code, sp = 0;
    if (c >= next) { stack[sp++] = first[prev]; c = prev; }
    while (c >= clear) { stack[sp++] = suffix[c]; c = prefix[c]; }
    stack[sp++] = c;
    while (sp && o < count) out[o++] = stack[--sp];
    if (next < 4096) {
      prefix[next] = prev; suffix[next] = c; first[next] = c; next++;
      if (next === 1 << size && size < 12) size++;
    }
    prev = code;
  }
  return out;
}

function encode(frames, { width, height, transparent = false, dither = true }) {
  const enc = loadCore()().createEncoder({ width, height, transparent });
  for (const f of frames) enc.addFrame(f, { delayMs: 40, dither });
  return decodeGif(enc.finish());
}

function mean(rgba, opaqueOnly) {
  const m = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (opaqueOnly && rgba[i + 3] < 128) continue;
    m[0] += rgba[i]; m[1] += rgba[i + 1]; m[2] += rgba[i + 2]; n++;
  }
  return m.map((v) => v / n);
}

function maxMeanDeviation(src, out, opaqueOnly) {
  const a = mean(src, opaqueOnly), b = mean(out, opaqueOnly);
  return Math.max(...a.map((v, c) => Math.abs(v - b[c])));
}

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// Near-white neutral turntable stand-in: clipped backdrop, shaded sphere whose
// light turns with the frame, slow exposure drift and per-channel render noise.
function nearWhiteFrame(w, h, i, n) {
  const rand = rng(1000 + i * 7919);
  const out = new Uint8ClampedArray(w * h * 4);
  const gain = 1 + 0.03 * Math.sin(2 * Math.PI * i / n);
  const la = 2 * Math.PI * i / n;
  const L = [Math.cos(la) * 0.6, 0.6, Math.sin(la) * 0.6 + 0.5];
  const ll = Math.hypot(...L);
  const cx = w / 2, cy = h * 0.45, R = Math.min(w, h) * 0.3;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 262 - 20 * (y / h);
      const dx = (x - cx) / R, dy = (y - cy) / R, d2 = dx * dx + dy * dy;
      if (d2 < 1) {
        const nz = Math.sqrt(1 - d2);
        v = 120 + 125 * Math.max(0, (dx * L[0] - dy * L[1] + nz * L[2]) / ll);
      }
      v *= gain;
      const q = (y * w + x) * 4;
      out[q] = v + (rand() - 0.5) * 6;
      out[q + 1] = v + (rand() - 0.5) * 6;
      out[q + 2] = v + (rand() - 0.5) * 6;
      out[q + 3] = 255;
    }
  }
  return out;
}

test('the encoder core has no outer-scope references (it is stringified into a worker)', () => {
  const core = loadCore();
  const bare = vm.createContext({});
  const api = vm.runInContext('(' + core.toString() + ')()', bare);
  assert.equal(typeof api.createEncoder, 'function');
});

test('identical frames share one palette and encode to identical pixels', () => {
  const w = 64, h = 64;
  const frame = nearWhiteFrame(w, h, 3, 24);
  const gif = encode([frame, frame, frame], { width: w, height: h });
  assert.equal(gif.frames.length, 3);
  assert.ok(gif.globalTable, 'the first palette is written as the global color table');
  for (const f of gif.frames) {
    assert.equal(f.usesGlobal, true);
    assert.deepEqual(f.palette, gif.frames[0].palette);
    assert.deepEqual(f.indices, gif.frames[0].indices);
  }
});

test('slowly varying near-white frames stay within 1 level of their source mean', () => {
  const w = 96, h = 96, n = 24;
  const frames = [];
  for (let i = 0; i < n; i++) frames.push(nearWhiteFrame(w, h, i, n));
  const gif = encode(frames, { width: w, height: h });
  const devs = frames.map((f, i) => maxMeanDeviation(f, gif.frames[i].rgba, false));
  const worst = Math.max(...devs);
  assert.ok(worst <= 1, 'worst frame mean deviation ' + worst.toFixed(2) + ' at frame ' + devs.indexOf(worst));
  const tables = gif.frames.map((f) => JSON.stringify(f.palette));
  const switches = tables.filter((t, i) => i && t !== tables[i - 1]).length;
  assert.ok(switches < n / 2, 'similar frames mostly reuse a palette, got ' + switches + ' switches');
});

// The frame-84 failure: a dithered value at the edge of the dominant 5-bit cell
// used to fix that cell's color to a tinted neighbor entry for the whole frame.
test('every pixel maps to its exact nearest entry, so a cell edge seed cannot tint the frame', () => {
  const w = 48, h = 48;
  const frame = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const tinted = (i % w) >= w - 8;
    frame.set(tinted ? [240, 252, 253, 255] : [253, 253, 253, 255], i * 4);
  }
  frame.set([248, 253, 253, 255], 0);
  for (const dither of [true, false]) {
    const gif = encode([frame], { width: w, height: h, dither });
    const dev = maxMeanDeviation(frame, gif.frames[0].rgba, false);
    assert.ok(dev <= 1, 'dither=' + dither + ' mean deviation ' + dev.toFixed(2));
  }
});

test('a frame whose colors change gets a fresh palette and keeps its mean', () => {
  const w = 64, h = 64;
  const ramp = (c) => {
    const f = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const t = (i % w) / (w - 1);
      f.set([c[0] * t, c[1] * t, c[2] * t, 255], i * 4);
    }
    return f;
  };
  const frames = [ramp([255, 40, 20]), ramp([255, 40, 20]), ramp([20, 60, 255])];
  const gif = encode(frames, { width: w, height: h });
  assert.equal(gif.frames[1].usesGlobal, true);
  assert.equal(gif.frames[2].usesGlobal, false);
  frames.forEach((f, i) => assert.ok(maxMeanDeviation(f, gif.frames[i].rgba, false) <= 1, 'frame ' + i));
});

test('transparent frames keep index 0 transparent and opaque pixels opaque across reused palettes', () => {
  const w = 64, h = 64, n = 6;
  const frames = [];
  for (let i = 0; i < n; i++) {
    const f = nearWhiteFrame(w, h, i, n);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if ((x - w / 2) ** 2 + (y - h * 0.45) ** 2 >= (w * 0.3) ** 2) f[(y * w + x) * 4 + 3] = 0;
      }
    }
    frames.push(f);
  }
  const gif = encode(frames, { width: w, height: h, transparent: true });
  gif.frames.forEach((f, i) => {
    assert.equal(f.gce.transparent, true);
    assert.equal(f.gce.index, 0);
    assert.equal(f.gce.disposal, 2);
    for (let p = 0; p < w * h; p++) {
      const clear = frames[i][p * 4 + 3] < 128;
      assert.equal(f.indices[p] === 0, clear, 'frame ' + i + ' pixel ' + p);
      assert.equal(f.rgba[p * 4 + 3], clear ? 0 : 255);
    }
    assert.ok(maxMeanDeviation(frames[i], f.rgba, true) <= 1, 'frame ' + i);
  });
});

test('an encoder finished without frames still writes a valid empty GIF', () => {
  const enc = loadCore()().createEncoder({ width: 16, height: 16 });
  const gif = decodeGif(enc.finish());
  assert.equal(gif.frames.length, 0);
  assert.equal(gif.width, 16);
});
