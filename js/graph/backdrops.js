// js/graph/backdrops.js: keeps MaterialX <backdrop> elements consistent while the
// graph editor renames, removes, moves and regroups nodes. Plain JS (no JSX), so
// tests/unit can eval it in Node. Elements are used through their binding methods only.

const bdSafe = (fn, fallback) => { try { return fn(); } catch (e) { return fallback; } };

const bdList = (v) => {
    if (!v) return [];
    if (Array.isArray(v)) return v;
    if (typeof v.size !== 'function') return [];
    const out = [];
    for (let i = 0; i < v.size(); i++) out.push(v.get(i));
    if (typeof v.delete === 'function') bdSafe(() => v.delete(), null);
    return out;
};

// The backdrops directly inside a document or nodegraph.
const backdropsOf = (container) => {
    if (!container) return [];
    if (typeof container.getBackdrops === 'function') return bdList(bdSafe(() => container.getBackdrops(), null));
    return bdList(bdSafe(() => container.getChildren(), null)).filter((c) => bdSafe(() => c.getCategory(), '') === 'backdrop');
};

const bdAttr = (el, name) => bdSafe(() => el.getAttribute(name), '') || '';

const bdContainsOf = (bd) => bdAttr(bd, 'contains').split(',').map((s) => s.trim()).filter(Boolean);

// Rewrites `contains` with the separator the file already used.
const bdSetContains = (bd, names) => {
    const sep = /,\s/.test(bdAttr(bd, 'contains')) ? ', ' : ',';
    bdSafe(() => { bd.setAttribute('contains', names.join(sep)); return true; }, false);
};

const bdNum = (el, name) => {
    const raw = bdAttr(el, name);
    const v = raw === '' ? NaN : parseFloat(raw);
    return isFinite(v) ? v : null;
};

const bdRound = (v) => Math.round(v * 10000) / 10000;

// A contained node was renamed: follow it in every backdrop of the container.
const backdropsRenameNode = (container, oldName, newName) => {
    let n = 0;
    for (const bd of backdropsOf(container)) {
        const names = bdContainsOf(bd);
        if (!names.includes(oldName)) continue;
        bdSetContains(bd, names.map((s) => (s === oldName ? newName : s)));
        n++;
    }
    return n;
};

// Nodes were deleted: drop them from every backdrop of the container.
const backdropsRemoveNames = (container, removed) => {
    const gone = new Set(removed);
    let n = 0;
    for (const bd of backdropsOf(container)) {
        const names = bdContainsOf(bd);
        const kept = names.filter((s) => !gone.has(s));
        if (kept.length === names.length) continue;
        bdSetContains(bd, kept);
        n++;
    }
    return n;
};

const bdCopyAttrs = (from, to) => {
    for (const a of ['contains', 'minimized', 'width', 'height', 'xpos', 'ypos', 'doc', 'uicolor']) {
        const v = bdAttr(from, a);
        if (v !== '') bdSafe(() => { to.setAttribute(a, v); return true; }, false);
    }
};

// Nodes moved from src into dst under the same names (encapsulate). A backdrop whose nodes
// all moved goes along; one that only lost some keeps the rest. Returns the moved backdrop count.
const backdropsMoveToGraph = (src, dst, movedNames) => {
    const moved = new Set(movedNames);
    let n = 0;
    for (const bd of backdropsOf(src)) {
        const names = bdContainsOf(bd);
        const hit = names.filter((s) => moved.has(s));
        if (!hit.length) continue;
        if (hit.length === names.length && dst) {
            const base = bdSafe(() => bd.getName(), 'backdrop1');
            const nm = bdSafe(() => dst.createValidChildName(base), base);
            const copy = bdSafe(() => dst.addBackdrop(nm), null);
            if (copy) {
                bdCopyAttrs(bd, copy);
                bdSafe(() => { src.removeBackdrop(bdSafe(() => bd.getName(), '')); return true; }, false);
                n++;
                continue;
            }
        }
        bdSetContains(bd, names.filter((s) => !moved.has(s)));
    }
    return n;
};

// A nodegraph was dissolved into dst (ungroup): copy its backdrops over, renaming contained nodes
// through nameMap and shifting by (dx, dy) in position units.
const backdropsCopyMapped = (src, dst, nameMap, dx, dy) => {
    let n = 0;
    for (const bd of backdropsOf(src)) {
        const base = bdSafe(() => bd.getName(), 'backdrop1');
        const nm = bdSafe(() => dst.createValidChildName(base), base);
        const copy = bdSafe(() => dst.addBackdrop(nm), null);
        if (!copy) continue;
        bdCopyAttrs(bd, copy);
        const mapped = bdContainsOf(bd).map((s) => nameMap[s]).filter(Boolean);
        bdSetContains(copy, mapped);
        const x = bdNum(bd, 'xpos'), y = bdNum(bd, 'ypos');
        if (x !== null && y !== null) {
            bdSafe(() => { copy.setAttribute('xpos', String(bdRound(x + dx))); copy.setAttribute('ypos', String(bdRound(y + dy))); return true; }, false);
        }
        n++;
    }
    return n;
};

