// translation-graph.js: which part of a translation nodegraph one output uses. Pure helpers on
// a plain element list, shared with tests/unit via a Node eval; the docs page feeds it the
// children of a parsed nodegraph and keeps only what upstream() returns.
(function (root) {
    'use strict';

    // elements: [{ name, refs: [nodename...], ifaces: [interfacename...] }] in document order.
    // Returns { keep: Set of names (the output included), ifaces: interface names in first use order }.
    function upstream(elements, outputName) {
        const byName = new Map(elements.map((e) => [e.name, e]));
        const keep = new Set();
        const walk = (name) => {
            const e = byName.get(name);
            if (!e || keep.has(name)) return;
            keep.add(name);
            e.refs.forEach(walk);
        };
        walk(outputName);
        const ifaces = [];
        elements.forEach((e) => {
            if (keep.has(e.name)) e.ifaces.forEach((n) => { if (!ifaces.includes(n)) ifaces.push(n); });
        });
        return { keep, ifaces };
    }

    // Nodes upstream of an output, dots included (the output element itself does not count).
    const stepCount = (elements, outputName) => Math.max(0, upstream(elements, outputName).keep.size - 1);

    // Graphs up to this many nodes are shown whole; bigger ones start at the result end.
    const SMALL_GRAPH = 8;

    root.MtlxDocsTranslationGraph = { upstream, stepCount, SMALL_GRAPH };
})(typeof window !== 'undefined' ? window : globalThis);
