// docs-app.jsx, the App component for the MaterialX node documentation
// browser (index.html), extracted from its inline text/babel script.
// Uses index.html's literal \uXXXX escape-text convention (e.g. {'↗'})
// in some string literals, same as node-graph.html; preserve exactly.
// Loaded as text/babel after js/mtlx-engine.js and js/docs/*.jsx, which
// it depends on via window globals; reads window.__MTLX_EMBED (set by
// index.html's early <head> script) for embed-mode behavior. Node data
// comes from prebuilt js/gen/nodelib*.json, docs browsing is WASM-free;
// the MaterialX engine loads only for 3D previews.

        // Given nodeVersionGroups and a sig hint ({out, ins}, from a VS Code
        // hover link's `?sig=`, see doc-links.jsx's parseSigHint), returns
        // the group index to pre-select (-1 if none), disambiguating via hint.ins.
        // Stable empty fallbacks: inline `[]`/`{}` literals get a new
        // identity every render, defeating React.memo on consumers like
        // PortTable, kept module-level so identity never changes.
        const EMPTY_TABLES = [];
        const EMPTY_COLUMNS = [];

        // MaterialX structural/graph-plumbing elements: never node
        // categories, so the file-filter tag scan below (and its unit
        // test) always drops them regardless of what's in the library.
        const MTLX_STRUCTURAL_TAGS = new Set([
            'materialx', 'nodegraph', 'nodedef', 'nodegraphoutput', 'input', 'output',
            'token', 'member', 'implementation', 'typedef', 'attributedef', 'attributeset',
            'targetdef', 'unitdef', 'unittypedef', 'unit', 'propertyset', 'property',
            'propertyassign', 'variantset', 'variant', 'variantassign', 'geominfo',
            'geomprop', 'geomattr', 'geomattrvalue', 'collection', 'collectionadd',
            'collectionremove', 'look', 'lookgroup', 'materialassign', 'visibility', 'backdrop',
        ]);

        // Pure, unit-testable (tests/unit/docs-file-filter.test.mjs): scans a
        // .mtlx document's raw text for element tag names with a plain
        // regex, no XML parser and no WASM. Returns the distinct tags that
        // aren't MaterialX structural elements: candidate node categories,
        // which the caller then intersects against the loaded node library.
        function scanMtlxFileTags(text) {
            const tags = new Set();
            const re = /<\s*([A-Za-z_][\w.]*)\b/g;
            let m;
            const str = String(text || '');
            while ((m = re.exec(str))) {
                const tag = m[1].toLowerCase();
                if (!MTLX_STRUCTURAL_TAGS.has(tag)) tags.add(tag);
            }
            return Array.from(tags);
        }

        // Intersects scanMtlxFileTags' output against the loaded node
        // library (jsonData: { lib: { group: { name: info } } }), so the
        // file filter only ever narrows to real, known categories.
        function categoriesFromFileTags(tags, jsonData) {
            if (!jsonData || !tags || !tags.length) return [];
            const known = new Set();
            Object.values(jsonData).forEach((groups) =>
                Object.values(groups).forEach((nodes) =>
                    Object.keys(nodes).forEach((name) => known.add(name))));
            return tags.filter((t) => known.has(t));
        }

        const matchSigHintToGroups = (groups, hint) => {
            if (!groups || !groups.length || !hint || !hint.out) return -1;

            let candidates = [];
            for (let i = 0; i < groups.length; i++) {
                if (groups[i].type === hint.out) candidates.push(i);
            }
            if (!candidates.length) {
                const wantLower = hint.out.toLowerCase();
                for (let i = 0; i < groups.length; i++) {
                    if ((groups[i].type || '').toLowerCase() === wantLower) candidates.push(i);
                }
            }
            if (!candidates.length) return -1;
            if (candidates.length === 1 || !hint.ins || !hint.ins.length) return candidates[0];

            for (const idx of candidates) {
                const group = groups[idx];
                const defaultVersion = group.versions && group.versions[0];
                if (!defaultVersion) continue;
                const inputTypes = defaultVersion.inputTypes || {};
                const satisfiesAll = hint.ins.every((inp) =>
                    Object.prototype.hasOwnProperty.call(inputTypes, inp.name) && inputTypes[inp.name] === inp.type);
                if (satisfiesAll) return idx;
            }
            return candidates[0];
        };

        // The pregenerated index entry (genData.nodes[name]: sigGroups,
        // impl, autoTables/defPorts) for ONE sidebar entry ({lib, group,
        // name}). A few names live under more than one lib/group (pbrlib's
        // BSDF/EDF/VDF `mix`/`add`/`multiply` next to stdlib's
        // compositing/math ones, stdlib's shader vs. channel `convert`);
        // their top-level entry is the union of every nodedef of that
        // name, and scripts/build-nodelib.mjs also writes
        // entry.homes[lib][group], built from only the nodedefs filed
        // there. Reading the union for the pbrlib `mix` page offered
        // stdlib's surfaceshader signature on a page whose docs, preview
        // and spec link all describe the BSDF one, so every per-entry
        // read goes through here.
        const genEntryFor = (genData, lib, group, name) => {
            const entry = genData && genData.nodes[name];
            if (!entry) return null;
            const home = entry.homes && entry.homes[lib] && entry.homes[lib][group];
            return home || entry;
        };
        // Identity of a sidebar entry, for "is this the same selection"
        // checks: the name alone can't tell pbrlib's `mix` from stdlib's.
        const selKey = (sel) => sel ? sel.lib + '/' + sel.group + '/' + sel.name : null;
        // Sections the contents index jumps to: a visible ring when focused from the keyboard.
        const DOCS_TOC_SECTION = 'empty:hidden scroll-mt-2 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-fill/60 focus-visible:ring-offset-4 focus-visible:ring-offset-surface-raised';
        // Whether a pending `?sig=`/`?ver=` hint ({keys, ...}) targets `sel`.
        const pendingTargets = (pending, sel) => !!(pending && sel && pending.keys.includes(selKey(sel)));

        // Given a node's sigGroups (genEntryFor(...).sigGroups) and the
        // active out:/in: type-filter tokens, returns the index of the
        // FIRST group satisfying both (same rule as categoryMatchesTypeFilters
        // below, but returning the winning index instead of a boolean), or
        // -1 when no filter is active or none matches.
        const findMatchingSigIndex = (sigGroups, outType, inType) => {
            if (!outType && !inType) return -1;
            if (!sigGroups || !sigGroups.length) return -1;
            for (let i = 0; i < sigGroups.length; i++) {
                const sg = sigGroups[i];
                if (outType) {
                    const outOk = (sg.type && sg.type.toLowerCase() === outType.toLowerCase())
                        || (sg.versions || []).some((v) => v.outputTypes
                            && Object.values(v.outputTypes).some((t) => t && t.toLowerCase() === outType.toLowerCase()));
                    if (!outOk) continue;
                }
                if (inType) {
                    const inOk = (sg.versions || []).some((v) => v.inputTypes
                        && Object.values(v.inputTypes).some((t) => t && t.toLowerCase() === inType.toLowerCase()));
                    if (!inOk) continue;
                }
                return i;
            }
            return -1;
        };

        // Computes the next pendingSigRef value for a freshly resolved
        // selection `sel` ({lib, group, name, sigHint?}), given the
        // CURRENT pending hint (or null). A hint-less sel for the SAME node the pending
        // hint already targets is left alone instead of clearing it: the
        // URL-sync effect canonicalizes the hash (stripping `?sig=`),
        // which, via a VS Code webview's location.hash fallback, or an
        // echoed popstate/hashchange in general, re-runs this resolution
        // on that canonical, hint-less hash before the match effect below
        // has had a chance to consume the pending hint. Any OTHER sel
        // (different node, or one that carries its own hint) still wins
        // outright, same as before. Keyed by selKey (lib/group/name), like
        // every other per-selection check, since one name can be several
        // sidebar entries: `keys` lists the entries the hint targets, the
        // one the hash resolved to plus any it was moved to (see the
        // hint-matching effect in App), so an echo of either hash keeps it.
        const nextPendingSig = (current, sel) => {
            if (sel.sigHint) return { keys: [selKey(sel)], hint: sel.sigHint };
            if (pendingTargets(current, sel)) return current;
            return null;
        };

        // Which table(s) to render: narrows multi-table documented nodes to
        // the ONE table matching the selected version, or its output type
        // when no version matches. Keep `sigCount > 1` in sync with below.
        const resolveDisplayTables = (portTables, sigCount, selectedGroup, selectedVersion, autoDoc, sig, effectiveTables) =>
            portTables.length > 0
                ? (portTables.length > 1 && sigCount > 1 && selectedGroup
                    ? [pickTableForVersion(portTables, selectedVersion) || pickTableForType(portTables, selectedGroup.type) || portTables[0]]
                    : portTables)
                : (sigCount > 1 ? [autoDoc && autoDoc.tables && autoDoc.tables[sig]].filter(Boolean)
                    : effectiveTables);

        // Decides previewability from the selected signature's exact types
        // and passes it to Node3DPreview (which must not re-derive it from
        // nodedefs). Returns a notice string when unpreviewable, else null.
        const resolvePreviewDisabled = (selectedGroup, selectedVersion, selectedNode) => {
            if (!selectedGroup || !selectedVersion) return null; // groups not loaded: previewer decides
            const CLOSURE = ['BSDF', 'EDF', 'VDF'];
            const VIEWABLE = ['color3', 'color4', 'float', 'vector2', 'vector3', 'vector4'];
            const out = selectedGroup.type;
            // '+'-joined multi-output signature, or the literal
            // 'multioutput' string nodedef.getType() returns: no single
            // output type to gate on, deferred to the previewer instead.
            if (!out || out.indexOf('+') !== -1 || out === 'multioutput') return null;
            const inTypes = Object.values(selectedVersion.inputTypes || {});
            const hasClosureInput = inTypes.some((t) => CLOSURE.indexOf(t) !== -1);
            // A surfaceshader with unbound closure (BSDF/EDF) inputs passes
            // the VIEWABLE-ish gate below but renders as a meaningless black
            // ball, catch it before the generic previewable check.
            if (out === 'surfaceshader' && hasClosureInput) {
                return `No preview for "${selectedNode.name}": its closure inputs (BSDF/EDF) are unbound in an isolated preview; open it in the node graph editor and wire it up to see a result.`;
            }
            const previewable = VIEWABLE.indexOf(out) !== -1
                || out === 'surfaceshader'
                || out === 'material'
                || (out === 'BSDF' && !hasClosureInput)
                || (out === 'EDF' && !hasClosureInput);
            if (previewable) return null;
            if (CLOSURE.indexOf(out) !== -1 && hasClosureInput) {
                return `No preview for "${selectedNode.name}": closure operators (BSDF/EDF/VDF in and out) aren't previewed in isolation. Open it in the node graph editor to see it in context.`;
            }
            return `No preview for "${selectedNode.name}": it outputs ${out}, which isn't a viewable color surface. Try it in the node graph editor.`;
        };

        function App({ active = true, inline = false, initialHash } = {}) {
            // Embed mode: focused single-node view, iframed by the graph
            // editor (index.html?embed=1#/<lib>/<group>/<name>), flag is
            // set synchronously in <head> before first paint.
            const EMBED = !!window.__MTLX_EMBED;
            // inline: mounted in the graph editor's docs dialog, wanting
            // embed mode's stripped-down layout. chromeless covers both,
            // since EMBED (a parse-time const) can't express this case.
            const chromeless = inline || EMBED;
            // True when hosted inside the VS Code extension's webview (set
            // by its bootstrap). Distinct from chromeless: this gates
            // webview-only affordances (e.g. copying a permalink), not layout.
            const IN_VSCODE = !!window.__MTLX_VSCODE__;
            // True when hosted inside the Electron desktop shell (set by its
            // preload). Shares IN_VSCODE's permalink gate below.
            const IN_ELECTRON = !!window.__MTLX_ELECTRON__;
            // Kept current every render so the mtlx-open-node listener below
            // (registered once per jsonData load) can gate on the LATEST
            // active value without re-subscribing.
            const activeRef = React.useRef(active);
            activeRef.current = active;
            // The hash the page LANDED on, read once, before the async spec-DB
            // load can race with the user switching shell views (which rewrites
            // location.hash to a '#!' route and would lose a docs deep link).
            const initialHashRef = React.useRef(window.location.hash);
            // A pending sig hint (`{keys, hint}`, see nextPendingSig, from
            // hashToSel's sel.sigHint), applied to the Signature dropdown
            // once nodeVersionGroups loads.
            // A ref, not state: it must not itself trigger a render.
            const pendingSigRef = React.useRef(null);
            // Companion to pendingSigRef for `?ver=`: the nodedef version to
            // land on once the signature's version list is known. Only ever
            // SET from a hash, never cleared there, selecting a node
            // rewrites the URL without the query, so a second pass over the
            // hash would wipe a hint it can no longer see. Consumption
            // clears it, and matching is guarded by selKey (lib/group/name).
            const pendingVerRef = React.useRef(null);
            // Set by selectNodeFromSidebar (below) when out:/in: type
            // filters are active: {key (selKey), index} for the FIRST
            // signature of that node matching them, consumed by the reset effect right
            // below instead of the default sigIndex 0.
            const pendingSigIndexRef = React.useRef(null);
            const [jsonData, setJsonData] = React.useState(null);
            const [selectedNode, setSelectedNode] = React.useState(null);
            // Latest selection, for the mtlx-open-node listener below
            // (registered once per jsonData load, like activeRef).
            const selectedNodeRef = React.useRef(null);
            selectedNodeRef.current = selectedNode;
            // Which signature (port table) of the selected node is shown:
            // and previewed. Reset on every selection change.
            const [sigIndex, setSigIndex] = React.useState(0);
            // Name of the previously selected node, so a redundant
            // reselection of the SAME node (the URL-sync effect below
            // canonicalizes the hash, which, via the VS Code webview's
            // location.hash fallback, or an echoed hashchange in general:
            // re-fires onNav on that same hash with the sig hint already
            // stripped) doesn't stomp a just-applied sigIndex back to 0.
            const prevSelNameRef = React.useRef(null);
            React.useEffect(() => {
                // Compared by lib/group/name, not name: switching from
                // pbrlib's `mix` to stdlib's is a new selection.
                const sameNode = selectedNode && prevSelNameRef.current === selKey(selectedNode);
                prevSelNameRef.current = selKey(selectedNode);
                if (sameNode) return;
                const pendingIdx = pendingSigIndexRef.current;
                if (pendingIdx && selectedNode && pendingIdx.key === selKey(selectedNode)) {
                    pendingSigIndexRef.current = null;
                    setSigIndex(pendingIdx.index);
                } else {
                    pendingSigIndexRef.current = null;
                    setSigIndex(0);
                }
                // A pending sig hint targets specific entries (selKey);
                // if this selection is for a different node (e.g. a
                // sidebar click raced the hint before consumption), drop it.
                if (pendingSigRef.current && selectedNode && !pendingTargets(pendingSigRef.current, selectedNode)) {
                    pendingSigRef.current = null;
                }
            }, [selectedNode]);
            const [copied, setCopied] = React.useState(false);
            const [xmlCopied, setXmlCopied] = React.useState(false);
            // Resolves doc links pointing at a spec #node-... anchor to a
            // loaded node (separators stripped from both sides so
            // hyphenated/squashed spellings match); unknown → official page.
            React.useEffect(() => {
                if (!jsonData) return undefined;
                const index = {};
                // Every entry per squashed name, not just the first: a
                // `mix` chip in pbrlib's spec text means pbrlib's `mix`,
                // not stdlib's (see onOpen below).
                const allByKey = {};
                for (const lib of Object.keys(jsonData)) {
                    for (const group of Object.keys(jsonData[lib])) {
                        for (const name of Object.keys(jsonData[lib][group])) {
                            const key = name.replace(/[-_]/g, '').toLowerCase();
                            const entry = { lib, group, name, info: jsonData[lib][group][name] };
                            if (!index[key]) index[key] = entry;
                            (allByKey[key] = allByKey[key] || []).push(entry);
                        }
                    }
                }
                // Published so the doc renderer can mark <nodename> chips as
                // clickable only when they resolve to a known node.
                window.__mtlxNodeIndex = index;
                const onOpen = (e) => {
                    // Only the ACTIVE instance reacts: a kept-alive docs
                    // view and an inline dialog instance can both be
                    // mounted at once; only one should respond per click.
                    if (!activeRef.current) return;
                    // A name shared by several entries resolves to the one
                    // in the current selection's library (and nodegroup,
                    // when that matches too), else the first, as before.
                    const cur = selectedNodeRef.current;
                    const all = allByKey[e.detail.key] || [];
                    const hit = (cur && (all.find((x) => x.lib === cur.lib && x.group === cur.group)
                        || all.find((x) => x.lib === cur.lib))) || index[e.detail.key];
                    if (hit) {
                        setSelectedNode(hit);
                        // Inline: the dialog owns its own scroll container,
                        // not the page, and there's no ref to the detail
                        // pane to scroll instead, so just skip scrolling.
                        if (!inline) window.scrollTo({ top: 0, behavior: 'smooth' });
                    } else if (e.detail.url) {
                        window.open(e.detail.url, '_blank', 'noopener');
                    } else {
                        mtlxWarn('mtlx-open-node: no node matches key', e.detail.key);
                    }
                };
                window.addEventListener('mtlx-open-node', onOpen);
                return () => {
                    window.removeEventListener('mtlx-open-node', onOpen);
                    if (window.__mtlxNodeIndex === index) delete window.__mtlxNodeIndex;
                };
            }, [jsonData]);

            // KaTeX defer-load is now handled by MathText itself via
            // rich-text.jsx's useKatexReady(); App no longer needs its
            // own poll/state for this.

            // State to keep track of which tree folders are open
            const [expandedLibs, setExpandedLibs] = React.useState({});
            const [expandedGroups, setExpandedGroups] = React.useState({});

            // Shared initialization for both auto-loaded and uploaded data.
            const applyData = (parsedData, source) => {
                setJsonData(parsedData);
                setSelectedNode(null);
                setDataSource(source);

                // A permalink (#/lib/group/name) wins over the default first
                // node. A '#!...' hash means a view switch raced the spec-DB
                // load, fall back to the landed hash; inline uses initialHash.
                let hashForSel;
                if (inline) {
                    hashForSel = initialHash || '';
                } else {
                    const rawHash = window.location.hash;
                    hashForSel = /^#!/.test(rawHash) ? initialHashRef.current : rawHash;
                }
                const fromHash = hashToSel(parsedData, hashForSel);
                if (fromHash) {
                    setExpandedLibs({ [fromHash.lib]: true });
                    setExpandedGroups({ [`${fromHash.lib}-${fromHash.group}`]: true });
                    // A `?sig=` hint (VS Code hover deep link only, see
                    // doc-links.jsx's parseSigHint) is set right before
                    // setSelectedNode, so the sigIndex-reset effect above sees it.
                    pendingSigRef.current = nextPendingSig(pendingSigRef.current, fromHash);
                    if (fromHash.verHint) pendingVerRef.current = { keys: [selKey(fromHash)], version: fromHash.verHint };
                    setSelectedNode(fromHash);
                    return;
                }

                // Default landing node: OpenPBR's surface shader when
                // present, a far better first impression (and a
                // parameter-rich preview) than whatever sorts first.
                let def = null;
                for (const lib of Object.keys(parsedData)) {
                    for (const group of Object.keys(parsedData[lib])) {
                        for (const name of Object.keys(parsedData[lib][group])) {
                            if (name.toLowerCase() === 'open_pbr_surface') {
                                def = { lib, group, name, info: parsedData[lib][group][name] };
                                break;
                            }
                        }
                        if (def) break;
                    }
                    if (def) break;
                }
                if (!def) {
                    const firstLib = Object.keys(parsedData)[0];
                    const firstGroup = firstLib && Object.keys(parsedData[firstLib])[0];
                    const firstNode = firstGroup && Object.keys(parsedData[firstLib][firstGroup])[0];
                    if (firstNode) {
                        def = { lib: firstLib, group: firstGroup, name: firstNode,
                                info: parsedData[firstLib][firstGroup][firstNode] };
                    }
                }
                if (def) {
                    setExpandedLibs({ [def.lib]: true });
                    setExpandedGroups({ [`${def.lib}-${def.group}`]: true });
                    setSelectedNode(def);
                }
            };

            // Keeps the address bar in sync via replaceState (no history
            // entry, no hashchange feedback loop), one Back exits docs
            // entirely. Only writes while VISIBLE (skips stomping other views).
            React.useEffect(() => {
                // An inline instance (mounted inside the graph editor's docs
                // dialog) must NEVER touch the parent page's URL/history:
                // that hash belongs to the graph view's own routing.
                if (inline) return;
                if (!selectedNode || !active) return;
                const h = selToHash(selectedNode);
                if (window.location.hash !== h) {
                    // replaceState resolves h against <base>; under the VS
                    // Code webview that base is a different origin, so it
                    // throws, fall back to a plain fragment assignment,
                    // which never leaves the document (at the cost of a
                    // hashchange the onNav listener below re-resolves,
                    // idempotently, to the already-selected node).
                    try { history.replaceState(null, '', h); } catch (e) { window.location.hash = h; }
                }
            }, [selectedNode, active]);
            React.useEffect(() => {
                // The parent page's hash belongs to the graph view when
                // inline, an inline instance must not react to it.
                if (inline || !jsonData) return undefined;
                const onNav = () => {
                    const sel = hashToSel(jsonData, window.location.hash);
                    if (sel) {
                        setExpandedLibs((p) => Object.assign({}, p, { [sel.lib]: true }));
                        setExpandedGroups((p) => Object.assign({}, p, { [`${sel.lib}-${sel.group}`]: true }));
                        // Same pending-hint queuing as applyData's
                        // fromHash branch above, see its comment.
                        pendingSigRef.current = nextPendingSig(pendingSigRef.current, sel);
                        if (sel.verHint) pendingVerRef.current = { keys: [selKey(sel)], version: sel.verHint };
                        setSelectedNode(sel);
                    }
                };
                window.addEventListener('hashchange', onNav);
                window.addEventListener('popstate', onNav);
                return () => {
                    window.removeEventListener('hashchange', onNav);
                    window.removeEventListener('popstate', onNav);
                };
            }, [jsonData]);

            const copyPermalink = () => {
                const loc = window.location;
                // Never carry over the query string (e.g. ?embed=1): the
                // copied link should always open the full page, never the
                // focused embed view.
                const url = loc.origin + loc.pathname + selToHash(selectedNode);
                const done = () => { setCopied(true); setTimeout(() => setCopied(false), 1500); };
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(url).then(done, () => {
                        window.prompt('Copy this link:', url);
                    });
                } else {
                    window.prompt('Copy this link:', url);
                }
            };

            // Loads the pregenerated node docs JSON: nodelib.json (Layer 1)
            // + nodelib-index.json (Layer 2, feeds genData below). Both are
            // committed, a failure here means a hosting/path bug.
            const [autoLoad, setAutoLoad] = React.useState('loading'); // loading | done | failed
            const [dataSource, setDataSource] = React.useState(null);
            const [genData, setGenData] = React.useState(null);
            React.useEffect(() => {
                Promise.all([fetch('js/gen/nodelib.json'), fetch('js/gen/nodelib-index.json')])
                    .then((rs) => Promise.all(rs.map((r) => {
                        if (!r.ok) throw new Error('HTTP ' + r.status);
                        return r.json();
                    })))
                    .then(([db, index]) => {
                        setGenData(index);
                        applyData(db, `MaterialX ${index.meta.tag} specification (pregenerated)`);
                        setAutoLoad('done');
                    })
                    .catch((err) => {
                        console.warn('Pregenerated node library load failed', err);
                        setAutoLoad('failed');
                    });
            }, []);

            // "Uses node" index (js/gen/nodelib-gallery-uses.json, js/shared/node-uses.js);
            // optional, a failed load only hides the example materials section.
            const [usesData, setUsesData] = React.useState(null);
            React.useEffect(() => {
                if (!window.MtlxNodeUses) return;
                window.MtlxNodeUses.loadNodeUses().then((d) => {
                    if (d) setUsesData(d); else console.warn('Node uses index load failed');
                });
            }, []);
            // Version history diff (js/gen/nodelib-changes.json, js/docs/history.js);
            // optional like the examples index, a failed load hides History and its filters.
            const [changesData, setChangesData] = React.useState(null);
            React.useEffect(() => {
                fetch('js/gen/nodelib-changes.json')
                    .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
                    .then(setChangesData)
                    .catch((err) => console.warn('Node history load failed', err));
            }, []);
            const historyFilterIndex = React.useMemo(() => (window.MtlxDocsHistory && changesData && jsonData
                ? window.MtlxDocsHistory.buildFilterIndex(changesData, jsonData, genData) : null), [changesData, jsonData, genData]);
            const historyOptions = React.useMemo(() => (historyFilterIndex
                ? window.MtlxDocsHistory.filterOptions(changesData, historyFilterIndex) : { newIn: [], changedIn: [] }), [historyFilterIndex, changesData]);
            const [newInFilter, setNewInFilter] = React.useState('');
            const [changedInFilter, setChangedInFilter] = React.useState('');
            const historyMatches = React.useCallback((lib, group, name) => {
                if (!newInFilter && !changedInFilter) return true;
                const h = historyFilterIndex && historyFilterIndex.get(lib + '/' + group + '/' + name);
                if (!h) return false;
                return (!newInFilter || h.since === newInFilter) && (!changedInFilter || h.changed.has(changedInFilter));
            }, [historyFilterIndex, newInFilter, changedInFilter]);
            // Related strip (js/gen/nodelib-related.json, js/docs/related.jsx); optional.
            const [relatedData, setRelatedData] = React.useState(null);
            React.useEffect(() => {
                fetch('js/gen/nodelib-related.json')
                    .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
                    .then(setRelatedData)
                    .catch((err) => console.warn('Related nodes load failed', err));
            }, []);
            // Shading-model translation tables (js/gen/nodelib-translations.json); optional.
            const [translationsData, setTranslationsData] = React.useState(null);
            React.useEffect(() => {
                fetch('js/gen/nodelib-translations.json')
                    .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
                    .then(setTranslationsData)
                    .catch((err) => console.warn('Translation tables load failed', err));
            }, []);
            const openRelated = React.useCallback((sel) => {
                setExpandedLibs((p) => Object.assign({}, p, { [sel.lib]: true }));
                setExpandedGroups((p) => Object.assign({}, p, { [`${sel.lib}-${sel.group}`]: true }));
                setSelectedNode(sel);
            }, []);
            const selectedHistory = React.useMemo(() => {
                if (!selectedNode || !changesData || !window.MtlxDocsHistory) return null;
                const top = genData && genData.nodes[selectedNode.name];
                return window.MtlxDocsHistory.entryHistory(changesData, selectedNode.lib, selectedNode.group, selectedNode.name, !!(top && top.homes));
            }, [selectedNode, changesData, genData]);
            const usedIn = React.useMemo(() => (selectedNode && window.usedInExamples
                ? window.usedInExamples(usesData, genData, selectedNode.lib, selectedNode.group, selectedNode.name) : { items: [], href: null }),
            [usesData, genData, selectedNode]);
            // "On this page" index (js/docs/page-contents.jsx) over the sections tagged data-docs-toc.
            const docsPageRef = React.useRef(null);
            // The page card keeps its scroll across nodes, so start each node at its top.
            React.useEffect(() => {
                const card = !inline && docsPageRef.current && docsPageRef.current.parentElement;
                if (card) card.scrollTop = 0;
            }, [selectedNode ? selKey(selectedNode) : '']);
            const pageContents = window.useDocsPageSections(docsPageRef, selectedNode ? selKey(selectedNode) : '', !inline);

            // Auto-generated port tables (nodes with no spec docs): read
            // straight off genData, the pregenerated Layer-2 index, no
            // live WASM read.
            const autoDoc = React.useMemo(() => {
                if (!selectedNode || !genData) return null;
                const name = selectedNode.name;
                const entry = genEntryFor(genData, selectedNode.lib, selectedNode.group, name);
                const tables = (entry && entry.autoTables) || [];
                return { key: selKey(selectedNode), status: tables.length ? 'ready' : 'unavailable', tables };
            }, [selectedNode, genData]);

            // VERSION metadata for EVERY selection, read off
            // genData.nodes[name].sigGroups, intentionally UNFILTERED by
            // type (e.g. 'multiply' lists every signature); previewer hides
            // the rest. Scoped to the selected lib/group, see genEntryFor.
            const nodeVersionGroups = React.useMemo(() => {
                if (!genData || !selectedNode) return null;
                const entry = genEntryFor(genData, selectedNode.lib, selectedNode.group, selectedNode.name);
                return (entry && entry.sigGroups) || null;
            }, [selectedNode, genData]);
            // Consumes a pending sig hint once nodeVersionGroups has loaded
            // for the selected node (matching needs live version data).
            // Cleared even on a no-match, so it applies at most once.
            React.useEffect(() => {
                const pending = pendingSigRef.current;
                if (!pendingTargets(pending, selectedNode)) return;
                if (!nodeVersionGroups) return; // groups not loaded yet: wait for the next run
                const idx = matchSigHintToGroups(nodeVersionGroups, pending.hint);
                // A name-only link (VS Code hover: `#/mix?sig=BSDF(...)`)
                // resolves to the stdlib entry first; when the hinted
                // signature lives under ANOTHER lib/group of the same name
                // (pbrlib's BSDF `mix`), move the selection there and
                // re-key the pending hints to it, so this effect matches the
                // hint on the next run.
                if (idx === -1 && jsonData) {
                    const homes = (genData.nodes[selectedNode.name] || {}).homes || {};
                    for (const lib of Object.keys(homes)) {
                        for (const group of Object.keys(homes[lib])) {
                            if (lib === selectedNode.lib && group === selectedNode.group) continue;
                            const info = jsonData[lib] && jsonData[lib][group] && jsonData[lib][group][selectedNode.name];
                            if (info && matchSigHintToGroups(homes[lib][group].sigGroups, pending.hint) !== -1) {
                                const next = { lib, group, name: selectedNode.name, info };
                                const ver = pendingVerRef.current;
                                if (pendingTargets(ver, selectedNode)) pendingVerRef.current = { ...ver, keys: ver.keys.concat(selKey(next)) };
                                pendingSigRef.current = { ...pending, keys: pending.keys.concat(selKey(next)) };
                                setExpandedLibs((p) => Object.assign({}, p, { [lib]: true }));
                                setExpandedGroups((p) => Object.assign({}, p, { [`${lib}-${group}`]: true }));
                                setSelectedNode(next);
                                return;
                            }
                        }
                    }
                }
                pendingSigRef.current = null;
                if (idx > 0) setSigIndex(idx);
            }, [nodeVersionGroups, selectedNode]);
            // Which VERSION is selected within the resolved signature
            // group, reset on selection/signature change, since a
            // different signature may resolve to a different default.
            const [versionIndex, setVersionIndex] = React.useState(0);
            // Two effects, ordered: the reset stands aside while a hint is
            // pending for THIS node, and the applier consumes it. Folding
            // them into one meant every later run re-reset to 0 once the
            // hint had been consumed.
            React.useEffect(() => {
                const p = pendingVerRef.current;
                if (pendingTargets(p, selectedNode)) return; // the hint owns this selection
                setVersionIndex(0);
            }, [selectedNode, sigIndex]);
            React.useEffect(() => {
                const pending = pendingVerRef.current;
                if (!pendingTargets(pending, selectedNode)) return;
                // A sig hint still pending here is about to move the
                // selection to another entry of the same name (see the
                // effect above); the version belongs to that entry.
                if (pendingTargets(pendingSigRef.current, selectedNode)) return;
                const groups = nodeVersionGroups;
                if (!groups || !groups.length) return; // version list not loaded yet
                const group = groups[Math.min(sigIndex, groups.length - 1)];
                if (!group || !group.versions) return;
                const idx = group.versions.findIndex((v) => v.version === pending.version);
                pendingVerRef.current = null; // applies at most once
                setVersionIndex(idx > 0 ? idx : 0);
            }, [selectedNode, sigIndex, nodeVersionGroups]);

            // (Manual upload removed: the page auto-loads the live spec only.)

            const toggleLib = (lib) => {
                setExpandedLibs(prev => ({ ...prev, [lib]: !prev[lib] }));
            };

            const toggleGroup = (lib, group) => {
                const key = `${lib}-${group}`;
                setExpandedGroups(prev => ({ ...prev, [key]: !prev[key] }));
            };

            // ----------------------------------------------------------------
            // Documentation stats + tristate doc filter + name search
            // ----------------------------------------------------------------
            // 'all' | 'documented' | 'undocumented'
            const [docFilter, setDocFilter] = React.useState('all');
            // Help popup (the Help button in the sidebar's control row).
            const [showHelp, setShowHelp] = React.useState(false);
            useEscapeToClose(() => setShowHelp(false), showHelp);
            // md+-only Node Library panel collapse; ephemeral, no localStorage
            // (site panel-collapse policy).
            const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false);
            // File-based tree filter (js/docs/sidebar.jsx's "Filter by
            // file" picker, or a host's `mtlx-docs-filter` event): null
            // (no filter), else { file: label, categories: string[] }
            // already intersected against the loaded library. AND'd with
            // the text/type filters below in treeData.
            const [fileFilter, setFileFilter] = React.useState(null);
            // The VS Code host drives this filter itself once wired up:
            // detail null clears it, otherwise { file, categories }. Any
            // host (or a future non-VS Code one) can dispatch this.
            React.useEffect(() => {
                const applyHostFilter = (d) => {
                    if (!d || d.categories == null) { setFileFilter(null); return; }
                    setFileFilter({ file: d.file || '', categories: Array.isArray(d.categories) ? d.categories : [] });
                };
                const onHostFilter = (e) => {
                    applyHostFilter(e && e.detail);
                    if (window.__mtlxPendingDocsFilter === (e && e.detail)) delete window.__mtlxPendingDocsFilter;
                };
                window.addEventListener('mtlx-docs-filter', onHostFilter);
                // The host may have posted the filter (e.g. right after
                // opening this panel) before this effect ran, in which
                // case the window event above already fired into the
                // void. bootstrap.js keeps the last one in
                // __mtlxPendingDocsFilter for exactly this case.
                if (window.__mtlxPendingDocsFilter) {
                    applyHostFilter(window.__mtlxPendingDocsFilter);
                    delete window.__mtlxPendingDocsFilter;
                }
                return () => window.removeEventListener('mtlx-docs-filter', onHostFilter);
            }, []);
            // Reads locally picked .mtlx file(s) from the sidebar's hidden
            // <input type=file>: plain text + regex tag scan, no WASM.
            const pickFileFilter = async (fileList) => {
                const files = Array.from(fileList || []);
                if (!files.length) return;
                const texts = await Promise.all(files.map((f) => f.text()));
                const tags = new Set();
                texts.forEach((t) => scanMtlxFileTags(t).forEach((tag) => tags.add(tag)));
                const categories = categoriesFromFileTags(Array.from(tags), jsonData);
                const label = files.length === 1 ? files[0].name : `${files.length} files`;
                setFileFilter({ file: label, categories });
            };
            const clearFileFilter = () => setFileFilter(null);
            const [searchQuery, setSearchQuery] = React.useState('');
            // Pulls out:<type>/in:<type> tokens (case-insensitive) from the
            // search box; whatever's left is the plain name substring.
            const searchTokens = React.useMemo(() => {
                let outType = null, inType = null;
                const nameParts = [];
                String(searchQuery || '').split(/\s+/).forEach((tok) => {
                    // A bare "in:" or "out:" (type not typed yet) is not a text word.
                    if (!tok || /^(out|in):$/i.test(tok)) return;
                    const m = /^(out|in):(.+)$/i.exec(tok);
                    if (!m) { nameParts.push(tok); return; }
                    if (/^out$/i.test(m[1])) outType = m[2]; else inType = m[2];
                });
                return { name: nameParts.join(' ').trim().toLowerCase(), outType, inType };
            }, [searchQuery]);
            // Removes any existing out:/in: token and, if value is truthy,
            // appends the new one; shared by both port-type dropdowns.
            const setSearchTypeToken = (prefix, value) => {
                setSearchQuery((prev) => {
                    const stripped = String(prev || '')
                        .replace(new RegExp('\\b' + prefix + ':\\S+', 'gi'), '')
                        .replace(/\s+/g, ' ')
                        .trim();
                    return value ? (stripped ? stripped + ' ' : '') + prefix + ':' + value : stripped;
                });
            };
            const setSearchOutType = (v) => setSearchTypeToken('out', v);
            const setSearchInType = (v) => setSearchTypeToken('in', v);
            // Distinct port types across the whole pregenerated index, for
            // the two dropdowns. Outputs: sigGroup.type plus any version's
            // outputTypes values. Takes: union of input and output types.
            const outputTypeOptions = React.useMemo(() => {
                if (!genData) return [];
                const s = new Set();
                Object.values(genData.nodes).forEach((entry) => (entry.sigGroups || []).forEach((sg) => {
                    if (sg.type) s.add(sg.type);
                    (sg.versions || []).forEach((v) => v.outputTypes && Object.values(v.outputTypes).forEach((t) => t && s.add(t)));
                }));
                return Array.from(s).sort();
            }, [genData]);
            const takesTypeOptions = React.useMemo(() => {
                if (!genData) return [];
                const s = new Set();
                Object.values(genData.nodes).forEach((entry) => (entry.sigGroups || []).forEach((sg) => (sg.versions || []).forEach((v) => {
                    if (v.inputTypes) Object.values(v.inputTypes).forEach((t) => t && s.add(t));
                    if (v.outputTypes) Object.values(v.outputTypes).forEach((t) => t && s.add(t));
                })));
                return Array.from(s).sort();
            }, [genData]);
            // A sidebar entry (lib/group/name) matches active out:/in:
            // filters when SOME of ITS OWN signature groups satisfies both
            // (see genEntryFor): pbrlib's BSDF `mix` must not be listed
            // under in:surfaceshader because stdlib's `mix` takes one.
            const categoryMatchesTypeFilters = React.useCallback((lib, group, name) => {
                const { outType, inType } = searchTokens;
                if (!outType && !inType) return true;
                const entry = genEntryFor(genData, lib, group, name);
                const sigGroups = entry && entry.sigGroups;
                if (!sigGroups || !sigGroups.length) return false;
                return sigGroups.some((sg) => {
                    if (outType) {
                        const outOk = (sg.type && sg.type.toLowerCase() === outType.toLowerCase())
                            || (sg.versions || []).some((v) => v.outputTypes
                                && Object.values(v.outputTypes).some((t) => t && t.toLowerCase() === outType.toLowerCase()));
                        if (!outOk) return false;
                    }
                    if (inType) {
                        const inOk = (sg.versions || []).some((v) => v.inputTypes
                            && Object.values(v.inputTypes).some((t) => t && t.toLowerCase() === inType.toLowerCase()));
                        if (!inOk) return false;
                    }
                    return true;
                });
            }, [genData, searchTokens]);
            // Sidebar tree clicks (js/docs/sidebar.jsx) go through here
            // instead of the raw setSelectedNode setter: when out:/in:
            // filters are active, open the first signature matching them
            // (mirrors the `?sig=` hint mechanism) instead of resetting
            // to signature 0. No filters active: behavior unchanged.
            const selectNodeFromSidebar = React.useCallback((sel) => {
                const { outType, inType } = searchTokens;
                if (outType || inType) {
                    const entry = genEntryFor(genData, sel.lib, sel.group, sel.name);
                    const idx = findMatchingSigIndex(entry && entry.sigGroups, outType, inType);
                    if (idx > 0) pendingSigIndexRef.current = { key: selKey(sel), index: idx };
                }
                setSelectedNode(sel);
            }, [genData, searchTokens]);
            // Global 3D-preview switch, persisted across sessions so slow
            // machines stay preview-free. localStorage is best-effort
            // (private mode etc. throws), default is ON.
            const [showPreviews, setShowPreviews] = React.useState(() => {
                if (chromeless) return true;
                try { return localStorage.getItem('mtlx_show_previews') !== '0'; } catch (e) { return true; }
            });
            const togglePreviews = () => setShowPreviews((v) => {
                const nv = !v;
                try { localStorage.setItem('mtlx_show_previews', nv ? '1' : '0'); } catch (e) { /* best-effort */ }
                return nv;
            });
            // Warms the MaterialX module so the header's version badge
            // resolves and the first preview skips the WASM download.
            // Docs browsing itself is WASM-free, only warm once previews are enabled.
            React.useEffect(() => {
                if (!showPreviews) return;
                getMxEnv().catch(() => {});
            }, [showPreviews]);

            const stats = React.useMemo(() => {
                if (!jsonData) return null;
                let total = 0, undoc = 0;
                const undocKeys = new Set();
                Object.entries(jsonData).forEach(([lib, groups]) =>
                    Object.entries(groups).forEach(([group, nodes]) =>
                        Object.entries(nodes).forEach(([name, info]) => {
                            total++;
                            if (isUndocumented(info)) {
                                undoc++;
                                undocKeys.add(`${lib}-${group}-${name}`);
                            }
                        })
                    )
                );
                return { total, undoc, undocKeys };
            }, [jsonData]);

            // The tree renders from treeData: the full data, narrowed by the
            // "no docs" filter and/or the search query, with empty
            // groups/libs pruned.
            const treeData = React.useMemo(() => {
                if (!jsonData) return jsonData;
                const { name: query, outType, inType } = searchTokens;
                const fileCats = fileFilter && fileFilter.categories ? new Set(fileFilter.categories) : null;
                const histOn = !!(newInFilter || changedInFilter);
                if (docFilter === 'all' && !query && !outType && !inType && !fileCats && !histOn) return jsonData;
                const filtered = {};
                Object.entries(jsonData).forEach(([lib, groups]) => {
                    Object.entries(groups).forEach(([group, nodes]) => {
                        const kept = {};
                        Object.entries(nodes).forEach(([name, info]) => {
                            if (docFilter === 'undocumented' && !isUndocumented(info)) return;
                            if (docFilter === 'documented' && isUndocumented(info)) return;
                            if (query && !name.toLowerCase().includes(query)) return;
                            if ((outType || inType) && !categoryMatchesTypeFilters(lib, group, name)) return;
                            if (fileCats && !fileCats.has(name)) return;
                            if (histOn && !historyMatches(lib, group, name)) return;
                            kept[name] = info;
                        });
                        if (Object.keys(kept).length > 0) {
                            if (!filtered[lib]) filtered[lib] = {};
                            filtered[lib][group] = kept;
                        }
                    });
                });
                return filtered;
            }, [jsonData, docFilter, searchTokens, categoryMatchesTypeFilters, fileFilter, newInFilter, changedInFilter, historyMatches]);

            // Full-text index (js/docs/search-index.js) over names, ports and
            // descriptions, built once from the data already loaded.
            const searchIndex = React.useMemo(() => (jsonData && genData && window.MtlxDocsSearch
                ? window.MtlxDocsSearch.buildIndex(jsonData, genData) : null), [jsonData, genData]);
            // Ranked flat results while a text query is present (null otherwise);
            // the doc, type and file filters still apply, AND'd as in treeData.
            const searchResults = React.useMemo(() => {
                const { name: query, outType, inType } = searchTokens;
                if (!query || !searchIndex) return null;
                const fileCats = fileFilter && fileFilter.categories ? new Set(fileFilter.categories) : null;
                return window.MtlxDocsSearch.search(searchIndex, query, (e) => {
                    const info = jsonData[e.lib][e.group][e.name];
                    if (docFilter === 'undocumented' && !isUndocumented(info)) return false;
                    if (docFilter === 'documented' && isUndocumented(info)) return false;
                    if ((outType || inType) && !categoryMatchesTypeFilters(e.lib, e.group, e.name)) return false;
                    if (!historyMatches(e.lib, e.group, e.name)) return false;
                    return !fileCats || fileCats.has(e.name);
                });
            }, [searchIndex, searchTokens, jsonData, docFilter, categoryMatchesTypeFilters, fileFilter, historyMatches]);

            // While searching, show all matches regardless of stored
            // expansion state; clearing the query restores the prior state.
            // The history filters are usually narrow, so they open every group too.
            const forceOpen = searchQuery.trim() !== '' || !!newInFilter || !!changedInFilter;
            const matchCount = React.useMemo(() => {
                if (searchResults) return searchResults.length;
                if (!treeData || !forceOpen) return null;
                let n = 0;
                Object.values(treeData).forEach(gs =>
                    Object.values(gs).forEach(ns => { n += Object.keys(ns).length; }));
                return n;
            }, [treeData, forceOpen, searchResults]);

            // VS Code test seam (mirrors graph-app.jsx's
            // __mtlxGraphSelectionState): the file-filter chip state plus
            // the filtered tree's node count, read by bootstrap.js on a
            // 'mtlx-test-trigger-docs-filter' request.
            const fileFilterRef = React.useRef(fileFilter);
            fileFilterRef.current = fileFilter;
            const treeDataRef = React.useRef(treeData);
            treeDataRef.current = treeData;
            React.useEffect(() => {
                if (!IN_VSCODE) return undefined;
                window.__mtlxDocsFilterState = () => {
                    const ff = fileFilterRef.current;
                    let nodeCount = 0;
                    Object.values(treeDataRef.current || {}).forEach(gs =>
                        Object.values(gs).forEach(ns => { nodeCount += Object.keys(ns).length; }));
                    return {
                        active: !!ff,
                        file: ff ? ff.file : null,
                        categoryCount: ff ? ff.categories.length : 0,
                        nodeCount,
                    };
                };
                return () => { delete window.__mtlxDocsFilterState; };
            }, []);

            // Expand/collapse the whole (visible) tree at once.
            const expandAll = () => {
                const libs = {}, groups = {};
                Object.entries(treeData || {}).forEach(([lib, gs]) => {
                    libs[lib] = true;
                    Object.keys(gs).forEach(g => { groups[`${lib}-${g}`] = true; });
                });
                setExpandedLibs(libs);
                setExpandedGroups(groups);
            };
            const collapseAll = () => {
                setExpandedLibs({});
                setExpandedGroups({});
            };

            const applyDocFilter = (mode) => {
                setDocFilter(mode);
                if (mode === 'undocumented' && jsonData) {
                    // The undocumented set is usually small: expand everything
                    // containing such nodes so the view is a complete overview.
                    const libs = {}, groups = {};
                    Object.entries(jsonData).forEach(([lib, gs]) => {
                        Object.entries(gs).forEach(([group, nodes]) => {
                            if (Object.values(nodes).some(isUndocumented)) {
                                libs[lib] = true;
                                groups[`${lib}-${group}`] = true;
                            }
                        });
                    });
                    setExpandedLibs(libs);
                    setExpandedGroups(groups);
                }
            };

            // Chevron icons for the tree view now live in js/docs/sidebar.jsx
            // (moved with DocsSidebar, their only consumer).

            // Memoized (stable identity for the React.memo'd PortTable and
            // MathText); spec tables learn their output ports and uifolder groups from the nodedefs.
            const portTables = React.useMemo(() => {
                if (!selectedNode) return EMPTY_TABLES;
                const entry = genEntryFor(genData, selectedNode.lib, selectedNode.group, selectedNode.name);
                return withSpecFolders(withOutputPorts(getPortTables(selectedNode.info), entry && entry.outputPorts), entry && entry.specFolders);
            }, [selectedNode, genData]);
            // For undocumented nodes, fall back to the nodedef-generated tables.
            const autoReady = autoDoc && selectedNode && autoDoc.key === selKey(selectedNode)
                && autoDoc.status === 'ready';
            const isAutoTable = portTables.length === 0 && autoReady && autoDoc.tables.length > 0;
            const effectiveTables = portTables.length > 0 ? portTables
                : (isAutoTable ? autoDoc.tables : EMPTY_TABLES);
            // Port names styled as code in this node's prose: only names that
            // cannot be plain English (camelCase, snake_case, or with a digit).
            const codeWords = React.useMemo(() => {
                const names = new Set();
                effectiveTables.forEach((t) => Object.keys(t.ports || {}).forEach((n) => {
                    if (/[a-z][A-Z]|_|\d/.test(n)) names.add(n);
                }));
                return codeWordsRegExp([...names]);
            }, [effectiveTables]);
            // Signature selection is driven by live nodedef VERSION GROUPS,
            // not by counting markdown tables, fractal3d has ELEVEN
            // nodedefs collapsed into ONE table, invisible to effectiveTables.length.
            const sigGroups = nodeVersionGroups || [];
            const sigCount = sigGroups.length;
            const sig = Math.min(sigIndex, Math.max(sigCount - 1, 0));
            const selectedGroup = sigGroups[sig] || null;
            // Signature select dots: one color per option index, off the
            // same output type the option's label already shows.
            const sigDots = React.useMemo(() => {
                const map = {};
                sigGroups.forEach((g, i) => { map[i] = typeColor(g.type); });
                return map;
            }, [sigGroups]);
            // Signature dropdown options: sorted by output type then input
            // summary for scannability (same order as the Graph Editor's
            // signature picker); values stay the original sigGroups index
            // so sigIndex/sigDots/autoDoc.tables keep working unchanged.
            const sigOptions = React.useMemo(() => {
                return sigGroups
                    .map((g, i) => ({ g, i }))
                    .sort((a, b) => {
                        const byOut = String(a.g.outLabel || a.g.type).localeCompare(String(b.g.outLabel || b.g.type));
                        return byOut !== 0 ? byOut : String(a.g.inSummary).localeCompare(String(b.g.inSummary));
                    })
                    .map(({ g, i }) => {
                        const l = g.type + (g.ambiguous && g.inSummary ? ' (' + g.inSummary + ')' : '');
                        return { value: i, label: l || String(i + 1) };
                    });
            }, [sigGroups]);
            // versionIdx/selectedVersion computed here, ahead of
            // displayTables below, since that memo needs selectedVersion
            // to disambiguate same-output-type signatures like separate4.
            const versionIdx = selectedGroup
                ? Math.min(versionIndex, Math.max(selectedGroup.versions.length - 1, 0)) : 0;
            const selectedVersion = selectedGroup ? selectedGroup.versions[versionIdx] : null;
            // Which table(s) to render, see resolveDisplayTables above
            // for the full selection rules.
            const displayTables = React.useMemo(
                () => resolveDisplayTables(portTables, sigCount, selectedGroup, selectedVersion, autoDoc, sig, effectiveTables),
                [portTables, sigCount, selectedGroup, selectedVersion, autoDoc, sig, effectiveTables]
            );
            // Concrete type this signature previews as (null → auto-pick).
            // Falls back to the markdown-table heuristic while
            // nodeVersionGroups is still loading, so preview isn't blocked.
            const previewType = selectedGroup ? selectedGroup.type
                : (effectiveTables.length > 0 ? signaturePreviewType(effectiveTables[0]) : null);
            // The VERSION picker (same/multiple defaults within a signature)
            // reads directly off the selected group instead of re-matching
            // by output type.
            const showVersionPicker = !!selectedGroup && selectedGroup.versions.length > 1;
            // "New in" for the selected signature when it is younger than the node.
            const sigNewIn = selectedGroup && selectedHistory && window.MtlxDocsHistory && window.DocsNewInBadge
                ? window.MtlxDocsHistory.signatureSince(selectedHistory, selectedGroup.versions.map((v) => v.name)) : null;
            // Index of the nodedef's own default version, for the version
            // picker's automatic 'default' badge (MtlxSelect's defValue).
            const defaultVersionIdx = selectedGroup ? selectedGroup.versions.findIndex((v) => v.isDefaultVersion) : -1;
            // Markdown tables carry only ONE signature's port rows, so once
            // several exist, the selected version's live type/default data
            // must be projected onto them, or a picked signature shows stale data.
            const typesOverride = React.useMemo(
                () => (sigCount > 1 && selectedVersion && portTables.length > 0)
                    ? { ...selectedVersion.inputTypes, ...selectedVersion.outputTypes } : null,
                [sigCount, selectedVersion, portTables]
            );
            // Already a stable reference (selectedVersion.defaults, straight
            // off the pregenerated data, no new object built here); no
            // memo needed.
            const defaultsOverride = selectedVersion && (sigCount > 1 || !selectedVersion.isDefaultVersion)
                ? selectedVersion.defaults : null;
            // Previewability decided HERE, where the selected signature's exact
            // types are known, and passed down, see resolvePreviewDisabled
            // above for the type-gating rules.
            const previewDisabled = resolvePreviewDisabled(selectedGroup, selectedVersion, selectedNode);
            // "View implementation" button: only when the selected
            // signature's impl row (matched by .key, same shape
            // ImplTargetMatrix reads) says a library nodegraph implements it.
            // Not gated on IN_VSCODE any more, it now just toggles the
            // self-contained inline panel below (js/docs/impl-preview.jsx),
            // which works fine in the docs-only vscode webview too; only
            // the panel's own "View in Graph Editor" button (a real handoff)
            // stays IN_VSCODE-gated, like the other editor handoffs above.
            const implRows = genData && selectedNode
                ? ((genEntryFor(genData, selectedNode.lib, selectedNode.group, selectedNode.name) || {}).impl || []) : null;
            const implRowForSig = React.useMemo(() => {
                if (!genData || !selectedNode || !selectedGroup) return null;
                const entry = genEntryFor(genData, selectedNode.lib, selectedNode.group, selectedNode.name);
                const rows = (entry && entry.impl) || [];
                return rows.find((r) => r.key === selectedGroup.key) || null;
            }, [genData, selectedNode, selectedGroup]);
            const canViewImpl = !!implRowForSig && !!implRowForSig.graph
                && !!selectedVersion && !!selectedNode;
            // Code-implemented signatures open the source panel instead
            // (js/docs/impl-source.jsx), reading the libraries/ mirror.
            const canViewSource = !canViewImpl && !!implRowForSig && !!implRowForSig.files
                && Object.keys(implRowForSig.files).length > 0 && !!selectedVersion && !!window.DocsImplSourcePanel;
            // Nodedef names for the source panel, the selected version first.
            const implNdNames = React.useMemo(() => (selectedGroup && selectedVersion
                ? [selectedVersion.name].concat(selectedGroup.versions.map((v) => v.name).filter((n) => n !== selectedVersion.name)) : []),
            [selectedGroup, selectedVersion]);
            // Inline implementation-preview panel open state. Reset (closed)
            // whenever the node or the selected signature changes, so at
            // most one panel is ever open and it never shows a stale graph.
            const [implPanelOpen, setImplPanelOpen] = React.useState(false);
            // History's View implementation: select that nodedef's signature, then open and show the panel.
            const pendingImplOpenRef = React.useRef(false);
            const scrollToImplRef = React.useRef(false);
            React.useEffect(() => {
                setImplPanelOpen(pendingImplOpenRef.current);
                pendingImplOpenRef.current = false;
            }, [selKey(selectedNode), selectedGroup && selectedGroup.key]);
            React.useEffect(() => {
                if (!implPanelOpen || !scrollToImplRef.current) return;
                scrollToImplRef.current = false;
                requestAnimationFrame(() => {
                    const el = docsPageRef.current && docsPageRef.current.querySelector('[data-docs-impl-anchor]');
                    if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
                });
            }, [implPanelOpen]);
            const viewImplementationOf = (canViewImpl || canViewSource || sigGroups.length > 1) ? (nd) => {
                const gi = sigGroups.findIndex((g) => g.versions.some((v) => v.name === nd));
                scrollToImplRef.current = true;
                if (gi !== -1 && gi !== sig) { pendingImplOpenRef.current = true; setSigIndex(gi); } else setImplPanelOpen(true);
            } : null;
            const toggleImplPanel = () => {
                if (!canViewImpl && !canViewSource) return;
                setImplPanelOpen((v) => !v);
            };
            // "Copy XML": a node instance for the selected signature and version
            // (js/docs/xml-snippet.js), every input at its default.
            const copyNodeXml = async () => {
                if (!selectedGroup || !selectedVersion || !window.MtlxDocsXmlSnippet) return;
                const xml = window.MtlxDocsXmlSnippet.buildNodeXml(selectedNode.name, selectedGroup, selectedVersion);
                if (!(await copyTextToClipboard(xml))) return;
                setXmlCopied(true);
                setTimeout(() => setXmlCopied(false), 1500);
            };
            // Library extras for this entry: libDoc (spec-less nodes only) and
            // specFill (library ranges for empty spec accepted-values cells).
            const libExtras = React.useMemo(() => {
                const entry = genData && selectedNode ? genEntryFor(genData, selectedNode.lib, selectedNode.group, selectedNode.name) : null;
                const autoHasDescriptions = !!entry && (entry.autoTables || []).some((t) =>
                    Object.values(t.ports || {}).some((r) => r.description && r.description !== 'Output'));
                return { libDoc: (entry && entry.libDoc) || null, specFill: (entry && entry.specFill) || null, autoHasDescriptions };
            }, [genData, selectedNode]);
            // Column set for the displayed table(s).
            const columns = React.useMemo(
                () => displayTables.length > 0
                    ? withoutEmptyColumns(unionColumns(displayTables), displayTables, isAutoTable ? null : libExtras.specFill)
                    : EMPTY_COLUMNS,
                [displayTables, isAutoTable, libExtras]
            );
            // Footnote references: map key -> {n, url, text}, numbered by
            // order of first appearance (the parser preserves that order).
            const references = (selectedNode && selectedNode.info.references) || [];
            // Keyed on selectedNode, not references: a missing
            // info.references falls back to a fresh `[]` every render,
            // which would defeat the memo even though data hasn't changed.
            const docsRootRef = React.useRef(null);
            const refs = React.useMemo(() => {
                const map = {};
                references.forEach((r, i) => { map[r.key] = { n: i + 1, url: r.url, text: r.text }; });
                return map;
            }, [selectedNode]);

            return (
                // The grid needs a `relative` host whose first child it can be,
                // but the content column carries space-y-*, which would push
                // that column's own first child down. Hence the extra shell.
                <DocsCodeWords.Provider value={codeWords}>
                <div ref={docsRootRef} className="relative md:h-full md:flex md:flex-col md:min-h-0">
                    {/* Page decoration only. Inside the graph editor's docs
                        dialog (inline) and in embed mode there is no page to
                        decorate, and HeroGrid would measure against the HOST
                        view's wrapper, overflowing the dialog sideways. */}
                    {!chromeless && <HeroGrid rootRef={docsRootRef} fadeRef={docsRootRef} fadeFrom="top" />}
                {/* relative, like every other HeroGrid host: the grid is an
                    absolute sibling, and CSS paints positioned elements above
                    the backgrounds of static ones, so without this the grid
                    would sit ON TOP of the panels instead of behind them. */}
                <div className="relative space-y-4 sm:space-y-6 md:flex-1 md:min-h-0 md:flex md:flex-col">
                    {/* Data source status: visible only while loading or on failure */}
                    {autoLoad === 'loading' && (
                        <div className="bg-surface-raised p-4 rounded-xl border border-line-subtle text-sm text-fg-muted">
                            Loading the node library…
                        </div>
                    )}
                    {autoLoad === 'failed' && (
                        <div className="bg-surface-raised p-4 rounded-xl border border-warning-hue/40 text-sm text-fg-secondary">
                            Could not load the pregenerated node library data
                            (js/gen/nodelib.json, js/gen/nodelib-index.json). Reload the
                            page, or if you're building from source, run
                            `npm run build:nodelib` to (re)generate them.
                        </div>
                    )}

                    {/* Help popup: js/docs/sidebar.jsx's DocsHelpDialog. App
                        keeps the showHelp state and useEscapeToClose above;
                        DocsHelpDialog gets open/onClose and the removed-node list. */}
                    {!chromeless && <DocsHelpDialog open={showHelp} onClose={() => setShowHelp(false)} removedNodes={changesData && changesData.removed} />}

                    {jsonData && (
                        /* md+: the grid absorbs all height between the page
                           top and disclaimers; panels scroll internally. The
                           20rem floor avoids squishing them on short windows. */
                        <div className={chromeless
                            ? 'grid grid-cols-1 gap-3 sm:gap-6 md:flex-1 md:min-h-[20rem]'
                            : (sidebarCollapsed
                                /* md:-m-6 cancels the shell's page padding
                                   for edge-to-edge (md-scoped: collapse only
                                   exists at md+); md:gap-0 keeps the strip flush. */
                                ? 'grid grid-cols-1 md:grid-cols-[auto_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)] gap-3 sm:gap-6 md:gap-0 md:flex-1 md:min-h-[20rem] md:-m-6'
                                // Expanded: fixed 340px sidebar column (widest content:
                                // the two type-filter segments on one line plus padding)
                                // so the panel never resizes when the filter row toggles.
                                // The doc pane's columns stay minmax(0,1fr).
                                : 'grid grid-cols-1 md:grid-cols-[340px_repeat(3,minmax(0,1fr))] md:grid-rows-[minmax(0,1fr)] gap-3 sm:gap-6 md:flex-1 md:min-h-[20rem]')}>

                            {/* Vertical twin of the footer's collapsed "Disclaimer" strip: a slim
                                full-height in-flow bar in the grid's auto column; click re-opens
                                the panel. */}
                            {!chromeless && sidebarCollapsed && (
                                <div className="hidden md:block">
                                    <button
                                        onClick={() => setSidebarCollapsed(false)}
                                        title="Expand the node library panel"
                                        aria-label="Expand the node library panel"
                                        aria-expanded="false"
                                        className="h-full w-7 flex flex-col items-center gap-1.5 py-2 bg-surface-sunken border-r border-line-subtle text-fg-muted hover:text-fg-soft transition-colors"
                                    >
                                        <MtlxIcon name="chevrons-right" className="w-4 h-4 shrink-0" />
                                        <span className="text-xs [writing-mode:vertical-rl] whitespace-nowrap">Search Nodes</span>
                                    </button>
                                </div>
                            )}

                            {/* Left Sidebar: js/docs/sidebar.jsx's DocsSidebar. App owns
                                the state/derived data below. Always mounted (not just
                                when expanded) so its state survives collapse/expand. */}
                            {!chromeless && (
                                <DocsSidebar
                                    treeData={treeData}
                                    searchResults={searchResults}
                                    jsonData={jsonData}
                                    docFilter={docFilter}
                                    forceOpen={forceOpen}
                                    searchQuery={searchQuery}
                                    setSearchQuery={setSearchQuery}
                                    searchOutType={searchTokens.outType || ''}
                                    searchInType={searchTokens.inType || ''}
                                    setSearchOutType={setSearchOutType}
                                    setSearchInType={setSearchInType}
                                    outputTypeOptions={outputTypeOptions}
                                    takesTypeOptions={takesTypeOptions}
                                    matchCount={matchCount}
                                    expandAll={expandAll}
                                    collapseAll={collapseAll}
                                    expandedLibs={expandedLibs}
                                    toggleLib={toggleLib}
                                    expandedGroups={expandedGroups}
                                    toggleGroup={toggleGroup}
                                    selectedNode={selectedNode}
                                    setSelectedNode={selectNodeFromSidebar}
                                    stats={stats}
                                    applyDocFilter={applyDocFilter}
                                    showPreviews={showPreviews}
                                    togglePreviews={togglePreviews}
                                    onShowHelp={() => setShowHelp(true)}
                                    collapsed={sidebarCollapsed}
                                    onCollapse={() => setSidebarCollapsed(true)}
                                    fileFilter={fileFilter}
                                    onPickFiles={pickFileFilter}
                                    onClearFileFilter={clearFileFilter}
                                    showFilePicker={!IN_VSCODE}
                                    historyOptions={historyOptions}
                                    newInFilter={newInFilter}
                                    setNewInFilter={setNewInFilter}
                                    changedInFilter={changedInFilter}
                                    setChangedInFilter={setChangedInFilter}
                                />
                            )}

                            {/* Right Content Area: Node Details, with the contents index as its own
                                column outside the card from xl up. */}
                            <div className={(chromeless || sidebarCollapsed ? '' : 'md:col-span-3 ')
                                + (inline ? '' : 'min-w-0 md:flex md:min-h-0 ' + (sidebarCollapsed && !chromeless ? '' : 'xl:gap-6'))}>
                            <div className={'min-w-0 md:flex-1 bg-surface-raised p-4 sm:p-6'
                                /* Inline (the graph editor's docs dialog): the DialogFrame
                                   panel is the edge and its scroller already reserves a
                                   gutter, so card chrome would box a box and a second
                                   overflow-y-auto would reserve a second gutter. ?embed=1
                                   keeps the shell's page padding, so it keeps the card. */
                                + (inline ? ''
                                    : ' rounded-xl border border-line-subtle md:min-h-0 md:overflow-y-auto custom-scrollbar'
                                    /* Collapsed (md+) docs pane loses its card chrome, rounded
                                       corners and border, so it reads as edge-to-edge content
                                       against the now-flush (md:-m-6) shell background. */
                                    + (!chromeless && sidebarCollapsed ? ' md:rounded-none md:border-0' : ''))}>
                                {selectedNode ? (
                                    <div ref={docsPageRef} className="min-w-0 flex flex-col gap-12">
                                        <div>
                                            <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-fg-secondary mb-1">
                                                {selectedNode.lib}<span className="text-fg-faint">/</span><span className="text-fg-muted">{selectedNode.group}</span>
                                            </div>
                                            <h2 className="flex items-center gap-2 sm:gap-2.5 text-xl sm:text-3xl font-semibold text-fg font-mono tracking-[-0.01em] min-w-0">
                                                <span
                                                    className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 rounded-full shrink-0"
                                                    style={{ backgroundColor: typeColor(previewType) }}
                                                />
                                                <span className="break-words min-w-0">
                                                    {selectedNode.name}
                                                    {previewType && (
                                                        <span className="text-base sm:text-xl font-normal text-fg-muted"> ({previewType})</span>
                                                    )}
                                                </span>
                                            </h2>
                                            <div className="flex items-center gap-2 flex-wrap mt-2">
                                                {selectedNode.info.section && (
                                                    <span className="inline-flex items-center h-6 px-2 rounded-md border border-line bg-surface-raised/60 text-[11px] font-medium text-fg-muted">
                                                        spec: {selectedNode.info.section}
                                                    </span>
                                                )}
                                                {selectedHistory && selectedHistory.since && window.DocsNewInBadge && (
                                                    <DocsNewInBadge version={selectedHistory.since} />
                                                )}
                                                {isUndocumented(selectedNode.info) ? (
                                                    // No spec entry exists, so a link would
                                                    // land nowhere useful; show it disabled
                                                    // instead.
                                                    <span
                                                        title="This node has no entry in the official specification documents"
                                                        className="inline-flex items-center gap-1 h-6 px-2 rounded-md border border-line bg-surface-raised/50 text-[11px] font-medium text-fg-disabled cursor-not-allowed select-none"
                                                    >
                                                        Official spec <MtlxIcon name="external-link" className="w-3.5 h-3.5" />
                                                    </span>
                                                ) : (
                                                    <a
                                                        href={specUrlForNode(selectedNode)}
                                                        target="_blank" rel="noopener noreferrer"
                                                        title="Open this node in the official MaterialX specification on GitHub"
                                                        className="inline-flex items-center gap-1 h-6 px-2 rounded-md border border-line-strong/50 bg-chrome/70 text-[11px] font-medium text-fg-secondary hover:text-accent-fg-bright hover:border-accent-base/60 transition-colors"
                                                    >
                                                        Official spec <MtlxIcon name="external-link" className="w-3.5 h-3.5" />
                                                    </a>
                                                )}
                                                {/* Under VS Code or Electron the host's origin makes a
                                                    copied URL meaningless, so hide the button. Gated on
                                                    IN_VSCODE/IN_ELECTRON, not chromeless/inline. */}
                                                {!IN_VSCODE && !IN_ELECTRON && (
                                                <button
                                                    onClick={copyPermalink}
                                                    title="Copy a direct link to this node"
                                                    className={'inline-flex items-center gap-1 h-6 px-2 rounded-md border text-[11px] font-medium transition-colors ' + (
                                                        copied
                                                            ? 'bg-success-bg/30 border-success-border/60 text-success-text'
                                                            : 'border-line-strong/50 bg-chrome/70 text-fg-muted hover:bg-hover hover:border-line-strong hover:text-fg'
                                                    )}
                                                >
                                                    {copied ? (
                                                        <React.Fragment>
                                                            <MtlxIcon name="copy-check" className="w-3.5 h-3.5" />
                                                            Copied
                                                        </React.Fragment>
                                                    ) : (
                                                        <React.Fragment>
                                                            <MtlxIcon name="copy" className="w-3.5 h-3.5" />
                                                            Copy link
                                                        </React.Fragment>
                                                    )}
                                                </button>
                                                )}
                                                {selectedGroup && selectedVersion && window.MtlxDocsXmlSnippet && (
                                                <button
                                                    onClick={copyNodeXml}
                                                    title="Copy a MaterialX node element for this signature, with every input set to its default value"
                                                    className={'inline-flex items-center gap-1 h-6 px-2 rounded-md border text-[11px] font-medium transition-colors ' + (
                                                        xmlCopied
                                                            ? 'bg-success-bg/30 border-success-border/60 text-success-text'
                                                            : 'border-line-strong/50 bg-chrome/70 text-fg-muted hover:bg-hover hover:border-line-strong hover:text-fg'
                                                    )}
                                                >
                                                    <MtlxIcon name={xmlCopied ? 'copy-check' : 'file-code'} className="w-3.5 h-3.5" />
                                                    {xmlCopied ? 'Copied' : 'Copy XML'}
                                                </button>
                                                )}
                                                {/* Signature + Version pickers sit in the badge row (they drive the preview and the port table),
                                                    right-aligned and wrapping to their own line when narrow; shown for multi-signature nodes. */}
                                                {(sigCount > 1 || showVersionPicker) && (
                                                    <div className="ml-auto flex items-center gap-2 flex-wrap justify-end">
                                                        {sigCount > 1 && (
                                                            <React.Fragment>
                                                                {sigNewIn && <DocsNewInBadge version={sigNewIn} what="signature" />}
                                                                <label className="text-[11px] font-medium text-fg-subtle">
                                                                    <GlossaryTerm term="signature">Signature</GlossaryTerm>
                                                                </label>
                                                                <MtlxSelect
                                                                    value={sig}
                                                                    options={sigOptions}
                                                                    dots={sigDots}
                                                                    onChange={setSigIndex}
                                                                    defValue={null}
                                                                    title="This node has several signatures - pick which one to document and preview"
                                                                    ariaLabel="Signature"
                                                                    font="mono"
                                                                    size="sm"
                                                                    variant="field"
                                                                    className="max-w-full"
                                                                />
                                                            </React.Fragment>
                                                        )}
                                                        {showVersionPicker && (
                                                            <React.Fragment>
                                                                <label className="text-[11px] font-medium text-fg-subtle">
                                                                    <GlossaryTerm term="version">Version</GlossaryTerm>
                                                                </label>
                                                                <MtlxSelect
                                                                    value={versionIdx}
                                                                    options={selectedGroup.versions.map((v, i) => ({
                                                                        value: i,
                                                                        label: v.version || '?',
                                                                    }))}
                                                                    onChange={setVersionIndex}
                                                                    defValue={defaultVersionIdx !== -1 ? defaultVersionIdx : null}
                                                                    title="This node has several nodedef versions - same ports, different defaults"
                                                                    ariaLabel="Version"
                                                                    font="mono"
                                                                    size="sm"
                                                                    variant="field"
                                                                    className="max-w-full"
                                                                />
                                                            </React.Fragment>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                            {!inline && <DocsPageContentsTop key={selKey(selectedNode)} {...pageContents} />}
                                        </div>

                                        {/* Description: paragraphs before the first table, or a
                                            styled placeholder when the spec has no entry at all. */}
                                        <div data-docs-toc="Description" className={'-mt-6 ' + DOCS_TOC_SECTION}>
                                        {isUndocumented(selectedNode.info) ? (
                                            <div className="flex items-start gap-3">
                                                <div className="w-9 h-9 rounded-[9px] bg-accent-wash/10 border border-accent-wash/25 flex items-center justify-center text-accent-fg shrink-0">
                                                    <MtlxIcon name="info-circle" className="w-[18px] h-[18px]" />
                                                </div>
                                                <div className="min-w-0 text-sm leading-5 text-fg-muted pt-0.5">
                                                    <div className="text-fg-soft font-medium">No specification entry for this node.</div>
                                                    <div className="mt-0.5">{(libExtras.libDoc ? 'The description, ports, types' : 'Ports, types')
                                                        + (libExtras.autoHasDescriptions ? ', defaults and port descriptions below are read from its MaterialX ' : ' and defaults below are read from its MaterialX ')}
                                                        <GlossaryTerm term="nodedef">nodedef</GlossaryTerm>
                                                        {libExtras.autoHasDescriptions ? '.' : '; ' + (libExtras.libDoc ? 'port ' : '') + 'descriptions are unavailable.'}</div>
                                                </div>
                                            </div>
                                        ) : (
                                            <RichBlocks
                                                text={selectedNode.info.description}
                                                refs={refs}
                                                className="[&>*:last-child]:mb-0"
                                            />
                                        )}

                                        {/* Library doc string standing in for a missing spec description. */}
                                        {isUndocumented(selectedNode.info) && libExtras.libDoc && (
                                            <div className="mt-4">
                                                <p className="text-sm leading-6 text-fg-muted mb-1"><DocsGlossary.Provider value={true}><MathText text={libExtras.libDoc.text} /></DocsGlossary.Provider></p>
                                                <div className="text-[11px] text-fg-subtle">
                                                    From the doc string of <span className="font-mono">{libExtras.libDoc.nodedef}</span>
                                                    {libExtras.libDoc.defs > 1 && (' (' + libExtras.libDoc.defsWithText + ' of ' + libExtras.libDoc.defs + ' nodedefs'
                                                        + (libExtras.libDoc.variants ? ', most common of ' + libExtras.libDoc.variants + ' differing texts' : '') + ')')}
                                                </div>
                                            </div>
                                        )}

                                        </div>

                                        {/* Port tables: from the spec, or, for undocumented
                                            nodes, synthesized from the MaterialX nodedef with
                                            a disclaimer (suppressed above when already shown). */}
                                        <div data-docs-toc="Inputs and outputs" className={DOCS_TOC_SECTION}>
                                        <DocsSectionHeading>Inputs and outputs</DocsSectionHeading>
                                        {effectiveTables.length > 0 ? (
                                            <div className="space-y-6">
                                                {isAutoTable && !isUndocumented(selectedNode.info) && <AutoDocNotice />}
                                                {displayTables.map((table, i) => (
                                                    <PortTable key={sigCount > 1 ? (sig + ':' + i) : i} table={table} columns={columns} refs={refs}
                                                        defaultsOverride={defaultsOverride} typesOverride={typesOverride}
                                                        libFill={isAutoTable ? null : libExtras.specFill} />
                                                ))}
                                            </div>
                                        ) : (
                                            <NodeDefPortsTable
                                                rows={(genData && selectedNode && (genEntryFor(genData, selectedNode.lib, selectedNode.group, selectedNode.name) || {}).defPorts) || []}
                                                showNotice={!isUndocumented(selectedNode.info)}
                                            />
                                        )}
                                        </div>

                                        {/* Wrapped in PreviewErrorBoundary since previews touch
                                            wasm/GL and a render throw here would otherwise blank
                                            the whole page: no other error boundary exists. */}
                                        <section data-docs-toc="Preview" className={DOCS_TOC_SECTION}>
                                        <DocsSectionHeading>Preview</DocsSectionHeading>
                                        <div className="[&>*]:my-0">
                                        <PreviewErrorBoundary>
                                        <Node3DPreview
                                            nodeName={selectedNode.name}
                                            library={selectedNode.lib}
                                            nodegroup={selectedNode.group}
                                            preferredType={previewType}
                                            preferredDef={selectedVersion ? selectedVersion.name : null}
                                            disabledNotice={previewDisabled}
                                            enabled={showPreviews}
                                            onEnable={togglePreviews}
                                            active={active}
                                            embed={chromeless}
                                        />
                                        </PreviewErrorBoundary>
                                        </div>
                                        </section>

                                        {/* Notes: prose after/between tables (sub-headings, equations, ...) */}
                                        {selectedNode.info.notes && (
                                            <div data-docs-toc="Notes" className={DOCS_TOC_SECTION}>
                                            <DocsSectionHeading>Notes</DocsSectionHeading>
                                                <RichBlocks
                                                    text={selectedNode.info.notes}
                                                    refs={refs}
                                                    className="[&>*:last-child]:mb-0"
                                                />
                                            </div>
                                        )}

                                        {/* Implementation-target matrix: which shading
                                            languages the standard library ships an
                                            implementation for, per signature. */}
                                        {implRows && implRows.length > 0 && (
                                        <section data-docs-toc="Implementations" className={DOCS_TOC_SECTION}>
                                        <DocsSectionHeading action={(canViewImpl || canViewSource) ? (
                                                <button
                                                    type="button"
                                                    onClick={toggleImplPanel}
                                                    title={canViewImpl ? "Show this node's library implementation graph inline" : "Show this signature's implementation source code inline, per shading language"}
                                                    aria-pressed={implPanelOpen}
                                                    className={'inline-flex items-center gap-1 h-6 px-2 rounded-md border text-[11px] font-medium transition-colors ' + (
                                                        implPanelOpen
                                                            ? 'bg-accent-fill-pressed/30 border-accent-fill/60 text-accent-fg-strong'
                                                            : 'border-line-strong/50 bg-chrome/70 text-fg-muted hover:bg-hover hover:border-line-strong hover:text-fg'
                                                    )}
                                                >
                                                    <MtlxIcon name="transfer" className="w-3.5 h-3.5" />
                                                    View implementation
                                                </button>
                                            ) : null}>
                                            <GlossaryTerm term="implementation">Implementations</GlossaryTerm>
                                        </DocsSectionHeading>
                                        <ImplTargetMatrix
                                            nodeName={selectedNode.name}
                                            signature={selectedGroup ? selectedGroup.key : null}
                                            implRows={implRows}
                                            allTargets={genData ? genData.allTargets : []}
                                            bare
                                        />
                                        {/* Implementation source panel (js/docs/impl-source.jsx), toggled by
                                            the View implementation button in the Implementations heading. */}
                                        {canViewSource && implPanelOpen && (
                                            <div className="mt-4" data-docs-impl-anchor="">
                                                <DocsImplSourcePanel
                                                    lib={selectedNode.lib}
                                                    group={selectedNode.group}
                                                    nodeName={selectedNode.name}
                                                    implRow={implRowForSig}
                                                    ndNames={implNdNames}
                                                    onClose={() => setImplPanelOpen(false)}
                                                />
                                            </div>
                                        )}
                                        {canViewImpl && implPanelOpen && (
                                            <div className="mt-4" data-docs-impl-anchor="">
                                                <DocsImplPreviewPanel
                                                    open={implPanelOpen}
                                                    lib={selectedNode.lib}
                                                    group={selectedNode.group}
                                                    nodeName={selectedNode.name}
                                                    ndName={selectedVersion.name}
                                                    outType={selectedGroup.type}
                                                    returnHash={inline ? '' : window.location.hash}
                                                    onClose={() => setImplPanelOpen(false)}
                                                    inVSCode={IN_VSCODE}
                                                />
                                            </div>
                                        )}
                                        </section>
                                        )}

                                        {/* Shading models: translation tables to and from the others (js/docs/translations.jsx). */}
                                        <div data-docs-toc="Translations" className={DOCS_TOC_SECTION}>
                                        {window.DocsTranslations && translationsData && (
                                            <DocsTranslations data={translationsData} model={selectedNode.name} jsonData={jsonData} onOpenNode={openRelated}
                                                inVSCode={IN_VSCODE} returnHash={inline ? '' : window.location.hash} />
                                        )}
                                        </div>

                                        {/* Example materials using this node (js/docs/used-in.jsx). */}
                                        <div data-docs-toc="Example materials" className={DOCS_TOC_SECTION}>
                                        <DocsUsedInExamples key={selKey(selectedNode)} examples={usedIn.items} galleryHref={IN_VSCODE || chromeless ? null : usedIn.href} canOpen={!IN_VSCODE && !chromeless} />
                                        </div>

                                        {/* Definition changes per MaterialX version (js/docs/node-history.jsx). */}
                                        <div data-docs-toc="History" className={DOCS_TOC_SECTION}>
                                        {window.DocsNodeHistory && changesData && (
                                            <DocsNodeHistory key={'h:' + selKey(selectedNode)} history={selectedHistory}
                                                range={[changesData.versions[0], changesData.versions[changesData.versions.length - 1]]}
                                                versions={changesData.versions} onViewImplementation={viewImplementationOf} />
                                        )}
                                        </div>

                                        {/* References: footnotes cited by this node */}
                                        {references.length > 0 && (
                                            <div className={DOCS_TOC_SECTION} data-docs-toc="References">
                                                <DocsSectionHeading>References</DocsSectionHeading>
                                                <ol className="space-y-2 text-sm text-fg-muted">
                                                    {references.map((r, i) => (
                                                        <li key={r.key} className="flex gap-2">
                                                            <span className="text-fg-subtle shrink-0">[{i + 1}]</span>
                                                            <span>
                                                                {r.text || r.key}
                                                                {r.url && (
                                                                    <a href={r.url} target="_blank" rel="noreferrer"
                                                                       className="ml-2 text-accent-fg hover:underline break-all">
                                                                        {r.url}
                                                                    </a>
                                                                )}
                                                            </span>
                                                        </li>
                                                    ))}
                                                </ol>
                                            </div>
                                        )}

                                        {/* Related nodes, last: variants, family, often connected, translations (js/docs/related.jsx). */}
                                        <div data-docs-toc="Related nodes" className={DOCS_TOC_SECTION}>
                                        {window.DocsRelatedStrip && relatedData && (
                                            <DocsRelatedStrip items={relatedData[selKey(selectedNode)]} jsonData={jsonData} onOpen={openRelated} />
                                        )}
                                        </div>
                                    </div>
                                ) : (
                                    <div className="flex flex-col items-center justify-center gap-3 h-full">
                                        <div className="w-9 h-9 rounded-[9px] bg-accent-wash/10 border border-accent-wash/25 flex items-center justify-center text-accent-fg">
                                            <MtlxIcon name="file-code" className="w-[18px] h-[18px]" />
                                        </div>
                                        <div className="text-sm text-fg-subtle">Select a node from the tree to view its details.</div>
                                    </div>
                                )}
                            </div>
                            {!inline && selectedNode && (
                                <DocsPageContentsSide {...pageContents} className={!chromeless && sidebarCollapsed ? 'border-l border-line-subtle px-4 py-6' : 'self-start max-h-full rounded-xl border border-line-subtle px-2 py-4'} />
                            )}
                            </div>
                        </div>
                    )}
                </div>
                </div>
                </DocsCodeWords.Provider>
            );
        }

        window.App = App;
