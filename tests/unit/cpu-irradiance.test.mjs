// Exact CPU irradiance (js/shared/mtlx-scene-assembly.js exactIrradianceData /
// exactIrradianceFromEquirect): analytic answers on synthetic maps, and the
// same orientation and flipY contract as shIrradianceFromEquirect.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILES = ['mtlx-gen-core.js', 'mtlx-three-material.js', 'mtlx-scene-assembly.js'].map((f) => path.join(ROOT, 'js', 'shared', f));

// Minimal THREE stand-in: only what the two irradiance builders construct.
function DataTexture(data, width, height, format, type) { this.image = { data, width, height }; this.format = format; this.type = type; }
function load() {
    const ctx = vm.createContext({ console });
    for (const f of FILES) vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: f });
    ctx.THREE = { DataTexture, RGBAFormat: 1023, HalfFloatType: 1016 };
    return ctx.MtlxSceneAssembly;
}
const MSA = load();

// Same texel->direction mapping as both builders (theta from row, phi from column).
const dirOf = (x, y, W, H) => {
    const t = Math.PI * (y + 0.5) / H, p = 2 * Math.PI * (x + 0.5) / W;
    return [Math.sin(t) * Math.cos(p), Math.cos(t), Math.sin(t) * Math.sin(p)];
};
const makeMap = (W, H, fn) => {
    const data = new Float32Array(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const v = fn(dirOf(x, y, W, H), x, y), o = (y * W + x) * 4;
        data[o] = v[0]; data[o + 1] = v[1]; data[o + 2] = v[2]; data[o + 3] = 1;
    }
    return data;
};
const OW = MSA.IRRADIANCE_OUT_W, OH = MSA.IRRADIANCE_OUT_H;

test('a constant environment L gives stored irradiance L (E = pi * L, stored as E / pi)', () => {
    const L = [1, 2, 0.5];
    const out = MSA.exactIrradianceData(makeMap(256, 128, () => L), 256, 128);
    assert.equal(out.length, OW * OH * 4);
    for (let i = 0; i < out.length; i += 4) {
        for (let c = 0; c < 3; c++) assert.ok(Math.abs(out[i + c] / L[c] - 1) < 0.005, `texel ${i / 4} ch ${c}: ${out[i + c]}`);
        assert.equal(out[i + 3], 1);
    }
});

test('half-float sources decode through the lookup table, non-finite texels drop out', () => {
    const W = 128, H = 64, one = MSA.floatToHalf(1.5);
    const data = new Uint16Array(W * H * 4);
    for (let i = 0; i < data.length; i += 4) { data[i] = one; data[i + 1] = one; data[i + 2] = one; data[i + 3] = 0x3C00; }
    data[0] = 0x7C00; data[1] = 0x7E00; // +Inf and NaN in one texel
    const out = MSA.exactIrradianceData(data, W, H);
    for (let i = 0; i < out.length; i += 4) {
        for (let c = 0; c < 3; c++) assert.ok(Number.isFinite(out[i + c]) && Math.abs(out[i + c] / 1.5 - 1) < 0.01, `texel ${i / 4}: ${out[i + c]}`);
    }
});

test('a single bright texel gives its cosine lobe exactly (no downsample)', () => {
    const W = 64, H = 32, R = 1000, tx = 17, ty = 9;
    const out = MSA.exactIrradianceData(makeMap(W, H, (d, x, y) => (x === tx && y === ty ? [R, R, R] : [0, 0, 0])), W, H);
    const d = dirOf(tx, ty, W, H);
    const omega = (2 * Math.PI / W) * (Math.PI / H) * Math.sin(Math.PI * (ty + 0.5) / H);
    let peak = 0;
    for (let y = 0; y < OH; y++) for (let x = 0; x < OW; x++) {
        const n = dirOf(x, y, OW, OH);
        const want = R * omega * Math.max(0, n[0] * d[0] + n[1] * d[1] + n[2] * d[2]) / Math.PI;
        const got = out[(y * OW + x) * 4];
        assert.ok(Math.abs(got - want) <= 1e-4 * R * omega, `(${x},${y}) got ${got} want ${want}`);
        peak = Math.max(peak, got);
    }
    assert.ok(peak > 0.99 * R * omega / Math.PI);
});

test('a single bright texel in a larger map keeps its flux and its lobe direction after the downsample', () => {
    const W = 512, H = 256, R = 5000, tx = 301, ty = 77;
    const out = MSA.exactIrradianceData(makeMap(W, H, (d, x, y) => (x === tx && y === ty ? [R, 0, 0] : [0, 0, 0])), W, H);
    const flux = R * (2 * Math.PI / W) * (Math.PI / H) * Math.sin(Math.PI * (ty + 0.5) / H);
    // The cosine lobe integrates to pi over the sphere, so sum(E/pi * dOmega) = flux.
    let total = 0, best = -1, bestK = 0;
    for (let y = 0; y < OH; y++) for (let x = 0; x < OW; x++) {
        const v = out[(y * OW + x) * 4];
        total += v * (2 * Math.PI / OW) * (Math.PI / OH) * Math.sin(Math.PI * (y + 0.5) / OH);
        if (v > best) { best = v; bestK = y * OW + x; }
    }
    assert.ok(Math.abs(total / flux - 1) < 0.01, `flux ratio ${total / flux}`);
    const n = dirOf(bestK % OW, Math.floor(bestK / OW), OW, OH), d = dirOf(tx, ty, W, H);
    const angle = Math.acos(Math.min(1, n[0] * d[0] + n[1] * d[1] + n[2] * d[2])) * 180 / Math.PI;
    assert.ok(angle < 6, `lobe peak ${angle.toFixed(2)} deg from the light`);
});

test('orientation and flipY match the SH builder on a smooth (order <= 2) map', () => {
    const W = 256, H = 128;
    // Linear plus quadratic terms off every axis: SH l<=2 is exact here, so any
    // axis swap or mirror in either builder shows up as a large difference.
    const L = (d) => {
        const v = 1 + 0.6 * d[0] - 0.3 * d[1] + 0.45 * d[2] + 0.4 * d[0] * d[2] + 0.25 * d[1] * d[2];
        return [v, 0.5 * v, 2 * v];
    };
    const data = makeMap(W, H, L);
    for (const flipY of [false, true]) {
        const tex = { image: { data, width: W, height: H }, flipY };
        const ex = MSA.exactIrradianceFromEquirect(tex), sh = MSA.shIrradianceFromEquirect(tex);
        assert.equal(ex.flipY, flipY);
        assert.equal(ex.image.width, sh.image.width);
        assert.equal(ex.image.height, sh.image.height);
        let peak = 0, maxErr = 0;
        for (let i = 0; i < ex.image.data.length; i++) {
            if (i % 4 === 3) continue;
            const a = MSA.halfToFloat(ex.image.data[i]), b = MSA.halfToFloat(sh.image.data[i]);
            peak = Math.max(peak, b); maxErr = Math.max(maxErr, Math.abs(a - b));
        }
        assert.ok(maxErr / peak < 0.01, `flipY=${flipY}: max |exact - SH| = ${(100 * maxErr / peak).toFixed(3)}% of peak`);
    }
});
