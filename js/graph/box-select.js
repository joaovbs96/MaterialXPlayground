// js/graph/box-select.js: geometry for the Graph Editor's edge box-select (edgesInRect).
// Conservative path bounds skip edges that cannot change the answer; samples are
// cached in path coordinates per edge, keyed by its `d`. Plain JS, unit-tested in Node.

// Screen-pixel margin around the bounds tests, so float error never flips a decision.
const BOX_SEL_EPS = 0.5;

// Extremes of one axis of a cubic Bezier on t in [0, 1] (roots of the derivative).
const boxSelCubicRange = (p0, p1, p2, p3) => {
    let lo = Math.min(p0, p3), hi = Math.max(p0, p3);
    const a = -p0 + 3 * p1 - 3 * p2 + p3, b = 2 * (p0 - 2 * p1 + p2), c = p1 - p0;
    const ts = [];
    if (Math.abs(a) < 1e-12) { if (Math.abs(b) > 1e-12) ts.push(-c / b); }
    else {
        const disc = b * b - 4 * a * c;
        if (disc >= 0) { const s = Math.sqrt(disc); ts.push((-b + s) / (2 * a), (-b - s) / (2 * a)); }
    }
    for (const t of ts) {
        if (!(t > 0 && t < 1)) continue;
        const u = 1 - t;
        const v = u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
    }
    return [lo, hi];
};

// Tight bounds of a cubic Bezier from its four points [x, y].
const boxSelCubicBounds = (p0, p1, p2, p3) => {
    const x = boxSelCubicRange(p0[0], p1[0], p2[0], p3[0]);
    const y = boxSelCubicRange(p0[1], p1[1], p2[1], p3[1]);
    return { minX: x[0], minY: y[0], maxX: x[1], maxY: y[1] };
};

const BOX_SEL_ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, Z: 0 };

