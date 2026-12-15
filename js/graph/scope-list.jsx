// js/graph/scope-list.jsx: left sidebar: a sortable, read-only list of every card in the current scope.
// Its search box also lists matches from the rest of the document, grouped by scope (doc-index.js).
// Self-exports via Object.assign(window, {}); no top-level import/export.

        const SCOPE_LIST_GROUPS_KEY = 'mtlxGraphScopeListGroups';
        // The list body has no side padding (rows add their own), so the
        // group header spans edge to edge without the negative-margin trick.
        const SCOPE_GROUP_HEADER_CLASS = GROUP_HEADER_CLASS
            .replace('w-[calc(100%+1.25rem)]', 'w-full')
            .replace('-mx-2.5 ', '');
        // Scope headers of the document-wide results: same strip, not a toggle.
        const SCOPE_FIND_HEADER_CLASS = SCOPE_GROUP_HEADER_CLASS.replace(/hover:\S+ ?/g, '');
        const scopeFindKey = (scope, id) => 'find:' + scope + '/' + id;
        const loadScopeListGroups = () => {
            try {
                const raw = window.localStorage.getItem(SCOPE_LIST_GROUPS_KEY);
                const parsed = raw ? JSON.parse(raw) : null;
                return Object.assign({ inputs: true, nodes: true, outputs: true, backdrops: true }, parsed || {});
            } catch (e) { return { inputs: true, nodes: true, outputs: true, backdrops: true }; }
        };

        // A glyph shape per row kind: node/graph/def read as a filled dot,
        // an input as a diamond, an output as a small square.
        const SCOPE_ROW_KIND_LABEL = { input: 'in', output: 'out', graph: 'graph', def: 'def', backdrop: 'backdrop', node: '' };

        // Labels for the sort MtlxSelect's title, keyed by sortKey value.
        const SCOPE_LIST_SORT_LABELS = { graph: 'graph order', name: 'name', type: 'type', category: 'category' };

        // onExpand(r): true when the row's card was hidden in a minimized backdrop and got expanded. onHover(id|null)
        // glows the card on the canvas, or the minimized box hiding it with a hover chip (current-scope rows only).
        function ScopeListRow({ r, hi, selected, onSelect, onOpen, onOpenImpl, rowKey, onExpand, onHover }) {
            const glyphShape = r.kind === 'input' ? 'rotate-45'
                : r.kind === 'output' ? 'rounded-sm' : 'rounded-full';
            return (
                <button
                    type="button"
                    data-row-id={rowKey || r.id}
                    data-find-scope={rowKey ? r.scope : undefined}
                    className={'w-full flex items-center gap-2 px-2 py-1 rounded text-[12px] font-mono text-left transition-colors '
                        + (selected ? 'bg-selection/20 text-fg' : (hi ? 'bg-hover/60 text-fg-soft' : 'text-fg-secondary hover:bg-hover/60'))}
                    title={r.kind === 'backdrop' ? 'backdrop' : r.category + (r.type ? ' : ' + r.type : '')}
                    onClick={() => onSelect(r.id)}
                    onMouseEnter={onHover ? () => onHover(r.id) : undefined}
                    onMouseLeave={onHover ? () => onHover(null) : undefined}
                    onDoubleClick={() => {
                        // A nodegraph row still enters it; any other hidden card expands its box (rowKey: another scope).
                        if (!rowKey && r.id.indexOf('g:') === 0) { onOpen(r.name); return; }
                        if (onExpand && onExpand(r)) return;
                        if (!rowKey && r.implGraph && onOpenImpl) onOpenImpl(r.implGraph, r.id);
                    }}
                >
                    <span className={'flex-none w-2 h-2 ' + glyphShape + (r.kind === 'backdrop' ? ' bg-fg-subtle' : '')} style={r.kind === 'backdrop' ? undefined : { background: r.color }} />
                    {/* One fixed width for every kind label (the longest is "backdrop") so names line up. */}
                    <span className="flex-none w-11 text-[9px] text-fg-subtle truncate">
                        {SCOPE_ROW_KIND_LABEL[r.kind] || ''}
                    </span>
                    <span className="truncate">{r.name}</span>
                    {r.kind === 'backdrop' ? (
                        r.minimized ? <span className="ml-auto flex-none text-[9px] text-fg-subtle">minimized</span> : null
                    ) : (
                        <span className="ml-auto flex-none text-[9px]" style={{ color: typeColor(r.type) }}>
                            {r.kind === 'node' ? r.category : r.type}
                        </span>
                    )}
                </button>
            );
        }

        function ScopeList({
            rows, scope, functional, selectedIds, query, setQuery,
            typeFilter, setTypeFilter, sortKey, setSortKey, sortDir, setSortDir,
            onSelect, onOpen, onOpenImpl, onCollapse, className,
            elsewhere, onReveal, searchRef, searchHint, onExpand, onHover,
        }) {
            const [hi, setHi] = React.useState(-1);
            // The keyboard highlight drives the same canvas glow as a hovered row; closing the list clears it.
            const onHoverRef = React.useRef(onHover);
            onHoverRef.current = onHover;
            React.useEffect(() => () => { if (onHoverRef.current) onHoverRef.current(null); }, []);
            const inputRef = React.useRef(null);
            const listRef = React.useRef(null);
            const [groupsOpen, setGroupsOpen] = React.useState(loadScopeListGroups);

            // A row the filter drops never gets its mouseleave: a new query or type filter clears the glow and chip too.
            React.useEffect(() => { setHi(-1); if (onHoverRef.current) onHoverRef.current(null); }, [query, typeFilter]);

            const toggleGroup = (key) => {
                setGroupsOpen((prev) => {
                    const next = Object.assign({}, prev, { [key]: !prev[key] });
                    try { window.localStorage.setItem(SCOPE_LIST_GROUPS_KEY, JSON.stringify(next)); } catch (e) { /* private mode */ }
                    return next;
                });
            };

            const typesPresent = React.useMemo(() => {
                const s = new Set();
                rows.forEach((r) => {
                    if (r.type) s.add(r.type);
                    (r.outTypes || []).forEach((t) => { if (t) s.add(t); });
                });
                return Array.from(s).sort();
            }, [rows]);

            const filtered = React.useMemo(() => {
                let list = searchFilter(rows, query, (r) => [r.name, r.category]);
                if (typeFilter) {
                    list = list.filter((r) => r.type === typeFilter || (r.outTypes || []).indexOf(typeFilter) !== -1);
                }
                return list;
            }, [rows, query, typeFilter]);

            const sorted = React.useMemo(() => {
                const list = filtered.slice();
                if (sortKey === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
                else if (sortKey === 'category') list.sort((a, b) => a.category.localeCompare(b.category));
                else if (sortKey === 'type') list.sort((a, b) => (a.type || '').localeCompare(b.type || '') || a.name.localeCompare(b.name));
                // 'graph' keeps the incoming order.
                if (sortDir === 'desc') list.reverse();
                return list;
            }, [filtered, sortKey, sortDir]);

            const inputRows = React.useMemo(() => sorted.filter((r) => r.kind === 'input'), [sorted]);
            const nodeRows = React.useMemo(() => sorted.filter((r) => r.kind === 'node' || r.kind === 'graph' || r.kind === 'def'), [sorted]);
            const backdropRows = React.useMemo(() => sorted.filter((r) => r.kind === 'backdrop'), [sorted]);
            const outputRows = React.useMemo(() => sorted.filter((r) => r.kind === 'output'), [sorted]);

            // Flattened, in visual order, respecting collapsed groups: the
            // sequence ArrowUp/ArrowDown walks.
            // Matches in the other scopes (only while the box holds text), each group sorted like the list.
            const otherGroups = React.useMemo(() => {
                if (!query || !query.trim() || !elsewhere || !elsewhere.groups.length) return [];
                return elsewhere.groups.map((g) => {
                    const list = g.rows.slice();
                    if (sortKey === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
                    else if (sortKey === 'category') list.sort((a, b) => a.category.localeCompare(b.category));
                    else if (sortKey === 'type') list.sort((a, b) => (a.type || '').localeCompare(b.type || '') || a.name.localeCompare(b.name));
                    if (sortDir === 'desc') list.reverse();
                    return { scope: g.scope, total: g.total, rows: list };
                });
            }, [query, elsewhere, sortKey, sortDir]);

            const flat = React.useMemo(() => {
                const out = [];
                if (!scope) out.push(...sorted);
                else {
                    if (groupsOpen.inputs) out.push(...inputRows);
                    if (groupsOpen.nodes) out.push(...nodeRows);
                    if (groupsOpen.outputs) out.push(...outputRows);
                    if (groupsOpen.backdrops) out.push(...backdropRows);
                }
                otherGroups.forEach((g) => out.push(...g.rows));
                return out;
            }, [scope, sorted, groupsOpen, inputRows, nodeRows, outputRows, backdropRows, otherGroups]);

            const rowKeyOf = (r) => (r.scope !== undefined ? scopeFindKey(r.scope, r.id) : r.id);
            const flatIndexById = React.useMemo(() => {
                const m = {};
                flat.forEach((r, i) => { m[rowKeyOf(r)] = i; });
                return m;
            }, [flat]);
            const pick = (r) => { if (r.scope !== undefined) onReveal(r.scope, r.id); else onSelect(r.id); };
            const hiShownRef = React.useRef(-1);
            React.useEffect(() => {
                if (hiShownRef.current === hi || !onHover) return;
                hiShownRef.current = hi;
                const r = hi >= 0 ? flat[hi] : null;
                onHover(r && r.scope === undefined ? r.id : null);
            }, [hi]);

            const scrollRowIntoView = (id) => {
                const el = listRef.current && listRef.current.querySelector('[data-row-id="' + CSS.escape(id) + '"]');
                if (el) el.scrollIntoView({ block: 'nearest' });
            };

            const handleNavKey = (e) => {
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setHi((cur) => {
                        const next = Math.min(flat.length - 1, cur + 1);
                        if (flat[next]) scrollRowIntoView(rowKeyOf(flat[next]));
                        return next;
                    });
                } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setHi((cur) => {
                        const next = Math.max(0, cur - 1);
                        if (flat[next]) scrollRowIntoView(rowKeyOf(flat[next]));
                        return next;
                    });
                } else if (e.key === 'Enter') {
                    if (hi >= 0 && flat[hi]) { e.preventDefault(); pick(flat[hi]); }
                } else if (e.key === 'Escape') {
                    setQuery('');
                    if (inputRef.current) inputRef.current.blur();
                }
            };

            const renderRow = (r) => (
                <ScopeListRow
                    key={r.id}
                    r={r}
                    hi={hi === flatIndexById[r.id]}
                    selected={!!r.selected || selectedIds.indexOf(r.id) !== -1}
                    onSelect={onSelect}
                    onOpen={onOpen}
                    onOpenImpl={onOpenImpl}
                    onExpand={onExpand ? (row) => onExpand(undefined, row.id) : undefined}
                    onHover={onHover}
                />
            );
            const renderOtherRow = (r) => {
                const k = scopeFindKey(r.scope, r.id);
                return <ScopeListRow key={k} rowKey={k} r={r} hi={hi === flatIndexById[k]} selected={false} onSelect={() => pick(r)}
                    onExpand={onExpand ? () => onExpand(r.scope, r.id) : undefined} />;
            };
            const scopeHeader = (sc, count, current) => (
                <div key={'h:' + sc} className={SCOPE_FIND_HEADER_CLASS} data-find-group={sc}>
                    <span className="w-2 h-2 rounded-full flex-none" style={{ background: typeColor('nodegraph') }} />
                    <span className="font-mono normal-case tracking-normal text-fg-soft truncate">{sc || 'Document'}</span>
                    {current && <span className="flex-none text-[9px] text-fg-subtle normal-case tracking-normal">current</span>}
                    <span className="ml-auto text-[9px] text-fg-subtle normal-case tracking-normal">{count}</span>
                </div>
            );
            const hasOther = otherGroups.length > 0;
            const otherShown = otherGroups.reduce((n, g) => n + g.rows.length, 0);
            const otherTotal = elsewhere && hasOther ? elsewhere.total : 0;

            const groupHeader = (key, title, count) => (
                <button type="button" className={SCOPE_GROUP_HEADER_CLASS} onClick={() => toggleGroup(key)}>
                    <MtlxIcon name={groupsOpen[key] ? 'chevron-down' : 'chevron-right'} className="w-3 h-3" />
                    <span>{title}</span>
                    <span className="ml-auto text-[9px] text-fg-subtle normal-case tracking-normal">{count}</span>
                </button>
            );

            // The header count stays nodes only; backdrop rows are extra.
            const total = rows.filter((r) => r.kind !== 'backdrop').length;
            const visibleCount = sorted.length - backdropRows.length;

            return (
                // flex-1 min-h-0 (not h-full): the sidebar now stacks this
                // above the embedded type legend, so it must shrink to
                // share the column instead of claiming the full height.
                <div className={'flex flex-col flex-1 min-h-0' + (className ? ' ' + className : '')}>
                    <div className="flex flex-col border-b border-line bg-chrome/70">
                        <div className="flex items-center gap-2 px-3 py-2 min-h-[45px] border-b border-line-subtle">
                            <MtlxIcon name="list-details" className="w-3.5 h-3.5 text-fg-subtle" />
                            <span className="text-[13px] font-semibold text-fg truncate font-mono flex-1 flex items-center gap-1.5">
                                {scope && <span className="w-2 h-2 rounded-full flex-none" style={{ background: typeColor('nodegraph') }} />}
                                {scope || 'Nodes'}
                            </span>
                            <span className="text-[10px] text-fg-subtle">{visibleCount}/{total}</span>
                            <button
                                type="button"
                                title="Collapse the node list"
                                className="flex-none w-6 h-6 flex items-center justify-center rounded text-fg-secondary hover:text-fg hover:bg-hover/80 transition-colors"
                                onClick={onCollapse}
                            >
                                <MtlxIcon name="chevrons-left" className="w-4 h-4" />
                            </button>
                        </div>
                        <div className="flex items-stretch border-b border-line">
                            <div className="relative flex-1 min-w-0">
                                <MtlxIcon name="search" className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-fg-subtle pointer-events-none" />
                                <input
                                    ref={(el) => { inputRef.current = el; if (searchRef) searchRef.current = el; }}
                                    title={'Search every node in the document by name or category' + (searchHint ? ' (' + searchHint + ')' : '')}
                                    data-graph-search=""
                                    className="w-full bg-surface-sunken pl-7 pr-2 py-1.5 text-[12px] font-mono text-fg placeholder-fg-subtle focus:outline-none"
                                    placeholder="Filter nodes"
                                    value={query}
                                    spellCheck={false}
                                    onChange={(e) => setQuery(e.target.value)}
                                    onKeyDown={handleNavKey}
                                />
                            </div>
                            {query && (
                                <button
                                    type="button"
                                    title="Clear filter"
                                    className="flex-none w-6 self-center mr-1 text-fg-subtle hover:text-fg-soft"
                                    onClick={() => { setQuery(''); if (inputRef.current) inputRef.current.focus(); }}
                                >
                                    <MtlxIcon name="x" className="w-3.5 h-3.5" />
                                </button>
                            )}
                        </div>
                        <div className="flex items-center gap-1.5 px-2 py-1.5">
                            <TypeSelect
                                value={typeFilter}
                                onChange={setTypeFilter}
                                types={typesPresent}
                                emptyOption="Any type"
                                title="Filter by Type"
                                className="flex-1 min-w-0"
                            />
                            <MtlxSelect
                                value={sortKey}
                                onChange={setSortKey}
                                options={[
                                    { value: 'graph', label: 'graph order' },
                                    { value: 'name', label: 'name' },
                                    { value: 'type', label: 'type' },
                                    { value: 'category', label: 'category' },
                                ]}
                                defValue={null}
                                icon={sortDir === 'asc' ? 'sort-ascending' : 'sort-descending'}
                                title={'Sort by ' + SCOPE_LIST_SORT_LABELS[sortKey]}
                                size="sm"
                                variant="field"
                                font="mono"
                                align="left"
                                className="flex-1 min-w-[8.5rem] max-w-[9rem]"
                            />
                            <button
                                type="button"
                                title={sortDir === 'asc' ? 'Ascending' : 'Descending'}
                                className={ICON_BTN_SM + ' flex-none'}
                                onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                            >
                                <MtlxIcon name={sortDir === 'asc' ? 'sort-ascending' : 'sort-descending'} className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </div>
                    <div
                        ref={listRef}
                        className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-0 [scrollbar-gutter:auto] py-1"
                        onKeyDown={handleNavKey}
                    >
                        {sorted.length === 0 && !hasOther && <div className="text-[11px] text-fg-subtle py-2 px-2.5">No matches.</div>}
                        {sorted.length > 0 && hasOther && scopeHeader(scope, sorted.length, true)}
                        {sorted.length > 0 && !scope && <div className="px-2.5">{sorted.map((r) => renderRow(r))}</div>}
                        {sorted.length > 0 && scope && (
                            <React.Fragment>
                                {groupHeader('inputs', 'Inputs', inputRows.length)}
                                {groupsOpen.inputs && <div className="px-2.5">{inputRows.map((r) => renderRow(r))}</div>}
                                {groupHeader('nodes', 'Nodes', nodeRows.length)}
                                {groupsOpen.nodes && <div className="px-2.5">{nodeRows.map((r) => renderRow(r))}</div>}
                                {groupHeader('outputs', 'Outputs', outputRows.length)}
                                {groupsOpen.outputs && <div className="px-2.5">{outputRows.map((r) => renderRow(r))}</div>}
                                {backdropRows.length > 0 && groupHeader('backdrops', 'Backdrops', backdropRows.length)}
                                {backdropRows.length > 0 && groupsOpen.backdrops && <div className="px-2.5">{backdropRows.map((r) => renderRow(r))}</div>}
                            </React.Fragment>
                        )}
                        {otherGroups.map((g) => (
                            <React.Fragment key={'g:' + g.scope}>
                                {scopeHeader(g.scope, g.total, false)}
                                <div className="px-2.5">{g.rows.map((r) => renderOtherRow(r))}</div>
                            </React.Fragment>
                        ))}
                        {otherTotal > otherShown && (
                            <div className="text-[11px] text-fg-subtle py-2 px-2.5" data-find-more="">
                                {otherTotal - otherShown} more matches in other graphs. Type more to narrow the search.
                            </div>
                        )}
                    </div>
                </div>
            );
        }

Object.assign(window, { ScopeList });
