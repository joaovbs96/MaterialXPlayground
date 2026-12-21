// translations.jsx: the shading model pages' "Translating to/from other models"
// section, tables read off js/gen/nodelib-translations.json (scripts/lib/
// translation-tables.mjs). Loaded as text/babel; exports onto window below.

        const TRANSLATION_CHIP = 'inline-flex items-center gap-1 h-6 px-2 rounded-md border text-[11px] font-medium transition-colors border-line-strong/50 bg-chrome/70 text-fg-muted hover:bg-hover hover:border-line-strong hover:text-fg';
        const TRANSLATION_CHIP_ON = 'inline-flex items-center gap-1 h-6 px-2 rounded-md border text-[11px] font-medium transition-colors bg-accent-fill-pressed/30 border-accent-fill/60 text-accent-fg-strong';

        const PortList = ({ names }) => names.map((n, i) => (
            <React.Fragment key={n}>{i > 0 && ', '}<code className="font-mono text-fg-soft">{n}</code></React.Fragment>
        ));

        // data: nodelib-translations.json; model: this page's node name; jsonData
        // resolves the translation node's own page for onOpenNode(sel).
        function DocsTranslations({ data, model, jsonData, onOpenNode, inVSCode, returnHash }) {
            const list = (data && data.models && data.models[model]) || [];
            const [open, setOpen] = React.useState(false);
            const [active, setActive] = React.useState(0);
            const [graphOpen, setGraphOpen] = React.useState(false);
            React.useEffect(() => { setActive(0); setGraphOpen(false); }, [model]);
            if (!list.length) return null;
            const cur = list[Math.min(active, list.length - 1)];
            const t = data.translations[cur.id];
            const label = (x) => (x.dir === 'to' ? 'to ' : 'from ') + x.other;
            const notes = [];
            const rows = t.rows.map((r) => {
                const row = { ...r };
                if (r.how === 'computed') {
                    notes.push(r);
                    row.note = notes.length;
                }
                return row;
            });
            const nodeInfo = t.lib && jsonData && jsonData[t.lib] && jsonData[t.lib][t.group] && jsonData[t.lib][t.group][t.node];
            return (
                <div className="mt-8 pt-6 border-t border-line">
                    <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
                        className="flex items-center gap-1 text-[11px] font-medium text-fg-subtle hover:text-fg-soft">
                        <MtlxIcon name={open ? 'chevron-down' : 'chevron-right'} className="w-3.5 h-3.5" />
                        Translating to/from other models <span className="tabular-nums text-fg-faint">{list.length}</span>
                    </button>
                    {open && (
                        <div className="mt-3">
                            <div className="flex items-center gap-2 flex-wrap mb-2">
                                <span className="text-sm font-medium text-fg-soft">
                                    Translating {cur.dir === 'to' ? 'to' : 'from'} <span className="font-mono">{cur.other}</span>
                                </span>
                                <button type="button" onClick={() => setGraphOpen((v) => !v)} aria-pressed={graphOpen}
                                    title="Show the library translation graph inline" className={graphOpen ? TRANSLATION_CHIP_ON : TRANSLATION_CHIP}>
                                    <MtlxIcon name="transfer" className="w-3.5 h-3.5" />
                                    View graph
                                </button>
                                {nodeInfo && (
                                    <a href={selToHash({ lib: t.lib, group: t.group, name: t.node })} className={TRANSLATION_CHIP}
                                        title="Open the translation node's own page"
                                        onClick={(e) => { e.preventDefault(); onOpenNode({ lib: t.lib, group: t.group, name: t.node, info: nodeInfo }); }}>
                                        <span className="font-mono">{t.node}</span>
                                    </a>
                                )}
                            </div>
                            {graphOpen && window.DocsImplPreviewPanel && (
                                <div className="mb-3">
                                    <DocsImplPreviewPanel open={graphOpen} lib={t.lib} group={t.group} nodeName={t.node} ndName={t.nodedef}
                                        outType="multioutput" returnHash={returnHash} onClose={() => setGraphOpen(false)} inVSCode={inVSCode} />
                                </div>
                            )}
                            <div className="rounded-xl border border-line overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr className="text-left text-[11px] text-fg-subtle border-b border-line">
                                            <th className="font-medium px-4 py-2">{t.source}</th>
                                            <th className="font-medium px-4 py-2">{t.target}</th>
                                            <th className="font-medium px-4 py-2">How</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-line/50">
                                        {rows.map((r) => (
                                            <tr key={r.target}>
                                                <td className="px-4 py-1.5 text-fg-muted">{r.sources.length ? <PortList names={r.sources} /> : <span className="text-fg-faint">none</span>}</td>
                                                <td className="px-4 py-1.5"><code className="font-mono text-fg-soft">{r.target}</code></td>
                                                <td className="px-4 py-1.5 text-fg-muted whitespace-nowrap">
                                                    {r.how === 'computed' ? 'computed (' + r.note + ')' : r.how === 'constant'
                                                        ? (r.value != null ? <>constant <code className="font-mono text-fg-soft" title={window.MtlxDocsNumbers && window.MtlxDocsNumbers.fullTitle(r.value)}>{window.MtlxDocsNumbers ? window.MtlxDocsNumbers.formatNumbersInText(r.value) : r.value}</code></> : 'constant') : 'direct'}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                            {notes.length > 0 && (
                                <ol className="mt-2 space-y-0.5 text-[11px] text-fg-subtle">
                                    {notes.map((r, i) => (
                                        <li key={r.target}>({i + 1}) via {(r.via || []).join(', ') || 'a node network'} on <PortList names={r.sources} />, see graph</li>
                                    ))}
                                </ol>
                            )}
                            <div className="mt-3 space-y-1 text-[11px] text-fg-subtle">
                                {t.unmappedTargets.length > 0 && <div>{t.target} inputs no {t.source} input feeds: <PortList names={t.unmappedTargets} /></div>}
                                {t.unusedSources.length > 0 && <div>{t.source} inputs the translation does not use: <PortList names={t.unusedSources} /></div>}
                            </div>
                            {list.length > 1 && (
                                <div className="mt-3 flex items-center gap-1.5 flex-wrap text-[11px] text-fg-subtle">
                                    Also:
                                    {list.map((x, i) => (i === active ? null : (
                                        <button key={x.id + x.dir} type="button" className={TRANSLATION_CHIP}
                                            onClick={() => { setActive(i); setGraphOpen(false); }}>{label(x)}</button>
                                    )))}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            );
        }

        // ---- public API ----
        Object.assign(window, { DocsTranslations });