// Bounds of an SVG path `d` in path coordinates, padded for float error, or null when
// the path is not one subpath of M/L/H/V/C/S/Q/T/Z (arcs etc.) or has zero size.
// null means "no shortcut": the caller samples the path as before.
const boxSelPathBounds = (d) => {
    if (typeof d !== 'string') return null;
    const toks = d.match(/[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
    if (!toks || d.replace(/[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g, '').replace(/[\s,]/g, '') !== '') return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const add = (x, y) => {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
    };
    const addCubic = (p0, p1, p2, p3) => {
        const b = boxSelCubicBounds(p0, p1, p2, p3);
        add(b.minX, b.minY); add(b.maxX, b.maxY);
    };
    let i = 0, cmd = '', cx = 0, cy = 0, sx = 0, sy = 0, moves = 0;
    let lastC = null, lastQ = null; // reflected control points for S and T
    while (i < toks.length) {
        const t = toks[i];
        if (/^[A-Za-z]$/.test(t)) {
            if (!(t.toUpperCase() in BOX_SEL_ARGS)) return null;
            cmd = t; i++;
            if (cmd.toUpperCase() !== 'Z') continue;
        } else if (!cmd || cmd.toUpperCase() === 'Z') return null;
        const up = cmd.toUpperCase(), rel = cmd !== up, n = BOX_SEL_ARGS[up];
        const v = [];
        for (let k = 0; k < n; k++) {
            const num = Number(toks[i + k]);
            if (i + k >= toks.length || !isFinite(num) || /^[A-Za-z]$/.test(toks[i + k])) return null;
            v.push(num);
        }
        i += n;
        const ox = rel ? cx : 0, oy = rel ? cy : 0;
        let nextC = null, nextQ = null;
        if (up === 'M') {
            if (++moves > 1) return null;
            cx = sx = v[0] + ox; cy = sy = v[1] + oy; add(cx, cy);
            cmd = rel ? 'l' : 'L'; // extra pairs after a moveto are lineto
        } else if (up === 'L') {
            cx = v[0] + ox; cy = v[1] + oy; add(cx, cy);
        } else if (up === 'H') {
            cx = v[0] + ox; add(cx, cy);
        } else if (up === 'V') {
            cy = v[0] + oy; add(cx, cy);
        } else if (up === 'C' || up === 'S') {
            const p0 = [cx, cy];
            const p1 = up === 'C' ? [v[0] + ox, v[1] + oy] : (lastC ? [2 * cx - lastC[0], 2 * cy - lastC[1]] : [cx, cy]);
            const r = up === 'C' ? 2 : 0;
            const p2 = [v[r] + ox, v[r + 1] + oy], p3 = [v[r + 2] + ox, v[r + 3] + oy];
            addCubic(p0, p1, p2, p3);
            nextC = p2; cx = p3[0]; cy = p3[1];
        } else if (up === 'Q' || up === 'T') {
            const q = up === 'Q' ? [v[0] + ox, v[1] + oy] : (lastQ ? [2 * cx - lastQ[0], 2 * cy - lastQ[1]] : [cx, cy]);
            const r = up === 'Q' ? 2 : 0;
            const p3 = [v[r] + ox, v[r + 1] + oy];
            // A quadratic is the cubic with these elevated control points.
            addCubic([cx, cy], [cx + 2 / 3 * (q[0] - cx), cy + 2 / 3 * (q[1] - cy)],
                [p3[0] + 2 / 3 * (q[0] - p3[0]), p3[1] + 2 / 3 * (q[1] - p3[1])], p3);
            nextQ = q; cx = p3[0]; cy = p3[1];
        } else if (up === 'Z') {
            cx = sx; cy = sy;
        }
        if (moves === 0) return null;
        lastC = nextC; lastQ = nextQ;
    }
    if (!moves || !(maxX > minX || maxY > minY)) return null;
    const pad = 0.01 + 1e-5 * Math.max(Math.abs(minX), Math.abs(minY), Math.abs(maxX), Math.abs(maxY));
    return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
};

// Screen bounds of path bounds under an affine matrix {a, b, c, d, e, f} (all four corners).
const boxSelMapBounds = (b, m) => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of [[b.minX, b.minY], [b.maxX, b.minY], [b.minX, b.maxY], [b.maxX, b.maxY]]) {
        const sx = m.a * x + m.c * y + m.e, sy = m.b * x + m.d * y + m.f;
        if (sx < minX) minX = sx; if (sx > maxX) maxX = sx;
        if (sy < minY) minY = sy; if (sy > maxY) maxY = sy;
    }
    return { minX, minY, maxX, maxY };
};

// 'out': no point of the path can be inside rect; 'in': every point is; else 'straddle'.
const boxSelClassify = (sb, rect) => {
    if (!(sb.maxX >= rect.left - BOX_SEL_EPS && sb.minX <= rect.right + BOX_SEL_EPS
        && sb.maxY >= rect.top - BOX_SEL_EPS && sb.minY <= rect.bottom + BOX_SEL_EPS)) return 'out';
    if (sb.minX >= rect.left + BOX_SEL_EPS && sb.maxX <= rect.right - BOX_SEL_EPS
        && sb.minY >= rect.top + BOX_SEL_EPS && sb.maxY <= rect.bottom - BOX_SEL_EPS) return 'in';
    return 'straddle';
};

// The sampling edgesInRect always used: ~6 unit steps, at most ~200, endpoint included.
// at(dist) returns {x, y}; result is a flat [x0, y0, x1, y1, ...], empty for a bad length.
const boxSelSamplePath = (len, at) => {
    if (!isFinite(len) || len <= 0) return new Float64Array(0);
    const step = Math.max(6, len / 200);
    const out = [];
    for (let d = 0; d <= len + step; d += step) {
        const p = at(Math.min(d, len));
        out.push(p.x, p.y);
    }
    return Float64Array.from(out);
};

// Same inside test as the per-frame loop it replaces; stops early once any-mode is decided.
const boxSelTestPoints = (pts, m, rect, needAll) => {
    let anyIn = false, allIn = true;
    for (let k = 0; k < pts.length; k += 2) {
        const x = pts[k], y = pts[k + 1];
        const sxp = m.a * x + m.c * y + m.e;
        const syp = m.b * x + m.d * y + m.f;
        const inside = sxp >= rect.left && sxp <= rect.right && syp >= rect.top && syp <= rect.bottom;
        anyIn = anyIn || inside;
        allIn = allIn && inside;
        if (anyIn && !allIn && !needAll) break;
    }
    return { anyIn, allIn };
};

// Per-drag cache: edge id -> { d, bounds, pts }. A changed `d` resets the entry.
const boxSelCache = () => new Map();
const boxSelEntry = (cache, id, d) => {
    let e = cache.get(id);
    if (!e || e.d !== d) {
        e = { d, bounds: boxSelPathBounds(d), pts: null };
        cache.set(id, e);
    }
    return e;
};

if (typeof window !== 'undefined') {
    Object.assign(window, {
        boxSelCubicBounds, boxSelPathBounds, boxSelMapBounds, boxSelClassify,
        boxSelSamplePath, boxSelTestPoints, boxSelCache, boxSelEntry,
    });
}
