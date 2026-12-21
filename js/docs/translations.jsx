// translations.jsx: the shading model pages' "Translating to/from other models"
// section, tables read off js/gen/nodelib-translations.json (scripts/lib/
// translation-tables.mjs). Loaded as text/babel; exports onto window below.

        const TRANSLATION_CHIP = 'inline-flex items-center gap-1 h-6 px-2 rounded-md border text-[11px] font-medium transition-colors border-line-strong/50 bg-chrome/70 text-fg-muted hover:bg-hover hover:border-line-strong hover:text-fg';
        const TRANSLATION_CHIP_ON = 'inline-flex items-center gap-1 h-6 px-2 rounded-md border text-[11px] font-medium transition-colors bg-accent-fill-pressed/30 border-accent-fill/60 text-accent-fg-strong';
        const TRANSLATION_HEAD = 'text-[11px] font-medium text-fg-subtle mb-1.5';
        const TRANSLATION_LINK = 'text-[11px] text-accent-fg hover:text-accent-fg-strong';
        const TRANSLATION_FIELD = 'w-16 h-6 px-1.5 rounded border border-line-strong/60 bg-surface-base font-mono text-[11px] text-fg tabular-nums focus:outline-none focus:border-accent-fill';

        const PortList = ({ names }) => names.map((n, i) => (
            <React.Fragment key={n}>{i > 0 && ', '}<code className="font-mono text-fg-soft">{n}</code></React.Fragment>
        ));
        const RowNotes = ({ notes }) => (notes || []).map((n) => <span key={n} className="block mt-0.5 text-[11px] text-fg-subtle">{n}</span>);

        // Values shown at most 3 decimals (full value on hover), colours with the port-table swatch.
        const shortNums = (s) => (window.MtlxDocsNumbers ? window.MtlxDocsNumbers.formatNumbersInText(s) : s);
        const valueText = (v) => (typeof v === 'boolean' ? String(v) : Array.isArray(v) ? v.map((x) => String(+x.toPrecision(7))).join(', ') : String(+(+v).toPrecision(7)));
        function TranslationValue({ value, type }) {
            const full = valueText(value);
            const finite = [].concat(value).every((x) => typeof x === 'boolean' || isFinite(x));
            if (!finite) return <span className="text-[11px] text-fg-subtle" title={full}>not finite</span>;
            return (
                <span className="font-mono text-[0.9em] text-code-inline-fg whitespace-nowrap" title={shortNums(full) !== full ? full : undefined}>
                    {window.DocsDefaultSwatch && type && <DocsDefaultSwatch type={type} value={full} />}
                    {shortNums(full)}
                </span>
            );
        }

        // One source parameter of the Try it panel: number fields per component, a checkbox for booleans.
        function TryInput({ input, value, onChange }) {
            const parts = Array.isArray(value) ? value : [value];
            const set = (i, text) => {
                const n = Number(text);
                if (text === '' || !isFinite(n)) return;
                onChange(Array.isArray(value) ? value.map((x, j) => (j === i ? n : x)) : n);
            };
            return (
                <label className="flex items-center gap-2 min-w-0 text-[11px]">
                    <code className="font-mono text-fg-soft truncate w-40 shrink-0" title={input.n + ' (' + input.t + ')'}>{input.n}</code>
                    {input.t === 'boolean' ? (
                        <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />
                    ) : (
                        <span className="flex items-center gap-1">
                            {parts.map((x, i) => (
                                <input key={i} type="number" step={input.t === 'integer' ? 1 : 0.05} defaultValue={x}
                                    aria-label={input.n + (parts.length > 1 ? ' component ' + (i + 1) : '')}
                                    onChange={(e) => set(i, e.target.value)} className={TRANSLATION_FIELD} />
                            ))}
                            {window.DocsDefaultSwatch && /^color[34]$/.test(input.t) && <DocsDefaultSwatch type={input.t} value={parts.join(', ')} />}
                        </span>
                    )}
                </label>
            );
        }

        // data: nodelib-translations.json; model: this page's node name; jsonData
        // resolves the translation node's own page for onOpenNode(sel).
        function DocsTranslations({ data, model, jsonData, onOpenNode, inVSCode, returnHash }) {
            const list = (data && data.models && data.models[model]) || [];
            const [open, setOpen] = React.useState(false);
            const [active, setActive] = React.useState(0);
            const [graphOpen, setGraphOpen] = React.useState(false);
            const [passOpen, setPassOpen] = React.useState(false);
            const [tryOpen, setTryOpen] = React.useState(false);
            const [env, setEnv] = React.useState(null);
            const [envKey, setEnvKey] = React.useState(0);
            React.useEffect(() => { setActive(0); setGraphOpen(false); setPassOpen(false); }, [model]);
            const cur = list.length ? list[Math.min(active, list.length - 1)] : null;
            const t = cur ? data.translations[cur.id] : null;
            const Ev = window.MtlxDocsTranslationEval;
            // Try it starts from the source nodedef defaults, again on every translation switch.
            React.useEffect(() => { setEnv(t && Ev ? Ev.defaultEnv(t.inputs) : null); setEnvKey((k) => k + 1); }, [t]);
            if (!t) return null;
            const label = (x) => (x.dir === 'to' ? 'to ' : 'from ') + x.other;
            const computed = t.rows.filter((r) => r.how === 'computed');
            const fixed = t.rows.filter((r) => r.how === 'constant');
            const passed = t.rows.filter((r) => r.how === 'direct');
            const live = !!(tryOpen && Ev && env);
            const result = (r) => {
                const out = Ev.evaluateRow(r, env);
                return out.error
                    ? <span className="text-[11px] text-fg-subtle" title={'Uses ' + out.error + ', which this page cannot evaluate'}>not previewable</span>
                    : <TranslationValue value={out.value} type={r.type} />;
            };
            // Parameters the computed outputs read, in nodedef order.
            const tryNames = new Set(computed.flatMap((r) => r.sources));
            const tryInputs = env ? t.inputs.filter((i) => tryNames.has(i.n) && i.n in env) : [];
            const nodeInfo = t.lib && jsonData && jsonData[t.lib] && jsonData[t.lib][t.group] && jsonData[t.lib][t.group][t.node];
            return (
                <div className="mt-8 pt-6 border-t border-line">
                    <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
                        className="flex items-center gap-1 text-[11px] font-medium text-fg-subtle hover:text-fg-soft">
                        <MtlxIcon name={open ? 'chevron-down' : 'chevron-right'} className="w-3.5 h-3.5" />
                        Translating to/from other models <span className="tabular-nums text-fg-faint">{list.length}</span>
                    </button>
                    {open && (
                        <div className="mt-3 space-y-4">
                            <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-medium text-fg-soft">
                                    Translating {cur.dir === 'to' ? 'to' : 'from'} <span className="font-mono">{cur.other}</span>
                                </span>
                                <button type="button" onClick={() => setGraphOpen((v) => !v)} aria-pressed={graphOpen}
                                    title="Show the library translation graph inline" className={graphOpen ? TRANSLATION_CHIP_ON : TRANSLATION_CHIP}>
                                    <MtlxIcon name="transfer" className="w-3.5 h-3.5" />
                                    View graph
                                </button>
                                {Ev && computed.length > 0 && (
                                    <button type="button" onClick={() => setTryOpen((v) => !v)} aria-pressed={tryOpen}
                                        title={'Set ' + t.source + ' parameters and see the translated ' + t.target + ' values'} className={tryOpen ? TRANSLATION_CHIP_ON : TRANSLATION_CHIP}>
                                        <MtlxIcon name="adjustments" className="w-3.5 h-3.5" />
                                        Try it
                                    </button>
                                )}
                                {nodeInfo && (
                                    <a href={selToHash({ lib: t.lib, group: t.group, name: t.node })} className={TRANSLATION_CHIP}
                                        title="Open the translation node's own page"
                                        onClick={(e) => { e.preventDefault(); onOpenNode({ lib: t.lib, group: t.group, name: t.node, info: nodeInfo }); }}>
                                        <span className="font-mono">{t.node}</span>
                                    </a>
                                )}
                            </div>
                            {graphOpen && window.DocsImplPreviewPanel && (
                                <DocsImplPreviewPanel open={graphOpen} lib={t.lib} group={t.group} nodeName={t.node} ndName={t.nodedef}
                                    outType="multioutput" returnHash={returnHash} onClose={() => setGraphOpen(false)} inVSCode={inVSCode} />
                            )}

                            {(t.unmappedTargets.length > 0 || t.unusedSources.length > 0) && (
                                <div className="flex items-start gap-2 px-4 py-2.5 rounded-xl border border-warning-hue/40 text-sm text-fg-muted">
                                    <MtlxIcon name="alert-triangle" className="w-4 h-4 shrink-0 mt-0.5 text-warning" />
                                    <div className="space-y-1 min-w-0">
                                        <div className="font-medium text-fg-soft">Not carried over</div>
                                        {t.unusedSources.length > 0 && <div>Dropped {t.source} inputs (no effect on the result): <PortList names={t.unusedSources} /></div>}
                                        {t.unmappedTargets.length > 0 && <div>{t.target} inputs nothing feeds (they keep their defaults): <PortList names={t.unmappedTargets} /></div>}
                                    </div>
                                </div>
                            )}

                            {live && tryInputs.length > 0 && (
                                <div key={envKey} className="rounded-xl border border-line px-4 py-2.5">
                                    <div className="flex items-center gap-3 mb-2">
                                        <span className="text-[11px] font-medium text-fg-subtle">{t.source} parameters, from its defaults</span>
                                        <button type="button" className={TRANSLATION_LINK}
                                            onClick={() => { setEnv(Ev.defaultEnv(t.inputs)); setEnvKey((k) => k + 1); }}>Reset</button>
                                    </div>
                                    <div className="grid gap-x-6 gap-y-1.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(22rem, 1fr))' }}>
                                        {tryInputs.map((i) => (
                                            <TryInput key={i.n} input={i} value={env[i.n]} onChange={(v) => setEnv((e) => ({ ...e, [i.n]: v }))} />
                                        ))}
                                    </div>
                                </div>
                            )}

                            {computed.length > 0 && (
                                <div>
                                    <h5 className={TRANSLATION_HEAD}>Computed <span className="tabular-nums text-fg-faint">{computed.length}</span></h5>
                                    <ul className="rounded-xl border border-line divide-y divide-line/50">
                                        {computed.map((r) => (
                                            <li key={r.target} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2 text-sm">
                                                <code className="font-mono text-fg-soft w-44 shrink-0 break-words">{r.target}</code>
                                                <span className="min-w-0 flex-1 text-fg-muted">
                                                    {r.formula
                                                        ? <code className="font-mono text-[0.9em] text-fg-secondary break-words" title={shortNums(r.formula) !== r.formula ? r.formula : undefined}>= {shortNums(r.formula)}</code>
                                                        : <React.Fragment>complex (uses <PortList names={r.sources} />) <button type="button" className={TRANSLATION_LINK} onClick={() => setGraphOpen(true)}>View graph</button></React.Fragment>}
                                                    <RowNotes notes={r.notes} />
                                                </span>
                                                {live && <span className="shrink-0 text-right">{result(r)}</span>}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}

                            {fixed.length > 0 && (
                                <div>
                                    <h5 className={TRANSLATION_HEAD}>Fixed values <span className="tabular-nums text-fg-faint">{fixed.length}</span></h5>
                                    <ul className="rounded-xl border border-line divide-y divide-line/50">
                                        {fixed.map((r) => {
                                            const v = Ev ? Ev.evaluateRow(r, {}) : { error: 'no evaluator' };
                                            return (
                                                <li key={r.target} className="flex flex-wrap items-baseline gap-x-3 px-4 py-2 text-sm">
                                                    <code className="font-mono text-fg-soft w-44 shrink-0 break-words">{r.target}</code>
                                                    <span className="min-w-0 flex-1 text-fg-muted">
                                                        {!v.error ? <TranslationValue value={v.value} type={r.type} /> : r.formula ? <code className="font-mono text-[0.9em]">{shortNums(r.formula)}</code> : 'constant'}
                                                        <RowNotes notes={r.notes} />
                                                    </span>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                </div>
                            )}

                            {passed.length > 0 && (
                                <div>
                                    <button type="button" onClick={() => setPassOpen((v) => !v)} aria-expanded={passOpen}
                                        className="flex items-center gap-1 text-[11px] font-medium text-fg-subtle hover:text-fg-soft">
                                        <MtlxIcon name={passOpen ? 'chevron-down' : 'chevron-right'} className="w-3.5 h-3.5" />
                                        Renamed or passed through <span className="tabular-nums text-fg-faint">{passed.length}</span>
                                    </button>
                                    {passOpen && (
                                        <ul className="mt-1.5 rounded-xl border border-line divide-y divide-line/50">
                                            {passed.map((r) => (
                                                <li key={r.target} className="flex flex-wrap items-baseline gap-x-2 px-4 py-1.5 text-sm text-fg-muted">
                                                    <code className="font-mono text-fg-soft">{r.sources[0]}</code>
                                                    {r.sources[0] === r.target
                                                        ? <span className="text-[11px] text-fg-subtle">same name</span>
                                                        : <React.Fragment><span className="text-fg-faint" aria-label="becomes">→</span><code className="font-mono text-fg-soft">{r.target}</code></React.Fragment>}
                                                    {(r.notes || []).length > 0 && <span className="basis-full"><RowNotes notes={r.notes} /></span>}
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                            )}

                            {(t.notes || []).length > 0 && (
                                <div className="text-[11px] text-fg-subtle space-y-0.5">
                                    {t.notes.map((n) => <div key={n}>Note: {n}</div>)}
                                </div>
                            )}

                            {list.length > 1 && (
                                <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-fg-subtle">
                                    Also:
                                    {list.map((x, i) => (i === active ? null : (
                                        <button key={x.id + x.dir} type="button" className={TRANSLATION_CHIP}
                                            onClick={() => { setActive(i); setGraphOpen(false); setPassOpen(false); }}>{label(x)}</button>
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
