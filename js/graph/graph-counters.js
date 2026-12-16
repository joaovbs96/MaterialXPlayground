// js/graph/graph-counters.js: test-only work counters for the Graph Editor.
// A spec or harness creates window.__mtlxGraphCounters = {} in an init script;
// without it each call costs one property read and records nothing.
(function () {
    window.graphCount = function (name, n) {
        var c = window.__mtlxGraphCounters;
        if (!c) return;
        c[name] = (c[name] || 0) + (n == null ? 1 : n);
    };
    // Latest time of an event, stored as 't:<name>' next to the counts.
    window.graphMark = function (name) {
        var c = window.__mtlxGraphCounters;
        if (!c) return;
        c['t:' + name] = performance.now();
    };
})();
