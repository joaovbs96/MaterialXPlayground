// js/graph/diagnostics.js: the node graph editor's one issues model. Every source (validation, missing
// definitions, textures, preview errors, notes, target version) produces plain issue objects; sorting, counts
// and per-card summaries live here. Plain JS (no JSX) so tests/unit can eval it in Node.
(() => {
    const safe = (fn, fb) => { try { return fn(); } catch (e) { return fb; } };
    const list = (v) => {
        if (!v) return [];
        if (Array.isArray(v)) return v;
        if (typeof v.size !== 'function') return [];
        const out = [];
        for (let i = 0; i < v.size(); i++) out.push(v.get(i));
        if (typeof v.delete === 'function') safe(() => v.delete(), null);
        return out;
    };
    const nameOf = (el) => safe(() => el.getName(), '') || '';
    const catOf = (el) => safe(() => el.getCategory(), '') || '';
    const attrOf = (el, k) => safe(() => el.getAttribute(k), '') || '';
    const transient = (el) => /^__pv_/.test(nameOf(el));
    const kids = (el) => list(safe(() => el.getChildren(), null));

    const ORDER = { error: 0, warning: 1, note: 2 };

    const issue = (severity, source, scope, id, node, message) => ({
        severity, source, scope: scope || '', id: id || null, node: node || '', message,
    });

    // Root first, then every document-local nodegraph; each with its card-bearing elements.
    const scopesOf = (doc) => {
        const out = [{ scope: '', container: doc }];
        for (const g of kids(doc)) if (catOf(g) === 'nodegraph') out.push({ scope: nameOf(g), container: g });
        return out;
    };
    const nodesOf = (container) => list(safe(() => container.getNodes(), null))
        .filter((n) => !transient(n) && catOf(n) !== 'backdrop');
    const outputsOf = (container) => list(safe(() => container.getOutputs(), null)).filter((o) => !transient(o));

    // Per-element validate for a document that failed as a whole. A node's own failure covers its inputs, so
    // each message line is attributed to the node (or output) that reports it; unclaimed lines stay document-level.
    const attributeValidation = (doc, lines) => {
        const issues = [];
        const claimed = new Set();
        for (const s of scopesOf(doc)) {
            const els = nodesOf(s.container).map((el) => ({ el, prefix: 'n:' }))
                .concat(outputsOf(s.container).map((el) => ({ el, prefix: 'o:' })));
            for (const { el, prefix } of els) {
                const holder = {};
                const ok = safe(() => el.validate(holder), true);
                if (ok) continue;
                const own = String(holder.message || '').split(/\r\n|\r|\n/).map((x) => x.trim()).filter(Boolean);
                const name = nameOf(el);
                for (const line of own.length ? own : ['This element failed validation.']) {
                    claimed.add(line);
                    issues.push(issue('error', 'validation', s.scope, prefix + name, name, line));
                }
            }
        }
        for (const line of lines || []) if (!claimed.has(line)) issues.push(issue('error', 'validation', '', null, '', line));
        return issues;
    };

    // resolve(el) gives a node's nodedef or null. validate does not report these (an unknown category passes).
    const missingDefinitions = (doc, resolve) => {
        const issues = [];
        for (const s of scopesOf(doc)) {
            for (const n of nodesOf(s.container)) {
                if (safe(() => resolve(n), null)) continue;
                const name = nameOf(n);
                issues.push(issue('error', 'definition', s.scope, 'n:' + name, name, 'No node definition found for "' + catOf(n) + '".'));
            }
        }
        return issues;
    };

    const textureIssue = (ref, scope, id, node) => issue('warning', 'texture', scope, id, node, 'Texture not found: ' + ref);
    const previewIssue = (scope, id, text) => issue('error', 'preview', scope, id, String(id || '').replace(/^[a-z]:/, ''),
        String(text || '').split(/\r\n|\r|\n/).map((x) => x.trim()).filter(Boolean)[0] || 'The preview failed to build.');

    // Soft checks, list only. known: names the engine converts. Values are never changed.
    const notes = (doc, known) => {
        const issues = [];
        const set = known instanceof Set ? known : new Set(known || []);
        const badSpace = (el, scope, id, node) => {
            const cs = attrOf(el, 'colorspace');
            if (cs && !set.has(cs)) issues.push(issue('note', 'colorspace', scope, id, node, 'Unknown color space "' + cs + '".'));
        };
        if (set.size) badSpace(doc, '', null, '');
        for (const s of scopesOf(doc)) {
            if (set.size && s.scope) badSpace(s.container, s.scope, null, s.scope);
            for (const n of nodesOf(s.container)) {
                const name = nameOf(n);
                const id = 'n:' + name;
                if (set.size) badSpace(n, s.scope, id, name);
                for (const i of kids(n)) {
                    if (catOf(i) !== 'input') continue;
                    if (set.size) badSpace(i, s.scope, id, name);
                    if (catOf(n) === 'mix' && nameOf(i) === 'mix' && !attrOf(i, 'nodename') && !attrOf(i, 'interfacename')) {
                        const raw = attrOf(i, 'value');
                        const v = raw === '' ? NaN : Number(raw);
                        if (v < 0 || v > 1) issues.push(issue('note', 'mix', s.scope, id, name, 'Mix weight ' + raw + ' is outside 0 to 1.'));
                    }
                }
            }
        }
        return issues;
    };

    const versionParts = (v) => String(v || '').split('.').map(Number);
    const olderThan1396 = (v) => {
        const [a, b, c] = versionParts(v);
        return !(a > 1 || (a === 1 && (b > 39 || (b === 39 && c >= 6))));
    };

    // opts: { version, names (Set of the target's stdlib nodedef names), resolve(el), isLocal(def), since1396 (Set) }.
    const versionIssues = (doc, opts) => {
        const issues = [];
        const msg = 'Not in MaterialX ' + opts.version;
        for (const s of scopesOf(doc)) {
            for (const n of nodesOf(s.container)) {
                const def = safe(() => opts.resolve(n), null);
                if (!def || (opts.isLocal && opts.isLocal(def))) continue;
                const dn = nameOf(def);
                if (dn && !opts.names.has(dn)) issues.push(issue('warning', 'version', s.scope, 'n:' + nameOf(n), nameOf(n), msg));
            }
        }
        if (olderThan1396(opts.version) && opts.since1396) {
            const flag = (el, scope, id, node) => {
                const cs = attrOf(el, 'colorspace');
                if (cs && opts.since1396.has(cs)) issues.push(issue('warning', 'version', scope, id, node, 'Color space "' + cs + '" is not in MaterialX ' + opts.version + '.'));
            };
            flag(doc, '', null, '');
            for (const s of scopesOf(doc)) {
                for (const n of nodesOf(s.container)) {
                    const name = nameOf(n);
                    flag(n, s.scope, 'n:' + name, name);
                    for (const i of kids(n)) if (catOf(i) === 'input') flag(i, s.scope, 'n:' + name, name);
                }
            }
        }
        return issues;
    };

    const sortIssues = (issues) => issues.slice().sort((a, b) => (ORDER[a.severity] - ORDER[b.severity])
        || a.scope.localeCompare(b.scope) || a.node.localeCompare(b.node) || a.message.localeCompare(b.message));

    const counts = (issues) => {
        const c = { errors: 0, warnings: 0, notes: 0 };
        for (const i of issues) {
            if (i.severity === 'error') c.errors++;
            else if (i.severity === 'warning') c.warnings++;
            else c.notes++;
        }
        return c;
    };

    // Card badges for one scope: id -> { errors, warnings, first }. Notes and document-level issues never badge.
    const cardSummary = (issues, scope) => {
        const map = new Map();
        for (const i of sortIssues(issues)) {
            if (!i.id || i.severity === 'note' || i.scope !== (scope || '')) continue;
            let e = map.get(i.id);
            if (!e) { e = { errors: 0, warnings: 0, first: i.message }; map.set(i.id, e); }
            if (i.severity === 'error') e.errors++;
            else e.warnings++;
        }
        return map;
    };

    const api = { attributeValidation, missingDefinitions, textureIssue, previewIssue, notes, versionIssues, sortIssues, counts, cardSummary, issue };
    (typeof window !== 'undefined' ? window : globalThis).MtlxGraphDiagnostics = api;
})();
