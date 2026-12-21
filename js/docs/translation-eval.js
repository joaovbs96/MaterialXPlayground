// translation-eval.js: evaluates the translation expression trees of js/gen/nodelib-translations.json
// in plain JS for the docs "Try it" panel. Same trees as the formulas, no shader; a node it cannot
// evaluate (or a geometric stream) makes that output "not previewable".
(function (root) {
    const SIZES = { float: 1, integer: 1, boolean: 1, vector2: 2, vector3: 3, color3: 3, vector4: 4, color4: 4 };
    const FIELDS = { outx: 0, outy: 1, outz: 2, outw: 3, outr: 0, outg: 1, outb: 2, outa: 3 };
    const M_FLOAT_EPS = 1e-8;

    class NotPreviewable extends Error {}

    const num = (x) => (typeof x === 'boolean' ? (x ? 1 : 0) : x);
    const isArr = Array.isArray;
    // Component-wise op with scalar broadcast, the way MaterialX's float variants of the math nodes behave.
    const zip = (a, b, f) => {
        a = num(a); b = num(b);
        if (isArr(a) && isArr(b)) return a.map((v, i) => f(v, b[i]));
        if (isArr(a)) return a.map((v) => f(v, b));
        if (isArr(b)) return b.map((v) => f(a, v));
        return f(a, b);
    };
    const each = (a, f) => (isArr(a) ? a.map(f) : f(num(a)));
    const scalar = (x) => { x = num(x); return isArr(x) ? x[0] : x; };
    const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

    function convert(x, t) {
        x = num(x);
        const n = SIZES[t];
        if (!n) throw new NotPreviewable('convert to ' + t);
        if (n === 1) return t === 'integer' ? Math.trunc(scalar(x)) : scalar(x);
        if (!isArr(x)) return new Array(n).fill(x);
        return Array.from({ length: n }, (_, i) => (i < x.length ? x[i] : i === 3 ? 1 : 0));
    }

    const OPS = {
        add: (a) => zip(a.in1, a.in2, (x, y) => x + y),
        subtract: (a) => zip(a.in1, a.in2, (x, y) => x - y),
        multiply: (a) => zip(a.in1, a.in2, (x, y) => x * y),
        divide: (a) => zip(a.in1, a.in2, (x, y) => x / y),
        power: (a) => zip(a.in1, a.in2, (x, y) => Math.pow(x, y)),
        sqrt: (a) => each(a.in, Math.sqrt),
        mix: (a) => zip(zip(a.fg, a.mix, (f, t) => f * t), zip(a.bg, a.mix, (g, t) => g * (1 - t)), (x, y) => x + y),
        dotproduct: (a) => { const x = num(a.in1), y = num(a.in2); return isArr(x) ? x.reduce((s, v, i) => s + v * y[i], 0) : x * y; },
        extract: (a) => num(a.in)[scalar(a.index)],
        luminance: (a) => { const c = num(a.in), k = num(a.lumacoeffs); const l = c[0] * k[0] + c[1] * k[1] + c[2] * k[2]; return [l, l, l]; },
        ifgreater: (a) => (scalar(a.value1) > scalar(a.value2) ? a.in1 : a.in2),
        ifgreatereq: (a) => (scalar(a.value1) >= scalar(a.value2) ? a.in1 : a.in2),
        ifequal: (a) => (scalar(a.value1) === scalar(a.value2) ? a.in1 : a.in2),
        // libraries/pbrlib/genglsl/mx_roughness_anisotropy.glsl
        roughness_anisotropy: (a) => {
            const r2 = clamp(scalar(a.roughness) * scalar(a.roughness), M_FLOAT_EPS, 1);
            const an = scalar(a.anisotropy);
            if (!(an > 0)) return [r2, r2];
            const aspect = Math.sqrt(1 - clamp(an, 0, 0.98));
            return [Math.min(r2 / aspect, 1), r2 * aspect];
        },
    };

    // e: { i } input, { v, t } value, { geom } stream, { op, t, a, o? } node; env: { input: value }.
    function evaluate(e, env) {
        if (!e) throw new NotPreviewable('unconnected input');
        if (e.i != null) {
            if (!(e.i in env)) throw new NotPreviewable('input ' + e.i);
            return env[e.i];
        }
        if ('v' in e) return e.v;
        if (e.geom) throw new NotPreviewable('geometric stream ' + e.geom);
        const a = {};
        Object.keys(e.a || {}).forEach((k) => { a[k] = evaluate(e.a[k], env); });
        if (e.op === 'constant') return a.value;
        if (e.op === 'convert') return convert(a.in, e.t);
        if (/^separate[234]$/.test(e.op)) return num(a.in)[FIELDS[e.o]];
        const f = OPS[e.op];
        if (!f) throw new NotPreviewable(e.op + ' node');
        const out = f(a);
        return e.t === 'integer' ? Math.trunc(scalar(out)) : out;
    }

    // { value } or { error: reason } for one output row.
    function evaluateRow(row, env) {
        try {
            return { value: evaluate(row.expr, env) };
        } catch (err) {
            if (err instanceof NotPreviewable) return { error: err.message };
            throw err;
        }
    }

    // Source parameter values at their nodedef defaults (zero when the nodedef gives none);
    // geometric inputs are left out, so outputs reading them are not previewable.
    function defaultEnv(inputs) {
        const env = {};
        (inputs || []).forEach((i) => {
            if (i.v !== undefined) env[i.n] = i.v;
            else if (!i.geom && SIZES[i.t]) env[i.n] = i.t === 'boolean' ? false : SIZES[i.t] === 1 ? 0 : new Array(SIZES[i.t]).fill(0);
        });
        return env;
    }

    root.MtlxDocsTranslationEval = { evaluate, evaluateRow, defaultEnv, convert, SIZES };
})(typeof window !== 'undefined' ? window : globalThis);