// Grows (never shrinks) each backdrop that has xpos, ypos, width and height so it still covers
// the contained nodes' stored positions. sizeOf(name) returns { w, h } in position units, or null.
const backdropsFit = (container, sizeOf) => {
    let n = 0;
    for (const bd of backdropsOf(container)) {
        const bx = bdNum(bd, 'xpos'), by = bdNum(bd, 'ypos'), bw = bdNum(bd, 'width'), bh = bdNum(bd, 'height');
        if (bx === null || by === null || bw === null || bh === null) continue;
        let x0 = bx, y0 = by, x1 = bx + bw, y1 = by + bh;
        for (const name of bdContainsOf(bd)) {
            const el = bdSafe(() => container.getChild(name), null);
            if (!el) continue;
            const x = bdNum(el, 'xpos'), y = bdNum(el, 'ypos');
            if (x === null || y === null) continue;
            const sz = (sizeOf && sizeOf(name)) || { w: 1, h: 0.5 };
            x0 = Math.min(x0, x); y0 = Math.min(y0, y);
            x1 = Math.max(x1, x + sz.w); y1 = Math.max(y1, y + sz.h);
        }
        const next = { xpos: bdRound(x0), ypos: bdRound(y0), width: bdRound(x1 - x0), height: bdRound(y1 - y0) };
        const cur = { xpos: bx, ypos: by, width: bw, height: bh };
        let changed = false;
        for (const k of Object.keys(next)) {
            if (next[k] === bdRound(cur[k])) continue;
            bdSafe(() => { bd.setAttribute(k, String(next[k])); return true; }, false);
            changed = true;
        }
        if (changed) n++;
    }
    return n;
};

// ---- Drawing, membership and editing (the graph editor's backdrop boxes) ----

// A backdrop without geometry still draws, at this size in position units.
const BD_DEFAULT_W = 3;
const BD_DEFAULT_H = 2;
// The 40px header strip (a node card's header height) in position units (240 px each).
const BD_HEADER_UNITS = 40 / 240;
const BD_PAD_UNITS = 0.25;
const BD_EPS = 1e-6;

const backdropByName = (container, name) => backdropsOf(container).find((bd) => bdSafe(() => bd.getName(), '') === name) || null;

// `uicolor` (display-referred color3, 0-1) as [r, g, b], or null when unset or malformed.
const backdropsParseColor = (raw) => {
    const v = String(raw || '').split(',').map((s) => (s.trim() === '' ? NaN : Number(s)));
    return v.length === 3 && v.every((n) => isFinite(n)) ? v.map((n) => Math.max(0, Math.min(1, n))) : null;
};
const backdropsCssColor = (rgb, alpha) => 'rgba(' + rgb.map((c) => Math.round(c * 255)).join(', ') + ', ' + (alpha === undefined ? 1 : alpha) + ')';

// Every backdrop of the container as plain data, in document (= drawing) order, geometry in position units.
const backdropsRead = (container) => backdropsOf(container).map((bd, i) => {
    const x = bdNum(bd, 'xpos'), y = bdNum(bd, 'ypos'), w = bdNum(bd, 'width'), h = bdNum(bd, 'height');
    return {
        name: bdSafe(() => bd.getName(), ''), index: i, contains: bdContainsOf(bd), doc: bdAttr(bd, 'doc'),
        minimized: bdAttr(bd, 'minimized') === 'true', color: backdropsParseColor(bdAttr(bd, 'uicolor')),
        rect: { x: x === null ? 0 : x, y: y === null ? 0 : y, w: w === null || w <= 0 ? BD_DEFAULT_W : w, h: h === null || h <= 0 ? BD_DEFAULT_H : h },
    };
});

// React Flow pixels per position unit.
const BD_PX_UNIT = 240;

// A minimized box draws as its header alone, a node's width, at its xpos/ypos.
const BD_COLLAPSED_W = 1;
const BD_COLLAPSED_H = 40 / BD_PX_UNIT;
const backdropsCollapsedRect = (rect) => ({ x: rect.x, y: rect.y, w: BD_COLLAPSED_W, h: BD_COLLAPSED_H });
// The rect a box occupies on screen: the stored one, or the collapsed card when minimized.
const backdropsShownRect = (b) => (b.minimized ? backdropsCollapsedRect(b.rect) : b.rect);

