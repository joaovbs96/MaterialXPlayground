// used-in.jsx: the node page's example materials gallery, read off the
// build-time reverse index js/gen/nodelib-examples.json (scripts/lib/
// example-usage.mjs). Loaded as text/babel; exports onto window below.

        const USED_IN_VISIBLE = 6;
        const USED_IN_CHIP = 'inline-flex items-center gap-1 h-6 px-2 rounded-md border text-[11px] font-medium transition-colors border-line-strong/50 bg-chrome/70 text-fg-muted hover:bg-hover hover:border-line-strong hover:text-fg disabled:opacity-40 disabled:pointer-events-none';

        // Examples using this sidebar entry. A name filed under several
        // lib/groups (stdlib vs pbrlib `mix`) keeps only the uses whose
        // node type one of this entry's own signatures outputs.
        const usedInExamples = (examplesData, genData, lib, group, name) => {
            const uses = examplesData && examplesData.uses && examplesData.uses[name];
            if (!uses || !uses.length) return [];
            const top = genData && genData.nodes[name];
            const home = top && top.homes && top.homes[lib] && top.homes[lib][group];
            let types = null;
            if (home) {
                types = new Set();
                (home.sigGroups || []).forEach((sg) => {
                    if (sg.type) types.add(sg.type);
                    (sg.versions || []).forEach((v) => Object.values(v.outputTypes || {}).forEach((t) => types.add(t)));
                });
            }
            // first: { type: name or "graph/name" }; prefer an instance of this entry's types.
            const pickFirst = (first) => {
                const keys = Object.keys(first || {});
                const hit = (types && keys.find((t) => types.has(t))) || keys[0];
                return hit != null ? first[hit] : null;
            };
            return uses
                .filter(([, ts]) => !types || !ts.length || ts.some((t) => types.has(t)))
                .map(([i, , first]) => ({ ...examplesData.examples[i], first: pickFirst(first) }))
                .filter((ex) => ex.label);
        };

        // Fetch an example with its textures and hand it to the Viewer or the
        // Graph Editor, the same path as the home and About page hand-offs.
        const openExampleIn = async (ex, target) => {
            await window.mtlxLoadViewDeps(target);
            const { map, rootKey } = ex.path
                ? await window.fetchPresetFiles({ label: ex.label, path: ex.path })
                : await window.fetchRemoteDocumentFiles(ex.src);
            const xml = await map[rootKey].text();
            const files = window.looseFilesFrom(map);
            const name = rootKey.replace(/\.mtlx$/i, '');
            if (target === 'viewer') window.openInViewer({ xml, name, files });
            else window.openInGraphEditor({ xml, name, files, select: ex.first || null });
        };

        // Gallery thumbnail per example, keyed by path or src: "StandardSurface/x.mtlx" matches the
        // manifest's docPath "resources/Materials/Examples/StandardSurface/x.mtlx", a site src matches
        // exactly. {} without gallery data.
        const exampleKey = (ex) => ex.path || ex.src;
        const exampleThumbs = (manifest, examples) => {
            const out = {};
            if (!manifest) return out;
            examples.forEach((ex) => {
                const p = exampleKey(ex);
                const m = p && manifest.materials.find((g) => g.thumb && g.docPath && (g.docPath === p || (ex.path && g.docPath.endsWith('/' + p))));
                if (m) out[p] = m.thumb;
            });
            return out;
        };

        // canOpen: false under VS Code, whose docs panel has no Viewer or
        // Graph Editor to hand a document to; the gallery still shows.
        function DocsUsedInExamples({ examples, canOpen }) {
            const [showAll, setShowAll] = React.useState(false);
            const [busy, setBusy] = React.useState(null);
            const [error, setError] = React.useState(null);
            const [manifest, setManifest] = React.useState(null);
            React.useEffect(() => {
                let live = true;
                window.mtlxGalleryManifest().then((m) => { if (live) setManifest(m); });
                return () => { live = false; };
            }, []);
            const thumbs = React.useMemo(() => exampleThumbs(manifest, examples || []), [manifest, examples]);
            if (!examples || !examples.length) return null;
            // Examples with a thumbnail first (stable), so the first six are the most visual.
            const ordered = examples.filter((ex) => thumbs[exampleKey(ex)]).concat(examples.filter((ex) => !thumbs[exampleKey(ex)]));
            const shown = showAll ? ordered : ordered.slice(0, USED_IN_VISIBLE);
            const open = async (ex, target) => {
                if (busy) return;
                setBusy(ex.label + '|' + target);
                setError(null);
                try {
                    await openExampleIn(ex, target);
                } catch (e) {
                    console.error('[docs] example hand-off failed', e);
                    setError('Could not open ' + ex.label + ': ' + ((e && e.message) || e));
                } finally {
                    setBusy(null);
                }
            };
            return (
                <div className="mt-8 pt-6 border-t border-line">
                    <h4 className="text-[11px] font-medium text-fg-subtle mb-3">
                        Used in example materials <span className="tabular-nums text-fg-faint">{examples.length}</span>
                    </h4>
                    <ul className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
                        {shown.map((ex) => {
                            const where = exampleKey(ex);
                            return (
                                <li key={where} className="flex min-w-0">
                                    <MtlxMaterialCard name={ex.label} thumb={thumbs[where] || null}
                                        subtitle={where.split('/').pop()} subtitleTitle={where} frame="border-line"
                                        actions={canOpen ? [['viewer', 'Viewer', 'Open this example in the Material Viewer'], ['graph', 'Graph Editor', 'Open this example in the Graph Editor']].map(([t, label, title]) => (
                                            <button key={t} type="button" onClick={() => open(ex, t)} disabled={!!busy} title={title} aria-label={title + ': ' + ex.label} className={USED_IN_CHIP}>
                                                <MtlxIcon name={t === 'viewer' ? 'cube' : 'transfer'} className="w-3.5 h-3.5" />
                                                {busy === ex.label + '|' + t ? 'Opening…' : label}
                                            </button>
                                        )) : null} />
                                </li>
                            );
                        })}
                    </ul>
                    {examples.length > USED_IN_VISIBLE && (
                        <button type="button" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll} className="mt-2 text-xs text-accent-fg hover:text-accent-fg-strong">
                            {showAll ? 'Show fewer' : 'Show all ' + examples.length}
                        </button>
                    )}
                    {error && <div className="mt-2 text-xs text-error">{error}</div>}
                </div>
            );
        }

        // ---- public API ----
        Object.assign(window, {
            DocsUsedInExamples, usedInExamples,
        });
