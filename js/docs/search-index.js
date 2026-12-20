// js/docs/search-index.js: full-text search for the Node Library sidebar.
// Plain JS (no JSX), built once at load from the data the docs page already
// fetches (js/gen/nodelib.json + nodelib-index.json). Also run by tests/unit.
(function (root) {
    'use strict';

    // Spec markdown to plain searchable text: links keep their label, code
    // spans, footnote refs, math delimiters and inline HTML tags are dropped.
    function plainText(s) {
        return String(s || '')
            .replace(/\[\^[^\]\s]+\]/g, '')
            .replace(/\[([^\]]*)\]\([^)\s]*\)/g, '$1')
            .replace(/<\/?(sup|sub|br|em|b|i)\s*\/?>/gi, '')
            .replace(/[`*$]/g, '')
            .replace(/^#{1,6}\s+/gm, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    const NO_DOCS = 'No documentation available.';

    // Index entry for one sidebar node. `entry` is its nodelib-index payload
    // (the per-lib/group home when the name has several), `info` its db row.
    function entryFor(lib, group, name, info, entry) {
        const ports = new Map();
        const addPort = (n, d) => {
            if (!n) return;
            const cur = ports.get(n);
            const text = plainText(d);
            if (cur === undefined || (!cur && text)) ports.set(n, text);
        };
        (info && info.port_tables || []).forEach((t) => Object.keys(t.ports || {}).forEach((n) => addPort(n, t.ports[n].description)));
        (entry && entry.autoTables || []).forEach((t) => Object.keys(t.ports || {}).forEach((n) => {
            const d = t.ports[n].description;
            addPort(n, d === 'Output' ? '' : d);
        }));
        (entry && entry.sigGroups || []).forEach((sg) => (sg.versions || []).forEach((v) => {
            Object.keys(v.inputTypes || {}).forEach((n) => addPort(n, ''));
            Object.keys(v.outputTypes || {}).forEach((n) => addPort(n, ''));
        }));
        let desc = plainText(info && info.description);
        if (!desc || desc === NO_DOCS) desc = entry && entry.libDoc ? plainText(entry.libDoc.text) : '';
        const portList = [];
        ports.forEach((d, n) => portList.push({ n, nl: n.toLowerCase(), d, dl: d.toLowerCase() }));
        return { lib, group, name, nl: name.toLowerCase(), desc, dl: desc.toLowerCase(), ports: portList };
    }

    // db: { lib: { group: { name: info } } }, gen: nodelib-index.json.
    function buildIndex(db, gen) {
        const entries = [];
        const nodes = (gen && gen.nodes) || {};
        Object.keys(db || {}).forEach((lib) => Object.keys(db[lib]).forEach((group) => Object.keys(db[lib][group]).forEach((name) => {
            const top = nodes[name];
            const home = top && top.homes && top.homes[lib] && top.homes[lib][group];
            entries.push(entryFor(lib, group, name, db[lib][group][name], home || top));
        })));
        return { entries };
    }

    // Shortest readable window around a match: about `radius` characters on
    // each side, cut at word boundaries, with ellipses where text was cut.
    function snippet(text, at, len, radius) {
        const r = radius || 34;
        let s = Math.max(0, at - r);
        let e = Math.min(text.length, at + len + r);
        if (s > 0) { const sp = text.indexOf(' ', s); if (sp !== -1 && sp < at) s = sp + 1; }
        if (e < text.length) { const sp = text.lastIndexOf(' ', e); if (sp > at + len) e = sp; }
        return {
            before: (s > 0 ? '…' : '') + text.slice(s, at),
            match: text.slice(at, at + len),
            after: text.slice(at + len, e) + (e < text.length ? '…' : ''),
        };
    }

    // Tier 3: every word of a multi-word query matches somewhere (name, a
    // port name, the description or a port description), in any order.
    function wordsHit(e, words) {
        const where = [];
        for (const w of words) {
            if (e.nl.indexOf(w) !== -1) { where.push({ word: w, in: 'name' }); continue; }
            const port = w.length >= 2 && e.ports.find((p) => p.nl.indexOf(w) !== -1);
            if (port) { where.push({ word: w, in: 'port', port: port.n }); continue; }
            if (w.length >= 3 && (e.dl.indexOf(w) !== -1 || e.ports.some((p) => p.dl.indexOf(w) !== -1))) { where.push({ word: w, in: 'description' }); continue; }
            return null;
        }
        return { tier: 3, sub: where.filter((x) => x.in === 'description').length, reason: { kind: 'words', where } };
    }

    // Ranked matches: the whole query as a phrase first (tier 0 node name, 1
    // port name, 2 description), then all words in any order (tier 3).
    // `accept(entry)` applies the other sidebar filters. Returns [{ lib, group, name, tier, reason }].
    function search(index, query, accept) {
        const q = String(query || '').trim().toLowerCase().replace(/\s+/g, ' ');
        if (!q || !index) return [];
        const words = Array.from(new Set(q.split(' ')));
        const out = [];
        index.entries.forEach((e) => {
            if (accept && !accept(e)) return;
            let hit = null;
            const ni = e.nl.indexOf(q);
            if (ni !== -1) {
                hit = { tier: 0, sub: e.nl === q ? 0 : (ni === 0 ? 1 : 2), reason: { kind: 'name', at: ni, len: q.length } };
            }
            if (!hit && q.length >= 2) {
                let best = null;
                e.ports.forEach((p) => {
                    const pi = p.nl.indexOf(q);
                    if (pi === -1) return;
                    const sub = p.nl === q ? 0 : (pi === 0 ? 1 : 2);
                    if (!best || sub < best.sub) best = { sub, p, pi };
                });
                if (best) hit = { tier: 1, sub: best.sub, reason: { kind: 'port', port: best.p.n, at: best.pi, len: q.length } };
            }
            if (!hit && q.length >= 3) {
                const di = e.dl.indexOf(q);
                if (di !== -1) {
                    hit = { tier: 2, sub: 0, reason: { kind: 'desc', snippet: snippet(e.desc, di, q.length) } };
                } else {
                    for (let i = 0; i < e.ports.length; i++) {
                        const p = e.ports[i];
                        const pi = p.dl.indexOf(q);
                        if (pi !== -1) {
                            hit = { tier: 2, sub: 1, reason: { kind: 'portdesc', port: p.n, snippet: snippet(p.d, pi, q.length, 26) } };
                            break;
                        }
                    }
                }
            }
            if (!hit && words.length > 1) hit = wordsHit(e, words);
            if (hit) out.push({ lib: e.lib, group: e.group, name: e.name, tier: hit.tier, sub: hit.sub, reason: hit.reason });
        });
        out.sort((a, b) => a.tier - b.tier || a.sub - b.sub || a.name.localeCompare(b.name) || a.lib.localeCompare(b.lib));
        return out;
    }

    root.MtlxDocsSearch = { buildIndex, search, plainText, snippet, wordsHit };
})(typeof window !== 'undefined' ? window : globalThis);
