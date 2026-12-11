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
    for (const a of ['contains', 'minimized', 'width', 'height', 'xpos', 'ypos', 'doc']) {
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

if (typeof window !== 'undefined') {
    Object.assign(window, {
        backdropsOf, backdropsRenameNode, backdropsRemoveNames, backdropsMoveToGraph,
        backdropsCopyMapped, backdropsFit,
    });
}
