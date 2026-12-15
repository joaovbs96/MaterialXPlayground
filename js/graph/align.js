// js/graph/align.js: pure geometry for the Graph Editor's Align and Distribute commands. Plain JS (no JSX),
// so tests/unit can eval it in Node. Rects are { id, x, y, w, h } in React Flow pixels (x, y = top left).
// Backdrop membership is not decided here: the editor commits the moves like a drag (commitLayout).

const GRAPH_ALIGN_OPS = ['left', 'center', 'right', 'top', 'middle', 'bottom'];
const GRAPH_DISTRIBUTE_AXES = ['horizontal', 'vertical'];
const GRAPH_ARRANGE_PREFIXES = ['n:', 'g:', 'i:', 'o:'];
// The document stores xpos/ypos in units of 240 px rounded to 4 decimals (a 0.024 px grid); the editor's
// writer uses graphLayoutUnits. Moves under two grid steps are no-ops, so a repeat after a round trip is one.
const GRAPH_LAYOUT_UNIT_PX = 240;
const graphLayoutUnits = (px) => Math.round((px / GRAPH_LAYOUT_UNIT_PX) * 10000) / 10000;
const GRAPH_ARRANGE_EPS = (2 * GRAPH_LAYOUT_UNIT_PX) / 10000;

// The rect of a selected movable card (n:, g:, i:, o:) or null; backdrops, hidden members of minimized boxes
// (hidden: Set or null) and other cards never move. i: cards of a nodedef-owned interface move but are not
// stored (writeLayoutToDoc finds no element for them). sizeOf(n) gives { w, h } for unmeasured cards.
const graphArrangeRect = (n, hidden, sizeOf) => {
    if (!n || !n.selected || typeof n.id !== 'string' || !n.position) return null;
    if (n.type === 'backdrop' || GRAPH_ARRANGE_PREFIXES.indexOf(n.id.slice(0, 2)) === -1) return null;
    if (n.hidden || (hidden && hidden.has(n.id))) return null;
    const s = (!n.width || !n.height) && sizeOf ? (sizeOf(n) || {}) : {};
    const w = n.width || s.w || 0, h = n.height || s.h || 0;
    if (!(w > 0) || !(h > 0) || !isFinite(n.position.x) || !isFinite(n.position.y)) return null;
    return { id: n.id, x: n.position.x, y: n.position.y, w, h };
};

const graphArrangeRects = (nodes, hidden, sizeOf) => {
    const out = [];
    for (const n of nodes || []) {
        const r = graphArrangeRect(n, hidden, sizeOf);
        if (r) out.push(r);
    }
    return out;
};

// How many cards graphArrangeRects would return, stopping at cap (menu enablement needs at most 3).
const graphArrangeCount = (nodes, hidden, sizeOf, cap) => {
    let k = 0;
    for (const n of nodes || []) {
        if (n && n.selected && graphArrangeRect(n, hidden, sizeOf) && ++k >= cap) break;
    }
    return k;
};

const graphArrangeBounds = (rects) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of rects) {
        x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y);
        x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h);
    }
    return { x0, y0, x1, y1 };
};

// Keeps only real moves: { id: { x, y } } for the rects whose position changed.
const graphArrangeMoves = (rects, next) => {
    const out = {};
    for (const r of rects) {
        const p = next[r.id];
        if (!p) continue;
        if (Math.abs(p.x - r.x) > GRAPH_ARRANGE_EPS || Math.abs(p.y - r.y) > GRAPH_ARRANGE_EPS) out[r.id] = { x: p.x, y: p.y };
    }
    return out;
};

// Aligns 2 or more rects to an edge or centre line of their common bounds; moves on one axis only.
const graphAlignRects = (rects, op) => {
    if (!rects || rects.length < 2 || GRAPH_ALIGN_OPS.indexOf(op) === -1) return {};
    const b = graphArrangeBounds(rects);
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    const next = {};
    for (const r of rects) {
        let x = r.x, y = r.y;
        if (op === 'left') x = b.x0;
        else if (op === 'center') x = cx - r.w / 2;
        else if (op === 'right') x = b.x1 - r.w;
        else if (op === 'top') y = b.y0;
        else if (op === 'middle') y = cy - r.h / 2;
        else y = b.y1 - r.h;
        next[r.id] = { x, y };
    }
    return graphArrangeMoves(rects, next);
};

// Equal gaps between 3 or more rects along one axis, inside their current bounds. Order follows the leading
// edge (ties: centre, then id); the first starts on the near bound and the last in order ends on the far one,
// so it moves when an earlier, wider card reached further. Negative gaps overlap evenly; the other axis stays.
const graphDistributeRects = (rects, axis) => {
    if (!rects || rects.length < 3 || GRAPH_DISTRIBUTE_AXES.indexOf(axis) === -1) return {};
    const h = axis === 'horizontal';
    const lead = (r) => (h ? r.x : r.y);
    const size = (r) => (h ? r.w : r.h);
    const order = rects.slice().sort((a, b) => (lead(a) - lead(b))
        || ((lead(a) + size(a) / 2) - (lead(b) + size(b) / 2)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const b = graphArrangeBounds(rects);
    const start = h ? b.x0 : b.y0, end = h ? b.x1 : b.y1;
    const total = order.reduce((s, r) => s + size(r), 0);
    const gap = (end - start - total) / (order.length - 1);
    const next = {};
    let at = start;
    for (const r of order) {
        next[r.id] = h ? { x: at, y: r.y } : { x: r.x, y: at };
        at += size(r) + gap;
    }
    return graphArrangeMoves(rects, next);
};

// One entry point for the editor: op is an align op or 'distribute-horizontal' / 'distribute-vertical'.
const graphArrange = (rects, op) => {
    if (typeof op === 'string' && op.indexOf('distribute-') === 0) return graphDistributeRects(rects, op.slice(11));
    return graphAlignRects(rects, op);
};

// Fewest cards an op needs: 2 to align, 3 to distribute.
const graphArrangeMin = (op) => (typeof op === 'string' && op.indexOf('distribute-') === 0 ? 3 : 2);

if (typeof window !== 'undefined') {
    Object.assign(window, {
        GRAPH_ALIGN_OPS, GRAPH_DISTRIBUTE_AXES, GRAPH_ARRANGE_EPS, graphLayoutUnits, graphArrangeRects, graphArrangeCount, graphAlignRects, graphDistributeRects, graphArrange, graphArrangeMin,
    });
}
