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

        // Values show at most 3 decimals; the full value is the tooltip.
        const short = (t) => (window.MtlxDocsNumbers && typeof t === 'string' ? window.MtlxDocsNumbers.formatNumbersInText(t) : t);
        const full = (t) => (window.MtlxDocsNumbers ? window.MtlxDocsNumbers.fullTitle(t) : undefined);
        const HistoryParts = ({ parts }) => parts.map((p, i) => {
            if (typeof p === 'string') return <React.Fragment key={i}>{p}</React.Fragment>;
            if (p.code != null) return <code key={i} className="font-mono text-fg-soft" title={full(p.code)}>{short(p.code)}</code>;
            return (
                <React.Fragment key={i}>
                    <code className="font-mono text-fg-muted" title={full(p.arrow[0])}>{short(p.arrow[0])}</code>
                    <span className="text-fg-faint" aria-label="to"> → </span>
                    <code className="font-mono text-fg-soft" title={full(p.arrow[1])}>{short(p.arrow[1])}</code>
                </React.Fragment>
            );
        });

        const HISTORY_LINK = 'inline-flex items-center gap-0.5 text-[11px] text-accent-fg hover:text-accent-fg-strong';
        const ExtLink = ({ href, title, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer" title={title} className={HISTORY_LINK}>
                {children}<MtlxIcon name="external-link" className="w-3 h-3" />
            </a>
        );

        // Compare (same file in both releases, jumping to it in GitHub's compare view)
        // or Before / After links, plus View implementation when the page can show it.
        function ImplLineLinks({ line, row, prevVersion, onViewImplementation, lang }) {
            const H = window.MtlxDocsHistory;
            const links = H.implLinks(line, row, prevVersion);
            // A line covering several source files opens the whole compare view, not one file.
            const files = new Set((line.items || [line.item]).map((it) => it.file || it.pfile || it.fi));
            const single = files.size < 2;
            const [anchor, setAnchor] = React.useState('');
            React.useEffect(() => {
                let live = true;
                if (links.compare && single) H.diffAnchor(links.compare.file).then((a) => { if (live) setAnchor(a); }, () => {});
                return () => { live = false; };
            }, [links.compare && links.compare.url, links.compare && links.compare.file]);
            const base = (f) => f.split('/').pop();
            return (
                <span className="ml-2 inline-flex flex-wrap items-center gap-x-2 align-baseline">
                    {lang && <span className="text-[11px] text-fg-subtle">{lang}:</span>}
                    {onViewImplementation && !lang && line.item.k !== 'impl-removed' && (
                        <button type="button" className={HISTORY_LINK} onClick={() => onViewImplementation(line.nds[0])}>View implementation</button>
                    )}
                    {links.compare ? (
                        <ExtLink href={links.compare.url + (single ? anchor : '')} title={'Compare ' + (single ? base(links.compare.file) + ' between ' : '') + 'v' + prevVersion + ' and v' + row.version + ' on GitHub'}>Compare</ExtLink>
                    ) : (
                        <React.Fragment>
                            {links.before && <ExtLink href={links.before.url} title={links.before.file + ' at v' + prevVersion}>Before</ExtLink>}
                            {links.after && <ExtLink href={links.after.url} title={links.after.file + ' at v' + row.version}>After</ExtLink>}
                        </React.Fragment>
                    )}
                </span>
            );
        }

        // "PR #2539" or "one of #2759, #2832": the upstream change(s) behind a line.
        function CommitLinks({ line, commits }) {
            const links = window.MtlxDocsHistory.commitLinks(line, commits);
            if (!links.length) return null;
            return (
                <span className="ml-2 inline-flex flex-wrap items-center gap-x-1.5 align-baseline text-[11px] text-fg-subtle">
                    {links.length === 1 ? (links[0].pr ? 'PR' : 'Commit') : 'One of'}
                    {links.map((l) => <ExtLink key={l.sha} href={l.url} title={(l.title || l.sha) + (l.pr ? ' (commit ' + l.sha + ')' : '')}>{l.label}</ExtLink>)}
                </span>
            );
        }

        // A merged language-graph line whose languages came from different upstream changes
        // shows each language's PR beside its links, not a misleading "One of".
        const splitCommits = (line) => line.item.k.indexOf('lgraph') === 0 && line.items.length > 1
            && new Set(line.items.map((it) => (it.c || []).join(','))).size > 1;

        // One change line: text, nodedef note, implementation and upstream links.
        function HistoryLine({ line, row, prevVersion, commits, onViewImplementation }) {
            const H = window.MtlxDocsHistory;
            // Signature lines already spell out their nodedefs.
            const named = line.item.k === 'nd-added' || line.item.k === 'nd-removed';
            const multi = line.nds.length > 1 && !named;
            return (
                <li className="break-words">
                    <HistoryParts parts={H.describe(line)} />
                    {multi && <span className="text-xs text-fg-subtle" title={line.nds.join('\n')}> on {line.nds.length} nodedefs</span>}
                    {line.nds.length === 1 && !named && line.item.k !== 'node-added' && (
                        <span className="text-xs font-mono text-fg-faint"> {line.nds[0]}</span>
                    )}
                    {line.item.k.indexOf('impl') === 0 && (
                        <ImplLineLinks line={line} row={row} prevVersion={prevVersion} onViewImplementation={onViewImplementation} />
                    )}
                    {!splitCommits(line) && <CommitLinks line={line} commits={commits} />}
                    {line.item.k.indexOf('lgraph') === 0 && line.items.map((it) => (
                        <React.Fragment key={it.target + it.nd}>
                            <ImplLineLinks line={{ item: it, nds: [it.nd] }} row={row} prevVersion={prevVersion}
                                lang={H.langOf(it.target) + (line.nds.length > 1 ? ' ' + it.nd : '')} />
                            {splitCommits(line) && <CommitLinks line={{ item: it }} commits={commits} />}
                        </React.Fragment>
                    ))}
                </li>
            );
        }

        // Implementation-only changes of a version, collapsed behind a disclosure.
        function ImplChanges({ lines, children }) {
            const [open, setOpen] = React.useState(false);
            const langs = [];
            lines.forEach((l) => window.MtlxDocsHistory.implLangs(l).forEach((x) => { if (langs.indexOf(x) === -1) langs.push(x); }));
            return (
                <li>
                    <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
                        className="inline-flex items-center gap-1 text-sm text-left text-fg-muted hover:text-fg">
                        <MtlxIcon name={open ? 'chevron-down' : 'chevron-right'} className="w-3.5 h-3.5 shrink-0 text-fg-subtle" />
                        <span>Implementation changes{langs.length > 0 && <span className="ml-1 text-xs text-fg-subtle">({langs.join(', ')})</span>}</span>
                    </button>
                    {open && <ul className="mt-1 ml-[1.125rem] space-y-1">{children}</ul>}
                </li>
            );
        }

        // history: MtlxDocsHistory.entryHistory(...); range: [first, last] covered versions;
        // versions: every covered version (previous-release links); onViewImplementation(nd).
        function DocsNodeHistory({ history, range, versions, onViewImplementation }) {
            const [showAll, setShowAll] = React.useState(false);
            const H = window.MtlxDocsHistory;
            if (!history || !H) return null;
            const rows = history.versions;
            const shown = showAll ? rows : rows.slice(0, HISTORY_VISIBLE);
            return (
                <div>
                    <DocsSectionHeading count={rows.length || null}>History</DocsSectionHeading>
                    <p className="text-sm text-fg-subtle mb-4">
                        Library definition changes from {range[0]} to {range[1]}; spec wording edits are not listed.
                        {history.since ? ' New in ' + history.since + '.' : ''}
                    </p>
                    {rows.length === 0 ? (
                        <div className="text-sm text-fg-muted">No definition changes since {range[0]}.</div>
                    ) : (
                        <ul className="rounded-xl border border-line divide-y divide-line/50">
                            {shown.map((row) => {
                                const files = H.rowLinks(row);
                                const vi = (versions || []).indexOf(row.version);
                                const prevVersion = vi > 0 ? versions[vi - 1] : null;
                                const { defs, impl } = H.splitRow(row.items);
                                const lineProps = { row, prevVersion, commits: history.commits, onViewImplementation };
                                return (
                                <li key={row.version} className="flex items-baseline gap-4 px-4 py-3">
                                    <span className="w-16 shrink-0">
                                        {files.length ? (
                                            <a href={files[0].url} target="_blank" rel="noopener noreferrer"
                                                title={'Open ' + files.map((f) => f.file).join(', ') + ' at v' + row.version + ' on GitHub'}
                                                className="inline-flex items-center gap-0.5 font-mono text-xs text-fg-soft hover:text-accent-fg-strong">
                                                {row.version}<MtlxIcon name="external-link" className="w-3 h-3 text-fg-faint" />
                                            </a>
                                        ) : <span className="font-mono text-xs text-fg-soft">{row.version}</span>}
                                    </span>
                                    <ul className="min-w-0 flex-1 space-y-1.5 text-sm text-fg-muted">
                                        {defs.map((line, i) => <HistoryLine key={'d' + i} line={line} {...lineProps} />)}
                                        {impl.length > 0 && (
                                            <ImplChanges lines={impl}>
                                                {impl.map((line, i) => <HistoryLine key={'i' + i} line={line} {...lineProps} />)}
                                            </ImplChanges>
                                        )}
                                        {files.length > 1 && (
                                            <li className="flex flex-wrap gap-x-3 text-xs text-fg-subtle">
                                                Defined in {files.map((f) => <ExtLink key={f.file} href={f.url} title={f.file + ' at v' + row.version}>{f.file.split('/').pop()}</ExtLink>)}
                                            </li>
                                        )}
                                    </ul>
                                </li>
                                );
                            })}
                        </ul>
                    )}
                    {rows.length > HISTORY_VISIBLE && (
                        <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 text-sm text-accent-fg hover:text-accent-fg-strong">
                            {showAll ? 'Show fewer versions' : 'Show all ' + rows.length + ' versions'}
                        </button>
                    )}
                </div>
            );
        }

        // ---- public API ----
        Object.assign(window, { DocsNodeHistory, DocsNewInBadge });
