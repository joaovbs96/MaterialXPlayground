// node-uses.js: the "Uses node" index (js/gen/nodelib-gallery-uses.json, built by
// scripts/lib/node-uses.mjs) for the docs node page's example cards and the
// gallery's node filter. Plain JS, shared with tests/unit; exports window.MtlxNodeUses.
(function () {
    const USES_URL = 'js/gen/nodelib-gallery-uses.json';
    const NODE_RE = /^[A-Za-z_][\w]*$/;
    const ND_RE = /^ND_\w+$/;

    // The index once per page session; null when it fails to load.
    let usesPromise = null;
    function loadNodeUses() {
        if (!usesPromise) {
            usesPromise = fetch(USES_URL)
                .then((r) => (r.ok ? r.json() : null))
                .then((d) => (d && Array.isArray(d.materials) && d.uses ? d : null))
                .catch(() => null);
        }
        return usesPromise;
    }

    // Materials using `node`, limited to the nodedef names in `nds` (null: all).
    // [{ material, first, nds }] in catalog order; first: the Graph Editor select hint.
    function materialsUsing(data, node, nds) {
        const byNd = data && data.uses && Object.prototype.hasOwnProperty.call(data.uses, node) ? data.uses[node] : null;
        if (!byNd) return [];
        const keep = nds && nds.length ? new Set(nds) : null;
        const hits = new Map();
        Object.keys(byNd).forEach((nd) => {
            if (keep && !keep.has(nd)) return;
            byNd[nd].forEach(([i, first]) => {
                if (!hits.has(i)) hits.set(i, { material: data.materials[i], first, nds: [] });
                hits.get(i).nds.push(nd);
            });
        });
        return Array.from(hits.keys()).sort((a, b) => a - b).map((i) => hits.get(i)).filter((h) => h.material);
    }

    // Nodedef names of `node` that some material uses, sorted, with counts.
    function usedNodeDefs(data, node) {
        const byNd = data && data.uses && Object.prototype.hasOwnProperty.call(data.uses, node) ? data.uses[node] : null;
        return byNd ? Object.keys(byNd).sort().map((nd) => ({ nd, count: byNd[nd].length })) : [];
    }

    // { node, nds } from a gallery hash query ("node=image&nd=ND_image_color3");
    // malformed names are dropped, nd without node is ignored.
    function parseUsesFilter(query) {
        const params = query instanceof URLSearchParams ? query : new URLSearchParams(String(query || '').replace(/^[#!\w]*\?/, ''));
        const node = params.get('node');
        if (!node || !NODE_RE.test(node)) return { node: null, nds: [] };
        const nds = params.getAll('nd').filter((nd, k, all) => ND_RE.test(nd) && all.indexOf(nd) === k);
        return { node, nds };
    }

    // Gallery hash for a "Uses node" filter; nds narrows it to those signatures.
    function usesFilterHash(node, nds) {
        const params = new URLSearchParams();
        params.set('node', node);
        (nds || []).forEach((nd) => params.append('nd', nd));
        return '#!gallery?' + params.toString();
    }

    // Deterministic [0, 1) generator (mulberry32) for seeded picks in tests.
    function seededRandom(seed) {
        let a = (Number(seed) >>> 0) || 1;
        return function () {
            a = (a + 0x6D2B79F5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // Up to `count` items at random: one per family first (familyOf(item), families
    // in random order), then a top-up from the rest; never repeats an item.
    function pickPerFamily(items, count, rng, familyOf) {
        const random = rng || Math.random;
        const shuffle = (arr) => {
            const out = arr.slice();
            for (let k = out.length - 1; k > 0; k--) {
                const j = Math.floor(random() * (k + 1));
                const t = out[k]; out[k] = out[j]; out[j] = t;
            }
            return out;
        };
        const groups = new Map();
        let grouped = false;
        (items || []).forEach((it) => {
            const fam = familyOf ? familyOf(it) : null;
            if (fam != null) grouped = true;
            const key = fam != null ? fam : groups.size;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(it);
        });
        if (!grouped) return shuffle(items || []).slice(0, count);
        const firsts = shuffle(Array.from(groups.values())).map((g) => g[Math.floor(random() * g.length)]);
        const picked = firsts.slice(0, count);
        const rest = shuffle((items || []).filter((it) => picked.indexOf(it) === -1));
        return picked.concat(rest.slice(0, Math.max(0, count - picked.length)));
    }

    window.MtlxNodeUses = { loadNodeUses, materialsUsing, usedNodeDefs, parseUsesFilter, usesFilterHash, seededRandom, pickPerFamily };
})();