// A backdropsRead() entry as a React Flow node. width/height mark it measured (React Flow 11 hides
// nodes without them). Read-only by default; `extra` is merged over it (the editor adds api, hl, ...).
const backdropFlowNode = (b, extra) => {
    const e = extra || {};
    const r = backdropsShownRect(b);
    const w = Math.round(r.w * BD_PX_UNIT * 100) / 100, h = Math.round(r.h * BD_PX_UNIT * 100) / 100;
    return Object.assign({
        id: 'b:' + b.name, type: 'backdrop', zIndex: -2000 + b.index,
        position: { x: b.rect.x * BD_PX_UNIT, y: b.rect.y * BD_PX_UNIT },
        width: w, height: h, style: { width: w, height: h },
        selectable: false, draggable: false, focusable: false, deletable: false, connectable: false,
    }, e, {
        data: Object.assign({ name: b.name, doc: b.doc, minimized: b.minimized, color: b.color || null, count: b.contains.length, members: b.contains }, e.data),
    });
};

const BD_MEMBER_PREFIXES = ['n:', 'g:', 'i:', 'o:'];
const BD_IN_HANDLE = 'bd-in';
const BD_OUT_HANDLE = 'bd-out';

// Collapsing the minimized boxes. bds: backdropsRead() entries; nodeIds: the card ids in scope; edges: flow edges.
// Returns { hidden: Set of card ids, edges, rerouted: Set of edge ids }. An edge inside one box is hidden; one
// crossing a box edge ends on the box's bd-in / bd-out handle instead, dashed and not deletable or reconnectable
// (ids and data stay, so nothing in the document changes). With nested lists the box drawn on top owns a card.
const backdropsCollapse = (bds, nodeIds, edges) => {
    const owner = {};
    for (const b of bds) if (b.minimized) for (const n of b.contains) owner[n] = b.name;
    const ownerOf = (id) => (typeof id === 'string' && BD_MEMBER_PREFIXES.indexOf(id.slice(0, 2)) !== -1 ? owner[id.slice(2)] || null : null);
    const hidden = new Set();
    for (const id of nodeIds) if (ownerOf(id)) hidden.add(id);
    const rerouted = new Set();
    const out = [];
    for (const e of edges) {
        const so = ownerOf(e.source), to = ownerOf(e.target);
        if (!so && !to) { out.push(e); continue; }
        if (so && so === to) { out.push(Object.assign({}, e, { hidden: true })); continue; }
        const patch = { deletable: false, updatable: false, data: Object.assign({}, e.data, { rerouted: true }),
            style: Object.assign({}, e.style, { strokeDasharray: '5 4' }) };
        if (so) { patch.source = 'b:' + so; patch.sourceHandle = BD_OUT_HANDLE; }
        if (to) { patch.target = 'b:' + to; patch.targetHandle = BD_IN_HANDLE; }
        rerouted.add(e.id);
        out.push(Object.assign({}, e, patch));
    }
    return { hidden, edges: out, rerouted };
};

// The minimized boxes listing a card id (n:/g:/i:/o: + name), for reveal-on-select.
const backdropsMinimizedFor = (bds, id) => (typeof id === 'string' && BD_MEMBER_PREFIXES.indexOf(id.slice(0, 2)) !== -1
    ? bds.filter((b) => b.minimized && b.contains.indexOf(id.slice(2)) !== -1).map((b) => b.name) : []);

const backdropsRectInside = (r, o) => r.x >= o.x - BD_EPS && r.y >= o.y - BD_EPS
    && r.x + r.w <= o.x + o.w + BD_EPS && r.y + r.h <= o.y + o.h + BD_EPS;
const backdropsRectsOverlap = (a, b) => a.x < b.x + b.w - BD_EPS && b.x < a.x + a.w - BD_EPS
    && a.y < b.y + b.h - BD_EPS && b.y < a.y + a.h - BD_EPS;

// Membership after nodes were dropped or a box was resized. boxes: [{ name, rect, contains, z }] (higher z is
// drawn on top); items: [{ name, rect }]. A node fully inside a box joins the topmost one and leaves every
// other box listing it; fully outside the boxes that list it, it leaves them; straddling changes nothing.
// Returns [{ name, join, leave }] for the nodes that change.
const backdropsPlanDrop = (boxes, items) => {
    const plan = [];
    for (const it of items) {
        const listed = boxes.filter((b) => b.contains.includes(it.name));
        const inside = boxes.filter((b) => backdropsRectInside(it.rect, b.rect));
        let join = null, leave = [];
        if (inside.length) {
            const top = inside.reduce((a, b) => (b.z > a.z ? b : a));
            if (!top.contains.includes(it.name)) join = top.name;
            leave = listed.filter((b) => b.name !== top.name).map((b) => b.name);
        } else {
            leave = listed.filter((b) => !backdropsRectsOverlap(it.rect, b.rect)).map((b) => b.name);
        }
        if (join || leave.length) plan.push({ name: it.name, join, leave });
    }
    return plan;
};

