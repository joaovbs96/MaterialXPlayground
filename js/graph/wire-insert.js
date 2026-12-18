// js/graph/wire-insert.js: inserting a dragged node onto a wire (B3). Which cards qualify, which ports the
// splice wires, and the polyline hit test behind the drag highlight. Plain JS (no JSX), so tests/unit can
// eval it in Node. Port types and validity come from the editor (isValidConnection, flowPortType).

// Conservative rule: one node card with no wire at all (n: nodes and instance nodegraph cards only; never
// interface pins, outputs, definition cards or backdrops) and at least one input and one output.
const wireInsertEligible = (node, edges) => {
    if (!node || typeof node.id !== 'string') return false;
    const kind = node.id.slice(0, 2);
    if (kind !== 'n:' && kind !== 'g:') return false;
    const d = node.data || {};
    if (d.functional || d.kind === 'nodedef') return false;
    if (!(d.outputs || []).length || !(d.allInputs || d.inputs || []).length) return false;
    for (const e of edges || []) if (e.source === node.id || e.target === node.id) return false;
    return true;
};

// Inputs in nodedef order (unknown order last, stable); uniform inputs never take a node output.
const wireInsertInputs = (inputs) => (inputs || [])
    .map((p, i) => ({ p, i, k: typeof p.defIndex === 'number' ? p.defIndex : Infinity }))
    .filter((x) => !x.p.uniform)
    .sort((a, b) => (a.k - b.k) || (a.i - b.i))
    .map((x) => x.p);

// First port whose connection passes valid(), an exact type match before an unresolved (wildcard) one.
const wireInsertFirst = (list, want, connOf, valid) => {
    let wild = null;
    for (const p of list) {
        if (!valid(connOf(p))) continue;
        if (p.type && want && p.type === want) return p;
        if (!wild) wild = p;
    }
    return wild;
};

// The splice for edge with ports { inputs, outputs } of card nodeId, or null. typeOf(id, handle, isSource)
// reads a port type. connections: node output into the old target first (replaces the wire), then old source
// into the node input.
const wireInsertPlan = (edge, ports, nodeId, valid, typeOf) => {
    if (!edge || !ports || !nodeId || edge.source === nodeId || edge.target === nodeId) return null;
    const srcType = typeOf(edge.source, edge.sourceHandle, true) || '';
    const dstType = typeOf(edge.target, edge.targetHandle, false) || '';
    const toIn = (p) => ({ source: edge.source, sourceHandle: edge.sourceHandle, target: nodeId, targetHandle: 'in:' + p.name });
    const fromOut = (p) => ({ source: nodeId, sourceHandle: 'out:' + p.name, target: edge.target, targetHandle: edge.targetHandle });
    const input = wireInsertFirst(wireInsertInputs(ports.inputs), srcType, toIn, valid);
    if (!input) return null;
    const output = wireInsertFirst(ports.outputs || [], dstType, fromOut, valid);
    if (!output) return null;
    return { input: input.name, output: output.name, connections: [fromOut(output), toIn(input)] };
};

// Liang-Barsky: does segment (x0, y0)-(x1, y1) touch rect {left, top, right, bottom}?
const wireInsertSegHitsRect = (x0, y0, x1, y1, r) => {
    let t0 = 0, t1 = 1;
    const dx = x1 - x0, dy = y1 - y0;
    const p = [-dx, dx, -dy, dy], q = [x0 - r.left, r.right - x0, y0 - r.top, r.bottom - y0];
    for (let i = 0; i < 4; i++) {
        if (p[i] === 0) { if (q[i] < 0) return false; continue; }
        const t = q[i] / p[i];
        if (p[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
    return true;
};

// Squared distance from point (px, py) to segment (x0, y0)-(x1, y1).
const wireInsertSegDist2 = (px, py, x0, y0, x1, y1) => {
    const dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((px - x0) * dx + (py - y0) * dy) / len2 : 0;
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    const ex = x0 + t * dx - px, ey = y0 + t * dy - py;
    return ex * ex + ey * ey;
};

// pts: flat [x0, y0, x1, y1, ...] polyline (box-select.js samples). When it crosses rect, the squared
// distance from point p to it (picks the wire nearest the cursor); else -1.
const wireInsertHit = (pts, rect, p) => {
    if (!pts || pts.length < 2 || !rect) return -1;
    let hit = false, best = Infinity;
    const n = pts.length;
    if (n === 2) {
        hit = pts[0] >= rect.left && pts[0] <= rect.right && pts[1] >= rect.top && pts[1] <= rect.bottom;
        best = p ? (pts[0] - p.x) ** 2 + (pts[1] - p.y) ** 2 : 0;
        return hit ? best : -1;
    }
    for (let k = 0; k + 3 < n; k += 2) {
        if (!hit && wireInsertSegHitsRect(pts[k], pts[k + 1], pts[k + 2], pts[k + 3], rect)) hit = true;
        if (p) {
            const d2 = wireInsertSegDist2(p.x, p.y, pts[k], pts[k + 1], pts[k + 2], pts[k + 3]);
            if (d2 < best) best = d2;
        }
    }
    if (!hit) return -1;
    return p ? best : 0;
};

if (typeof window !== 'undefined') {
    Object.assign(window, { wireInsertEligible, wireInsertInputs, wireInsertPlan, wireInsertHit });
}
