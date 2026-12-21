// sidebar.jsx: docs page's left-hand node tree (DocsSidebar) and "?" Help
// modal (DocsHelpDialog), extracted from js/docs-app.jsx's App. Loaded as
// text/babel, so the API is exported onto window.

        // Chevron icons for the tree view, matching the original inline SVGs
        // (MTLX_ICON_PATHS 'chevron-right'/'chevron-down', js/mtlx-engine.js).
        // className passed explicitly since it differs from MtlxIcon's default.
        const ChevronRight = () => (
            <MtlxIcon name="chevron-right" className="w-4 h-4 inline-block mr-1 text-fg-subtle" />
        );
        const ChevronDown = () => (
            <MtlxIcon name="chevron-down" className="w-4 h-4 inline-block mr-1 text-fg-muted" />
        );

        // Search-match highlight and the ranked result list's section labels
        // (js/docs/search-index.js tiers: name, port name, description, all words).
        const SEARCH_MARK = 'bg-accent-wash/20 text-accent-fg-strong rounded-[2px]';
        const SEARCH_TIER_LABELS = ['Name matches', 'Port matches', 'Description matches', 'All words match'];
        const Highlight = ({ text, at, len }) => (
            <React.Fragment>{text.slice(0, at)}<mark className={SEARCH_MARK}>{text.slice(at, at + len)}</mark>{text.slice(at + len)}</React.Fragment>
        );
        // The port a result matched on, so its page opens with that port showing.
        const matchedPort = (reason) => {
            const name = reason.port || ((reason.where || []).find((w) => w.port) || {}).port;
            return name ? { name } : null;
        };

        // Why a result matched: the port name, or a short description snippet.
        function SearchReason({ reason }) {
            if (reason.kind === 'port') {
                return <span>port <code className="font-mono text-fg-muted"><Highlight text={reason.port} at={reason.at} len={reason.len} /></code></span>;
            }
            if (reason.kind === 'desc' || reason.kind === 'portdesc') {
                const sn = reason.snippet;
                return (
                    <span>
                        {reason.kind === 'portdesc' && <React.Fragment>port <code className="font-mono text-fg-muted">{reason.port}</code>: </React.Fragment>}
                        {sn.before}<mark className={SEARCH_MARK}>{sn.match}</mark>{sn.after}
                    </span>
                );
            }
            if (reason.kind === 'words') {
                return (
                    <span>
                        {reason.where.map((w, i) => (
                            <React.Fragment key={w.word}>
                                {i > 0 && ', '}
                                <mark className={SEARCH_MARK}>{w.word}</mark>
                                {' in '}{w.in === 'port' ? <React.Fragment>port <code className="font-mono text-fg-muted">{w.port}</code></React.Fragment> : w.in}
                            </React.Fragment>
                        ))}
                    </span>
                );
            }
            return null;
        }
        // Flat ranked list shown instead of the tree while a text query is set.
        function SearchResultList({ results, jsonData, selectedNode, setSelectedNode, stats }) {
            if (!results.length) return <div className="text-xs text-fg-subtle italic">No matching nodes.</div>;
            return (
                <ul className="space-y-0.5 text-sm" aria-label="Search results">
                    {results.map((r, i) => {
                        const isSelected = selectedNode && selectedNode.name === r.name
                            && selectedNode.lib === r.lib && selectedNode.group === r.group;
                        const undoc = stats && stats.undocKeys.has(`${r.lib}-${r.group}-${r.name}`);
                        const header = i === 0 || results[i - 1].tier !== r.tier;
                        const tierCount = header ? results.filter((x) => x.tier === r.tier).length : 0;
                        return (
                            <li key={r.lib + '/' + r.group + '/' + r.name}>
                                {header && (
                                    <div className={'text-[11px] font-medium text-fg-subtle pb-1 ' + (i === 0 ? '' : 'pt-3')}>
                                        {SEARCH_TIER_LABELS[r.tier]} <span className="tabular-nums text-fg-faint">{tierCount}</span>
                                    </div>
                                )}
                                <button
                                    type="button"
                                    onClick={() => setSelectedNode({ lib: r.lib, group: r.group, name: r.name, info: jsonData[r.lib][r.group][r.name], port: matchedPort(r.reason) })}
                                    aria-current={isSelected ? 'true' : undefined}
                                    className={'w-full text-left py-1 px-2 rounded ' + (isSelected
                                        ? 'bg-selection/20 text-accent-fg-strong'
                                        : 'text-fg-muted hover:bg-hover hover:text-fg')}
                                >
                                    <span className="flex items-baseline gap-2 min-w-0">
                                        <span className="font-mono text-xs break-all">
                                            {r.reason.kind === 'name' ? <Highlight text={r.name} at={r.reason.at} len={r.reason.len} /> : r.name}
                                            {undoc && <span title="No docs" className="inline-block w-1.5 h-1.5 rounded-full bg-fg-faint ml-1.5 align-middle" />}
                                        </span>
                                        <span className="ml-auto shrink-0 text-[10px] text-fg-faint">{r.lib}/{r.group}</span>
                                    </span>
                                    {r.reason.kind !== 'name' && (
                                        <span className="block text-[11px] leading-4 text-fg-subtle mt-0.5 break-words"><SearchReason reason={r.reason} /></span>
                                    )}
                                </button>
                            </li>
                        );
                    })}
                </ul>
            );
        }

        // DocsSidebar: the "Node Library" panel (header + lib/group/node
        // tree). Purely presentational: App owns all state and derived
        // data and passes it down as props.
        function DocsSidebar({
            treeData, searchResults, jsonData, docFilter, forceOpen, searchQuery, setSearchQuery, matchCount,
            searchOutType, searchInType, setSearchOutType, setSearchInType,
            outputTypeOptions, takesTypeOptions,
            expandAll, collapseAll, expandedLibs, toggleLib, expandedGroups, toggleGroup,
            selectedNode, setSelectedNode,
            stats, applyDocFilter, showPreviews, togglePreviews, onShowHelp, collapsed, onCollapse,
            fileFilter, onPickFiles, onClearFileFilter, showFilePicker,
            historyOptions, newInFilter, setNewInFilter, changedInFilter, setChangedInFilter,
        }) {
            // Hidden <input type=file>, clicked via the "Filter by file"
            // button below; App does the reading/scanning (pickFileFilter).
            const fileInputRef = React.useRef(null);
            // Type dot colors: shared site palette (js/shared/ui-commons.js),
            // keyed by port type name so both MtlxSelect triggers and rows
            // match the graph legend / port-table dots.
            const typeDots = React.useMemo(() => {
                const dots = {};
                (outputTypeOptions || []).concat(takesTypeOptions || []).forEach((t) => {
                    dots[t] = typeColor(t);
                });
                return dots;
            }, [outputTypeOptions, takesTypeOptions]);
            // Single expand/collapse toggle: "open" only when every visible lib
            // and group is already expanded (search forces everything open).
            const allOpen = forceOpen || (treeData && Object.keys(treeData).length > 0 &&
                Object.entries(treeData).every(([lib, groups]) =>
                    expandedLibs[lib] && Object.keys(groups).every((g) => expandedGroups[`${lib}-${g}`])));
            return (
                // [scrollbar-gutter:stable]: this element is both the scroll
                // container and (at md+) the fixed 340px grid column
                // (js/docs-app.jsx); reserve the gutter so width stays
                // constant as the scrollbar toggles.
                // min-w-0: a grid item's default min-width:auto lets wide
                // content (long node names) push past a fixed track instead
                // of wrapping, which would make the panel visually resize.
                <div className={(collapsed ? 'md:hidden ' : 'md:col-span-1 md:min-w-0 ') + 'bg-surface-raised rounded-xl border border-line-subtle max-h-[45vh] md:max-h-none md:min-h-0 overflow-y-auto custom-scrollbar [scrollbar-gutter:stable]'}>
                    {/* Sticky header stays visible while the tree scrolls beneath it. The
                        scroll container is unpadded; the sticky block and tree wrapper
                        carry their own padding so the header sits flush at top with no overlap. */}
                    <div className="sticky top-0 z-10 bg-surface-raised px-4 pt-4 pb-1">
                        <div className="flex items-center justify-between mb-3 border-b border-line pb-2">
                            <h3 className="text-[11px] font-medium text-fg-subtle">
                                Node Library
                            </h3>
                            <div className="flex items-center gap-1">
                                <button
                                    onClick={onShowHelp}
                                    title="How to use this page"
                                    aria-label="Help"
                                    className="p-1 rounded-md text-fg-subtle hover:text-fg-soft hover:bg-hover"
                                >
                                    <MtlxIcon name="help" className="w-4 h-4" />
                                </button>
                                <button
                                    onClick={togglePreviews}
                                    aria-pressed={showPreviews}
                                    aria-label="Toggle 3D previews"
                                    title={showPreviews
                                        ? '3D previews are on. Click to disable the WebGL node previews (saves resources on slow machines)'
                                        : '3D previews are off. Click to enable the WebGL node previews'}
                                    className={`p-1 rounded-md transition-colors ${
                                        showPreviews
                                            ? 'text-accent-fg hover:text-accent-fg-strong hover:bg-accent-wash/10'
                                            : 'text-warning-marker hover:text-warning hover:bg-warning-hue/10'
                                    }`}
                                >
                                    <MtlxIcon name={showPreviews ? 'cube' : 'cube-off'} className="w-4 h-4" />
                                </button>
                                <button
                                    onClick={onCollapse}
                                    title="Collapse the node library panel"
                                    aria-label="Collapse the node library panel"
                                    className="hidden md:block p-1 rounded-md text-fg-subtle hover:text-fg-soft hover:bg-hover"
                                >
                                    <MtlxIcon name="chevrons-left" className="w-4 h-4" />
                                </button>
                            </div>
                        </div>
                        {/* Three-option segmented control: replaces the old stat cards
                            and the separate documented/undocumented filter icons. Each
                            segment's own count swaps for the live match count while a
                            search or type filter narrows the tree. */}
                        <div className="flex items-stretch rounded-md border border-line overflow-hidden mb-2 h-8" role="group" aria-label="Documentation filter">
                            {[
                                { mode: 'all', label: 'All', title: 'All', count: stats ? stats.total : 0 },
                                { mode: 'documented', label: 'Docs', title: 'Documented nodes', count: stats ? stats.total - stats.undoc : 0 },
                                { mode: 'undocumented', label: 'No docs', title: 'No docs', count: stats ? stats.undoc : 0 },
                            ].map(({ mode, label, title, count }, i) => {
                                const active = docFilter === mode;
                                const shownCount = active && matchCount !== null ? matchCount : count;
                                const countCls = active ? 'text-accent-fg-strong' : 'text-fg-subtle';
                                return (
                                    <button
                                        key={mode}
                                        onClick={() => applyDocFilter(mode)}
                                        title={title}
                                        aria-label={title}
                                        aria-pressed={active}
                                        style={{ flex: '1 1 auto', whiteSpace: 'nowrap', paddingLeft: '6px', paddingRight: '6px' }}
                                        className={`min-w-0 flex items-center justify-center gap-1 text-xs transition-colors ${i > 0 ? 'border-l border-line' : ''} ${
                                            active
                                                ? 'bg-selection/20 text-accent-fg-strong'
                                                : 'bg-control/80 text-fg-muted hover:bg-hover hover:text-fg-soft'
                                        }`}
                                    >
                                        <span className="truncate">{label}</span>
                                        <span className={`tabular-nums ${countCls}`}>
                                            {active && matchCount !== null ? `· ${shownCount}` : shownCount}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                        <div className="relative mb-1">
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Search names, ports, descriptions"
                                aria-label="Search nodes by name, port or description"
                                className="w-full bg-surface-sunken border border-line-control rounded-md h-8 pl-3 pr-16 text-sm text-fg-soft placeholder-fg-subtle focus:outline-none focus:border-focus"
                            />
                            <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                                {searchQuery && (
                                    <button
                                        onClick={() => setSearchQuery('')}
                                        title="Clear search"
                                        aria-label="Clear search"
                                        className="p-1 rounded text-fg-subtle hover:text-fg-soft"
                                    >
                                        <MtlxIcon name="x" className="w-3.5 h-3.5" />
                                    </button>
                                )}
                                <button
                                    onClick={allOpen ? collapseAll : expandAll}
                                    title={allOpen ? 'Collapse all' : 'Expand all'}
                                    aria-label={allOpen ? 'Collapse all' : 'Expand all'}
                                    className="p-1 rounded text-fg-subtle hover:text-fg-soft"
                                >
                                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        {allOpen
                                            ? <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 10l5-5 5 5M7 19l5-5 5 5" />
                                            : <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 5l5 5 5-5M7 14l5 5 5-5" />}
                                    </svg>
                                </button>
                            </div>
                        </div>
                        {/* Integrated type-filter line: two MtlxSelect dropdowns
                            (the site-wide custom control), each half the row.
                            The trigger's own prefixed label ("Outputs: any",
                            "Inputs: color3") replaces the old label+chip
                            pairing, so choosing "any" alone clears a filter. */}
                        <div
                            className="flex items-center gap-1.5 mb-2"
                            role="group"
                            aria-label="Filter by port type"
                        >
                            <MtlxSelect
                                value={searchInType || ''}
                                options={takesTypeOptions || []}
                                dots={typeDots}
                                defValue={null}
                                emptyOption="any"
                                valuePrefix="Inputs: "
                                onChange={(v) => setSearchInType(v || null)}
                                title="Only show nodes with a signature taking this type as input (in: in the search box)"
                                ariaLabel="Filter by input type"
                                font="mono"
                                size="sm"
                                variant="sidebar"
                                block
                                className="flex-1 min-w-0"
                            />
                            <MtlxSelect
                                value={searchOutType || ''}
                                options={outputTypeOptions || []}
                                dots={typeDots}
                                defValue={null}
                                emptyOption="any"
                                valuePrefix="Outputs: "
                                onChange={(v) => setSearchOutType(v || null)}
                                title="Only show nodes with a signature outputting this type (out: in the search box)"
                                ariaLabel="Filter by output type"
                                font="mono"
                                size="sm"
                                variant="sidebar"
                                block
                                className="flex-1 min-w-0"
                            />
                        </div>
                        {/* Version history filters (js/docs/history.js): nodes first in,
                            or with definition changes in, one MaterialX version. */}
                        {historyOptions && (historyOptions.newIn.length > 0 || historyOptions.changedIn.length > 0) && (
                            <div className="flex items-center gap-1.5 mb-2" role="group" aria-label="Filter by version history">
                                <MtlxSelect
                                    value={newInFilter || ''}
                                    options={historyOptions.newIn}
                                    defValue={null}
                                    emptyOption="any"
                                    valuePrefix="New in: "
                                    onChange={(v) => setNewInFilter(v || '')}
                                    title="Only show nodes whose definitions first appear in this MaterialX version"
                                    ariaLabel="Filter by version a node is new in"
                                    font="mono"
                                    size="sm"
                                    variant="sidebar"
                                    block
                                    className="flex-1 min-w-0"
                                />
                                <MtlxSelect
                                    value={changedInFilter || ''}
                                    options={historyOptions.changedIn}
                                    defValue={null}
                                    emptyOption="any"
                                    valuePrefix="Changed in: "
                                    onChange={(v) => setChangedInFilter(v || '')}
                                    title="Only show nodes whose definitions changed in this MaterialX version (ports, types, defaults, UI hints)"
                                    ariaLabel="Filter by version a node changed in"
                                    font="mono"
                                    size="sm"
                                    variant="sidebar"
                                    block
                                    className="flex-1 min-w-0"
                                />
                            </div>
                        )}
                        {/* File-based filter: narrows the tree to categories
                            present in one or more locally picked .mtlx
                            files (AND'd with the search/type filters above).
                            Under VS Code the host drives this itself via the
                            `mtlx-docs-filter` window event, so the picker
                            button is hidden but the chip still shows. */}
                        {(showFilePicker || fileFilter) && (
                            <div className="flex items-center gap-1.5 mb-2 flex-wrap" role="group" aria-label="Filter by file">
                                {showFilePicker && (
                                    <React.Fragment>
                                        <input
                                            ref={fileInputRef}
                                            type="file"
                                            accept=".mtlx"
                                            multiple
                                            className="hidden"
                                            onChange={(e) => {
                                                onPickFiles(e.target.files);
                                                e.target.value = '';
                                            }}
                                        />
                                        <button
                                            onClick={() => fileInputRef.current && fileInputRef.current.click()}
                                            title="Filter the node tree to categories used in one or more .mtlx files"
                                            className="text-xs px-2 py-1 rounded border border-line-control text-fg-secondary hover:text-fg hover:bg-hover"
                                        >
                                            Filter by file
                                        </button>
                                    </React.Fragment>
                                )}
                                {fileFilter && (
                                    <span className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-full bg-selection/20 text-accent-fg-strong max-w-full">
                                        <span className="truncate">In {fileFilter.file}</span>
                                        <button
                                            onClick={onClearFileFilter}
                                            title="Clear the file filter"
                                            aria-label="Clear the file filter"
                                            className="flex-none text-accent-fg-strong/80 hover:text-accent-fg-bright"
                                        >
                                            <MtlxIcon name="x" className="w-3 h-3" />
                                        </button>
                                    </span>
                                )}
                            </div>
                        )}
                    </div>
                    <div className="px-4 pb-4 pt-1">
                    {searchResults ? (
                        <SearchResultList results={searchResults} jsonData={jsonData} selectedNode={selectedNode}
                            setSelectedNode={setSelectedNode} stats={stats} />
                    ) : (
                    <React.Fragment>
                    {docFilter !== 'all' && !forceOpen && Object.keys(treeData).length === 0 && (
                        <div className="text-xs text-fg-subtle italic">No matching nodes.</div>
                    )}
                    <div className="space-y-1 text-sm">
                        {Object.entries(treeData).map(([lib, groups]) => (
                            <div key={lib} className="select-none">
                                {/* Library Level */}
                                <div
                                    className="flex items-center cursor-pointer hover:text-accent-fg text-fg-soft font-medium py-1"
                                    onClick={() => toggleLib(lib)}
                                >
                                    {(expandedLibs[lib] || forceOpen) ? <ChevronDown /> : <ChevronRight />}
                                    {lib}
                                </div>

                                {/* Group Level */}
                                {(expandedLibs[lib] || forceOpen) && (
                                    <div className="ml-4 border-l border-line pl-2 space-y-1 mt-1">
                                        {Object.entries(groups).map(([group, nodes]) => {
                                            const groupKey = `${lib}-${group}`;
                                            return (
                                                <div key={groupKey}>
                                                    <div
                                                        className="flex items-center cursor-pointer hover:text-accent-fg-strong text-fg-muted py-1"
                                                        onClick={() => toggleGroup(lib, group)}
                                                    >
                                                        {(expandedGroups[groupKey] || forceOpen) ? <ChevronDown /> : <ChevronRight />}
                                                        {group}
                                                    </div>

                                                    {/* Node Level */}
                                                    {(expandedGroups[groupKey] || forceOpen) && (
                                                        <div className="ml-4 border-l border-line pl-2 space-y-1 mt-1">
                                                            {Object.entries(nodes).map(([nodeName, nodeInfo]) => {
                                                                // A node name can exist in several groups (e.g. the
                                                                // color `mix` and the shader `mix`), so selection is
                                                                // keyed on lib + group + name.
                                                                const isSelected = selectedNode
                                                                    && selectedNode.name === nodeName
                                                                    && selectedNode.lib === lib
                                                                    && selectedNode.group === group;
                                                                // Keys come from App's stats memo: avoids recomputing
                                                                // isUndocumented (and rebuilding port tables) per keystroke.
                                                                const undoc = stats && stats.undocKeys.has(`${lib}-${group}-${nodeName}`);
                                                                const rowCls = isSelected
                                                                    ? 'bg-selection/20 text-accent-fg-strong'
                                                                    : 'text-fg-muted hover:bg-hover hover:text-fg';
                                                                return (
                                                                    <div
                                                                        key={nodeName}
                                                                        onClick={() => setSelectedNode({ lib, group, name: nodeName, info: nodeInfo })}
                                                                        className={`cursor-pointer py-1 px-2 rounded font-mono text-xs break-all ${rowCls}`}
                                                                    >
                                                                        {nodeName}
                                                                        {undoc && <span title="No docs" className="inline-block w-1.5 h-1.5 rounded-full bg-fg-faint ml-1.5 align-middle" />}
                                                                    </div>
                                                                )
                                                            })}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                    </React.Fragment>
                    )}
                    </div>
                </div>
            );
        }

        // DocsHelpDialog: the "?" Help modal. App keeps ownership of showHelp
        // state and its useEscapeToClose(...) call (least change from the
        // original single-file App); this component just receives open/onClose.
        const HELP_LIST = 'list-disc pl-5 space-y-1.5 marker:text-fg-faint';
        function DocsHelpDialog({ open, onClose, removedNodes }) {
            if (!open) return null;
            const helpVersion = window.MTLX_HEADER_VERSION || (window.MtlxAssets && window.MtlxAssets.MTLX_TAG) || '';
            // Help popup: click-outside or Esc closes. Rendered via a portal
            // directly under <body>, so a transformed/filtered ancestor can't
            // hijack position:fixed's containing block and break the overlay.
            return ReactDOM.createPortal(
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-scrim/85"
                    onClick={onClose}
                    role="dialog"
                    aria-modal="true"
                    aria-label="Help"
                >
                    <div
                        className="bg-surface-raised border border-line rounded-lg shadow-xl max-w-xl w-full max-h-[85vh] overflow-y-auto custom-scrollbar p-5 sm:p-6"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-start justify-between gap-4 mb-3">
                            <h2 className="text-lg font-semibold text-fg">How to use the Node Library</h2>
                            <button
                                onClick={onClose}
                                title="Close (Esc)"
                                className="text-fg-muted hover:text-fg-soft text-xl leading-none px-1"
                                aria-label="Close help"
                            >
                                &times;
                            </button>
                        </div>
                        <div className="space-y-3 text-sm text-fg-secondary">
                            <p>
                                A reference for every node in the MaterialX {helpVersion} libraries. Descriptions
                                and port tables come from the official specification; types, defaults, UI hints
                                and implementations come from the library node definitions. The same pages open
                                from the Graph Editor and from VS Code hovers.
                            </p>
                            <div>
                                <div className="font-semibold text-fg mb-1">Finding a node</div>
                                <ul className={HELP_LIST}>
                                    <li>The left panel groups nodes by library, then node group. <span className="text-fg">All</span>, <span className="text-fg">Docs</span> and <span className="text-fg">No docs</span> switch between every node, nodes with a specification entry, and nodes without one (marked with a gray dot).</li>
                                    <li>The search box matches node names, port names and descriptions. Results are ranked in that order, and each one says why it matched. With several words, nodes matching every word in any order follow the exact-phrase matches. The button beside it expands or collapses every group.</li>
                                    <li><span className="text-fg">Inputs</span> and <span className="text-fg">Outputs</span> keep nodes with a signature that takes or returns a type. Typing <code>in:color3</code> or <code>out:float</code> in the search box does the same and combines with a text search.</li>
                                    <li><span className="text-fg">New in</span> keeps nodes that first appear in a MaterialX version, <span className="text-fg">Changed in</span> nodes whose definitions changed in it. Both combine with the search and the other filters.</li>
                                    <li><span className="text-fg">Filter by file</span> narrows the tree to the nodes used in the .mtlx files you pick (in VS Code, use the Filter Node Docs by Current File command).</li>
                                    <li>Every node has its own link, <code>#/library/group/node</code>; <span className="text-fg">Copy link</span> copies it (not shown in VS Code or the desktop app).</li>
                                </ul>
                            </div>
                            <div>
                                <div className="font-semibold text-fg mb-1">Reading a node</div>
                                <ul className={HELP_LIST}>
                                    <li><span className="text-fg">Related</span>, at the bottom of the page, links nearby nodes grouped by reason, each with a one-line summary: the <span className="text-fg">2D/3D variant</span>; the <span className="text-fg">Same family</span>, from hand-picked families (such as image, tiledimage and hextiledimage) with the closest siblings first, plus tiled shape variants; up to two nodes <span className="text-fg">Nearby in the specification</span> when the node has no family and its specification section has four nodes or fewer; nodes <span className="text-fg">Often connected</span> to this one in at least three example materials (common utility nodes such as add, multiply and mix left out); hand-picked nodes it is <span className="text-fg">Used with</span>; and the shading models a model <span className="text-fg">Translates to/from</span>.</li>
                                    <li><span className="text-fg">Signature</span> picks one of the node's type signatures, and <span className="text-fg">Version</span> one of its nodedef versions (same ports, different defaults). The tables and the preview follow the choice.</li>
                                    <li>Port tables list inputs and outputs with type, default and valid values, each with its description below. Color defaults show a swatch in sRGB, with a second half over a checkerboard for the alpha of color4; hover it for the raw linear value. Tabs such as <span className="text-fg">Base</span> or <span className="text-fg">Coat</span> come from the library's UI folders; other long tables show their first ports and a button for the rest. A search result that matched a port opens the page with that port showing.</li>
                                    <li>Hover a range to see whether it comes from the specification or the library nodedef. A <span className="text-fg">soft limit</span> is the range of an editor's slider: values beyond it are allowed. Neither limit clamps the shader.</li>
                                    <li>Nodes without a specification entry get tables generated from their nodedefs, with a notice saying so.</li>
                                    <li>Terms with a dotted underline, such as BSDF or nodedef, show a short definition and the specification section it comes from on hover or keyboard focus.</li>
                                    <li><span className="text-fg">Implementations</span> shows which shading languages implement the selected signature. <span className="text-fg">View implementation</span> shows the node graph behind it, or for nodes written in code, the source for each shading language, with copy and download. <span className="text-fg">Official spec</span> opens the node's entry on GitHub.</li>
                                    <li><span className="text-fg">Copy XML</span> copies a node element for the selected signature and version, with every input set to its default value, ready to paste into a .mtlx document.</li>
                                    <li>Shading model pages (standard_surface, open_pbr_surface, gltf_pbr, UsdPreviewSurface) have a <span className="text-fg">Translating to/from other models</span> section for each library translation graph: what is <span className="text-fg">Not carried over</span> (inputs the translation drops or leaves at their defaults), each <span className="text-fg">Computed</span> output as a formula read off the graph (or "complex" with the inputs it uses), <span className="text-fg">Fixed values</span>, and the inputs <span className="text-fg">Renamed or passed through</span>. Comments from the library graph appear next to the outputs they describe. <span className="text-fg">Try it</span> sets the source parameters and shows the translated values, evaluated on the page from the same formulas. <span className="text-fg">View graph</span> opens the graph.</li>
                                    <li><span className="text-fg">History</span> lists what changed per MaterialX version, newest first, comparing the library files from 1.38.0 on (not the specification text, so wording changes in the spec do not appear). It covers signatures added, removed or renamed; ports added or removed; port types, defaults, uniform and enum values; display names (uiname), folders (uifolder) and UI hints (uimin, uimax, uisoftmin, uisoftmax, uistep, uiadvanced, uivisible); nodegroup, nodedef version and deprecation. It also flags implementation changes: a nodegraph's node types, connections and values (internal node names and layout ignored), and each shading language's source code (comments and whitespace ignored), with links to compare the file on GitHub. Each version opens the defining file on GitHub at that release. A <span className="text-fg">New in</span> badge marks a node or signature added after 1.38.0.</li>
                                    {removedNodes && removedNodes.length > 0 && (
                                        <li>Nodes removed from the library since 1.38.0 have no page here: {removedNodes.map((r, i) => (
                                            <React.Fragment key={r.node}>{i ? ', ' : ''}<code className="font-mono text-fg-soft">{r.node}</code> (last in {r.last})</React.Fragment>
                                        ))}.</li>
                                    )}
                                    <li><span className="text-fg">Used in example materials</span> shows up to six of the example materials that use the node as cards with their gallery thumbnails (Show all lists the rest), with buttons to open each one in the Viewer or the Graph Editor (not in VS Code).</li>
                                </ul>
                            </div>
                            <div>
                                <div className="font-semibold text-fg mb-1">3D preview</div>
                                <ul className={HELP_LIST}>
                                    <li>Most nodes render live: drag to orbit, scroll to zoom. The viewport buttons change the geometry and background, pause the rotation, save a PNG and go full screen.</li>
                                    <li>Editing a value in <span className="text-fg">Parameters</span> updates the preview. <span className="text-fg">Download .mtlx</span> saves the node with your values, <span className="text-fg">Send to Editor</span> opens it in the Graph Editor (not in VS Code), and <span className="text-fg">Reset</span> restores the defaults.</li>
                                    <li>The cube button at the top of the left panel turns every preview off or on, to save resources on slow machines.</li>
                                </ul>
                            </div>
                            <p className="text-fg-muted">
                                Something broken or missing? Report it on the{' '}
                                <a
                                    href={window.SITE_LINKS.issues}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-accent-fg hover:text-accent-fg-strong underline decoration-accent-wash/40"
                                >Feedback &amp; Issues</a>{' '}
                                page.
                            </p>
                        </div>
                    </div>
                </div>,
                document.body
            );
        }

        // ---- public API ----
        Object.assign(window, {
            DocsSidebar, DocsHelpDialog,
        });
