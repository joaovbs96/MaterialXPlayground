// js/graph/graph-select.js: pure chain walking for "Select upstream / downstream". Plain JS (no JSX), so
// tests/unit can eval it in Node. It works on the flow edges of ONE scope, never on a backdrop.
//
// A chain is every card reachable from the seeds by following wires against (up) or with (down) their
// direction, in the scope on screen. A nodegraph instance is one card: the walk passes through it (its
// inputs are upstream, its outputs downstream) but never enters it. Inside a nodegraph the interface
// pseudo-cards (i: and o:) are ordinary cards, so a chain ends on them and does not cross the boundary.

// Ids reached from seeds, seeds first, then breadth-first. edges: [{ source, target }]. known: optional
// Set of card ids; a wire to an id outside it is ignored. Cycles are safe.
const graphWalk = (edges, seeds, dir, known) => {
    const up = dir === 'up';
    const next = new Map();
    for (const e of edges || []) {
        if (!e || e.source === e.target) continue;
        if (known && (!known.has(e.source) || !known.has(e.target))) continue;
        const from = up ? e.target : e.source;
        const to = up ? e.source : e.target;
        let list = next.get(from);
        if (!list) { list = []; next.set(from, list); }
        list.push(to);
    }
    const out = [];
    const seen = new Set();
    for (const s of seeds || []) if (!seen.has(s) && (!known || known.has(s))) { seen.add(s); out.push(s); }
    for (let i = 0; i < out.length; i++) {
        for (const id of next.get(out[i]) || []) if (!seen.has(id)) { seen.add(id); out.push(id); }
    }
    return out;
};

// True when a card has at least one wire in the given direction ('up' = a wire coming in).
const graphHasChain = (edges, id, dir) => (edges || []).some((e) => e && e.source !== e.target
    && (dir === 'up' ? e.target === id : e.source === id));

// The card ids to select. opts: { known, hidden, current, add }. Cards inside a minimized backdrop (hidden)
// are walked through but not selected, so Delete never removes what is not on screen. add keeps current.
const graphChainSelection = (edges, seeds, dir, opts) => {
    const o = opts || {};
    const hidden = o.hidden || null;
    const walked = graphWalk(edges, seeds, dir, o.known).filter((id) => !(hidden && hidden.has(id)));
    if (!o.add) return walked;
    const out = (o.current || []).slice();
    const have = new Set(out);
    for (const id of walked) if (!have.has(id)) { have.add(id); out.push(id); }
    return out;
};

if (typeof window !== 'undefined') Object.assign(window, { graphWalk, graphHasChain, graphChainSelection });
