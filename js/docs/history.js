// js/docs/history.js: node page History section and the sidebar's New in /
// Changed in filters, read off js/gen/nodelib-changes.json (scripts/lib/
// nodelib-history.mjs). Plain JS, shared with tests/unit via a Node eval.
(function (root) {
    'use strict';

    const groupKey = (g) => g || 'uncategorized';

    // Change items of one sidebar entry. A name filed under several lib/groups
    // (stdlib and pbrlib `mix`) keeps only its own nodedefs' items and since.
    function entryHistory(changes, lib, group, name, homed) {
        const node = changes && changes.nodes && changes.nodes[name];
        if (!node) return null;
        const key = lib + '/' + groupKey(group);
        const home = homed && node.homes && key in node.homes;
        const since = home ? node.homes[key] : (node.since || null);
        const mine = (it) => it.lib === lib && groupKey(it.group) === group;
        const own = (it) => {
            if (!homed) return true;
            return mine(it);
        };
        const versions = (node.changes || [])
            .map(([v, items, files]) => ({ version: v, items: items.filter(own), files: files || [] }))
            .filter((x) => x.items.length);
        return { since, sig: node.sig || {}, versions, commits: changes.commits || {} };
    }

    // Versions a sidebar entry changed in (node-added excluded: that is New in).
    function changedVersions(h) {
        const out = new Set();
        if (h) h.versions.forEach((x) => { if (x.items.some((it) => it.k !== 'node-added')) out.add(x.version); });
        return out;
    }

    // First version of a signature: its nodedefs' latest first appearance,
    // or null when they all date from the node's own first version.
    function signatureSince(h, ndNames) {
        if (!h || !ndNames || !ndNames.length) return null;
        let best = null;
        for (const nd of ndNames) {
            const v = h.sig[nd];
            if (!v) return null;
            if (!best || v.localeCompare(best, undefined, { numeric: true }) > 0) best = v;
        }
        return best;
    }

    const show = (v) => (v == null || v === '' ? 'none' : v);
    const quote = (v) => (v == null || v === '' ? 'none' : '"' + v + '"');

    const TARGET_LABELS = { genglsl: 'GLSL', genessl: 'ESSL', genosl: 'OSL', genmdl: 'MDL', genmsl: 'MSL', genslang: 'Slang' };
    // "graph" -> Implementation graph, "genglsl" -> GLSL implementation, "genglsl:graph" -> GLSL implementation graph.
    function implLabel(target) {
        const [t, g] = String(target || '').split(':');
        if (t === 'graph') return 'Implementation graph';
        const lang = TARGET_LABELS[t] || (t === 'any' || !t ? '' : t);
        return (lang ? lang + ' implementation' : 'Implementation') + (g === 'graph' ? ' graph' : '');
    }

    const langOf = (target) => TARGET_LABELS[target] || target;
    function lineLangs(line) {
        const out = [];
        (line.items || [line.item]).forEach((it) => { const l = langOf(it.target); if (out.indexOf(l) === -1) out.push(l); });
        return out;
    }

    const REPO_URL = 'https://github.com/AcademySoftwareFoundation/MaterialX';
    const fileUrl = (version, file) => REPO_URL + '/blob/v' + version + '/libraries/' + file;

    // Defining files of a row's (already filtered) items, with their GitHub URLs at that release.
    function rowLinks(row) {
        const used = new Set(row.items.map((it) => it.fi || 0));
        return (row.files || []).filter((_, i) => used.has(i)).map((file) => ({ file, url: fileUrl(row.version, file) }));
    }

    // Links for an implementation line: { before, after, compare, samePath } between the
    // previous release and this one. compare needs a file anchor (see diffAnchor).
    function implLinks(line, row, prevVersion) {
        const it = line.item;
        const base = (row.files || [])[it.fi || 0];
        const removed = it.k === 'impl-removed' || it.k === 'lgraph-removed';
        const added = it.k === 'impl-added' || it.k === 'lgraph-added';
        const after = !removed ? (it.file || base) : null;
        const before = !added ? (it.pfile || it.file || base) : null;
        const out = {};
        if (after) out.after = { file: after, url: fileUrl(row.version, after) };
        if (before && prevVersion) out.before = { file: before, url: fileUrl(prevVersion, before) };
        if (after && before && after === before && prevVersion) {
            out.compare = { file: after, url: REPO_URL + '/compare/v' + prevVersion + '...v' + row.version };
        }
        return out;
    }

    // Upstream commits behind a line (union over its items): [{ sha, pr, title, url, label }].
    function commitLinks(line, commits) {
        const seen = [];
        (line.items || [line.item]).forEach((it) => (it.c || []).forEach((sha) => { if (seen.indexOf(sha) === -1) seen.push(sha); }));
        return seen.map((sha) => {
            const [pr, title] = (commits && commits[sha]) || [null, ''];
            return { sha, pr, title, label: pr ? '#' + pr : sha, url: pr ? REPO_URL + '/pull/' + pr : REPO_URL + '/commit/' + sha };
        });
    }

    // GitHub's per-file anchor in a compare view: "diff-" + sha256 of the repo path.
    async function diffAnchor(file) {
        const c = typeof crypto !== 'undefined' && crypto.subtle;
        if (!c || typeof TextEncoder === 'undefined') return '';
        const buf = await c.digest('SHA-256', new TextEncoder().encode('libraries/' + file));
        return '#diff-' + Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }

    // Identical changes across nodedefs (an input added to every type
    // variant) collapse into one line listing those nodedefs.
    function groupItems(items) {
        const lines = [];
        const byKey = new Map();
        items.forEach((it) => {
            const single = it.k === 'nd-added' || it.k === 'nd-removed';
            // Language-specific graph lines merge across languages (one link per language).
            const key = single ? it.k + (it.ver ? ':ver' : '') : it.k.indexOf('lgraph') === 0 ? it.k
                : JSON.stringify([it.k, it.io, it.port, it.type, it.value, it.old, it.new, it.target, it.file, it.pfile, it.fi]);
            let line = byKey.get(key);
            if (!line) { line = { item: it, items: [], nds: [], types: [] }; byKey.set(key, line); lines.push(line); }
            line.items.push(it);
            if (it.nd && line.nds.indexOf(it.nd) === -1) line.nds.push(it.nd);
            if (single) line.types.push((it.ver ? 'version ' + it.ver + ', ' : '') + (it.type || '?') + ' output');
        });
        return lines;
    }

    // Short language names of a line's targets: "genglsl:graph" -> GLSL graph, "graph" -> graph.
    function implLangs(line) {
        const out = [];
        (line.items || [line.item]).forEach((it) => {
            const [t, g] = String(it.target || '').split(':');
            const name = (t === 'graph' ? 'graph' : langOf(t)) + (g === 'graph' ? ' graph' : '');
            if (name.trim() && out.indexOf(name) === -1) out.push(name);
        });
        return out;
    }

    const isImplKind = (k) => k === 'impl' || k === 'impl-added' || k === 'impl-removed' || k.indexOf('lgraph') === 0;

    // A version row's lines split into definition changes and implementation-only
    // changes; one implementation line per change and language, across nodedefs.
    function splitRow(items) {
        const defs = groupItems(items.filter((it) => !isImplKind(it.k)));
        const impl = [];
        const byKey = new Map();
        items.filter((it) => isImplKind(it.k) && it.k.indexOf('lgraph') !== 0).forEach((it) => {
            const key = it.k + '|' + (it.target || '');
            let line = byKey.get(key);
            if (!line) { line = { item: it, items: [], nds: [], types: [] }; byKey.set(key, line); impl.push(line); }
            line.items.push(it);
            if (it.nd && line.nds.indexOf(it.nd) === -1) line.nds.push(it.nd);
        });
        groupItems(items.filter((it) => it.k.indexOf('lgraph') === 0)).forEach((l) => impl.push(l));
        return { defs, impl };
    }

    // One line's text as parts: strings, {code} for port names, {arrow: [a, b]}.
    function describe(line) {
        const it = line.item;
        const port = { code: it.port };
        const io = it.k.indexOf('output') === 0 || it.io === 'output' ? 'Output' : 'Input';
        switch (it.k) {
            case 'node-added': return [(it.home ? 'Added to this group' : 'Node added') + (it.count > 1 ? ' with ' + it.count + ' nodedefs' : '')];
            case 'renamed': return ['Nodedef renamed ', { arrow: [it.old, it.new] }];
            case 'nd-added': case 'nd-removed': {
                const what = it.ver ? 'Version' : 'Signature';
                const parts = [what + (line.nds.length > 1 ? 's ' : ' ') + (it.k === 'nd-added' ? 'added: ' : 'removed: ')];
                line.nds.forEach((nd, i) => { parts.push((i ? ', ' : ''), { code: nd }, ' (' + line.types[i] + ')'); });
                return parts;
            }
            case 'input-added': case 'output-added':
                return [io + ' ', port, ' added (' + it.type + (it.value != null ? ', default ' + it.value : '') + ')'];
            case 'input-removed': case 'output-removed': return [io + ' ', port, ' removed'];
            case 'type': return [io + ' ', port, ' type ', { arrow: [it.old, it.new] }];
            case 'default': return ['Default of ', port, ' ', { arrow: [show(it.old), show(it.new)] }];
            case 'uniform': return [port, it.new ? ' became uniform' : ' is no longer uniform'];
            case 'enum': return ['Enum of ', port, ' ', { arrow: [show(it.old), show(it.new)] }];
            case 'ui': return ['UI hints of ', port, ' ', { arrow: [show(it.old), show(it.new)] }];
            case 'nodegroup': return ['Nodegroup ', { arrow: [show(it.old), show(it.new)] }];
            case 'version': return ['Nodedef version ', { arrow: [show(it.old), show(it.new)] }];
            case 'deprecated': return ['Marked deprecated'];
            case 'uiname': return ['Input ', port, ' display name ', { arrow: [quote(it.old), quote(it.new)] }];
            case 'uifolder': return ['Input ', port, ' folder ', { arrow: [quote(it.old), quote(it.new)] }];
            case 'impl': return [implLabel(it.target) + ' changed'];
            case 'impl-added': return [implLabel(it.target) + ' added'];
            case 'impl-removed': return [implLabel(it.target) + ' removed'];
            case 'lgraph-added': case 'lgraph-removed': case 'lgraph-changed': {
                const langs = lineLangs(line);
                const names = langs.length > 1 ? langs.slice(0, -1).join('-, ') + '- and ' + langs[langs.length - 1] : langs[0];
                const list = langs.length > 1 ? langs.slice(0, -1).join(', ') + ' and ' + langs[langs.length - 1] : langs[0];
                const head = names + '-specific graph' + (langs.length > 1 ? 's ' : ' ');
                if (it.k === 'lgraph-added') return [head + 'added (' + (langs.length > 1 ? 'replace' : 'replaces') + ' the shared graph for ' + list + ')'];
                if (it.k === 'lgraph-removed') return [head + 'removed (' + list + (langs.length > 1 ? ' use' : ' uses') + ' the shared graph again)'];
                return [head + 'changed'];
            }
            default: return [it.k];
        }
    }

    // Per sidebar entry { since, changed: Set } for the filters; db is nodelib.json.
    function buildFilterIndex(changes, db, gen) {
        const out = new Map();
        if (!changes || !db) return out;
        Object.keys(db).forEach((lib) => Object.keys(db[lib]).forEach((group) => Object.keys(db[lib][group]).forEach((name) => {
            const top = gen && gen.nodes && gen.nodes[name];
            const h = entryHistory(changes, lib, group, name, !!(top && top.homes));
            out.set(lib + '/' + group + '/' + name, { since: h ? h.since : null, changed: changedVersions(h) });
        })));
        return out;
    }

    // Dropdown options, newest first, with the number of entries per version.
    function filterOptions(changes, filterIndex) {
        const versions = ((changes && changes.versions) || []).slice().reverse();
        const nNew = {}, nChanged = {};
        filterIndex.forEach((e) => {
            if (e.since) nNew[e.since] = (nNew[e.since] || 0) + 1;
            e.changed.forEach((v) => { nChanged[v] = (nChanged[v] || 0) + 1; });
        });
        return {
            newIn: versions.filter((v) => nNew[v]).map((v) => ({ value: v, label: v + ' (' + nNew[v] + ')' })),
            changedIn: versions.filter((v) => nChanged[v]).map((v) => ({ value: v, label: v + ' (' + nChanged[v] + ')' })),
        };
    }

    root.MtlxDocsHistory = { entryHistory, changedVersions, signatureSince, groupItems, splitRow, implLangs, describe, buildFilterIndex, filterOptions, implLabel, langOf, rowLinks, implLinks, commitLinks, diffAnchor, fileUrl };
})(typeof window !== 'undefined' ? window : globalThis);
