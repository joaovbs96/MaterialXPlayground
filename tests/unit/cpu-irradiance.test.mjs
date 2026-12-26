// CPU irradiance (js/shared/mtlx-scene-assembly.js cpuIrradianceData /
// cpuIrradianceFromEquirect): analytic answers on synthetic maps, and the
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

test('a constant environment L gives stored irradiance L (E = pi * L, stored as E / pi) at any source size', () => {
    const L = [1, 2, 0.5];
    for (const [W, H] of [[256, 128], [129, 65], [200, 100], [300, 150], [65, 33], [100, 50], [1000, 500], [64, 32], [2, 1], [1, 1]]) {
        const out = MSA.cpuIrradianceData(makeMap(W, H, () => L), W, H);
        assert.equal(out.length, OW * OH * 4);
        for (let i = 0; i < out.length; i += 4) {
            for (let c = 0; c < 3; c++) assert.ok(Math.abs(out[i + c] / L[c] - 1) < 0.005, `${W}x${H} texel ${i / 4} ch ${c}: ${out[i + c]}`);
            assert.equal(out[i + 3], 1);
        }
    }
});

test('half-float sources decode through the lookup table, non-finite texels drop out', () => {
    const W = 128, H = 64, one = MSA.floatToHalf(1.5);
    const data = new Uint16Array(W * H * 4);
    for (let i = 0; i < data.length; i += 4) { data[i] = one; data[i + 1] = one; data[i + 2] = one; data[i + 3] = 0x3C00; }
    data[0] = 0x7C00; data[1] = 0x7E00; // +Inf and NaN in one texel
    const out = MSA.cpuIrradianceData(data, W, H);
    for (let i = 0; i < out.length; i += 4) {
        for (let c = 0; c < 3; c++) assert.ok(Number.isFinite(out[i + c]) && Math.abs(out[i + c] / 1.5 - 1) < 0.01, `texel ${i / 4}: ${out[i + c]}`);
    }
});

// One texel of radiance R against its own area's cosine integral (16x16 sub-cells
// with exact solid angles), as max error in % of the lobe peak R * omega / pi.
const singleTexel = (W, H, tx, ty, R) => {
    const out = MSA.cpuIrradianceData(makeMap(W, H, (d, x, y) => (x === tx && y === ty ? [R, R, R] : [0, 0, 0])), W, H);
    const omega = (2 * Math.PI / W) * (Math.cos(Math.PI * ty / H) - Math.cos(Math.PI * (ty + 1) / H));
    const S = 16, sub = [];
    for (let j = 0; j < S; j++) {
        const ta = Math.PI * (ty + j / S) / H, tb = Math.PI * (ty + (j + 1) / S) / H, tm = (ta + tb) / 2;
        for (let i = 0; i < S; i++) {
            const p = 2 * Math.PI * (tx + (i + 0.5) / S) / W;
            sub.push([Math.sin(tm) * Math.cos(p), Math.cos(tm), Math.sin(tm) * Math.sin(p), (2 * Math.PI / W / S) * (Math.cos(ta) - Math.cos(tb))]);
        }
    }
    let maxErr = 0, total = 0;
    for (let y = 0; y < OH; y++) for (let x = 0; x < OW; x++) {
        const n = dirOf(x, y, OW, OH), got = out[(y * OW + x) * 4];
        let want = 0;
        for (const q of sub) want += q[3] * Math.max(0, n[0] * q[0] + n[1] * q[1] + n[2] * q[2]);
        maxErr = Math.max(maxErr, Math.abs(got - R * want / Math.PI));
        total += got * (2 * Math.PI / OW) * (Math.cos(Math.PI * y / OH) - Math.cos(Math.PI * (y + 1) / OH));
    }
    return { maxErrOfPeak: maxErr / (R * omega / Math.PI), fluxRatio: total / (R * omega) };
};

test('a single bright texel matches its cosine lobe within 1.3% of peak: grid positions, pole rows, odd sizes, small sources', () => {
    const cases = [
        // 512x256 onto the 128x64 grid: grid points, half steps, cell centres.
        [512, 256, 4 * 41 + 2, 4 * 22 + 2], [512, 256, 4 * 41, 4 * 22], [512, 256, 4 * 90 + 1, 4 * 40 + 3], [512, 256, 257, 155],
        // Pole rows on both ends.
        [512, 256, 170, 0], [512, 256, 33, 1], [512, 256, 400, 2], [512, 256, 7, 3], [512, 256, 300, 255],
        [1000, 500, 333, 0], [1000, 500, 0, 499], [200, 100, 101, 1], [200, 100, 50, 99], [129, 65, 65, 0], [129, 65, 64, 32],
        // Sources smaller than the grid (area-overlap path).
        [100, 50, 0, 0], [100, 50, 37, 20], [64, 32, 21, 0], [32, 16, 10, 7],
    ];
    for (const [W, H, tx, ty] of cases) {
        const { maxErrOfPeak, fluxRatio } = singleTexel(W, H, tx, ty, 1000);
        assert.ok(maxErrOfPeak < 0.013, `${W}x${H} texel (${tx},${ty}): max error ${(100 * maxErrOfPeak).toFixed(2)}% of peak`);
        // Loose: the output-grid quadrature of the lobe itself is off by up to ~1% near the poles.
        assert.ok(Math.abs(fluxRatio - 1) < 0.02, `${W}x${H} texel (${tx},${ty}): flux ratio ${fluxRatio}`);
    }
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
        const ex = MSA.cpuIrradianceFromEquirect(tex), sh = MSA.shIrradianceFromEquirect(tex);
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
