// js/graph/doc-index.js: the node list's document-wide search. graphDocIndex lists every card of every
// editable scope (the root and each document-local nodegraph); graphDocSearch matches name and category
// like the sidebar filter and groups the hits by scope. Plain JS (no JSX), so tests/unit can eval it in Node.

const gdiSafe = (fn, fallback) => { try { return fn(); } catch (e) { return fallback; } };

const gdiList = (v) => {
    if (!v) return [];
    if (Array.isArray(v)) return v;
    if (typeof v.size !== 'function') return [];
    const out = [];
    for (let i = 0; i < v.size(); i++) out.push(v.get(i));
    if (typeof v.delete === 'function') gdiSafe(() => v.delete(), null);
    return out;
};

const gdiName = (el) => gdiSafe(() => el.getName(), '') || '';
const gdiCat = (el) => gdiSafe(() => el.getCategory(), '') || '';
const gdiType = (el) => gdiSafe(() => el.getType(), '') || '';
const gdiAttr = (el, k) => gdiSafe(() => el.getAttribute(k), '') || '';
const gdiPreview = (el) => /^__pv_/.test(gdiName(el)); // transient preview wrappers and taps

const gdiBackdrops = (c) => (typeof c.getBackdrops === 'function' ? gdiList(gdiSafe(() => c.getBackdrops(), null))
    : gdiList(gdiSafe(() => c.getChildren(), null)).filter((x) => gdiCat(x) === 'backdrop'));

const gdiRow = (scope, prefix, kind, el, extra) => Object.assign({
    scope, id: prefix + gdiName(el), kind, name: gdiName(el), category: gdiCat(el), type: gdiType(el), outTypes: [],
}, extra);

const gdiBackdropRows = (scope, c) => gdiBackdrops(c).map((b) => gdiRow(scope, 'b:', 'backdrop', b, { category: 'backdrop', type: '' }));

// parsed: { doc, functionalGraphs, definitions } as parseMtlxDocument returns it. opts.nodedefFor(graph) gives a
// functional graph's nodedef (its inputs are that scope's interface cards). Returns { scopes: [{ scope, rows }],
// rowCount }, root first, then the nodegraphs in document order. Library graphs are never listed.
const graphDocIndex = (parsed, opts) => {
    const o = opts || {};
    const doc = parsed && parsed.doc;
    if (typeof window !== 'undefined' && window.graphCount) window.graphCount('docIndex.builds');
    if (!doc) return { scopes: [], rowCount: 0 };
    const functional = new Set(parsed.functionalGraphs || []);
    const children = gdiList(gdiSafe(() => doc.getChildren(), null));
    const graphs = children.filter((el) => gdiCat(el) === 'nodegraph');
    const root = [];
    for (const n of gdiList(gdiSafe(() => doc.getNodes(), null))) {
        if (!gdiPreview(n)) root.push(gdiRow('', 'n:', 'node', n));
    }
    for (const g of graphs) {
        if (functional.has(gdiName(g))) continue;
        const outTypes = gdiList(gdiSafe(() => g.getOutputs(), null)).filter((x) => !gdiPreview(x)).map(gdiType).filter(Boolean);
        root.push(gdiRow('', 'g:', 'graph', g, { category: 'nodegraph', type: outTypes[0] || '', outTypes }));
    }
    for (const d of parsed.definitions || []) {
        const ids = d.graphs && d.graphs.length ? d.graphs.map((g) => 'g:' + g) : ['d:' + d.nodedef];
        for (const id of ids) {
            root.push({ scope: '', id, kind: 'def', name: id.slice(2), category: d.node || '', type: d.outType || '', outTypes: [] });
        }
    }
    for (const out of gdiList(gdiSafe(() => doc.getOutputs(), null))) root.push(gdiRow('', 'o:', 'output', out, { category: 'output' }));
    root.push(...gdiBackdropRows('', doc));
    const scopes = [{ scope: '', rows: root }];
    for (const g of graphs) {
        const name = gdiName(g);
        const rows = [];
        let inputs;
        if (functional.has(name)) {
            const def = o.nodedefFor ? gdiSafe(() => o.nodedefFor(g), null)
                : children.find((el) => gdiCat(el) === 'nodedef' && gdiName(el) === gdiAttr(g, 'nodedef')) || null;
            inputs = def ? gdiList(gdiSafe(() => def.getInputs(), null)) : [];
        } else {
            inputs = gdiList(gdiSafe(() => g.getInputs(), null));
        }
        for (const i of inputs) rows.push(gdiRow(name, 'i:', 'input', i, { category: 'interface input' }));
        for (const n of gdiList(gdiSafe(() => g.getNodes(), null))) rows.push(gdiRow(name, 'n:', 'node', n));
        for (const out of gdiList(gdiSafe(() => g.getOutputs(), null))) {
            if (!gdiPreview(out)) rows.push(gdiRow(name, 'o:', 'output', out, { category: 'output' }));
        }
        rows.push(...gdiBackdropRows(name, g));
        scopes.push({ scope: name, rows });
    }
    return { scopes, rowCount: scopes.reduce((s, x) => s + x.rows.length, 0) };
};

// The sidebar's ranking (catalog.jsx searchFilter): exact, prefix, then substring on the first key; a match on a
// later key only ranks last. The app passes window.searchFilter; this copy keeps the module testable alone.
const gdiRank = (text, s) => {
    const t = (text || '').toLowerCase();
    if (t === s) return 0;
    if (t.indexOf(s) === 0) return 1;
    return t.indexOf(s) !== -1 ? 2 : 3;
};
const gdiFilter = (items, q, keysOf) => {
    const s = (q || '').trim().toLowerCase();
    if (!s) return items;
    const scored = [];
    items.forEach((item) => {
        const keys = keysOf(item);
        let rank = gdiRank(keys[0], s);
        if (rank >= 3) {
            if (!keys.slice(1).some((k) => gdiRank(k, s) < 3)) return;
            rank = 3;
        }
        scored.push({ item, rank, key0: keys[0] || '' });
    });
    scored.sort((a, b) => a.rank - b.rank || a.key0.localeCompare(b.key0));
    return scored.map((x) => x.item);
};

// Hits outside opts.scope (the current scope, which the list shows live), matched on name and category, narrowed
// by opts.typeFilter. Groups keep the index order (root first); at most opts.limit rows in all (default 400).
// Returns { groups: [{ scope, rows, total }], total, shown }.
const graphDocSearch = (index, query, opts) => {
    const o = opts || {};
    const q = (query || '').trim();
    const res = { groups: [], total: 0, shown: 0 };
    if (!index || !q) return res;
    const filter = o.filter || gdiFilter;
    const limit = typeof o.limit === 'number' ? o.limit : 400;
    const tf = o.typeFilter || '';
    const current = o.scope || '';
    for (const s of index.scopes) {
        if (s.scope === current) continue;
        let rows = filter(s.rows, q, (r) => [r.name, r.category]);
        if (tf) rows = rows.filter((r) => r.type === tf || r.outTypes.indexOf(tf) !== -1);
        if (!rows.length) continue;
        res.total += rows.length;
        const room = Math.max(0, limit - res.shown);
        const shown = rows.length > room ? rows.slice(0, room) : rows;
        res.shown += shown.length;
        if (shown.length) res.groups.push({ scope: s.scope, rows: shown, total: rows.length });
    }
    return res;
};

if (typeof window !== 'undefined') Object.assign(window, { graphDocIndex, graphDocSearch });