// The topmost box containing the point (flow units), or null. Same z rule as backdropsPlanDrop.
const backdropsHitTest = (boxes, pt) => {
    let best = null;
    for (const b of boxes) {
        const r = b.rect;
        if (pt.x < r.x || pt.y < r.y || pt.x > r.x + r.w || pt.y > r.y + r.h) continue;
        if (!best || b.z > best.z) best = b;
    }
    return best ? best.name : null;
};

// Writes a plan into the container's `contains` lists; returns the number of backdrops touched.
const backdropsApplyPlan = (container, plan) => {
    const touched = new Set();
    const lists = {};
    for (const bd of backdropsOf(container)) lists[bdSafe(() => bd.getName(), '')] = { bd, names: bdContainsOf(bd) };
    for (const p of plan) {
        for (const l of p.leave) {
            const e = lists[l];
            if (e && e.names.includes(p.name)) { e.names = e.names.filter((s) => s !== p.name); touched.add(l); }
        }
        const j = p.join && lists[p.join];
        if (j && !j.names.includes(p.name)) { j.names.push(p.name); touched.add(p.join); }
    }
    for (const k of touched) bdSetContains(lists[k].bd, lists[k].names);
    return touched.size;
};

// Takes the names out of every backdrop except keepName.
const backdropsDetach = (container, names, keepName) => {
    const gone = new Set(names);
    let n = 0;
    for (const bd of backdropsOf(container)) {
        if (bdSafe(() => bd.getName(), '') === keepName) continue;
        const cur = bdContainsOf(bd);
        const kept = cur.filter((s) => !gone.has(s));
        if (kept.length === cur.length) continue;
        bdSetContains(bd, kept);
        n++;
    }
    return n;
};

// Union of rects grown by pad on every side and by the header strip on top.
const backdropsBoundsOf = (rects, pad, header) => {
    if (!rects.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of rects) {
        x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y);
        x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h);
    }
    return { x: bdRound(x0 - pad), y: bdRound(y0 - pad - header), w: bdRound(x1 - x0 + 2 * pad), h: bdRound(y1 - y0 + 2 * pad + header) };
};

// Sets position/size (units) and optionally members, note, colour (null clears it) and the minimized flag.
const backdropsWrite = (bd, a) => {
    for (const k of ['xpos', 'ypos', 'width', 'height']) {
        const key = k === 'xpos' ? 'x' : k === 'ypos' ? 'y' : k === 'width' ? 'w' : 'h';
        if (a[key] !== undefined) bdSafe(() => { bd.setAttribute(k, String(bdRound(a[key]))); return true; }, false);
    }
    if (a.contains) bdSetContains(bd, a.contains);
    if (a.doc !== undefined) {
        if (a.doc) bdSafe(() => { bd.setAttribute('doc', a.doc); return true; }, false);
        else bdSafe(() => { bd.removeAttribute('doc'); return true; }, false);
    }
    if (a.color !== undefined) {
        if (a.color) bdSafe(() => { bd.setAttribute('uicolor', a.color.map((c) => String(bdRound(c))).join(', ')); return true; }, false);
        else bdSafe(() => { bd.removeAttribute('uicolor'); return true; }, false);
    }
    if (a.minimized !== undefined) {
        if (a.minimized) bdSafe(() => { bd.setAttribute('minimized', 'true'); return true; }, false);
        else bdSafe(() => { bd.removeAttribute('minimized'); return true; }, false);
    }
};

// Adds a backdrop named base (made unique) and returns { name, bd } or null.
const backdropsCreate = (container, base, a) => {
    const nm = bdSafe(() => container.createValidChildName(base), base);
    const bd = bdSafe(() => container.addBackdrop(nm), null);
    if (!bd) return null;
    backdropsWrite(bd, a);
    return { name: nm, bd };
};

const backdropsRemove = (container, name) => bdSafe(() => { container.removeBackdrop(name); return true; }, false);

if (typeof window !== 'undefined') {
    Object.assign(window, {
        backdropsOf, backdropsRenameNode, backdropsRemoveNames, backdropsMoveToGraph,
        backdropsCopyMapped, backdropsFit,
        backdropByName, backdropsRead, backdropsCssColor, backdropFlowNode, BD_PX_UNIT, backdropsCollapse, backdropsCollapsedRect, backdropsShownRect, backdropsMinimizedFor, BD_IN_HANDLE, BD_OUT_HANDLE, backdropsRectInside, backdropsRectsOverlap, backdropsPlanDrop, backdropsApplyPlan, backdropsHitTest,
        backdropsDetach, backdropsBoundsOf, backdropsWrite, backdropsCreate, backdropsRemove, BD_HEADER_UNITS, BD_PAD_UNITS,
    });
}
