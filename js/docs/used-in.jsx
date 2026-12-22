// used-in.jsx: the node page's example materials gallery: a random pick, one per
// family first, from the build-time "Uses node" index (js/shared/node-uses.js), plus a link
// to the Material Gallery filtered to this node. Loaded as text/babel; exports onto window.

        const USED_IN_VISIBLE = 5;
        // At most five per row, fewer when a card would drop under 8.5rem.
        const USED_IN_GRID = { gridTemplateColumns: 'repeat(auto-fill, minmax(max(8.5rem, calc((100% - 3.01rem) / 5)), 1fr))' };
        const USED_IN_CHIP = 'inline-flex items-center justify-center gap-1 h-6 px-1.5 rounded-md border text-[11px] font-medium whitespace-nowrap transition-colors border-line-strong/50 bg-chrome/70 text-fg-muted hover:bg-hover hover:border-line-strong hover:text-fg disabled:opacity-40 disabled:pointer-events-none';
        const USED_IN_EXAMPLES_PREFIX = 'resources/Materials/Examples/';

        // Materials using this sidebar entry. A name filed under several lib/groups
        // (stdlib vs pbrlib `mix`) keeps only this entry's own signatures, and the
        // gallery link then carries them as nd= params so its count matches.
        const usedInExamples = (usesData, genData, lib, group, name) => {
            const U = window.MtlxNodeUses;
            if (!U || !usesData) return { items: [], href: null };
            const top = genData && genData.nodes[name];
            const home = top && top.homes && top.homes[lib] && top.homes[lib][group];
            let nds = null;
            if (home) {
                const own = new Set();
                (home.sigGroups || []).forEach((sg) => (sg.versions || []).forEach((v) => own.add(v.name)));
                nds = U.usedNodeDefs(usesData, name).map((u) => u.nd).filter((nd) => own.has(nd));
                // No used signature of this entry: an empty list would mean "all" below.
                if (!nds.length) return { items: [], href: null };
            }
            const items = U.materialsUsing(usesData, name, nds).map(({ material, first }) => ({
                label: material.name,
                family: material.family,
                familyLabel: material.familyLabel || material.family,
                docPath: material.docPath,
                first,
                ...(material.docPath.indexOf(USED_IN_EXAMPLES_PREFIX) === 0
                    ? { path: material.docPath.slice(USED_IN_EXAMPLES_PREFIX.length) }
                    : { src: material.docPath }),
            }));
            return { items, href: items.length ? U.usesFilterHash(name, nds || []) : null };
        };

        // Seed for the card pick: tests set window.__MTLX_USED_IN_SEED; else Math.random.
        const usedInRng = () => {
            const seed = window.__MTLX_USED_IN_SEED;
            return seed != null && window.MtlxNodeUses ? window.MtlxNodeUses.seededRandom(seed) : Math.random;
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

        // Gallery thumbnail per docPath; {} without gallery data.
        const exampleThumbs = (manifest) => {
            const out = {};
            (manifest ? manifest.materials : []).forEach((m) => { if (m.thumb && m.docPath) out[m.docPath] = m.thumb; });
            return out;
        };

        // canOpen: false under VS Code, whose docs panel has no Viewer or Graph
        // Editor to hand a document to; galleryHref: null where there is no gallery.
        function DocsUsedInExamples({ examples, galleryHref, canOpen }) {
            const [busy, setBusy] = React.useState(null);
            const [error, setError] = React.useState(null);
            const [manifest, setManifest] = React.useState(null);
            React.useEffect(() => {
                let live = true;
                window.mtlxGalleryManifest().then((m) => { if (live) setManifest(m); });
                return () => { live = false; };
            }, []);
            const thumbs = React.useMemo(() => exampleThumbs(manifest), [manifest]);
            // A fresh random pick per mount (the page keys this per node), one per family first.
            const shown = React.useMemo(() => (window.MtlxNodeUses && examples
                ? window.MtlxNodeUses.pickPerFamily(examples, USED_IN_VISIBLE, usedInRng(), (ex) => ex.family || null)
                : []), [examples]);
            if (!examples || !examples.length) return null;
            const open = async (ex, target) => {
                if (busy) return;
                setBusy(ex.docPath + '|' + target);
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
                <div>
                    <DocsSectionHeading count={examples.length}>Example materials</DocsSectionHeading>
                    <ul className="grid gap-3" style={USED_IN_GRID} data-docs-used-in>
                        {shown.map((ex) => (
                            <li key={ex.docPath} className="flex min-w-0">
                                <MtlxMaterialCard name={ex.label} thumb={thumbs[ex.docPath] || null} wrapText
                                    subtitle={ex.familyLabel} subtitleTitle={ex.docPath} frame="border-line"
                                    actions={canOpen ? [['viewer', 'Viewer', 'Open this example in the Material Viewer'], ['graph', 'Graph Editor', 'Open this example in the Graph Editor']].map(([t, label, title]) => (
                                        <button key={t} type="button" onClick={() => open(ex, t)} disabled={!!busy} title={title} aria-label={title + ': ' + ex.label} className={USED_IN_CHIP + ' flex-1'}>
                                            <MtlxIcon name={busy === ex.docPath + '|' + t ? 'refresh' : t === 'viewer' ? 'cube' : 'transfer'} className="w-3.5 h-3.5 shrink-0" />
                                        </button>
                                    )) : null} />
                            </li>
                        ))}
                    </ul>
                    {galleryHref && (
                        <a href={galleryHref} className="inline-flex items-center gap-1 mt-3 text-xs text-accent-fg hover:text-accent-fg-strong">
                            {examples.length > shown.length ? 'See all ' + examples.length + ' in the Material Gallery' : 'See them in the Material Gallery'}
                            <MtlxIcon name="chevron-right" className="w-3 h-3" />
                        </a>
                    )}
                    {error && <div className="mt-2 text-xs text-error">{error}</div>}
                </div>
            );
        }

        // ---- public API ----
        Object.assign(window, {
            DocsUsedInExamples, usedInExamples,
        });
