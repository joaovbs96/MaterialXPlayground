// node-history.jsx: the node page's History section (changes per MaterialX
// version, newest first) and its New in badge, over js/docs/history.js.
// Loaded as text/babel; exports onto window below.

        const HISTORY_VISIBLE = 3;
        const HISTORY_BADGE = 'inline-flex items-center h-6 px-2 rounded-md border border-info-border/60 bg-info-bg/40 text-info text-[11px] font-medium whitespace-nowrap';

        function DocsNewInBadge({ version, what }) {
            if (!version) return null;
            return (
                <span className={HISTORY_BADGE} title={'This ' + (what || 'node') + ' first appears in the MaterialX ' + version + ' libraries'}>
                    New in {version}
                </span>
            );
        }

        const HistoryParts = ({ parts }) => parts.map((p, i) => {
            if (typeof p === 'string') return <React.Fragment key={i}>{p}</React.Fragment>;
            if (p.code != null) return <code key={i} className="font-mono text-fg-soft">{p.code}</code>;
            return (
                <React.Fragment key={i}>
                    <code className="font-mono text-fg-muted">{p.arrow[0]}</code>
                    <span className="text-fg-faint" aria-label="to"> → </span>
                    <code className="font-mono text-fg-soft">{p.arrow[1]}</code>
                </React.Fragment>
            );
        });

        // history: MtlxDocsHistory.entryHistory(...); range: [first, last] covered versions.
        function DocsNodeHistory({ history, range }) {
            const [showAll, setShowAll] = React.useState(false);
            const H = window.MtlxDocsHistory;
            if (!history || !H) return null;
            const rows = history.versions;
            const shown = showAll ? rows : rows.slice(0, HISTORY_VISIBLE);
            return (
                <div className="mt-8 pt-6 border-t border-line">
                    <h4 className="text-[11px] font-medium text-fg-subtle mb-1">
                        History <span className="tabular-nums text-fg-faint">{rows.length}</span>
                    </h4>
                    <p className="text-[11px] text-fg-subtle mb-3">
                        Compares the node definitions in the MaterialX {range[0]} to {range[1]} libraries, not the specification text: wording changes in the spec do not appear.
                        {history.since ? ' First appears in ' + history.since + '.' : ' Present since ' + range[0] + ' or earlier.'}
                    </p>
                    {rows.length === 0 ? (
                        <div className="text-sm text-fg-muted">No definition changes since {range[0]}.</div>
                    ) : (
                        <ul className="rounded-xl border border-line divide-y divide-line/50">
                            {shown.map((row) => (
                                <li key={row.version} className="flex gap-4 px-4 py-2">
                                    <span className="w-14 shrink-0 font-mono text-xs text-fg-soft pt-0.5">{row.version}</span>
                                    <ul className="min-w-0 flex-1 space-y-1 text-sm text-fg-muted">
                                        {H.groupItems(row.items).map((line, i) => (
                                            <li key={i} className="break-words">
                                                <HistoryParts parts={H.describe(line)} />
                                                {line.nds.length > 1 && line.item.k !== 'nd-added' && line.item.k !== 'nd-removed' && (
                                                    <span className="text-[11px] text-fg-subtle" title={line.nds.join('\n')}> on {line.nds.length} nodedefs</span>
                                                )}
                                                {line.nds.length === 1 && line.item.k !== 'node-added' && (
                                                    <span className="text-[11px] font-mono text-fg-faint"> {line.nds[0]}</span>
                                                )}
                                            </li>
                                        ))}
                                    </ul>
                                </li>
                            ))}
                        </ul>
                    )}
                    {rows.length > HISTORY_VISIBLE && (
                        <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 text-xs text-accent-fg hover:text-accent-fg-strong">
                            {showAll ? 'Show fewer' : 'Show all ' + rows.length + ' versions'}
                        </button>
                    )}
                </div>
            );
        }

        // ---- public API ----
        Object.assign(window, { DocsNodeHistory, DocsNewInBadge });
