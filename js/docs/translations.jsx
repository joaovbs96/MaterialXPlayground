// translations.jsx: shading model translations on node pages, read off js/gen/nodelib-translations.json
// (scripts/lib/translation-tables.mjs). DocsTranslationLinks: the model pages' links to the translation
// nodes. DocsTranslationTable: what a translation node computes, with a graph excerpt per output.

        const modelLabel = (m) => ((window.DocsModelLabels || {})[m] || m);
        const shortNums = (s) => (window.MtlxDocsNumbers ? window.MtlxDocsNumbers.formatNumbersInText(s) : s);
        const translationInfo = (t, jsonData) => (t && t.lib && jsonData && jsonData[t.lib] && jsonData[t.lib][t.group] && jsonData[t.lib][t.group][t.node]) || null;

        const LINK_BUTTON = 'inline-flex items-center gap-1 min-h-6 px-2 py-0.5 rounded-md border border-line-strong/50 bg-chrome/70 text-xs font-medium text-fg-secondary hover:bg-hover hover:border-line-strong hover:text-fg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-fill/60';
        const PANEL_BUTTON = 'inline-flex items-center gap-1 h-6 px-2 rounded-md border border-line-strong/50 bg-surface-raised text-[11px] font-medium text-fg-secondary hover:bg-hover hover:border-line-strong hover:text-fg transition-colors disabled:opacity-40 disabled:cursor-not-allowed';

        // Shading model pages: "to" and "from" rows of links to the translation nodes.
        function DocsTranslationLinks({ data, model, jsonData, onOpenNode }) {
            const list = ((data && data.models && data.models[model]) || [])
                .map((x) => ({ ...x, t: data.translations[x.id] }))
                .filter((x) => translationInfo(x.t, jsonData));
            if (!list.length) return null;
            const row = (dir) => {
                const xs = list.filter((x) => x.dir === dir);
                if (!xs.length) return null;
                return (
                    <div key={dir} className="flex items-baseline gap-x-2">
                        <span className="w-12 shrink-0 text-sm text-fg-muted">{dir}</span>
                        <div className="flex flex-wrap gap-1.5 min-w-0">
                            {xs.map((x) => {
                                const sel = { lib: x.t.lib, group: x.t.group, name: x.t.node, info: translationInfo(x.t, jsonData) };
                                return (
                                    <a key={x.id} href={selToHash(sel)} title={x.t.node} className={LINK_BUTTON}
                                        onClick={(e) => { e.preventDefault(); onOpenNode(sel); }}>
                                        {modelLabel(x.other)}
                                        <MtlxIcon name="chevron-right" className="w-3 h-3 text-fg-faint" />
                                    </a>
                                );
                            })}
                        </div>
                    </div>
                );
            };
            return (
                <div>
                    <DocsSectionHeading>Translations</DocsSectionHeading>
                    <div className="space-y-2">{row('to')}{row('from')}</div>
                </div>
            );
        }

        // Graph excerpt of one output: a copy of the library nodegraph holding the output, what
        // feeds it and the interface inputs those nodes read (nodedef defaults). Cached per output.
        const excerptCache = new Map();
        // Named after the node, not the library graph: a same-named graph resolves to the library one
        // in thumbnail generation, whose interface inputs carry no values.
        const excerptScope = (t) => t.node;
        const buildExcerpt = async (t, output) => {
            const { mx, stdlib } = await getMxEnv();
            return window.mxExclusive(() => {
                const src = (window.docChild && window.docChild(stdlib, t.graph)) || mxSafe(() => stdlib.getNodeGraph(t.graph), null);
                const def = mxSafe(() => stdlib.getNodeDef(t.nodedef), null);
                if (!src || !def) return null;
                const doc = mx.createDocument();
                let created = null;
                try {
                    created = doc.addNodeGraph(excerptScope(t));
                    created.copyContentFrom(src);
                    // Without this the writer emits an xi:include back to the library file.
                    created.setSourceUri('');
                    const x = new DOMParser().parseFromString(mx.writeToXmlString(doc), 'text/xml');
                    const g = x.querySelector('nodegraph');
                    if (!g) return null;
                    const els = Array.from(g.children).filter((e) => e.tagName !== 'input').map((e) => {
                        const all = [e, ...Array.from(e.children).filter((i) => i.tagName === 'input')];
                        return {
                            name: e.getAttribute('name'), el: e,
                            refs: all.map((i) => i.getAttribute('nodename')).filter(Boolean),
                            ifaces: all.map((i) => i.getAttribute('interfacename')).filter(Boolean),
                        };
                    });
                    const { keep, ifaces } = window.MtlxDocsTranslationGraph.upstream(els, output);
                    if (!keep.has(output)) return null;
                    Array.from(g.children).forEach((e) => { if (!keep.has(e.getAttribute('name'))) e.remove(); });
                    g.removeAttribute('nodedef');
                    ifaces.slice().reverse().forEach((n) => {
                        const i = mxSafe(() => def.getActiveInput(n), null);
                        const e = x.createElement('input');
                        e.setAttribute('name', n);
                        if (i) {
                            e.setAttribute('type', i.getType());
                            const v = mxSafe(() => i.getValueString(), '');
                            if (v) e.setAttribute('value', v);
                        }
                        g.insertBefore(e, g.firstChild);
                    });
                    return new XMLSerializer().serializeToString(x);
                } finally {
                    try { if (created) created.delete(); } catch (e) { /* already freed */ }
                    try { doc.delete(); } catch (e) { /* already freed */ }
                }
            });
        };
        const excerptFor = (t, output) => {
            const key = t.graph + '/' + output;
            if (!excerptCache.has(key)) {
                const p = buildExcerpt(t, output).then((xml) => { if (!xml) excerptCache.delete(key); return xml; },
                    (e) => { excerptCache.delete(key); throw e; });
                excerptCache.set(key, p);
            }
            return excerptCache.get(key);
        };

        const TRANSLATION_CELL = 'px-3 pt-3 pb-2.5 align-baseline';
        const NOTES_SUMMARY = 'Comments in the library file';
        const NoteDetails = ({ notes, className }) => (
            <details className={className}>
                <summary className="cursor-pointer text-xs font-medium text-accent-fg hover:text-accent-fg-strong">{NOTES_SUMMARY}</summary>
                <ul className="mt-1.5 space-y-1 text-sm text-fg-muted">{notes.map((n) => <li key={n}>{n}</li>)}</ul>
            </details>
        );

        // The opened row: caption bar, the excerpt graph and, with several notes, those notes.
        function TranslationGraphPanel({ t, row, big, inVSCode, returnHash, thumbs }) {
            const [depsReady, setDepsReady] = React.useState(!!window.MtlxGraphPreview);
            const [state, setState] = React.useState({ status: 'loading', xml: null });
            const panelRef = React.useRef(null);
            const [isFullscreen, toggleFs] = useFullscreen(panelRef);
            useEscapeToClose(() => { if (fullscreenElement()) toggleFs(); }, isFullscreen);
            const output = row.target + '_out';
            React.useEffect(() => {
                if (window.MtlxGraphPreview) return undefined;
                let cancelled = false;
                window.mtlxLoadViewDeps('galleryDetail').then(() => { if (!cancelled) setDepsReady(true); });
                return () => { cancelled = true; };
            }, []);
            React.useEffect(() => {
                if (!depsReady) return undefined;
                let cancelled = false;
                setState({ status: 'loading', xml: null });
                excerptFor(t, output).then((xml) => {
                    if (!cancelled) setState(xml ? { status: 'ready', xml } : { status: 'error', xml: null });
                }).catch((e) => {
                    if (cancelled) return;
                    mtlxWarn('DocsTranslationTable: failed to build the graph excerpt', e);
                    setState({ status: 'error', xml: null });
                });
                return () => { cancelled = true; };
            }, [depsReady, t, output]);
            const height = big ? 440 : 280;
            const notes = row.notes || [];
            return (
                <div ref={panelRef} className={'bg-surface-raised flex flex-col' + (isFullscreen ? ' fixed inset-0 z-50 h-screen w-screen' : '')}>
                    <div className="flex-none flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2 border-b border-line bg-chip/40">
                        <span className="text-xs text-fg-muted">
                            {isFullscreen && <span className="font-mono text-fg-soft mr-2">{row.target}</span>}
                            {big ? 'Drag to follow the steps back from the result' : 'Values shown are the ' + modelLabel(t.source) + ' defaults'}
                        </span>
                        <span className="flex flex-wrap gap-1.5">
                            {!inVSCode && (
                                <button type="button" className={PANEL_BUTTON} title={'Open the whole ' + t.node + ' implementation in the Node Graph Editor'}
                                    onClick={() => docsOpenImplInEditor({ nodeName: t.node, ndName: t.nodedef, outType: 'multioutput', returnHash })}>
                                    <MtlxIcon name="external-link" className="w-3.5 h-3.5" />
                                    View in Graph Editor
                                </button>
                            )}
                            <button type="button" className={PANEL_BUTTON} onClick={toggleFs} aria-pressed={isFullscreen}
                                title={isFullscreen ? 'Exit full screen (Esc)' : 'View full screen'}>
                                <MtlxIcon name="maximize" className="w-3.5 h-3.5" />
                                {isFullscreen ? 'Exit full screen' : 'Full screen'}
                            </button>
                        </span>
                    </div>
                    <div className="relative flex-1 min-h-0">
                        {(state.status === 'loading' || !depsReady) && (
                            <div className="flex items-center justify-center text-fg-muted text-sm animate-pulse" style={{ height }}>Loading graph</div>
                        )}
                        {state.status === 'error' && depsReady && (
                            <div className="flex items-start gap-2 px-3 py-3 text-sm text-warning">
                                <MtlxIcon name="alert-triangle" className="w-4 h-4 shrink-0 mt-px" />
                                Could not build this output's graph.
                            </div>
                        )}
                        {state.status === 'ready' && depsReady && (
                            <PreviewErrorBoundary>
                                <window.MtlxGraphPreview xml={state.xml} scope={excerptScope(t)} chrome="card" flush controls={['zoom']} thumbnails={thumbs}
                                    autoFocus="fit" focusZoom={big ? 0.75 : 1} focusNode={big ? 'o:' + output : undefined}
                                    height={isFullscreen ? '100%' : height} />
                            </PreviewErrorBoundary>
                        )}
                    </div>
                    {notes.length > 1 && !isFullscreen && <NoteDetails notes={notes} className="flex-none border-t border-line px-3 py-2.5" />}
                </div>
            );
        }

        // Translation node pages: one row per target input that is not copied straight across.
        function DocsTranslationTable({ data, node, inVSCode, returnHash, active = true }) {
            const t = data && data.translations && data.translations[node];
            const id = React.useId();
            const [open, setOpen] = React.useState(() => new Set());
            const [allOpen, setAllOpen] = React.useState(false);
            React.useEffect(() => { setOpen(new Set()); setAllOpen(false); }, [node]);
            // One thumbnail client per page for every excerpt graph, stopped while the view is hidden.
            const thumbs = React.useMemo(() => ({ hub: null }), [node]);
            React.useEffect(() => () => { if (thumbs.hub) thumbs.hub.dispose(); }, [thumbs]);
            React.useEffect(() => {
                if (thumbs.hub) { if (active) thumbs.hub.resume(); else thumbs.hub.release(); }
            }, [thumbs, active]);
            // Collapsing keeps the button where the reader clicked it.
            const moreRef = React.useRef(null);
            const moreTop = React.useRef(null);
            const toggleAll = () => {
                moreTop.current = allOpen ? moreRef.current.getBoundingClientRect().top : null;
                setAllOpen(!allOpen);
            };
            React.useLayoutEffect(() => {
                if (moreTop.current === null || !moreRef.current) return;
                (docsScrollParent(moreRef.current) || window).scrollBy({ top: moreRef.current.getBoundingClientRect().top - moreTop.current, behavior: 'instant' });
                moreTop.current = null;
            }, [allOpen]);
            if (!t) return null;
            const S = modelLabel(t.source), T = modelLabel(t.target);
            const rows = t.rows.filter((r) => r.how !== 'direct');
            const direct = t.rows.filter((r) => r.how === 'direct');
            const toggle = (target) => setOpen((prev) => {
                const next = new Set(prev);
                if (next.has(target)) next.delete(target); else next.add(target);
                return next;
            });
            const code = (n) => <code key={n} className="font-mono text-xs text-fg-soft">{n}</code>;
            const list = (names) => names.map((n, i) => <React.Fragment key={n}>{i > 0 && ', '}{code(n)}</React.Fragment>);
            const how = (r) => {
                if (r.how === 'constant') return <span>Always <code className="font-mono text-[13px] text-fg">{r.value != null ? r.value : r.formula}</code></span>;
                if (r.formula) {
                    const f = shortNums(r.formula);
                    return <code className="font-mono text-[13px] text-fg-secondary break-words" title={f !== r.formula ? r.formula : undefined}>{f}</code>;
                }
                return <span className="text-fg-muted">{r.steps} steps, from {list(r.sources)}</span>;
            };
            const head = 'px-3 py-3 text-xs font-semibold text-fg';
            return (
                <div>
                    <DocsSectionHeading>Translation</DocsSectionHeading>
                    <p className="text-sm text-fg-muted mb-3">What each {T} input is set to when this node converts {/^[AEIO]/.test(S) ? 'an' : 'a'} {S} material. Select a row to see its nodes.</p>
                    <div className="rounded-xl border border-line overflow-hidden">
                        <table className="w-full table-fixed text-sm text-left text-fg-secondary" aria-label={T + ' inputs worked out from ' + S}>
                            <colgroup><col style={{ width: '32%' }} /><col /><col style={{ width: '7.5rem' }} /></colgroup>
                            <thead className="border-b border-line">
                                <tr>
                                    <th scope="col" className={head}>{T} input</th>
                                    <th scope="col" className={head}>Worked out from {S}</th>
                                    <th scope="col" className={head}><span className="sr-only">Nodes</span></th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((r, i) => {
                                    const graph = r.how !== 'constant';
                                    const on = graph && open.has(r.target);
                                    const notes = r.notes || [];
                                    const panelId = id + r.target + '-nodes';
                                    return (
                                        <React.Fragment key={r.target}>
                                            <tr className={(i ? 'border-t border-line ' : '') + (graph ? 'cursor-pointer hover:bg-hover/40' : '')}
                                                onClick={graph ? (e) => { if (!e.target.closest('button, a, details')) toggle(r.target); } : undefined}>
                                                <th scope="row" id={id + r.target} className={TRANSLATION_CELL + ' font-normal'}>
                                                    <span className="font-mono text-[13px] font-medium text-fg break-words"><DocsPortName name={r.target} /></span>
                                                    <span className="block mt-1 font-mono text-xs text-fg-muted"><DocsTypeCell text={r.type} /></span>
                                                </th>
                                                <td className={TRANSLATION_CELL + ' leading-6'}>{how(r)}</td>
                                                <td className={TRANSLATION_CELL + ' text-right'}>
                                                    {graph && (
                                                        <button type="button" aria-expanded={on} aria-controls={on ? panelId : undefined} onClick={() => toggle(r.target)}
                                                            className="inline-flex items-center gap-1 text-xs font-medium text-accent-fg hover:text-accent-fg-strong rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-fill/60">
                                                            {on ? 'Hide nodes' : 'See nodes'}
                                                            <MtlxIcon name={on ? 'chevron-down' : 'chevron-right'} className="w-3.5 h-3.5" />
                                                        </button>
                                                    )}
                                                </td>
                                            </tr>
                                            {notes.length === 1 && (
                                                <tr>
                                                    <td colSpan={3} headers={id + r.target} className="px-3 py-2 bg-accent-wash/[0.06] text-fg-muted">{notes[0]}</td>
                                                </tr>
                                            )}
                                            {notes.length > 1 && !graph && (
                                                <tr><td colSpan={3} className="px-3 pb-2.5"><NoteDetails notes={notes} /></td></tr>
                                            )}
                                            {on && (
                                                <tr>
                                                    <td colSpan={3} id={panelId} className="p-0 border-t border-line">
                                                        <TranslationGraphPanel t={t} row={r} big={(r.steps || 0) > window.MtlxDocsTranslationGraph.SMALL_GRAPH}
                                                            inVSCode={inVSCode} returnHash={returnHash} thumbs={thumbs} />
                                                    </td>
                                                </tr>
                                            )}
                                        </React.Fragment>
                                    );
                                })}
                            </tbody>
                        </table>
                        {direct.length > 0 && (
                            <React.Fragment>
                                {allOpen && (
                                    <div className="border-t border-line">
                                        <h4 className="px-3 pt-5 pb-2 text-sm font-semibold text-fg border-b border-line">Copied straight across</h4>
                                        <ul className="grid grid-cols-2">
                                            {direct.map((r, i) => (
                                                <li key={r.target} className={'px-3 py-2 font-mono text-[13px] text-fg break-words border-line '
                                                    + (i > 1 ? 'border-t ' : '') + (i % 2 ? 'border-l' : '')}>
                                                    {r.sources[0] === r.target ? <DocsPortName name={r.target} /> : (
                                                        <React.Fragment>
                                                            <span className="text-fg-muted"><DocsPortName name={r.sources[0]} /></span>
                                                            <span className="text-fg-faint mx-1.5" aria-label="becomes">→</span>
                                                            <DocsPortName name={r.target} />
                                                        </React.Fragment>
                                                    )}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}
                                <button ref={moreRef} type="button" onClick={toggleAll} aria-expanded={allOpen}
                                    className="block w-full border-t border-line px-3 py-3 text-center rounded-b-[11px] hover:bg-hover/60 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-fill">
                                    <span className="text-sm font-semibold text-accent-fg">{allOpen ? 'Collapse' : 'See the ' + direct.length + ' inputs copied straight across'}</span>
                                </button>
                            </React.Fragment>
                        )}
                    </div>
                    {(t.unusedSources.length > 0 || t.unmappedTargets.length > 0) && (
                        <div className="mt-5 text-sm text-fg-muted space-y-1.5">
                            <h4 className="text-sm font-semibold text-fg">Not carried over</h4>
                            {t.unusedSources.length > 0 && <p>{S} inputs that are ignored: {list(t.unusedSources)}</p>}
                            {t.unmappedTargets.length > 0 && <p>{T} inputs left at their defaults: {list(t.unmappedTargets)}</p>}
                        </div>
                    )}
                </div>
            );
        }

        // ---- public API ----
        Object.assign(window, { DocsTranslationLinks, DocsTranslationTable });
