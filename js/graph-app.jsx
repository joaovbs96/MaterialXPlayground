// js/graph-app.jsx — node graph editor's top-level view (NodeGraphApp),
// lazy-loaded by js/shell.jsx as the graph view's `app` bundle (see
// VIEW_DEPS.graph). Uses the same literal \uXXXX escape-text convention
// as the rest of the codebase — do not normalize these.
// Holds only NodeGraphApp; the model/layout/style/node-card/preview/
// catalog/dialogs/panels pieces it used to define now live in
// js/graph/{model,style,node-component,preview,catalog,dialogs,panels}.jsx
// as window globals, loaded first (js/shell.jsx VIEW_DEPS.graph).

        // node-graph — drag & drop a MaterialX document (file, folder, or
        // zip; xi:includes resolve) and view it as an interactive React
        // Flow graph built from the real parsed doc, not by regexing XML.

        const RF = window.ReactFlow;
        const ReactFlowComp = RF.ReactFlow || RF.default;
        const { Background, MiniMap, Panel, Handle, Position, MarkerType } = RF;
        // Rendered inside <ReactFlow> to reach its internal store (nodesSelectionActive).
        const RfStoreBridge = ({ storeRef }) => { storeRef.current = RF.useStoreApi(); return null; };

        // Port-picker popover (item 2): shown when a connection drag ends
        // on a node body (not a precise handle) so the user can pick which
        // compatible port to wire up; owns its own filter/selection state.
        const PORT_PICKER_ROW_H = 26;
        function PortPickerPopover({ portPicker, rootRef, onPick }) {
            const [q, setQ] = React.useState('');
            const [hi, setHi] = React.useState(0);
            const inputRef = React.useRef(null);
            const listRef = React.useRef(null);
            React.useEffect(() => {
                const t = setTimeout(() => { if (inputRef.current) inputRef.current.focus(); }, 0);
                return () => clearTimeout(t);
            }, []);
            const items = React.useMemo(() => {
                const s = q.trim().toLowerCase();
                const pool = portPicker.candidates;
                return s ? pool.filter((c) => c.label.toLowerCase().indexOf(s) !== -1) : pool;
            }, [portPicker.candidates, q]);
            React.useEffect(() => { setHi(0); }, [q]);
            React.useEffect(() => { // keep the highlighted row in view
                const el = listRef.current && listRef.current.children[hi];
                if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
            }, [hi, items]);
            const onKeyDown = (e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, Math.max(items.length - 1, 0))); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
                else if (e.key === 'Enter') { e.preventDefault(); if (items[hi]) onPick(items[hi]); }
                // Escape: let it bubble to the parent's window-level
                // useEscapeToClose listener — nothing to do here.
            };
            const width = 260;
            const inputH = 38, footerH = 26;
            const height = inputH + Math.min(items.length, 8) * PORT_PICKER_ROW_H + footerH;
            const flip = portPicker.y + height > window.innerHeight;
            const style = {
                position: 'fixed', zIndex: 9999, width,
                left: Math.max(4, Math.min(portPicker.x, window.innerWidth - width - 4)),
            };
            if (flip) style.bottom = Math.max(4, window.innerHeight - portPicker.y + 4);
            else style.top = portPicker.y + 4;
            return (
                <div
                    ref={rootRef}
                    onPointerDown={(e) => e.stopPropagation()}
                    style={style}
                    className="bg-surface-raised/95 backdrop-blur border border-line-strong rounded-lg shadow-2xl overflow-hidden"
                >
                    <div className="flex items-stretch border-b border-line">
                        <input
                            ref={inputRef}
                            className="flex-1 min-w-0 bg-surface-sunken px-3 py-2 text-sm font-mono text-fg placeholder-fg-subtle focus:outline-none"
                            placeholder={'Filter ports on ' + portPicker.targetName + '…'}
                            value={q}
                            spellCheck={false}
                            onChange={(e) => setQ(e.target.value)}
                            onKeyDown={onKeyDown}
                        />
                    </div>
                    <div ref={listRef} className="max-h-[300px] overflow-y-auto custom-scrollbar">
                        {!items.length && (
                            <div className="px-3 py-3 text-[11px] text-fg-subtle">No port matches {'“'}{q}{'”'}.</div>
                        )}
                        {items.map((c, i) => (
                            <button
                                key={c.label}
                                type="button"
                                onMouseEnter={() => setHi(i)}
                                onClick={() => onPick(c)}
                                className={'w-full flex items-center gap-2 px-3 py-1.5 text-left text-[12px] font-mono transition-colors '
                                    + (i === hi ? 'bg-selection/20 text-fg' : 'text-fg-secondary hover:bg-hover/60')}
                            >
                                <span className="w-2 h-2 rounded-full flex-none" style={{ background: typeColor(c.type) }} />
                                <span className="flex-1 truncate">{c.label}</span>
                                {c.connected && <span className="flex-none text-fg-subtle">(connected)</span>}
                                <span className="ml-auto flex-none text-[9px]" style={{ color: typeColor(c.type) }}>{c.type}</span>
                            </button>
                        ))}
                    </div>
                    <div className="px-3 py-1.5 border-t border-line text-[10px] text-fg-subtle">
                        {'↑↓'} select {'·'} Enter connect {'·'} Esc close
                    </div>
                </div>
            );
        }

        // Multi-session recovery browser (item 14). Copies PortPickerPopover's
        // ArrowUp/ArrowDown/Enter + scrollIntoView idiom for its session
        // list; the render column hosts one never-re-keyed MtlxGraphPreview.
        function AutosaveRestoreDialog({ offers, onRestore, onDiscard, onDiscardAll, onClose, coveredByConfirm }) {
            const [hi, setHi] = React.useState(0);
            const listRef = React.useRef(null);
            const panelRef = React.useRef(null);
            const blobCacheRef = React.useRef(new Map()); // session id -> textures map
            const tokenRef = React.useRef(0);
            const [shown, setShown] = React.useState(null); // { xml, textures, name }

            // Suspended while the discard/continue confirm sits on top of
            // this dialog, so Esc there closes only that confirm.
            useEscapeToClose(onClose, !coveredByConfirm);
            // Also runs on mount. Re-focuses on Cancel too: that confirm's
            // own button just unmounted with focus, dropping it to <body>
            // and stranding this panel's arrow-key/Enter nav.
            React.useEffect(() => {
                if (!coveredByConfirm && panelRef.current) panelRef.current.focus();
            }, [coveredByConfirm]);
            React.useEffect(() => {
                if (hi >= offers.length) setHi(Math.max(0, offers.length - 1));
            }, [offers.length, hi]);
            React.useEffect(() => { // keep the highlighted row in view
                const el = listRef.current && listRef.current.children[hi];
                if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
            }, [hi]);

            // Loads the highlighted offer's textures, cached per session
            // id; a stale resolve (highlight moved on) is dropped, keeping
            // the PREVIOUS `shown` so the viewer is never loaded twice.
            React.useEffect(() => {
                const record = offers[hi];
                if (!record) return;
                const cache = blobCacheRef.current;
                if (cache.has(record.id)) {
                    setShown({ xml: record.xml, textures: cache.get(record.id), name: record.name });
                    return;
                }
                const token = ++tokenRef.current;
                window.MtlxAutosave.getBlobs(record.id).then((blobs) => {
                    if (tokenRef.current !== token) return; // highlight moved on
                    cache.set(record.id, blobs);
                    setShown({ xml: record.xml, textures: blobs, name: record.name });
                });
            }, [hi, offers]);

            const onKeyDown = (e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, Math.max(offers.length - 1, 0))); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
                else if (e.key === 'Enter') { e.preventDefault(); if (offers[hi]) onRestore(offers[hi]); }
                // Escape: handled by the window-level useEscapeToClose above.
            };

            return (
                <div className="absolute inset-0 z-50 flex items-center justify-center bg-scrim/85">
                    <div
                        ref={panelRef}
                        tabIndex={-1}
                        onKeyDown={onKeyDown}
                        className="bg-surface-raised border border-line-strong rounded-lg shadow-2xl w-[60rem] max-w-[95%] p-4 outline-none"
                    >
                        <div className="text-sm font-semibold text-fg mb-1">Restore a previous session?</div>
                        <div className="text-[12px] text-fg-muted mb-3">
                            One or more editing sessions ended with unsaved changes. Pick one below, then restore or discard it.
                        </div>
                        <div className="flex gap-3">
                            <div ref={listRef} className="w-[13rem] flex-none max-h-80 overflow-y-auto custom-scrollbar border border-line rounded-md">
                                {offers.map((o, i) => (
                                    <button
                                        key={o.id}
                                        type="button"
                                        onClick={() => setHi(i)}
                                        className={'w-full text-left px-2 py-1.5 border-b border-line last:border-b-0 transition-colors '
                                            + (i === hi ? 'bg-selection/20 text-fg' : 'text-fg-secondary hover:bg-hover/60')}
                                    >
                                        <div className="text-[11px] font-mono truncate">{o.name || 'untitled'}</div>
                                        <div className="text-[10px] text-fg-subtle">
                                            {formatDraftAge(o.closedAt || Math.max(o.savedAt || 0, o.beat || 0))}
                                        </div>
                                    </button>
                                ))}
                            </div>
                            <div className="flex-1 min-w-0 rounded-md overflow-hidden border border-line bg-surface-sunken" style={{ height: 320 }}>
                                {shown ? (
                                    <MtlxGraphPreview
                                        xml={shown.xml}
                                        preview="right"
                                        previewTextures={shown.textures}
                                        previewName={shown.name}
                                        lazy={false}
                                        interactive={true}
                                        chrome="none"
                                        transparent={false}
                                        controls={['zoom']}
                                        autoFocus="fit"
                                        focusMinZoom={0.6}
                                        height={320}
                                    />
                                ) : (
                                    <div className="w-full h-full flex items-center justify-center text-[11px] text-fg-subtle">
                                        {'Loading preview' + '\u2026'}
                                    </div>
                                )}
                            </div>
                        </div>
                        <div className="flex flex-wrap justify-end gap-2 mt-3">
                            {offers.length > 1 && (
                                <button type="button" onClick={onDiscardAll} className={BTN_SECONDARY}>Discard all</button>
                            )}
                            <button type="button" onClick={() => offers[hi] && onDiscard(offers[hi])} className={BTN_SECONDARY}>Discard</button>
                            <button type="button" onClick={onClose} className={BTN_SECONDARY}>Not now</button>
                            <button type="button" onClick={() => offers[hi] && onRestore(offers[hi])} className={BTN_PRIMARY}>Restore</button>
                        </div>
                    </div>
                </div>
            );
        }

        // Basename of a path that may use either separator, since recent
        // paths can be Windows-style even when this UI runs cross-platform.
        function pathBasename(p) {
            const s = String(p || '');
            const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
            return i >= 0 ? s.slice(i + 1) : s;
        }

        // File > Open Recent… (item 3b): the native Open Recent submenu is
        // unreachable behind titleBarStyle 'hidden', so this dialog lists
        // the same main-process-owned recents list. List is fetched fresh
        // on every open (onOpen), never cached, since it changes on every
        // save/open elsewhere. Arrow/Enter nav copies AutosaveRestoreDialog.
        function OpenRecentDialog({ onClose, onOpen, coveredByConfirm }) {
            const [list, setList] = React.useState(null); // null while loading
            const [hi, setHi] = React.useState(0);
            const listRef = React.useRef(null);
            const panelRef = React.useRef(null);

            useEscapeToClose(onClose, !coveredByConfirm);
            React.useEffect(() => {
                if (!coveredByConfirm && panelRef.current) panelRef.current.focus();
            }, [coveredByConfirm]);
            React.useEffect(() => {
                let cancelled = false;
                if (typeof window.__mtlxGetRecents === 'function') {
                    window.__mtlxGetRecents().then((paths) => {
                        if (!cancelled) setList(Array.isArray(paths) ? paths : []);
                    }).catch(() => { if (!cancelled) setList([]); });
                } else {
                    setList([]);
                }
                return () => { cancelled = true; };
            }, []);
            React.useEffect(() => {
                const el = listRef.current && listRef.current.children[hi];
                if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
            }, [hi]);

            const onKeyDown = (e) => {
                if (!list || !list.length) return;
                if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, list.length - 1)); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
                else if (e.key === 'Enter') { e.preventDefault(); onOpen(list[hi]); }
            };

            return (
                <div className="absolute inset-0 z-50 flex items-center justify-center bg-scrim/85">
                    <div
                        ref={panelRef}
                        tabIndex={-1}
                        onKeyDown={onKeyDown}
                        className="bg-surface-raised border border-line-strong rounded-lg shadow-2xl w-[32rem] max-w-[95%] p-4 outline-none"
                    >
                        <div className="text-sm font-semibold text-fg mb-1">Open Recent</div>
                        <div className="text-[12px] text-fg-muted mb-3">
                            Pick a document you have opened or saved before.
                        </div>
                        <div ref={listRef} className="max-h-72 overflow-y-auto custom-scrollbar border border-line rounded-md">
                            {list === null && (
                                <div className="px-3 py-3 text-[11px] text-fg-subtle">{'Loading' + '…'}</div>
                            )}
                            {list && list.length === 0 && (
                                <div className="px-3 py-3 text-[11px] text-fg-subtle">No recent documents.</div>
                            )}
                            {list && list.map((p, i) => (
                                <button
                                    key={p}
                                    type="button"
                                    onClick={() => setHi(i)}
                                    onDoubleClick={() => onOpen(p)}
                                    className={'w-full text-left px-2 py-1.5 border-b border-line last:border-b-0 transition-colors '
                                        + (i === hi ? 'bg-selection/20 text-fg' : 'text-fg-secondary hover:bg-hover/60')}
                                >
                                    <div className="text-[11px] font-mono truncate">{pathBasename(p)}</div>
                                    <div className="text-[10px] text-fg-subtle truncate">{p}</div>
                                </button>
                            ))}
                        </div>
                        <div className="flex flex-wrap justify-end gap-2 mt-3">
                            <button type="button" onClick={onClose} className={BTN_SECONDARY}>Cancel</button>
                            <button
                                type="button"
                                disabled={!list || !list.length}
                                onClick={() => list && list[hi] && onOpen(list[hi])}
                                className={BTN_PRIMARY}
                            >Open</button>
                        </div>
                    </div>
                </div>
            );
        }

        // GROUP_HEADER_CLASS now lives in js/shared/mtlx-ui.jsx (shared
        // with definition-panel.jsx); this file keeps using the global.

        // Right sidebar resize range and localStorage key. Max also never
        // exceeds ~70% of the editor width (see clampSidebarWidth).
        const SIDEBAR_MIN_WIDTH = 320; // narrow enough to be tidy, wide enough to read both dropdowns
        const SIDEBAR_MAX_WIDTH = 640;
        const SIDEBAR_DEFAULT_WIDTH = SIDEBAR_MIN_WIDTH; // open at the narrowest, widen by dragging
        const SIDEBAR_WIDTH_STORAGE_KEY = 'mtlxGraphSidebarWidth';
        const clampSidebarWidth = (w, editorWidth) => {
            let max = SIDEBAR_MAX_WIDTH;
            if (editorWidth) max = Math.min(max, Math.round(editorWidth * 0.7));
            if (max < SIDEBAR_MIN_WIDTH) max = SIDEBAR_MIN_WIDTH;
            const n = isFinite(w) ? w : SIDEBAR_DEFAULT_WIDTH;
            return Math.min(max, Math.max(SIDEBAR_MIN_WIDTH, n));
        };

        // Left sidebar (the node list): same resize/persistence shape as
        // the right one, its own range and storage keys.
        // The minimum keeps the type filter, the sort dropdown and the
        // direction button on one row without clipping (see scope-list.jsx).
        const LEFT_SIDEBAR_MIN_WIDTH = 336;
        const LEFT_SIDEBAR_MAX_WIDTH = 480;
        const LEFT_SIDEBAR_DEFAULT_WIDTH = 352;
        const LEFT_SIDEBAR_WIDTH_STORAGE_KEY = 'mtlxGraphLeftSidebarWidth';
        const LEFT_SIDEBAR_OPEN_STORAGE_KEY = 'mtlxGraphLeftSidebarOpen';
        const clampLeftSidebarWidth = (w, editorWidth) => {
            let max = LEFT_SIDEBAR_MAX_WIDTH;
            if (editorWidth) max = Math.min(max, Math.round(editorWidth * 0.4));
            if (max < LEFT_SIDEBAR_MIN_WIDTH) max = LEFT_SIDEBAR_MIN_WIDTH;
            const n = isFinite(w) ? w : LEFT_SIDEBAR_DEFAULT_WIDTH;
            return Math.min(max, Math.max(LEFT_SIDEBAR_MIN_WIDTH, n));
        };
        // The code view's open state (its width is kept by
        // js/graph/code-view.jsx itself).
        const CODE_VIEW_OPEN_STORAGE_KEY = 'mtlxGraphCodeViewOpen';
        // Bottom bar: the open tab ('' = collapsed, 'issues', 'compat', 'disclaimer') and the
        // Version compatibility target ('' = none chosen).
        const BOTTOM_TAB_STORAGE_KEY = 'mtlxGraphBottomTab';
        const ISSUES_OPEN_STORAGE_KEY = 'mtlxGraphIssuesOpen'; // pre-tab key, read once as a fallback
        const CHECK_AGAINST_STORAGE_KEY = 'mtlxGraphCheckAgainst';
        const CHECK_AGAINST_TIP = 'Lists anything in this graph that the chosen MaterialX version can\'t load. Your file isn\'t changed.';
        const ISSUE_ICON = { error: ['alert-triangle', 'text-error-text'], warning: ['alert-triangle', 'text-warning-text'], note: ['info-circle', 'text-fg-subtle'] };
        // One bar along the bottom of the canvas column (IDE panel tabs): Issues, Version compatibility and the
        // site Disclaimer, in every host. It runs on under the 6 px resize handles beside it, to the sidebars' borders.
        const BOTTOM_PANEL_BLEED = 6;
        const BOTTOM_TABS = ['issues', 'compat', 'disclaimer'];
        function GraphBottomPanel({ issues, compat, tab, onTab, onReveal, versions, versionsPending, docVersion, target, onTarget, disclaimerHtml, bleedLeft, bleedRight }) {
            const hasIssues = !!issues;
            const shown = BOTTOM_TABS.includes(tab) && (tab !== 'disclaimer' || disclaimerHtml) ? tab : '';
            const lastRef = React.useRef(shown || 'issues');
            if (shown) lastRef.current = shown;
            const reopen = lastRef.current !== 'disclaimer' || disclaimerHtml ? lastRef.current : 'issues';
            const D = window.MtlxGraphDiagnostics;
            const c = hasIssues ? D.counts(issues) : null;
            const compatList = hasIssues && compat && compat.version === target && compat.list && !compat.failed ? compat.list : null;
            const cc = compatList ? D.counts(compatList) : null;
            const noOtherVersion = !versionsPending && (!versions || versions.length === 0);
            const chip = (sev, n, probe) => (n > 0 ? (
                <span key={sev} data-issue-count={probe ? undefined : sev} className={'inline-flex items-center gap-0.5 text-[11px] ' + ISSUE_ICON[sev][1]}>
                    <MtlxIcon name={ISSUE_ICON[sev][0]} className="w-3 h-3" />{n}
                </span>
            ) : null);
            const chips = (k, probe) => k && <React.Fragment>{chip('error', k.errors, probe)}{chip('warning', k.warnings, probe)}{chip('note', k.notes, probe)}</React.Fragment>;
            // The tab row's own width picks the compat label: full, "Compatibility", then its badge alone.
            // An unseen copy of the tabs measures each variant, so the choice follows the row, not the window.
            const rowRef = React.useRef(null);
            const probeRef = React.useRef(null);
            const [fit, setFit] = React.useState('full');
            React.useLayoutEffect(() => {
                const row = rowRef.current, probe = probeRef.current;
                if (!row || !probe || typeof ResizeObserver !== 'function') return undefined;
                const measure = () => {
                    const w = (k) => { const el = probe.querySelector('[data-tab-probe="' + k + '"]'); return el ? el.offsetWidth : 0; };
                    const gap = 4;
                    const rest = w('issues') + gap + (disclaimerHtml ? w('disclaimer') + gap : 0);
                    const room = row.clientWidth;
                    const next = rest + w('full') <= room ? 'full' : rest + w('short') <= room ? 'short' : 'badge';
                    setFit((f) => (f === next ? f : next));
                };
                const ro = new ResizeObserver(measure);
                ro.observe(row);
                ro.observe(probe);
                measure();
                return () => ro.disconnect();
            }, [!!disclaimerHtml]);
            const COMPAT_NAME = 'Version compatibility';
            const compatLabel = fit === 'full' ? COMPAT_NAME : fit === 'short' ? 'Compatibility' : null;
            const tabProbe = (k, label, extra) => (
                <span key={k} data-tab-probe={k} className="flex-none flex items-center gap-1.5 px-2 text-[12px]">
                    {label && <span>{label}</span>}{extra}
                </span>
            );
            const tabButton = (id, label, extra, more, cls, name) => (
                <button key={id} type="button" role="tab" aria-selected={shown === id} data-bottom-tab={id} {...more}
                    onClick={() => onTab(shown === id ? '' : id)}
                    title={shown === id ? 'Hide ' + (name || label) : 'Show ' + (name || label)}
                    className={'relative flex-none h-full flex items-center gap-1.5 px-2 text-[12px] transition-colors '
                        + (shown === id ? 'text-fg' : 'text-fg-secondary hover:text-fg') + (cls ? ' ' + cls : '')}>
                    {label && <span>{label}</span>}
                    {extra}
                    {shown === id && <span aria-hidden="true" className="absolute left-1 right-1 bottom-0 h-0.5 rounded-full bg-accent-base" />}
                </button>
            );
            // Panel texts never truncate: they wrap, breaking long paths anywhere if they must.
            const WRAP = { overflowWrap: 'anywhere' };
            const message = (text, more) => <div className="px-2 py-1 text-[12px] leading-4 text-fg-subtle" style={WRAP} {...more}>{text}</div>;
            // Hanging indent: icon, node and scope sit on the first line, the message wraps in the width left.
            const issueRows = (list) => list.map((i, k) => (
                <button key={k} type="button" data-issue-row={i.severity}
                    className={'w-full flex items-start gap-2 px-2 py-1 rounded text-[12px] leading-4 text-left transition-colors text-fg-secondary hover:bg-hover/60 '
                        + (i.id ? '' : 'cursor-default')}
                    onClick={() => { if (i.id) onReveal(i); }}>
                    <MtlxIcon name={ISSUE_ICON[i.severity][0]} className={'w-3 h-3 mt-0.5 flex-none ' + ISSUE_ICON[i.severity][1]} />
                    {i.node && <span className="flex-none text-fg" style={{ maxWidth: '40%', ...WRAP }} data-issue-node>{i.node}</span>}
                    {i.scope && <span className="flex-none text-[10px] text-fg-subtle" data-issue-scope>{i.scope}</span>}
                    <span className="flex-1 min-w-0" style={WRAP} data-issue-message>{i.message}</span>
                </button>
            ));
            let compatBody;
            if (versionsPending && !target) compatBody = message('Looking for other MaterialX versions in this build...');
            else if (noOtherVersion) compatBody = message('This build includes no MaterialX version other than ' + docVersion + ', the one this document uses, so there is nothing to check it against. The web Playground can check against older versions.', { 'data-compat-state': 'unavailable' });
            else if (!target) compatBody = message('Pick a MaterialX version to check this document against.', { 'data-compat-state': 'none' });
            else if (!hasIssues) compatBody = message('Open a document to check it.', { 'data-compat-state': 'no-document' });
            else if (compat && compat.version === target && compat.failed) compatBody = message('Couldn\'t load MaterialX ' + target + ' to check against it.', { 'data-compat-state': 'failed' });
            else if (!compatList) compatBody = message('Checking against MaterialX ' + target + '...', { 'data-compat-state': 'loading' });
            else if (compatList.length === 0) compatBody = message('Compatible: no issues in MaterialX ' + target + '.', { 'data-compat-state': 'compatible' });
            else compatBody = issueRows(compatList);
            return (
                <div id="mtlx-graph-issues" data-open={shown === 'issues' ? 'true' : 'false'} data-bottom-open={shown || 'none'}
                    className="relative z-10 flex-none min-w-0 flex flex-col bg-chrome/70 border-t border-line-strong font-mono"
                    style={{ marginLeft: bleedLeft ? -BOTTOM_PANEL_BLEED : 0, marginRight: bleedRight ? -BOTTOM_PANEL_BLEED : 0 }}>
                    <div ref={probeRef} aria-hidden="true" className="flex items-center gap-1 font-mono"
                        style={{ position: 'absolute', left: 0, top: 0, width: 'max-content', visibility: 'hidden', pointerEvents: 'none' }}>
                        {tabProbe('issues', 'Issues', chips(c, true))}
                        {tabProbe('full', COMPAT_NAME, chips(cc, true))}
                        {tabProbe('short', 'Compatibility', chips(cc, true))}
                        {disclaimerHtml && tabProbe('disclaimer', 'Disclaimer', null)}
                    </div>
                    <div className="flex items-center gap-1 px-2 h-7 min-w-0">
                        <div ref={rowRef} role="tablist" className="flex-1 min-w-0 h-full flex items-center gap-1 overflow-hidden">
                            {tabButton('issues', 'Issues', chips(c), { 'data-issues-toggle': true })}
                            {tabButton('compat', compatLabel,
                                compatLabel || (cc && cc.errors + cc.warnings + cc.notes > 0) ? chips(cc) : <MtlxIcon name="compare" className="w-3.5 h-3.5" />,
                                { 'data-tab-fit': fit, 'aria-label': compatLabel === COMPAT_NAME ? undefined : COMPAT_NAME }, null, COMPAT_NAME)}
                            {disclaimerHtml && tabButton('disclaimer', 'Disclaimer', null, null, 'ml-auto')}
                        </div>
                        <button type="button" onClick={() => onTab(shown ? '' : reopen)} data-bottom-chevron
                            title={shown ? 'Collapse the panel' : 'Expand the panel'}
                            className="flex-none w-6 h-6 flex items-center justify-center rounded text-fg-secondary hover:bg-hover hover:text-fg transition-colors">
                            <MtlxIcon name={shown ? 'chevron-down' : 'chevron-up'} className="w-3.5 h-3.5" />
                        </button>
                    </div>
                    {shown === 'issues' && (
                        <div role="tabpanel" className="overflow-y-auto custom-scrollbar border-t border-line px-2 py-1" style={{ height: 160 }} data-issues-list>
                            {(!hasIssues || issues.length === 0) && message(hasIssues ? 'No issues.' : 'Open a document to check it.')}
                            {hasIssues && issueRows(issues)}
                        </div>
                    )}
                    {shown === 'compat' && (
                        <div role="tabpanel" className="flex flex-col border-t border-line" style={{ height: 160 }} data-compat-panel>
                            {!noOtherVersion && !(versionsPending && !target) && (
                                <div className="flex-none flex flex-wrap items-center gap-x-1.5 gap-y-1 min-w-0 px-4 pt-1.5 pb-1" data-issues-check title={CHECK_AGAINST_TIP}>
                                    <span className="flex-none whitespace-nowrap text-[11px] text-fg-subtle" data-check-label>Check against:</span>
                                    <MtlxSelect
                                        value={target}
                                        options={(versions || []).map((v) => ({ value: v, label: 'MaterialX ' + v }))}
                                        emptyOption="No version"
                                        defValue={null}
                                        onChange={(v) => onTarget(v || '')}
                                        commitFocus="none"
                                        title={CHECK_AGAINST_TIP}
                                        ariaLabel="Check against"
                                        size="sm"
                                    />
                                </div>
                            )}
                            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-2 py-1" data-compat-list>{compatBody}</div>
                        </div>
                    )}
                    {shown === 'disclaimer' && (
                        // Same source and paragraph classes as the site footer (js/site-header.js), left-aligned here.
                        <div role="tabpanel" className="overflow-y-auto custom-scrollbar border-t border-line font-sans" style={{ height: 160 }} data-bottom-disclaimer>
                            <div className="mtlx-footer-inner" style={{ maxWidth: 'none', margin: 0 }} dangerouslySetInnerHTML={{ __html: disclaimerHtml }} />
                        </div>
                    )}
                </div>
            );
        }
        // What of a document's XML its decompiled code depends on: without
        // code nodes' own code (left out of the decompile), positions (not
        // in the code) and formatting.
        const slxDocKey = (xml) => withoutSlxSources(xml)
            .replace(/\s(?:xpos|ypos)="[^"]*"/g, '').replace(/\s+/g, ' ').replace(/> </g, '><');

        // Relative-age copy for the crash-recovery modal (item 14),
        // e.g. "5 min ago", "2 h ago", "yesterday". No component state
        // needed, so it lives at module scope like the pieces above.
        function formatDraftAge(ts) {
            if (!ts) return 'a while ago';
            const mins = Math.max(0, Math.round((Date.now() - ts) / 60000));
            if (mins < 1) return 'just now';
            if (mins < 60) return mins + ' min ago';
            const hours = Math.round(mins / 60);
            if (hours < 24) return hours + ' h ago';
            if (hours < 48) return 'yesterday';
            return Math.round(hours / 24) + ' days ago';
        }

        // ---- App ---------------------------------------------------------------

        function NodeGraphApp({ active = true } = {}) {
            useMtlxTheme(); // re-render so React Flow color props resolve again
            // True when hosted in the VS Code extension's webview (set by
            // its bootstrap before any script runs); bound to a single
            // opened .mtlx file, so browser-only affordances are hidden.
            const IN_VSCODE = !!window.__MTLX_VSCODE__;
            // True when hosted in the Electron desktop shell (set by its
            // preload before any script runs). Unlike VS Code, this keeps
            // autosave, file-drop and the in-app File menu.
            const IN_ELECTRON = !!window.__MTLX_ELECTRON__;
            const [fileMap, setFileMap] = React.useState({});
            const fileMapRef = React.useRef({});
            const [mtlxPaths, setMtlxPaths] = React.useState([]);
            const [chosenMtlx, setChosenMtlx] = React.useState(null);
            const [parsed, setParsed] = React.useState(null); // { mx, doc, nodegraphs, label }
            // View-only mode: set when the current document arrived via a
            // handoff flagged readOnly (e.g. a Scene Viewer material), and
            // cleared by New Document, Open, an unflagged handoff, or the
            // VS Code host document. docReadOnlySource names the origin
            // for the banner (a scene file name).
            const [docReadOnly, setDocReadOnly] = React.useState(false);
            // "Opened as 1.38, upgraded to 1.39" bar: { from, to } or null; Dismiss holds until the next load.
            const [upgradeNotice, setUpgradeNotice] = React.useState(null);
            const upgradeDismissedRef = React.useRef(false);
            const noteUpgrade = (p) => setUpgradeNotice(p && p.upgradedFrom && !upgradeDismissedRef.current ? { from: p.upgradedFrom, to: p.upgradedTo } : null);
            const [docReadOnlySource, setDocReadOnlySource] = React.useState('');
            const docReadOnlyRef = React.useRef(false);
            docReadOnlyRef.current = docReadOnly;
            // .mxsl provenance for the file map: {compiledMtlxKey: {source,
            // filename, files}}, populated by expandMxsl() in ingest() (see
            // mxslc-engine.js). filename is the as-dropped .mxsl path
            // (before it was re-keyed to compiledMtlxKey). mxslOriginFor()
            // looks one path up; mxslOriginal mirrors it for the CURRENTLY
            // loaded document (set only at loadDocument()'s choke point),
            // which the ShadingLanguageX export target's "Original" and
            // the code view read.
            const mxslOriginalsRef = React.useRef({});
            const mxslOriginFor = (path) => (path && Object.prototype.hasOwnProperty.call(mxslOriginalsRef.current, path)
                ? { path, ...mxslOriginalsRef.current[path] } : null);
            const [mxslOriginal, setMxslOriginal] = React.useState(null); // { path, source, filename, files } | null
            const [scope, setScope] = React.useState('');     // '' = document root
            const [flow, setFlow] = React.useState({ nodes: [], edges: [] });
            // Live mirror, so a rebuild triggered from a ref-held handler
            // (the keybinds) still reads THIS render's cards.
            const flowRef = React.useRef(flow);
            flowRef.current = flow;
            // Backdrops are drawn as 'backdrop' React Flow nodes kept apart from flow.nodes, so every handler
            // that walks the cards keeps seeing real elements only. Geometry is in position units (240 px).
            const [bdState, setBdState] = React.useState([]);
            const bdStateRef = React.useRef(bdState);
            bdStateRef.current = bdState;
            // Cards hidden inside minimized boxes and the edge ids redrawn to a box (see bdCollapse below).
            const BD_NO_IDS = React.useMemo(() => new Set(), []);
            const bdHiddenRef = React.useRef(BD_NO_IDS);
            const bdReroutedRef = React.useRef(BD_NO_IDS);
            const [bdRev, setBdRev] = React.useState(0);
            const [bdEditing, setBdEditing] = React.useState(null);
            const bdEditingRef = React.useRef(null);
            // The backdrop whose note is being edited in place.
            const [bdNoteEditing, setBdNoteEditing] = React.useState(null);
            const bdBodyDblRef = React.useRef(null);
            bdEditingRef.current = bdEditing;
            const [bdHl, setBdHl] = React.useState({ t: [], l: [] });
            const bdFlashTimerRef = React.useRef(0);
            // Host select of a card hidden in a minimized box: { scope, box, id, name }, shown as a header chip. UI only.
            const [bdPeek, setBdPeek] = React.useState(null);
            const bdPeekRef = React.useRef(null);
            bdPeekRef.current = bdPeek;
            // The flash bdPeekAt started, cleared with the peek so a glow never outlives it.
            const peekFlashRef = React.useRef(null);
            const bdApiRef = React.useRef({});
            const bdDragRef = React.useRef(null);
            const bdPendingSelRef = React.useRef(null);
            // The scope whose backdrops bdState was last read from (revealCard waits for it after a scope change).
            const bdLoadedScopeRef = React.useRef(null);
            const bdFreshRef = React.useRef(null);
            const boxSelectingRef = React.useRef(false);
            const lastPointerRef = React.useRef(null);
            const bdDocFieldRef = React.useRef(null);
            // Snapshot each card's input-visibility mode before a rebuild.
            // Local actions must not reset the others to the global mode;
            // only the explicit global toggle (setAllPorts) may do that.
            // Undo/redo re-parses and replaces `parsed`, which runs the scope
            // rebuild effect below — a fresh build from the GLOBAL mode. This
            // carries the per-node modes across that one hop. restoringRef is
            // already false by the time the effect runs, hence its own ref.
            const restorePortModesRef = React.useRef(null);
            const capturePortModes = () => {
                const map = {};
                (flowRef.current.nodes || []).forEach((n) => {
                    if (n.data && n.data.portMode) map[n.id] = n.data.portMode;
                });
                return map;
            };
            const [status, setStatus] = React.useState('Loading the default document…');
            const [error, setError] = React.useState(null);
            const [dragOver, setDragOver] = React.useState(false);
            const [busy, setBusy] = React.useState(false);
            // Optimistic overlay for scope transitions (can take a beat on
            // a big graph): set by changeScope(), cleared at the flow-
            // rebuild effect's end. Separate from `busy` (doc load/import).
            const [scopeBusy, setScopeBusy] = React.useState(false);
            // Busy overlay for heavy doc-mutating keyboard actions (Ctrl+G
            // encapsulate, deleting a nodegraph): a label string while
            // deferred via the same double-rAF idiom as changeScope, else null.
            const [actionBusy, setActionBusy] = React.useState(null);
            // Compact-mode threshold (below Tailwind's `md` breakpoint):
            // drives HUD label hiding, auto-collapse, and minimap
            // suppression; declared above panel states, which read it.
            const narrow = useNarrowPane();
            // The type-color legend (bottom left) can be collapsed to a chip.
            const [legendOpen, setLegendOpen] = React.useState(!narrow);
            // Legend "+" toggle: show every known TYPE_COLORS entry, not just
            // the types present in the current scope.
            const [legendShowAll, setLegendShowAll] = React.useState(false);
            // MiniMap visibility toggle (bottom right). Plain ephemeral
            // state, unlike paramsOpen/legendOpen — narrow mode already
            // hides the minimap outright, so nothing needs preserving.
            const [minimapOpen, setMinimapOpen] = React.useState(true);
            // Node input display: 'authored' ("set") or 'all'. The global
            // mode seeds every rebuild; individual nodes toggle in place via
            // their corner +/− badge.
            const [globalPorts, setGlobalPorts] = React.useState('authored');
            const globalPortsRef = React.useRef('authored');
            globalPortsRef.current = globalPorts;
            // Parameter panel (right): the clicked node's id, and whether the
            // panel is expanded or collapsed to a chip.
            const [selectedId, setSelectedId] = React.useState(null);
            // Click-to-edit node/graph/interface/output name in the panel
            // header. Draft text lives here; reset whenever the displayed
            // element changes so a stale edit never leaks onto another node.
            const [nameEditing, setNameEditing] = React.useState(false);
            const [nameDraft, setNameDraft] = React.useState('');
            // The selected EDGE (single selection, mutually exclusive with
            // the node selection) — Delete disconnects it.
            const [selectedEdgeId, setSelectedEdgeId] = React.useState(null);
            // Box-selected edges (geometric hit test on the selection
            // rect — see onSelectionEnd). Coexists with node selection:
            // a box over nodes AND edges selects both. Click selection
            // stays exclusive via selectedEdgeId.
            const [selectedEdgeIds, setSelectedEdgeIds] = React.useState([]);
            const [paramsOpen, setParamsOpen] = React.useState(!narrow);
            // Right sidebar width in px, resizable by dragging its left
            // edge. Seeded from localStorage and re-validated against
            // clampSidebarWidth so a stale/corrupt value can't break layout.
            const [sidebarWidth, setSidebarWidth] = React.useState(() => {
                let stored = NaN;
                try {
                    stored = parseFloat(window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY));
                } catch (e) { /* private mode / storage disabled */ }
                return clampSidebarWidth(stored);
            });
            // Left sidebar (node list): open state and width, both seeded
            // from localStorage the same way the right sidebar is.
            const [leftOpen, setLeftOpen] = React.useState(() => {
                try {
                    const stored = window.localStorage.getItem(LEFT_SIDEBAR_OPEN_STORAGE_KEY);
                    if (stored === 'true') return true;
                    if (stored === 'false') return false;
                } catch (e) { /* private mode / storage disabled */ }
                return !narrow;
            });
            const [leftWidth, setLeftWidth] = React.useState(() => {
                let stored = NaN;
                try {
                    stored = parseFloat(window.localStorage.getItem(LEFT_SIDEBAR_WIDTH_STORAGE_KEY));
                } catch (e) { /* private mode / storage disabled */ }
                return clampLeftSidebarWidth(stored);
            });
            React.useEffect(() => {
                try { window.localStorage.setItem(LEFT_SIDEBAR_OPEN_STORAGE_KEY, String(leftOpen)); } catch (e) { /* private mode */ }
            }, [leftOpen]);
            // ShadingLanguageX code view (js/graph/code-view.jsx), docked at
            // the far left, before the node list. Browser-only like the
            // rest of the .mxsl support: vendor/mxslc/ isn't packaged in
            // the .vsix (see .vscodeignore). Open state persists like
            // leftOpen's; the panel persists its own width.
            const CODE_VIEW_ON = !IN_VSCODE;
            const [codeViewOpen, setCodeViewOpen] = React.useState(() => {
                try { return window.localStorage.getItem(CODE_VIEW_OPEN_STORAGE_KEY) === 'true'; } catch (e) { return false; }
            });
            React.useEffect(() => {
                try { window.localStorage.setItem(CODE_VIEW_OPEN_STORAGE_KEY, String(codeViewOpen)); } catch (e) { /* private mode */ }
            }, [codeViewOpen]);
            // The code lives here, not in the panel, so hiding the panel
            // never loses an uncompiled edit. null = not decompiled yet for
            // the current document (the auto-decompile effect fills it in).
            const [slxCode, setSlxCode] = React.useState(null);
            // The text as of the last successful compile/decompile: the
            // panel flags "modified" while slxCode differs from it.
            const [slxBaseline, setSlxBaseline] = React.useState(null);
            // The document as the code was last compiled from or decompiled
            // (slxDocKey of its XML), and whether it has changed since, which
            // the panel flags "stale". Checked against every undo
            // snapshot and undo/redo.
            const slxSyncedKeyRef = React.useRef(null);
            const [slxDocStale, setSlxDocStale] = React.useState(false);
            const markSlxDocSynced = (xml) => {
                slxSyncedKeyRef.current = xml == null ? null : slxDocKey(xml);
                setSlxDocStale(false);
            };
            const noteSlxDocXml = (xml) => {
                if (slxSyncedKeyRef.current != null) setSlxDocStale(slxDocKey(xml) !== slxSyncedKeyRef.current);
            };
            const [slxBusy, setSlxBusy] = React.useState(null); // 'compile' | 'decompile' | null
            const [slxMessage, setSlxMessage] = React.useState(null); // { kind: 'ok' | 'error', text, source? } | null (see SlxCodeView)
            // Monotonic run id: a compile/decompile resolving after a newer
            // one started (or after a different document loaded) is dropped.
            const slxRunRef = React.useRef(0);
            // The latest code and baseline, for decompileToCodeView's
            // async tail.
            const slxStateRef = React.useRef(null);
            slxStateRef.current = { code: slxCode, baseline: slxBaseline };
            // The code view editor's API (SlxCodeEditor's apiRef).
            const slxEditorRef = React.useRef(null);
            // What the last Decompile replaced, while it can still be undone
            // in the editor: { before, beforeBaseline, after }. Undoing it
            // (or redoing it) brings the matching baseline back too, so
            // "modified" reads as it did. A compile makes it stale.
            const slxDecompileRef = React.useRef(null);
            // While a code node's graph is open (js/graph/slx-node.jsx) the
            // code view shows that node's code instead, and its Compile and
            // Decompile work on the node alone: { name, code, baseline (the
            // node's own code), busy, message }. The document's code above
            // waits as it was until the view is back on the document.
            const [slxNodeView, setSlxNodeView] = React.useState(null);
            const slxNodeViewRef = React.useRef(null);
            slxNodeViewRef.current = slxNodeView;
            const slxNodeRunRef = React.useRef(0);
            // Called when a DIFFERENT document loads (loadDocument,
            // newDocument): the old code no longer describes the graph, so
            // it's dropped and re-decompiled. Compile and undo/redo keep it.
            // `origin`: the document's .mxsl provenance (mxslOriginFor),
            // whose as-authored source is shown instead of a decompile, and
            // describes `p`, the document as loaded.
            const resetCodeView = (origin, p) => {
                let synced = null;
                if (origin && p) { try { synced = serializeDocXml(p); } catch (e) { /* tracked from the next decompile */ } }
                markSlxDocSynced(synced);
                slxRunRef.current++;
                slxDecompileRef.current = null;
                // The textarea turns CRLF into LF anyway; the baseline
                // must match what it reports back.
                const source = origin ? origin.source.replace(/\r\n?/g, '\n') : null;
                setSlxCode(source);
                setSlxBaseline(source);
                setSlxBusy(null);
                setSlxMessage(origin ? { kind: 'ok', text: 'Loaded from ' + origin.filename + '.' } : null);
            };
            // Node list (left sidebar) filter/sort state.
            const [scopeListQuery, setScopeListQuery] = React.useState('');
            // The query the document-wide part of the list search runs on, trailing the box by 150 ms.
            const [docSearchQuery, setDocSearchQuery] = React.useState('');
            React.useEffect(() => {
                const q = scopeListQuery.trim();
                if (!q) { setDocSearchQuery(''); return undefined; }
                const t = setTimeout(() => setDocSearchQuery(q), 150);
                return () => clearTimeout(t);
            }, [scopeListQuery]);
            const [scopeListType, setScopeListType] = React.useState('');
            const [scopeListSort, setScopeListSort] = React.useState('graph');
            const [scopeListDir, setScopeListDir] = React.useState('asc');

            // The LAST node the preview showed — { scope, id } — so the
            // preview stays on it when the selection is cleared. Reset per
            // document.
            const [previewSel, setPreviewSel] = React.useState(null);
            // Tab quick-add: whether the search palette is open, and the
            // stdlib node catalog once loaded.
            const [addOpen, setAddOpen] = React.useState(false);
            // Set by the Edit menu / pane context menu's "New Node
            // Definition…" row right before opening the palette, so it
            // starts directly in that form; reset whenever the palette closes.
            const [addInitialMode, setAddInitialMode] = React.useState(null);
            // Set when the add-search palette was opened via double-
            // clicking a port dot (item 4): { mode, type } pre-filters and
            // locks AddNodeSearch's type dropdown, and drives auto-wire.
            const [portAddFilter, setPortAddFilter] = React.useState(null);
            // Port-picker popover (item 2): set when a connection drag ends
            // on a node body (not a handle) — offers every compatible port
            // instead of demanding pixel-precise aim. See onConnectEnd.
            const [portPicker, setPortPicker] = React.useState(null);
            const portPickerRef = React.useRef(null);
            // Right-click context menu: null when closed, else
            // { kind: 'node'|'edge'|'pane', x, y, nodeId?, edgeId? } in CLIENT
            // coords (same contract as portPicker). One state, one menu.
            const [ctxMenu, setCtxMenu] = React.useState(null);
            // Client point an "Add Node here" row should drop at. A ref, so it
            // survives the async catalog load without a render, like pendingConnRef.
            const addAtPointRef = React.useRef(null);
            // Keybinds reference popup ("?" button, top-right).
            const [helpOpen, setHelpOpen] = React.useState(false);
            // In-tab docs viewer (panel "?" button): { hash, fullUrl, label }
            // of the shown node, plus a separate open flag so the dialog
            // (and the inline docs App it mounts) can stay mounted-but-hidden.
            const [docsDialog, setDocsDialog] = React.useState(null);
            const [docsDialogOpen, setDocsDialogOpen] = React.useState(false);
            // View-only XML dialog ("Document" button): the XML is computed
            // once when the dialog opens (not on every render) and held here.
            const [xmlDialogOpen, setXmlDialogOpen] = React.useState(false);
            const [xmlDialogXml, setXmlDialogXml] = React.useState('');
            // validateStatus is a BACKGROUND status (docXmlRev-gated effect
            // below), not one-shot-on-open — it colors the toolbar Validate
            // button pre-click. Opening the dialog forces an immediate refresh.
            const [validateOpen, setValidateOpen] = React.useState(false);
            const [validateStatus, setValidateStatus] = React.useState(null);
            // Issues model (js/graph/diagnostics.js): background sources, the preview's build error, panel prefs.
            const [diagIssues, setDiagIssuesRaw] = React.useState([]);
            // An unchanged list keeps its identity, so a re-validation that finds the same issues renders nothing.
            const issuesKey = (list) => list.map((i) => i.severity + '|' + i.source + '|' + i.scope + '|' + i.id + '|' + i.message).join('\n');
            const setDiagIssues = (list) => setDiagIssuesRaw((prev) => (issuesKey(prev) === issuesKey(list) ? prev : list));
            // The Version compatibility tab's results: { version, list } (list null while loading, failed when
            // that version's runtime didn't load), or null with no document or no version chosen.
            const [compat, setCompatRaw] = React.useState(null);
            const setCompat = (next) => setCompatRaw((prev) => (prev && next && prev.version === next.version && !prev.failed === !next.failed
                && (prev.list && next.list ? issuesKey(prev.list) === issuesKey(next.list) : prev.list === next.list) ? prev : next));
            const [previewErr, setPreviewErr] = React.useState(null);
            const [bottomTab, setBottomTab] = React.useState(() => {
                try {
                    const t = window.localStorage.getItem(BOTTOM_TAB_STORAGE_KEY);
                    if (t !== null) return t;
                    return window.localStorage.getItem(ISSUES_OPEN_STORAGE_KEY) === 'true' ? 'issues' : '';
                } catch (e) { return ''; }
            });
            const [checkTargetRaw, setCheckTarget] = React.useState(() => {
                try { return window.localStorage.getItem(CHECK_AGAINST_STORAGE_KEY) || ''; } catch (e) { return ''; }
            });
            // Export dialog: holds { defaultName, textures } computed once
            // when opened (openExportDialog below), or null while closed —
            // same "computed once, not per render" contract as xmlDialogXml.
            const [exportDialog, setExportDialog] = React.useState(null);
            // Unified preset picker (js/shared/preset-picker.jsx), replacing
            // the old PresetsDialog (MTLX_PRESETS in js/shared/mtlx-ui.jsx).
            const [presetPickerOpen, setPresetPickerOpen] = React.useState(false);
            // Shader export dialog: holds { renderables } computed once
            // when opened (openShaderExport below), null while closed —
            // same one-shot-computed contract as exportDialog above.
            const [shaderExport, setShaderExport] = React.useState(null);
            // Kept current every render: blocks the page-wide file-drop hook
            // while the export dialog or the presets picker is open, so a
            // stray drop can't clobber the document underneath either one.
            const dropBlockedRef = React.useRef(false);
            dropBlockedRef.current = !!shaderExport || presetPickerOpen;
            // Freezes the preview panel to a specific node regardless of
            // what gets selected afterward (item 10's pin toggle) — same
            // { scope, id } shape as previewSel, reset alongside it.
            const [pinnedTarget, setPinnedTarget] = React.useState(null);
            // Session recovery browser (item 14): a queue of orphaned
            // autosave drafts (most-recent-first), all offered at once;
            // null/empty means nothing to offer right now.
            const [restoreOffer, setRestoreOffer] = React.useState(null);
            const [catalog, setCatalog] = React.useState(null);
            // Bumped on every committed edit that reached the MaterialX
            // document — the material preview regenerates from the live doc.
            const [docRev, setDocRev] = React.useState(0);
            // Document-local definitions (Tab palette, doc badge rows).
            // Recomputed on docRev so an edited/added local nodedef shows
            // up without reopening the palette.
            const docCatalog = React.useMemo(() => buildDocCatalog(parsed), [parsed, docRev]);
            // Validate source-of-truth: the exact XML text Validate checks
            // — never `parsed` itself, since serializeDocXml heals faults
            // in place and would mask exactly what Validate should catch.
            const docXmlRef = React.useRef({ xml: null, rev: 0 });
            const [docXmlRev, setDocXmlRev] = React.useState(0);
            // The ONE write path for docXmlRef, so no path can bump it
            // without waking the docXmlRev-gated validation effect. Cheap
            // by contract: callers pass text they already have.
            const noteDocXml = (xml) => {
                docXmlRef.current = { xml, rev: docXmlRef.current.rev + 1 };
                setDocXmlRev((r) => r + 1);
            };
            // Unsaved-changes tracking, separate from docRev: docRev only
            // bumps for edits needing a preview recompile, but e.g. a
            // dragged node's position also affects Export without one.
            const [dirtyRev, setDirtyRev] = React.useState(0);
            const [savedRev, setSavedRev] = React.useState(0);
            const isDirty = dirtyRev !== savedRev;
            // Kept current every render so an async completion (export,
            // document load) can snap savedRev to whatever dirtyRev IS at
            // that moment, regardless of which render's closure it runs in.
            const dirtyRevRef = React.useRef(0);
            dirtyRevRef.current = dirtyRev;
            // Same trampoline, for autosaveNote/writeFinal's clean-vs-
            // dirty check (item 6/11): whether the last autosave flush
            // already covers the current edit.
            const savedRevRef = React.useRef(0);
            savedRevRef.current = savedRev;
            // ---- Autosave (js/shared/mtlx-autosave.js): disabled under
            // VS Code, where the on-disk file is the source of truth and
            // __mtlxNotifyEdit already syncs every debounced edit.
            const AUTOSAVE_ON = !IN_VSCODE && !!(window.MtlxAutosave && window.MtlxAutosave.available());
            // Mirrors mtlx-autosave.js's own XML_MAX (not exposed on its
            // public surface) so canSave() can pre-check the same cap.
            const AUTOSAVE_XML_MAX = 2 * 1024 * 1024;
            // This tab's current autosave session id, set by adoptSession()
            // in the mount effect below.
            const autosaveIdRef = React.useRef(null);
            // This tab's PREVIOUS rotation of that id (adoptSession's
            // prevId), for File > Restore Autosaved's offerable() call.
            const prevSessionIdRef = React.useRef(null);
            // Texture fileMap keys already confirmed stored in IndexedDB,
            // diffed on every dirty flush so only new/changed keys are
            // re-put.
            const lastPersistedKeysRef = React.useRef(new Set());
            // Set to an orphan session id while a restored draft hasn't
            // been re-saved under the current id yet (crash-safe adoption:
            // the orphan is only deleted once that first flush lands).
            const pendingAdoptRef = React.useRef(null);
            // Set synchronously by the adopt/GC/offer effect when a
            // continue-marker restore is pending, so the default-doc
            // fetch effect can't win the race on a warm cache.
            const draftPendingRef = React.useRef(false);
            // ref-trampoline for autosaveNote (item 6), same idiom as
            // resolveDocXmlRef: always calls THIS render's implementation
            // from the debounced flush closures below.
            const autosaveNoteRef = React.useRef(null);
            const markSaved = () => {
                setSavedRev(dirtyRevRef.current);
                undoStateRef.current.savedIndex = undoStateRef.current.index;
                if (AUTOSAVE_ON) window.MtlxAutosave.clearCurrent();
            };

            // File > Restore Autosaved's disabled state (below): a cheap
            // probe refreshed at a few chosen moments, not every render,
            // since offerable() itself GCs stale records as a side effect.
            const [restorableCount, setRestorableCount] = React.useState(0);
            const refreshRestorable = () => {
                if (!AUTOSAVE_ON) return;
                setRestorableCount(window.MtlxAutosave.offerableCount(autosaveIdRef.current));
            };

            // File > Open Recent's disabled state (item 3b): mirrors
            // restorableCount above, refreshed on mount and on window
            // focus since the list changes on every save/open elsewhere.
            const [recentsCount, setRecentsCount] = React.useState(0);
            const [recentsDialogOpen, setRecentsDialogOpen] = React.useState(false);
            const refreshRecentsCount = () => {
                if (typeof window.__mtlxGetRecents !== 'function') return;
                window.__mtlxGetRecents().then((list) => {
                    setRecentsCount(Array.isArray(list) ? list.length : 0);
                }).catch(() => {});
            };

            // ---- Undo / redo: coarse XML-snapshot history --------------
            // Every markDirty() edit schedules a debounced full-document
            // snapshot (minus transient __pv_* preview nodes); excludes the
            // stdlib (kept separate) so snapshots stay small on big graphs.
            const parsedRef = React.useRef(null);
            parsedRef.current = parsed;
            // True only while the current document is one the VS Code
            // host itself sent (handleImport's IN_VSCODE branch); gates
            // the soft externalReload path so it never targets a mismatch.
            const hostDocRef = React.useRef(false);
            // Lets smartFitView (also run from stale closures registered
            // once on mount) always see the current sidebar state instead
            // of the value from first render.
            const paramsOpenRef = React.useRef(paramsOpen);
            paramsOpenRef.current = paramsOpen;
            // Same idiom, for the legend-open and narrow-pane states (read
            // from the transition effect below and from smartFitView's
            // stale-closure sidebar-reserve calc).
            const legendOpenRef = React.useRef(legendOpen);
            legendOpenRef.current = legendOpen;
            // Same idiom, read by the narrow-mode stash effect below.
            const leftOpenRef = React.useRef(leftOpen);
            leftOpenRef.current = leftOpen;
            // Same idiom, for the narrow-mode stash effect below.
            const codeViewOpenRef = React.useRef(codeViewOpen);
            codeViewOpenRef.current = codeViewOpen;
            const narrowRef = React.useRef(narrow);
            narrowRef.current = narrow;
            // Lets background work (render loop, keydown/drag-drop) pause
            // while another view is visible in the shell's multi-view layout,
            // without unmounting — undo/parsed/dirty state survive switching.
            const activeRef = React.useRef(active);
            activeRef.current = active;
            // Command map behind the keymap dispatcher (filled in next to the backdrop refs).
            const keyCommandsRef = React.useRef({});
            // The live preview's createMtlxRenderView() handle, kept in sync
            // by NodePreview — lets a committed param edit push straight
            // into the view's uniforms instead of forcing a docRev rebuild.
            const previewViewRef = React.useRef(null);
            const scopeRef = React.useRef('');
            scopeRef.current = scope;
            // ---- Node thumbnails (js/graph/thumb-client.js). One client per mount,
            // created on first use; it spawns no worker until something is enabled.
            const previewBusyRef = React.useRef(false);
            const thumbClientRef = React.useRef(null);
            const thumbStoreRef = React.useRef(null);
            const thumbCardsRef = React.useRef([]);
            const thumbEnterRef = React.useRef(true); // next setScope counts as "entered"
            const thumbKeepRef = React.useRef(false); // set by undo/redo and external reload
            const [thumbProgress, setThumbProgress] = React.useState(null);
            const [, setThumbRev] = React.useState(0);
            const getThumbs = () => {
                if (!thumbClientRef.current && window.MtlxThumbClient && window.MtlxThumbScheduler) {
                    thumbClientRef.current = window.MtlxThumbClient.create({
                        getPreviewBusy: () => !!((previewViewRef.current && previewViewRef.current.__outdated) || previewBusyRef.current),
                        getCameraActive: () => !!(previewViewRef.current && previewViewRef.current.isInteracting && previewViewRef.current.isInteracting()),
                        isViewActive: () => !!activeRef.current,
                        getVersion: () => activeGraphVersion(),
                        onProgress: (p) => setThumbProgress(p ? { done: p.done, total: p.total } : null),
                    });
                    const c = thumbClientRef.current;
                    thumbStoreRef.current = { subscribe: (key, fn) => c.subscribe(key, fn), get: (key) => c.get(key) };
                }
                return thumbClientRef.current;
            };
            React.useEffect(() => () => {
                if (thumbClientRef.current) { thumbClientRef.current.dispose(); thumbClientRef.current = null; }
            }, []);
            // A new document starts with no overrides; its text and files are fed again right away.
            const resetThumbSession = () => {
                const c = thumbClientRef.current;
                if (!c) return;
                c.resetSession();
                c.noteFiles(fileMapRef.current);
            };
            // Set right before setScope('') on scope EXIT (e.g. 'g:' +
            // the nodegraph just left) so the flow-rebuild effect can
            // select/highlight it instead of wiping the selection. A code
            // view compile sets it too, to keep the selected node.
            const pendingScopeSelectRef = React.useRef(null);
            // Set alongside pendingScopeSelectRef when a specific node (not
            // just a selection) should be framed once the rebuilt flow has
            // measured it, the library-implementation-graph return path.
            const pendingFrameRef = React.useRef(null);
            // Set when `parsed` is replaced by a document whose graph may
            // look nothing like the old one (a code view Compile) but the
            // ReactFlow instance is kept: the rebuild effect then fits the
            // whole scope once, as for a scope change.
            const pendingFitRef = React.useRef(false);
            // Set by handleImport for a docs-page implOf handoff: { nodedef,
            // fromId }. Consumed once parsed settles, right after the
            // imported node itself is selected in root scope.
            const pendingImplRef = React.useRef(null);
            // Set by handleImport when a payload carries readOnly: true;
            // consumed by loadDocument right after it sets the new parsed
            // document, so docReadOnly always tracks the document actually
            // showing rather than the previous one.
            const pendingReadOnlyRef = React.useRef(null); // { source } | null
            // { id, scope } of the node whose "Explore Node Graph" pill/menu
            // opened the CURRENT scope, so leaving a library implementation
            // graph returns to (and frames) that node instead of scope root.
            const scopeOriginRef = React.useRef(null);
            // Single entry point for every scope transition (dblclick-enter,
            // Backspace exit, breadcrumb, scope dropdown) so the overlay-
            // flash-then-deferred-setScope dance isn't duplicated per site.
            const changeScope = (next) => {
                if (next === scopeRef.current) return;
                // Entering a nodegraph: aim initial selection/preview at
                // its first output ('o:'+name) instead of the last one;
                // skipped when a pin owns the preview, or the ref is preset.
                if (next && !pendingScopeSelectRef.current && !pinnedTarget) {
                    const firstOutputName = mxSafe(() => {
                        const doc = parsedRef.current && parsedRef.current.doc;
                        const g = doc && (docChild(doc, next) || mxSafe(() => doc.getNodeGraph(next), null));
                        const outs = g ? vecToArray(g.getOutputs()) : [];
                        return outs.length ? mxElName(outs[0]) : null;
                    }, null);
                    if (firstOutputName) pendingScopeSelectRef.current = 'o:' + firstOutputName;
                }
                setScopeBusy(true);
                (async () => {
                    // A single rAF fires before paint, so one rAF could
                    // still run the heavy work before the overlay actually
                    // paints. A second rAF lets the overlay's frame land first.
                    await nextFrame();
                    await nextFrame();
                    setScope(next);
                })();
            };
            // Steps up one scope level via changeScope; shared by Backspace,
            // the breadcrumb root, the context menu, and the leave-nodegraph
            // pill so the pending-selection dance stays in one place.
            const goUpScope = () => {
                if (!scopeRef.current) return;
                const origin = scopeOriginRef.current;
                // origin.graph is the library graph it was recorded for ,
                // must match the scope we're CURRENTLY leaving, not the
                // scope we're returning to (origin.scope).
                if (origin && origin.graph === scopeRef.current && origin.returnHash) {
                    // Opened from the docs page's implementation preview
                    // panel: leaving this view-only scope goes back to that
                    // Node Specs page, not up to the (unrelated) doc root.
                    scopeOriginRef.current = null;
                    window.location.hash = origin.returnHash;
                    return;
                }
                if (origin && origin.graph === scopeRef.current) {
                    // Leaving a library implementation graph opened from
                    // inside origin.scope: return there and frame the node
                    // the user came from, not the scope root.
                    scopeOriginRef.current = null;
                    pendingScopeSelectRef.current = origin.id;
                    pendingFrameRef.current = origin.id;
                    changeScope(origin.scope);
                } else {
                    pendingScopeSelectRef.current = 'g:' + scopeRef.current;
                    pendingFrameRef.current = 'g:' + scopeRef.current;
                    changeScope('');
                }
            };
            // Enters a library implementation graph from node fromId,
            // remembering where to return on Backspace/breadcrumb-up.
            // `returnHash`: set only for a docs-page handoff — goUpScope
            // navigates straight to it instead of stepping up in-editor.
            const openImplGraph = (graphName, fromId, returnHash) => {
                if (!graphName) return;
                scopeOriginRef.current = { id: fromId, scope: scopeRef.current, graph: graphName, returnHash: returnHash || null };
                changeScope(graphName);
            };
            // { stack: [{xml, scope, tag}], index, savedIndex }. index === -1
            // means an empty stack (no document loaded yet).
            const undoStateRef = React.useRef({ stack: [], index: -1, savedIndex: -1 });
            // The MaterialX version this document is parsed under (see activeGraphVersion in
            // js/graph/model.jsx). Undo entries carry the version they were taken under.
            const mtlxVersionList = (window.MtlxAssets && window.MtlxAssets.MTLX_VERSIONS) || [];
            const mtlxDefaultVer = window.MtlxAssets && window.MtlxAssets.MTLX_DEFAULT_VERSION;
            const [graphVersion, setGraphVersion] = React.useState(() => activeGraphVersion() || mtlxDefaultVer);
            const graphVersionRef = React.useRef(graphVersion);
            const [versionAvail, setVersionAvail] = React.useState({});
            React.useEffect(() => {
                let cancelled = false;
                mtlxVersionList.filter((v) => v !== mtlxDefaultVer).forEach((v) => {
                    window.MtlxAssets.versionAvailable(v).then((ok) => {
                        if (!cancelled) setVersionAvail((prev) => Object.assign({}, prev, { [v]: ok }));
                    });
                });
                return () => { cancelled = true; };
            }, []);
            // Versions this build can load (a packaged desktop app ships one, VS Code none besides the default).
            const versionLoadable = (v) => v === mtlxDefaultVer || versionAvail[v] === true;
            // The Issues panel never checks against the version in use, nor one this build can't load.
            const checkTarget = checkTargetRaw === graphVersion || !versionLoadable(checkTargetRaw) ? '' : checkTargetRaw;
            const snapshotTimerRef = React.useRef(null);
            // Transient __pv_* preview nodes can outlive the debounced
            // flush's timer, so a failed serialize RETRIES on the same
            // cadence instead of silently dropping the undo step.
            const snapshotRetryRef = React.useRef(0);
            // Set while a snapshot is being restored, so the restore itself
            // never schedules another snapshot (would corrupt the stack).
            const restoringRef = React.useRef(false);
            const UNDO_CAP = 50;
            const UNDO_DEBOUNCE_MS = 350;
            const UNDO_RETRY_MAX = 10;
            // Background validation's own debounce (docXmlRev-gated
            // effect below) — longer than UNDO_DEBOUNCE_MS since it's the
            // least urgent and shouldn't re-run on every edit burst.
            const VALIDATE_DEBOUNCE_MS = 500;

            // ---- ShadingLanguageX code nodes (js/graph/slx-node.jsx) -------
            // Which graph a code node's code describes: by graph name, each
            // code it has had -> its graph's signature (slxGraphSignature)
            // when the two agreed. Noted at every compile and decompile, and
            // as a graph is opened. A graph whose signature has moved off the
            // one noted for its current code is stale (slxGraphStale): edited
            // inside, or put back that way by an undo, which this outlives.
            // A document load starts over.
            const slxSyncedRef = React.useRef(new Map());
            const slxSyncedSig = (name, source) => {
                const m = slxSyncedRef.current.get(name);
                return m ? m.get(source) : undefined;
            };
            const noteSlxSynced = (name, source, sig) => {
                let m = slxSyncedRef.current.get(name);
                if (!m) slxSyncedRef.current.set(name, m = new Map());
                m.delete(source);
                m.set(source, sig);
                if (m.size > 16) m.delete(m.keys().next().value);
            };
            // A renamed code node, whose code may have had its entry function
            // renamed along (`oldSource` -> `newSource`), keeps its record.
            const renameSlxSynced = (from, to, oldSource, newSource) => {
                const m = slxSyncedRef.current.get(from);
                if (!m) return;
                slxSyncedRef.current.delete(from);
                slxSyncedRef.current.set(to, m);
                if (oldSource !== newSource && m.has(oldSource)) noteSlxSynced(to, newSource, m.get(oldSource));
            };
            const slxGraphStale = (name) => {
                const g = parsedRef.current && docChild(parsedRef.current.doc, name);
                if (!isSlxGraph(g)) return false;
                const base = slxSyncedSig(name, mxElAttr(g, SLX_SOURCE_ATTR));
                return base !== undefined && base !== slxGraphSignature(g);
            };
            // Unsaved code drafts by graph name, { base, draft, error }, so a
            // card that remounts (scope round trip, rebuild) keeps what was
            // typed; a draft whose base no longer matches the node's code is
            // stale and ignored.
            const slxDraftsRef = React.useRef(new Map());
            const slxDraftFor = (name, source) => {
                const d = slxDraftsRef.current.get(name);
                return (d && d.base === source) ? d : null;
            };
            const setSlxDraft = (name, st) => {
                if (st) slxDraftsRef.current.set(name, st);
                else slxDraftsRef.current.delete(name);
            };
            // Points a code node's card at new code in place (no rebuild).
            const patchSlxCard = (name, source) => setFlow((prev) => {
                const id = 'g:' + name;
                if (!prev.nodes.some((n) => n.id === id && n.data.slx)) return prev;
                return {
                    edges: prev.edges,
                    nodes: prev.nodes.map((n) => ((n.id === id && n.data.slx)
                        ? Object.assign({}, n, { data: Object.assign({}, n.data, { slx: Object.assign({}, n.data.slx, { source }) }) })
                        : n)),
                };
            });
            // Moves the code view along when the node it shows gets new code
            // underneath it: an untouched text takes the new code, an edited
            // one stays the node's draft over it, now stale.
            const followSlxNodeView = (name, source) => {
                const v = slxNodeViewRef.current;
                if (v && v.name === name && v.baseline !== source && v.code !== v.baseline) {
                    keepSlxNodeDraft({ name, baseline: source }, v.code, v.message);
                }
                setSlxNodeView((cur) => ((!cur || cur.name !== name || cur.baseline === source) ? cur
                    : Object.assign({}, cur, {
                        code: cur.code === cur.baseline ? source : cur.code,
                        baseline: source,
                        stale: cur.code !== cur.baseline,
                    })));
            };
            // Rewrites code node `g`'s code from its graph through a
            // synchronous decompile; the code, or throws.
            const rebuildSlxCode = (mxslc, p, name, g) => {
                const code = decompileSlxGraph(mxslc, p.mx, g);
                if (code !== mxElAttr(g, SLX_SOURCE_ATTR)) {
                    mxSetAttr(g, SLX_SOURCE_ATTR, code);
                    patchSlxCard(name, code);
                }
                return code;
            };
            // Rewrites stale code nodes' code from their graphs. Runs right
            // before every snapshot, export and final autosave write, so the
            // stored code describes the stored graph and an undo step covers
            // both; except, at a snapshot, the code node whose graph is open
            // (`skip`), whose code stays as it was, flagged stale in the code
            // view, until Decompile or leaving the graph.
            const syncSlxCode = (skip) => {
                const p = parsedRef.current;
                if (!p) return;
                for (const g of docChildren(p.doc)) {
                    const name = mxElName(g);
                    if (name === skip || !isSlxGraph(g)) continue;
                    const source = mxElAttr(g, SLX_SOURCE_ATTR);
                    const base = slxSyncedSig(name, source);
                    if (base === undefined) continue;
                    const sig = slxGraphSignature(g);
                    if (sig === base) continue;
                    const mxslc = slxCompilerIfLoaded();
                    if (!mxslc) {
                        if (slxCompilerAvailable()) {
                            // Still loading: retry through a fresh snapshot.
                            ensureSlxCompiler().then(() => pushUndoSnapshot()).catch(() => {});
                        } else {
                            noteSlxSynced(name, source, sig);
                            setError('The ShadingLanguageX code of "' + name + '" was not updated from its graph: the compiler is not available here.');
                        }
                        continue;
                    }
                    try {
                        const code = rebuildSlxCode(mxslc, p, name, g);
                        noteSlxSynced(name, code, sig);
                        followSlxNodeView(name, code);
                    } catch (e) {
                        noteSlxSynced(name, source, sig); // not retried at every snapshot
                        setError('The ShadingLanguageX code of "' + name + '" could not be rebuilt from its graph and keeps its previous code: ' + slxErrorText(e));
                    }
                }
            };
            // The XML of document `p` for export or saving, with every code
            // node's code describing its graph: the open one's goes out
            // decompiled while it stays stale in the editor.
            const serializeSlxSynced = (p) => {
                const open = slxNodeEntryRef.current && slxNodeEntryRef.current.name;
                syncSlxCode(open);
                const g = open && slxGraphStale(open) ? docChild(p.doc, open) : null;
                const mxslc = g ? slxCompilerIfLoaded() : null;
                const kept = mxslc ? mxElAttr(g, SLX_SOURCE_ATTR) : null;
                if (kept != null) {
                    try { mxSetAttr(g, SLX_SOURCE_ATTR, decompileSlxGraph(mxslc, p.mx, g)); } catch (e) { /* goes out as it is */ }
                }
                try {
                    return serializeDocXml(p);
                } finally {
                    if (kept != null) mxSetAttr(g, SLX_SOURCE_ATTR, kept);
                }
            };
            // The open code node's stale flag in the code view.
            const noteSlxNodeViewStale = () => {
                const entry = slxNodeEntryRef.current;
                if (!entry) return;
                const graphStale = slxGraphStale(entry.name);
                setSlxNodeView((v) => (v && v.name === entry.name && !!v.graphStale !== graphStale
                    ? Object.assign({}, v, { graphStale }) : v));
            };

            // Flush a pending debounced snapshot immediately (synchronous
            // body shared by the timer callback and undoDoc, so Ctrl+Z right
            // after an edit doesn't lose the edit that hasn't landed yet).
            const flushUndoSnapshot = (tag) => {
                if (restoringRef.current) return;
                if (!parsedRef.current) return;
                graphCount('undo.flush');
                syncSlxCode(slxNodeEntryRef.current && slxNodeEntryRef.current.name);
                noteSlxNodeViewStale();
                let xml;
                try {
                    xml = serializeDocXml(parsedRef.current);
                } catch (e) {
                    // Transient __pv_* nodes mid-generation (or any other
                    // serialize failure): retry on the same cadence until
                    // the budget runs out, rather than dropping the step.
                    if (snapshotRetryRef.current > 0) {
                        snapshotRetryRef.current--;
                        if (snapshotTimerRef.current) clearTimeout(snapshotTimerRef.current);
                        snapshotTimerRef.current = setTimeout(() => {
                            snapshotTimerRef.current = null;
                            flushUndoSnapshot(tag);
                        }, UNDO_DEBOUNCE_MS);
                    }
                    return;
                }
                // Notify the VS Code bridge (bootstrap.js; inert in the
                // browser) that a coalesced edit settled, so it can sync
                // this XML into the real .mtlx buffer, reusing this debounce.
                if (typeof window.__mtlxNotifyEdit === 'function') window.__mtlxNotifyEdit(xml);
                // Keep the Validate source-of-truth (noteDocXml) in
                // lockstep with the XML just handed to the VS Code bridge —
                // same `xml` value, so it's cheap (no extra serialize).
                noteDocXml(xml);
                noteSlxDocXml(xml);
                if (thumbClientRef.current) thumbClientRef.current.noteXml(xml);
                const u = undoStateRef.current;
                u.stack.length = u.index + 1; // drop any redo branch
                if (u.savedIndex > u.index) u.savedIndex = -1;
                const top = u.stack[u.index];
                if (top && tag != null && top.tag === tag) {
                    // Coalesce: replace the top entry (e.g. a slow param drag
                    // collapses into a single undo step).
                    u.stack[u.index] = { xml, scope: scopeRef.current, tag, version: graphVersionRef.current };
                    if (u.savedIndex >= u.index) u.savedIndex = -1;
                } else {
                    u.stack.push({ xml, scope: scopeRef.current, tag: tag != null ? tag : null, version: graphVersionRef.current });
                    if (u.stack.length > UNDO_CAP + 1) {
                        u.stack.shift();
                        if (u.savedIndex >= 0) u.savedIndex--;
                    }
                    u.index = u.stack.length - 1;
                }
                // Autosave (item 3): every debounced flush is a dirty
                // edit, so note it after the stack ops settle.
                autosaveNoteRef.current(xml);
            };

            const pushUndoSnapshot = (tag) => {
                if (restoringRef.current) return;
                snapshotRetryRef.current = UNDO_RETRY_MAX;
                if (snapshotTimerRef.current) clearTimeout(snapshotTimerRef.current);
                snapshotTimerRef.current = setTimeout(() => {
                    snapshotTimerRef.current = null;
                    flushUndoSnapshot(tag);
                }, UNDO_DEBOUNCE_MS);
            };

            const markDirty = (undoTag) => {
                // Thumbnails read the document themselves once the edit settles, ahead of the undo snapshot.
                if (thumbClientRef.current) thumbClientRef.current.noteEdit(() => serializeDocXml(parsedRef.current));
                setDirtyRev((r) => r + 1);
                pushUndoSnapshot(undoTag || null);
            };

            const restoreSnapshot = async (entry) => {
                if (restoringRef.current) return;
                graphCount('undo.restore');
                restoringRef.current = true;
                const prevVersion = graphVersionRef.current;
                let versionChanged = false;
                try {
                    // An entry from another MaterialX version brings that version back first.
                    if (entry.version && entry.version !== prevVersion) {
                        await getMxEnv(entry.version);
                        applyGraphRuntime(entry.version);
                        versionChanged = true;
                    }
                    const p = await parseMtlxDocument(entry.xml);
                    p.label = parsedRef.current ? parsedRef.current.label : 'document';
                    const scopeValid = !entry.scope
                        || (p.nodegraphs && p.nodegraphs.indexOf(entry.scope) !== -1)
                        || (p.functionalGraphs && p.functionalGraphs.indexOf(entry.scope) !== -1);
                    const nextScope = scopeValid ? (entry.scope || '') : '';
                    // Only for this restore: a genuine document load must still
                    // start fresh, or a same-named node in another file would
                    // silently inherit the previous one's visibility.
                    restorePortModesRef.current = capturePortModes();
                    thumbKeepRef.current = true;
                    setParsed(p);
                    setScope(nextScope);
                    setDocRev((r) => r + 1);
                    // Validate source-of-truth (noteDocXml): undo/redo
                    // swaps doc text WITHOUT flushUndoSnapshot firing
                    // (restoringRef suppresses it), so hand the xml here.
                    noteDocXml(entry.xml);
                    noteSlxDocXml(entry.xml);
                    if (thumbClientRef.current) {
                        thumbClientRef.current.noteXml(entry.xml);
                        if (versionChanged) thumbClientRef.current.restartForVersion();
                    }
                    const u = undoStateRef.current;
                    if (u.index === u.savedIndex) markSaved();
                    else {
                        setDirtyRev((r) => r + 1);
                        // Autosave (item 4): forceDirty because dirtyRevRef
                        // hasn't re-rendered yet (restoringRef excludes
                        // undo/redo from the flushUndoSnapshot note above).
                        autosaveNoteRef.current(entry.xml, true);
                    }
                } catch (e) {
                    console.error('undo restore failed', e);
                    if (versionChanged) applyGraphRuntime(prevVersion);
                    setError(errMsg(e));
                } finally {
                    restoringRef.current = false;
                }
            };

            // Points every graph consumer at MaterialX version v: the parse/validate/preview env
            // getter, the node catalog (re-fetched on demand) and the thumbnails (see restartForVersion).
            const applyGraphRuntime = (v) => {
                setActiveGraphVersion(v);
                graphVersionRef.current = v;
                setGraphVersion(v);
                setCatalog(null);
                setPromoteLib(null);
            };

            // Re-reads the current document under MaterialX version v as one undo entry.
            const switchGraphVersion = async (v) => {
                if (!v || v === graphVersionRef.current || restoringRef.current) return;
                if (!parsedRef.current) {
                    try { await getMxEnv(v); applyGraphRuntime(v); } catch (e) { setError(errMsg(e)); }
                    return;
                }
                if (snapshotTimerRef.current) {
                    clearTimeout(snapshotTimerRef.current);
                    snapshotTimerRef.current = null;
                    flushUndoSnapshot(null);
                    if (snapshotTimerRef.current) { clearTimeout(snapshotTimerRef.current); snapshotTimerRef.current = null; }
                    snapshotRetryRef.current = 0;
                }
                const prevVersion = graphVersionRef.current;
                const prevParsed = parsedRef.current;
                restoringRef.current = true;
                let applied = false;
                try {
                    setError(null);
                    await getMxEnv(v);
                    syncSlxCode(slxNodeEntryRef.current && slxNodeEntryRef.current.name);
                    const xml = serializeDocXml(prevParsed);
                    applyGraphRuntime(v);
                    applied = true;
                    const p = await parseMtlxDocument(xml);
                    p.label = prevParsed.label;
                    const sc = scopeRef.current;
                    const nextScope = (!sc || (p.nodegraphs && p.nodegraphs.indexOf(sc) !== -1)
                        || (p.functionalGraphs && p.functionalGraphs.indexOf(sc) !== -1)) ? sc : '';
                    restorePortModesRef.current = capturePortModes();
                    thumbKeepRef.current = true;
                    setParsed(p);
                    setScope(nextScope);
                    setDocRev((r) => r + 1);
                    noteDocXml(xml);
                    noteSlxDocXml(xml);
                    if (thumbClientRef.current) {
                        thumbClientRef.current.noteXml(xml);
                        thumbClientRef.current.restartForVersion();
                    }
                    const u = undoStateRef.current;
                    u.stack.length = u.index + 1;
                    if (u.savedIndex > u.index) u.savedIndex = -1;
                    u.stack.push({ xml, scope: nextScope, tag: null, version: v });
                    if (u.stack.length > UNDO_CAP + 1) {
                        u.stack.shift();
                        if (u.savedIndex >= 0) u.savedIndex--;
                    }
                    u.index = u.stack.length - 1;
                    setDirtyRev((r) => r + 1);
                    autosaveNoteRef.current(xml, true);
                } catch (e) {
                    if (applied) applyGraphRuntime(prevVersion);
                    setError(errMsg(e));
                } finally {
                    restoringRef.current = false;
                }
            };

            const undoDoc = () => {
                const u = undoStateRef.current;
                if (snapshotTimerRef.current) {
                    clearTimeout(snapshotTimerRef.current);
                    snapshotTimerRef.current = null;
                    flushUndoSnapshot(null);
                    // If that synchronous flush failed (transients alive),
                    // a retry timer may have been scheduled — kill it so a
                    // stale snapshot can't land after the restore below.
                    if (snapshotTimerRef.current) {
                        clearTimeout(snapshotTimerRef.current);
                        snapshotTimerRef.current = null;
                    }
                    snapshotRetryRef.current = 0;
                }
                if (u.index > 0) {
                    u.index--;
                    restoreSnapshot(u.stack[u.index]);
                }
            };

            const redoDoc = () => {
                const u = undoStateRef.current;
                if (u.index >= 0 && u.index < u.stack.length - 1) {
                    u.index++;
                    restoreSnapshot(u.stack[u.index]);
                }
            };
            // React Flow instance, captured for programmatic viewport moves
            // (the panel's "from <node>" jump links).
            const rfInstRef = React.useRef(null);

            // Fullscreen for the graph panel (same helpers as the viewports).
            const panelRef = React.useRef(null);
            // The canvas's own flex cell (body row, right of the docked
            // sidebar), read by every viewport/overlay measurement below
            // instead of panelRef, so the sidebar's width is never double-counted.
            const canvasHostRef = React.useRef(null);
            // Top edge (px) of the canvas HUD: 8, or the view-only banner's
            // measured bottom + 8 while it shows (it wraps on narrow canvases).
            const [hudTop, setHudTop] = React.useState(8);
            const bannerObsRef = React.useRef(null);
            const lockBannerRef = React.useCallback((el) => {
                if (bannerObsRef.current) { bannerObsRef.current.disconnect(); bannerObsRef.current = null; }
                if (!el) { setHudTop(8); return; }
                const update = () => setHudTop(el.offsetTop + el.offsetHeight + 8);
                update();
                if (typeof ResizeObserver === 'function') { bannerObsRef.current = new ResizeObserver(update); bannerObsRef.current.observe(el); }
            }, []);
            const [isFullscreen, setIsFullscreen] = React.useState(false);
            React.useEffect(() => watchFullscreen(
                (el) => setIsFullscreen(!!el && el === panelRef.current)
            ), []);

            // Sidebar resize (drag its left edge). Mousemove deltas
            // coalesce to one setState per animation frame, same idiom as
            // the ResizeObserver effects below, so a fast drag can't force a render per event.
            const sidebarWidthRef = React.useRef(sidebarWidth);
            sidebarWidthRef.current = sidebarWidth;
            const sidebarDragRef = React.useRef(null); // { startX, startWidth, lastWidth } while dragging
            const [sidebarDragging, setSidebarDragging] = React.useState(false);
            const persistSidebarWidth = (w) => {
                try { window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(Math.round(w))); } catch (e) { /* private mode / storage disabled */ }
            };
            const onSidebarHandleMouseDown = (e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                sidebarDragRef.current = { startX: e.clientX, startWidth: sidebarWidthRef.current, lastWidth: sidebarWidthRef.current };
                // The preview keeps its drawing buffer for the drag and the
                // browser scales it, so the image tracks the panel smoothly
                // instead of the GL buffer reallocating every frame.
                const pv = previewViewRef.current;
                if (pv && pv.setResizeSuspended) { try { pv.setResizeSuspended(true); } catch (err) { /* stale view */ } }
                setSidebarDragging(true);
            };
            React.useEffect(() => {
                if (!sidebarDragging) return;
                let rafId = null;
                const applyPending = () => {
                    rafId = null;
                    const drag = sidebarDragRef.current;
                    if (drag) setSidebarWidth(drag.lastWidth);
                };
                const onMove = (e) => {
                    const drag = sidebarDragRef.current;
                    if (!drag) return;
                    const editorWidth = panelRef.current ? panelRef.current.getBoundingClientRect().width : 0;
                    // Sidebar is docked on the right: dragging the handle
                    // LEFT (clientX decreasing) grows it.
                    drag.lastWidth = clampSidebarWidth(drag.startWidth + (drag.startX - e.clientX), editorWidth);
                    if (rafId == null) rafId = requestAnimationFrame(applyPending);
                };
                const onUp = () => {
                    if (rafId != null) { cancelAnimationFrame(rafId); rafId = null; }
                    const drag = sidebarDragRef.current;
                    if (drag) {
                        setSidebarWidth(drag.lastWidth);
                        persistSidebarWidth(drag.lastWidth);
                    }
                    sidebarDragRef.current = null;
                    const pv = previewViewRef.current;
                    if (pv && pv.setResizeSuspended) { try { pv.setResizeSuspended(false); } catch (err) { /* stale view */ } }
                    setSidebarDragging(false);
                };
                window.addEventListener('mousemove', onMove);
                window.addEventListener('mouseup', onUp);
                return () => {
                    window.removeEventListener('mousemove', onMove);
                    window.removeEventListener('mouseup', onUp);
                    if (rafId != null) cancelAnimationFrame(rafId);
                };
            }, [sidebarDragging]);
            // Keeps a restored/stale width honest as the editor itself
            // resizes (window resize, VS Code panel drag): re-clamps
            // against the live editor width, idempotent so it can't loop.
            React.useEffect(() => {
                const host = panelRef.current;
                if (!host) return;
                const measure = () => {
                    const rect = host.getBoundingClientRect();
                    if (!rect.width) return;
                    setSidebarWidth((w) => {
                        const c = clampSidebarWidth(w, rect.width);
                        return c === w ? w : c;
                    });
                };
                measure();
                const ro = new ResizeObserver(measure);
                ro.observe(host);
                return () => ro.disconnect();
            }, []);

            // Left sidebar resize (drag its right edge), mirrors the right
            // sidebar's drag handling above, with the delta sign flipped
            // since the handle sits on the OPPOSITE edge of its panel.
            const leftWidthRef = React.useRef(leftWidth);
            leftWidthRef.current = leftWidth;
            const leftDragRef = React.useRef(null); // { startX, startWidth, lastWidth } while dragging
            const [leftDragging, setLeftDragging] = React.useState(false);
            const persistLeftWidth = (w) => {
                try { window.localStorage.setItem(LEFT_SIDEBAR_WIDTH_STORAGE_KEY, String(Math.round(w))); } catch (e) { /* private mode / storage disabled */ }
            };
            const onLeftHandleMouseDown = (e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                leftDragRef.current = { startX: e.clientX, startWidth: leftWidthRef.current, lastWidth: leftWidthRef.current };
                setLeftDragging(true);
            };
            React.useEffect(() => {
                if (!leftDragging) return;
                let rafId = null;
                const applyPending = () => {
                    rafId = null;
                    const drag = leftDragRef.current;
                    if (drag) setLeftWidth(drag.lastWidth);
                };
                const onMove = (e) => {
                    const drag = leftDragRef.current;
                    if (!drag) return;
                    const editorWidth = panelRef.current ? panelRef.current.getBoundingClientRect().width : 0;
                    // Sidebar is docked on the left: dragging the handle
                    // RIGHT (clientX increasing) grows it.
                    drag.lastWidth = clampLeftSidebarWidth(drag.startWidth + (e.clientX - drag.startX), editorWidth);
                    if (rafId == null) rafId = requestAnimationFrame(applyPending);
                };
                const onUp = () => {
                    if (rafId != null) { cancelAnimationFrame(rafId); rafId = null; }
                    const drag = leftDragRef.current;
                    if (drag) {
                        setLeftWidth(drag.lastWidth);
                        persistLeftWidth(drag.lastWidth);
                    }
                    leftDragRef.current = null;
                    setLeftDragging(false);
                };
                window.addEventListener('mousemove', onMove);
                window.addEventListener('mouseup', onUp);
                return () => {
                    window.removeEventListener('mousemove', onMove);
                    window.removeEventListener('mouseup', onUp);
                    if (rafId != null) cancelAnimationFrame(rafId);
                };
            }, [leftDragging]);
            React.useEffect(() => {
                const host = panelRef.current;
                if (!host) return;
                const measure = () => {
                    const rect = host.getBoundingClientRect();
                    if (!rect.width) return;
                    setLeftWidth((w) => {
                        const c = clampLeftSidebarWidth(w, rect.width);
                        return c === w ? w : c;
                    });
                };
                measure();
                const ro = new ResizeObserver(measure);
                ro.observe(host);
                return () => ro.disconnect();
            }, []);

            // Top toolbar clusters: measured 3-tier collapse (labels ->
            // icons -> wrapped), via classList (not state) to avoid a
            // measure loop; needs a real width constraint (the menu bar's grid column) so RO detects overflow.
            const measureToolbarCluster = (el) => {
                if (!el) return;
                // Start every pass from tier 1 (both classes off),
                // regardless of the previous decision.
                el.classList.remove('gtb-collapsed', 'gtb-wrap');
                // Plain scrollWidth>clientWidth fails here: flex-end rows
                // clip overflow on the START side, so scrollWidth never
                // grows. Flip to flex-start temporarily (pre-paint) to measure.
                const prevWrap = el.style.flexWrap;
                const prevJustify = el.style.justifyContent;
                el.style.flexWrap = 'nowrap';
                el.style.justifyContent = 'flex-start';
                // Tier 1 check: does the full labeled row fit as one line?
                if (el.scrollWidth > el.clientWidth + 1) {
                    // No — drop to tier 2 (icon-only) and re-measure the
                    // now-narrower content against the same forced
                    // nowrap/flex-start reading.
                    el.classList.add('gtb-collapsed');
                    if (el.scrollWidth > el.clientWidth + 1) {
                        // Tier 2 still doesn't fit — only now (last
                        // resort) allow wrapping into multiple rows.
                        el.classList.add('gtb-wrap');
                    }
                }
                el.style.flexWrap = prevWrap;
                el.style.justifyContent = prevJustify;
            };

            // Below this bar width the three grid columns cannot all fit,
            // so the bar stacks its clusters into rows (class toggled, no state).
            const GTB_STACK_BELOW = 780;
            const toolbarBarRef = React.useRef(null);
            React.useLayoutEffect(() => {
                const el = toolbarBarRef.current;
                if (!el) return;
                const apply = () => el.classList.toggle('gtb-stack', el.clientWidth < GTB_STACK_BELOW);
                apply();
                const ro = new ResizeObserver(apply);
                ro.observe(el);
                return () => ro.disconnect();
            });

            // Top-left cluster: this row (see its JSX) is a direct
            // child of the menu bar's first grid column, and is
            // itself the element measured/toggled here.
            const topLeftRowRef = React.useRef(null);
            React.useLayoutEffect(() => {
                const el = topLeftRowRef.current;
                if (!el) return;
                measureToolbarCluster(el);
                // Covers pane resizes that change the grid column's
                // available width without a React re-render.
                const ro = new ResizeObserver(() => measureToolbarCluster(el));
                ro.observe(el);
                return () => ro.disconnect();
                // Intentionally no deps: must re-run after every render
                // (e.g. Export/Shader Code appearing changes the row's
                // natural width); the measurement work itself is microseconds.
            });

            // Top-right cluster: the container itself is the measured
            // row (see its JSX). It sits in the menu bar's own grid column
            // now, so it no longer needs to publish its position anywhere.
            const topRightClusterRef = React.useRef(null);
            React.useLayoutEffect(() => {
                const el = topRightClusterRef.current;
                if (!el) return;
                measureToolbarCluster(el);
                // Covers pane resizes (params panel width, preview panel
                // toggling) that change the grid column's available width
                // without a React re-render.
                const ro = new ResizeObserver(() => measureToolbarCluster(el));
                ro.observe(el);
                return () => ro.disconnect();
                // Intentionally no deps: re-runs every render (chip text,
                // Validate border, Fullscreen label, etc. change width);
                // the measurement itself costs microseconds.
            });

            // Compact-mode auto-collapse: wide->narrow stashes and force-
            // collapses params/legend to chips; narrow->wide restores the
            // stash. A manual re-open while narrow sticks until next crossing.
            const prevNarrowRef = React.useRef(narrow);
            // (`code` starts as it was saved: a page that first lays out
            // narrow would otherwise close a code view left open.)
            const preNarrowOpenRef = React.useRef({ params: true, legend: true, left: true, code: codeViewOpen });
            React.useEffect(() => {
                const was = prevNarrowRef.current;
                prevNarrowRef.current = narrow;
                if (narrow === was) return;
                if (narrow) {
                    preNarrowOpenRef.current = { params: paramsOpenRef.current, legend: legendOpenRef.current, left: leftOpenRef.current, code: codeViewOpenRef.current };
                    setParamsOpen(false); setLegendOpen(false); setLeftOpen(false); setCodeViewOpen(false);
                } else {
                    setParamsOpen(preNarrowOpenRef.current.params);
                    setLegendOpen(preNarrowOpenRef.current.legend);
                    setLeftOpen(preNarrowOpenRef.current.left);
                    setCodeViewOpen(preNarrowOpenRef.current.code);
                }
            }, [narrow]);

            // Warm the MaterialX WASM on mount (also resolves the header's
            // version badge right away).
            React.useEffect(() => { graphMxEnv().catch(() => {}); }, []);

            // Thumbnail feed: the document text the parse used, and the texture files.
            React.useEffect(() => {
                const c = getThumbs();
                if (c && parsed && parsed.sourceText != null) c.noteXml(parsed.sourceText);
            }, [parsed]);
            React.useEffect(() => {
                const c = getThumbs();
                if (c) c.noteFiles(fileMap);
            }, [fileMap]);

            // Set right before setParsed in externalReload so the two
            // "parsed changed" reset effects each skip one run — an
            // external VS Code reload of the SAME doc keeps the selection/pin.
            const softReloadSkipRef = React.useRef({ preview: false, selection: false });

            // A new document invalidates the remembered preview target —
            // unless this run is a soft external reload (see softReloadSkipRef
            // above), which keeps the current preview/pin on purpose.
            React.useEffect(() => {
                if (softReloadSkipRef.current.preview) { softReloadSkipRef.current.preview = false; return; }
                setPreviewSel(null); setPinnedTarget(null);
            }, [parsed]);

            // Connect-time literal stash (item 4a): connecting a wire
            // destroys the input's prior literal value; stashing it here
            // lets severConnection restore it instead of the nodedef default.
            const stashedValuesRef = React.useRef({});
            React.useEffect(() => { stashedValuesRef.current = {}; }, [parsed]);

            // Document-level colorspace (item 6 dropdown): fallback for
            // every input without its own. Re-read whenever a new document
            // loads or replaces the current one.
            const [docColorspace, setDocColorspace] = React.useState('');
            React.useEffect(() => {
                setDocColorspace(parsed ? (mxSafe(() => parsed.doc.getColorSpace(), '') || '') : '');
            }, [parsed]);

            // Open the quick-add palette (also kicks off the catalog load
            // the first time).
            const openAddSearch = () => {
                if (guardLocked()) return;
                setAddOpen(true);
                buildNodeCatalog().then(setCatalog).catch((e) => {
                    setAddOpen(false);
                    setAddInitialMode(null);
                    setError(errMsg(e));
                });
            };
            const openAddRef = React.useRef(openAddSearch);
            openAddRef.current = openAddSearch;
            const parsedLiveRef = React.useRef(null);
            parsedLiveRef.current = parsed;

            // Double-clicking a port dot (item 4): opens add-search pre-
            // filtered to compatible nodes and auto-wires once picked;
            // pendingConnRef carries the target info across the async pick.
            const pendingConnRef = React.useRef(null);
            const openPortAdd = (info) => {
                if (!info || !info.nodeId || !info.port || !info.portType) return;
                if (scopeLockedRef.current) return;
                pendingConnRef.current = info;
                setPortAddFilter({ mode: info.dir, type: info.portType });
                openAddRef.current();
            };
            const onPortAddRef = React.useRef(openPortAdd);
            onPortAddRef.current = openPortAdd;

            // Double-click anywhere on a nodegraph node opens it, handled
            // natively on the stage so header/ports/body all behave the
            // same; buttons/links inside the card keep their own meaning.
            React.useEffect(() => {
                const host = panelRef.current;
                if (!host) return;
                const onDbl = (e) => {
                    const t = e.target;
                    if (!(t instanceof Element)) return;
                    // .mtlx-node-name: double-clicking the name starts a rename
                    // instead of opening the nodegraph. .mtlx-slx-editor: a
                    // code node's editor keeps double-clicks for its text.
                    if (t.closest('button, a, input, select, textarea, .react-flow__handle, .mtlx-node-name, .mtlx-slx-editor')) return;
                    // Backdrop bodies are click-through, so their double-click lands on the pane.
                    if (t.closest('.react-flow__pane')) { if (bdBodyDblRef.current) bdBodyDblRef.current(e); return; }
                    const nodeEl = t.closest('.react-flow__node');
                    if (!nodeEl) return;
                    const id = nodeEl.getAttribute('data-id') || '';
                    if (id.indexOf('g:') === 0) { changeScope(id.slice(2)); return; }
                    // A data node backed by a library implementation graph
                    // (e.g. standard_surface) opens it, view only.
                    if (id.indexOf('n:') === 0) {
                        const n = (flowRef.current.nodes || []).find((n2) => n2.id === id);
                        const implGraph = n && n.data && n.data.implGraph;
                        if (implGraph) openImplGraph(implGraph, id);
                    }
                };
                host.addEventListener('dblclick', onDbl);
                return () => host.removeEventListener('dblclick', onDbl);
            }, []);

            // Filled in with the delete action further down; the Delete key command calls it.
            const deleteSelectionRef = React.useRef(() => false);

            const loadDocument = async (path, mapArg) => {
                const map = mapArg || fileMapRef.current;
                setError(null);
                setBusy(true);
                setStatus('Parsing ' + path + ' \u2026');
                try {
                    const { raw, resolved } = await readMtlxText(map[path], path, map);
                    // Validate source-of-truth (noteDocXml): the RAW,
                    // as-opened text — before include-resolution/healing —
                    // matching what VS Code's own tier-2 validator checks.
                    noteDocXml(raw);
                    const p = await parseMtlxDocument(resolved);
                    graphMark('doc.parsed');
                    // A document compiled from .mxsl is labelled with its
                    // original .mxsl name.
                    const mxslOrigin = mxslOriginFor(path);
                    p.label = mxslOrigin ? mxslOrigin.filename : path;
                    resetThumbSession();
                    setParsed(p);
                    upgradeDismissedRef.current = false;
                    noteUpgrade(p);
                    // Consume the view-only handoff flag here, the single
                    // point where a newly loaded document actually becomes
                    // the active one. Any load not preceded by handleImport
                    // (Open, a scope drop, etc.) leaves this null → editable.
                    const ro = pendingReadOnlyRef.current;
                    pendingReadOnlyRef.current = null;
                    setDocReadOnly(!!ro);
                    setDocReadOnlySource(ro ? ro.source : '');
                    setMxslOriginal(mxslOrigin);
                    resetCodeView(mxslOrigin, p);
                    slxSyncedRef.current = new Map();
                    setScope('');
                    // Same default-target reset as opening a document fresh:
                    // a stale selection/pin from a PREVIOUS document (multi-
                    // document dropdown switch) must not leak into this one.
                    setSelectedId(null);
                    setPreviewSel(null);
                    setPinnedTarget(null);
                    setStatus(null);
                    if (snapshotTimerRef.current) { clearTimeout(snapshotTimerRef.current); snapshotTimerRef.current = null; }
                    try {
                        undoStateRef.current = { stack: [{ xml: serializeDocXml(p), scope: '', tag: null, version: graphVersionRef.current }], index: 0, savedIndex: 0 };
                    } catch (e) {
                        undoStateRef.current = { stack: [], index: -1, savedIndex: -1 };
                    }
                    markSaved(); // a freshly loaded document has no unsaved edits of its own
                } catch (e2) {
                    setStatus(null);
                    setError(errMsg(e2));
                } finally {
                    setBusy(false);
                }
            };

            // Start a brand-new, empty session: clears the file map/doc,
            // then seeds the undo stack like loadDocument does for a
            // freshly loaded file, so the first edit has a baseline.
            const newDocument = async () => {
                if (IN_ELECTRON && typeof window.__mtlxDetachDocument === 'function') window.__mtlxDetachDocument();
                setError(null);
                setBusy(true);
                setStatus('Creating new document ' + '\u2026');
                try {
                    const xml = '<?xml version="1.0"?>\n<materialx version="1.39">\n</materialx>\n';
                    // Validate source-of-truth (noteDocXml): a brand-new
                    // empty session should validate this fresh literal
                    // (green), not keep wearing the previous file's status.
                    noteDocXml(xml);
                    const p = await parseMtlxDocument(xml);
                    p.label = 'untitled.mtlx';
                    fileMapRef.current = {};
                    setFileMap({});
                    setMtlxPaths([]);
                    setChosenMtlx(null);
                    setSelectedId(null);
                    hostDocRef.current = false;
                    pendingReadOnlyRef.current = null;
                    setDocReadOnly(false);
                    setDocReadOnlySource('');
                    mxslOriginalsRef.current = {};
                    setMxslOriginal(null);
                    resetCodeView();
                    slxSyncedRef.current = new Map();
                    resetThumbSession();
                    setParsed(p);
                    setUpgradeNotice(null);
                    setScope('');
                    setStatus(null);
                    if (snapshotTimerRef.current) { clearTimeout(snapshotTimerRef.current); snapshotTimerRef.current = null; }
                    try {
                        undoStateRef.current = { stack: [{ xml: serializeDocXml(p), scope: '', tag: null, version: graphVersionRef.current }], index: 0, savedIndex: 0 };
                    } catch (e) {
                        undoStateRef.current = { stack: [], index: -1, savedIndex: -1 };
                    }
                    markSaved(); // a freshly created document has no unsaved edits of its own
                } catch (e2) {
                    setStatus(null);
                    setError(errMsg(e2));
                } finally {
                    setBusy(false);
                }
            };

            // `rootKey` (optional): when the caller already knows which
            // .mtlx is the document (a crawled map may hold .mtlx-suffixed
            // includes too), skip the ambiguous-drop heuristic below.
            // `additive` (File > Import): never replaces the session, new
            // .mtlx files join the mtlxPaths candidates list instead of
            // loading; textures still merge and rebind live previews.
            // `fromHost` (VS Code only): marks the resulting document as
            // one the host itself sent, see hostDocRef above.
            // `extraOrigins` (optional): a handoff's carried-over .mxsl
            // Original, keyed by the exact .mtlx key it belongs to (see
            // handleImport below), merged in alongside what expandMxsl compiles.
            const isDirtyNow = () => dirtyRevRef.current !== savedRevRef.current;
            // True when a dropped file matches an include the loaded text
            // left unresolved (resolveIncludes marks each with a comment).
            const dropResolvesMissingInclude = (p, map) => {
                const re = /<!-- unresolved include: ([\s\S]*?) -->/g;
                let m;
                while ((m = re.exec((p && p.sourceText) || '')) !== null) {
                    if (findFileForRef(map, m[1])) return true;
                }
                return false;
            };
            // Bind-only drops on a dirty document: store the textures now,
            // since no edit (and so no autosave flush) may follow the drop.
            const persistDroppedTextures = () => {
                if (!AUTOSAVE_ON || !isDirtyNow() || snapshotTimerRef.current) return;
                const u = undoStateRef.current;
                const top = u && u.index >= 0 ? u.stack[u.index] : null;
                if (top && autosaveNoteRef.current) autosaveNoteRef.current(top.xml);
            };
            const ingest = async (map, rootKey, additive, fromHost, extraOrigins) => {
                setError(null);
                const mxslOrigins = {}; // populated below, merged into mxslOriginalsRef after the replace/merge decision
                const mxslFailures = []; // {rootKey, message} for .mxsl roots that failed to compile
                try {
                    await expandZips(map);
                    // Compile any ShadingLanguageX (.mxsl) files to MaterialX
                    // XML and re-key them as .mtlx, so everything below (root-
                    // document detection, xi:include resolution, texture
                    // binding) treats them exactly like an authored .mtlx.
                    await expandMxsl(map, mxslOrigins, mxslFailures);
                    if (extraOrigins) Object.assign(mxslOrigins, extraOrigins);
                } catch (e) {
                    setError(errMsg(e));
                    return;
                }
                // Some .mxsl roots may have compiled while others failed,
                // appended to whichever status message this ingest shows.
                const mxslWarn = mxslFailures.length
                    ? ' (' + mxslFailures.map((f) => f.rootKey + ': ' + f.message).join('; ') + ')'
                    : '';
                let loadPromise = null;
                const droppedMtlx = Object.keys(map).filter((k) => /\.mtlx$/i.test(k));
                // Same session semantics as the material viewer: a .mtlx
                // drop replaces the session (unless none existed yet, or
                // additive); other files merge in as possible xi:includes.
                const hadSession = Object.keys(fileMapRef.current).some((k) => /\.mtlx$/i.test(k));
                let merged;
                if (droppedMtlx.length && hadSession && !additive) {
                    merged = Object.assign({}, map);
                    // Same replace-not-merge semantics as fileMapRef right
                    // below: a stale Original from the OLD session must not
                    // survive into the new one.
                    mxslOriginalsRef.current = mxslOrigins;
                    resetThumbSession();
                    setParsed(null);
                    setUpgradeNotice(null);
                    setScope('');
                    setFlow({ nodes: [], edges: [] });
                    if (snapshotTimerRef.current) { clearTimeout(snapshotTimerRef.current); snapshotTimerRef.current = null; }
                    undoStateRef.current = { stack: [], index: -1, savedIndex: -1 };
                    // Autosave (item 5): covers loadDocument failing
                    // before its markSaved, which would otherwise leave
                    // the OLD document's draft claiming this session id.
                    if (AUTOSAVE_ON) {
                        window.MtlxAutosave.clearCurrent();
                        lastPersistedKeysRef.current = new Set();
                    }
                } else {
                    merged = Object.assign({}, fileMapRef.current, map);
                    mxslOriginalsRef.current = Object.assign({}, mxslOriginalsRef.current, mxslOrigins);
                }
                fileMapRef.current = merged;
                setFileMap(merged);
                const mtlx = Object.keys(merged).filter((k) => /\.mtlx$/i.test(k));
                setMtlxPaths(mtlx);
                if (!mtlx.length) {
                    setStatus('Files received. Now drop the .mtlx or .mxsl document itself.' + mxslWarn);
                    return;
                }
                if (droppedMtlx.length) {
                    if (additive) {
                        // Added, not loaded: the existing multi-document
                        // dropdown (mtlxPaths) is how the user reaches them.
                        setStatus('Added ' + droppedMtlx.length + ' .mtlx document'
                            + (droppedMtlx.length === 1 ? '' : 's') + ' to the session: use the document picker at the top right to switch.' + mxslWarn);
                        return;
                    }
                    const pick = (rootKey && mtlx.indexOf(rootKey) !== -1)
                        ? rootKey : (mtlx.length === 1 ? mtlx[0] : null);
                    setChosenMtlx(pick);
                    hostDocRef.current = !!fromHost;
                    if (pick) loadPromise = loadDocument(pick, merged);
                    else setStatus('This drop contains several .mtlx files: pick one from the document picker at the top right.' + mxslWarn);
                } else if (parsedRef.current) {
                    // Companion files only (textures): the merged map above is
                    // all the preview and thumbnails need, so the document,
                    // its undo stack and any unsaved edits stay as they are.
                    if (chosenMtlx && dropResolvesMissingInclude(parsedRef.current, map)) {
                        // Re-reading the file is the only way to pull an include in;
                        // that is lossless only while nothing is unsaved.
                        if (!isDirtyNow()) loadPromise = loadDocument(chosenMtlx, merged);
                        else setStatus('Kept your unsaved edits. The dropped include is used the next time this document is opened.' + mxslWarn);
                    } else {
                        persistDroppedTextures();
                    }
                } else if (chosenMtlx) {
                    loadPromise = loadDocument(chosenMtlx, merged); // includes may now resolve
                } else {
                    setStatus('Files added. Pick a .mtlx below.' + mxslWarn);
                }
                // loadDocument clears status/error on success, surface a
                // partial .mxsl compile failure after it settles.
                if (mxslFailures.length) {
                    Promise.resolve(loadPromise).then(() => setError('Some .mxsl files did not compile' + mxslWarn));
                }
            };

            // ---- VS Code external-edit soft reload ----------------------
            // Routing external edits through ingest() would null setParsed
            // first, remounting ReactFlow / killing the live GL preview on
            // every save; this instead parses first, keeping the same label.
            // Set when an external edit failed to parse (banner up): the next
            // successful parse clears the banner even when the skip-identical
            // guard returns before the rebuild effect can.
            const externalParseFailedRef = React.useRef(false);
            // `origin`: { source, filename } when the host recompiled the
            // document from a .mxsl (Electron's watcher), so the
            // ShadingLanguageX "Original" and the code view follow the file.
            const externalReload = async (map, origin) => {
                // Mirrors ingest's REPLACE branch: the incoming map
                // replaces fileMapRef wholesale (not merge) — the host
                // resends every needed texture, so removed ones disappear.
                const merged = Object.assign({}, map);
                // Locally-picked textures never round-trip through disk,
                // so docScanner's on-disk scan can't see them — preserve
                // them here until the doc drops the ref or disk provides one.
                for (const name of pickedFileNamesRef.current) {
                    if (merged[name]) { pickedFileNamesRef.current.delete(name); continue; }
                    const prior = fileMapRef.current[name];
                    if (prior) merged[name] = prior;
                }
                fileMapRef.current = merged;
                setFileMap(merged);
                const mtlx = Object.keys(merged).filter((k) => /\.mtlx$/i.test(k));
                setMtlxPaths(mtlx);
                if (!mtlx.length) return; // shouldn't happen — the payload always carries the root .mtlx
                // Prefer the previously-established root key when still
                // present — xi:include targets can also be .mtlx-suffixed,
                // so a plain "only one .mtlx" heuristic isn't reliable here.
                const pick = (chosenMtlx && mtlx.indexOf(chosenMtlx) !== -1) ? chosenMtlx : mtlx[0];
                if (!merged[pick]) return;
                setChosenMtlx(pick);

                let p;
                try {
                    const { raw, resolved } = await readMtlxText(merged[pick], pick, merged);
                    // Validate source-of-truth: the raw external-edit
                    // text (parity with loadDocument), noted BEFORE either
                    // early return so a mid-edit broken file still turns Validate red.
                    noteDocXml(raw);
                    p = await parseMtlxDocument(resolved);
                } catch (e) {
                    // The live session must survive a mid-edit broken
                    // file (e.g. an unbalanced tag mid-keystroke) — keep
                    // the current graph up instead of blanking it.
                    externalParseFailedRef.current = true;
                    setError('External edit could not be parsed, keeping the current graph (' + errMsg(e) + ').');
                    return;
                }

                if (externalParseFailedRef.current) {
                    externalParseFailedRef.current = false;
                    setError(null);
                }

                // Before the skip-identical guard: an edit that only touches
                // comments or formatting leaves the graph as it is but
                // still changes the source "Original" shows.
                if (origin) {
                    const next = Object.assign({}, mxslOriginalsRef.current[pick], { source: origin.source, filename: origin.filename });
                    mxslOriginalsRef.current = Object.assign({}, mxslOriginalsRef.current, { [pick]: next });
                    const nextOrigin = Object.assign({ path: pick }, next);
                    setMxslOriginal(nextOrigin);
                    // The code view follows too, unless it holds edits of
                    // its own (code differs from its baseline).
                    const view = slxStateRef.current;
                    if (!view || view.code == null || view.code === view.baseline) resetCodeView(nextOrigin, p);
                }

                // Follows the file: a host buffer that is now 1.39 (after an edit or save) clears the bar.
                noteUpgrade(p);

                // Skip-identical guard: raw text can't be string-compared
                // to canonical output, so normalize both sides through the
                // same serializer — catches formatting-only/touch saves.
                let sameAsCurrent = false;
                try {
                    const newXml = serializeDocXml(p);
                    let curXml = null;
                    try { curXml = parsedRef.current ? serializeDocXml(parsedRef.current) : null; }
                    catch (e) { curXml = null; } // transient preview taps — just proceed with the full swap below
                    sameAsCurrent = curXml != null && curXml === newXml;
                } catch (e) { /* serializing the new doc failed — fall through to the full swap */ }
                if (sameAsCurrent) {
                    // NOTE: noteDocXml(raw) above must run before this
                    // return, or a since-fixed file hitting this early
                    // return leaves the Validate button stuck red.
                    markSaved(); // the file map above is already merged/updated
                    return;
                }

                // Preserve label: graphKey (~search "graphKey =") is built
                // from parsed.label + scope, so keeping the SAME label here
                // is what keeps ReactFlow from remounting.
                p.label = parsedRef.current ? parsedRef.current.label : pick;

                // Preserve scope when it still resolves in the new doc,
                // reset to root otherwise (same check as restoreSnapshot) —
                // avoids landing the user inside a nodegraph that's gone.
                const scopeValid = !scopeRef.current
                    || (p.nodegraphs && p.nodegraphs.indexOf(scopeRef.current) !== -1)
                    || (p.functionalGraphs && p.functionalGraphs.indexOf(scopeRef.current) !== -1);
                const nextScope = scopeValid ? scopeRef.current : '';

                // One-shot skip for the [parsed]/[parsed, scope] reset
                // effects (softReloadSkipRef): an external reload of the
                // SAME doc keeps the current selection/pin, unlike other setParsed sites.
                softReloadSkipRef.current.preview = true;
                softReloadSkipRef.current.selection = true;
                thumbKeepRef.current = true;

                setParsed(p);
                if (nextScope !== scopeRef.current) setScope(nextScope);
                setDocRev((r) => r + 1);

                // Fresh undo baseline, exactly like loadDocument's tail.
                if (snapshotTimerRef.current) { clearTimeout(snapshotTimerRef.current); snapshotTimerRef.current = null; }
                try {
                    undoStateRef.current = { stack: [{ xml: serializeDocXml(p), scope: nextScope, tag: null, version: graphVersionRef.current }], index: 0, savedIndex: 0 };
                } catch (e) {
                    undoStateRef.current = { stack: [], index: -1, savedIndex: -1 };
                }
                markSaved(); // a freshly reloaded document has no unsaved edits of its own
            };
            // Kept current every render (same trick as ingestRef) so the
            // []-dep receive-document effect below always calls THIS
            // render's externalReload, not a stale first-render closure.
            const externalReloadRef = React.useRef(externalReload);
            externalReloadRef.current = externalReload;

            // ---- Unsaved-changes protection for actions that REPLACE the
            // current document (Open, drag-drop, switching documents).
            // Tab/window close is separately guarded by beforeunload below.
            const [confirmCloseOpen, setConfirmCloseOpen] = React.useState(false);
            const pendingActionRef = React.useRef(null);
            // `hasMtlx`: whether the pending action actually introduces a
            // new .mtlx (vs. e.g. dropping a missing texture to complete an
            // include) — only THAT actually discards the current session.
            const confirmReplace = (hasMtlx, action) => {
                if (isDirty && hasMtlx && parsed) {
                    pendingActionRef.current = action;
                    setConfirmCloseOpen(true);
                } else {
                    action();
                }
            };
            // Shared cancel path (backdrop click, Cancel button, Escape):
            // all three back out without running the pending action.
            const closeConfirm = () => { pendingActionRef.current = null; setConfirmCloseOpen(false); };
            useEscapeToClose(closeConfirm, confirmCloseOpen);
            const guardedIngest = (map, extraOrigins, handoffVersion) => {
                // .mxsl becomes .mtlx once ingest() runs expandMxsl(), so it
                // must be treated as a replacing document here too.
                const hasMtlx = Object.keys(map).some((k) => /\.(mtlx|mxsl)$/i.test(k));
                confirmReplace(hasMtlx, async () => {
                    // A handoff keeps the version it was loaded under; an unavailable one is ignored.
                    if (handoffVersion && handoffVersion !== graphVersionRef.current && mtlxVersionList.indexOf(handoffVersion) !== -1) {
                        try {
                            await getMxEnv(handoffVersion);
                            applyGraphRuntime(handoffVersion);
                            if (thumbClientRef.current) thumbClientRef.current.restartForVersion();
                        } catch (e) { /* stays on the current version */ }
                    }
                    ingest(map, undefined, undefined, undefined, extraOrigins);
                });
            };
            // Kept current every render for the [] -dep drag-drop effect
            // below (same trick as ingestRef).
            const guardedIngestRef = React.useRef(guardedIngest);
            guardedIngestRef.current = guardedIngest;
            // New Material always replaces the current session (there's
            // nothing to merge, unlike a plain include drop), so it's
            // always gated behind the same unsaved-changes dialog.
            const guardedNewDocument = () => confirmReplace(true, () => newDocument());

            // ---- Page-wide drag & drop (identical to the viewer's) ----
            const ingestRef = React.useRef(ingest);
            ingestRef.current = ingest;
            // Disabled under VS Code: the editor is bound to a single opened
            // .mtlx file, so dropping other documents onto the page doesn't
            // apply.
            useWindowFileDrop({ activeRef, onFiles: guardedIngest, onDragState: setDragOver, disabled: IN_VSCODE, blockedRef: dropBlockedRef });

            // ---- Receive a material handed off from another view (the
            // "Send to Editor" buttons in viewer-app.jsx/node-preview.jsx,
            // via window.__mtlxPendingImport + 'mtlx-load-document'), routed
            // through guardedIngestRef so a dirty session still confirms.
            React.useEffect(() => {
                const handleImport = (payload) => {
                    if (!payload) return;
                    // Site handoffs (not the host's own open/reload) must not stay bound to the previously opened file.
                    if (IN_ELECTRON && !payload.reload && !payload.host && typeof window.__mtlxDetachDocument === 'function') {
                        window.__mtlxDetachDocument();
                    }
                    // Optional selection hint from a handoff (the docs page's
                    // "Send to Editor"). Reuses the post-scope-exit ref, which
                    // the [parsed, scope] effect below already consumes on a
                    // document load, so this needs no timing logic of its own.
                    // Assigned on EVERY import, null included: a hint whose
                    // load the user then cancelled cannot outlive the next one.
                    // A hint naming a node the document lacks is harmless —
                    // selectedNode resolves to null and displayNode falls back.
                    pendingScopeSelectRef.current = payload.select ? 'n:' + payload.select : null;
                    // Docs implementation-preview handoff: resolved once
                    // parsed settles, by the flow-rebuild effect below.
                    // returnHash (the docs page's own hash) rides along so
                    // goUpScope can send Backspace/breadcrumb-up back to
                    // Node Specs instead of the document root.
                    pendingImplRef.current = (payload.implOf && payload.select)
                        ? { nodedef: payload.implOf, fromId: 'n:' + payload.select, returnHash: payload.returnHash || null }
                        : null;
                    // View-only handoff (Scene Viewer material). Every
                    // handoff sets this explicitly, null included, so a
                    // later unflagged import always clears a stale lock.
                    pendingReadOnlyRef.current = payload.readOnly ? { source: payload.readOnlySource || '' } : null;
                    // Scene Viewer view-only handoffs name the document after
                    // its internal id (e.g. '__inline_mtlx_gold'); swap in the
                    // material's own name so the header/tab/export default
                    // don't leak that id. Falls back to the id with its
                    // internal prefix stripped when materialName is absent.
                    const rawHandoffName = payload.name || 'material';
                    const displayHandoffName = /^__(?:inline|usdshade|usdpreview)_/.test(rawHandoffName)
                        ? (payload.materialName || rawHandoffName.replace(/^__(?:inline|usdshade|usdpreview)_/, ''))
                        : rawHandoffName;
                    const safeName = (displayHandoffName || 'material').replace(/[^a-z0-9_\-]+/gi, '_') || 'material';
                    const map = Object.assign({}, payload.files || {}, {
                        [safeName + '.mtlx']: new Blob([payload.xml], { type: 'application/xml' }),
                    });
                    // A carried-over .mxsl Original (see openInGraphEditor's
                    // `mxsl`), keyed to the exact .mtlx key just created above.
                    const extraOrigins = payload.mxsl
                        ? { [safeName + '.mtlx']: { source: payload.mxsl.source, filename: payload.mxsl.filename } }
                        : undefined;
                    // Soft (no-confirm) reload of the SAME document: VS Code
                    // requires hostDocRef to confirm it; Electron requires
                    // payload.reload (its own file watcher).
                    if (IN_VSCODE) {
                        if (parsedRef.current && hostDocRef.current) externalReloadRef.current(map);
                        else ingestRef.current(map, undefined, false, true, extraOrigins);
                    } else if (IN_ELECTRON && payload.reload) {
                        if (parsedRef.current) externalReloadRef.current(map, payload.mxsl || undefined);
                        else ingestRef.current(map, undefined, undefined, undefined, extraOrigins);
                    } else {
                        guardedIngestRef.current(map, extraOrigins, payload.version || null);
                    }
                };
                if (window.__mtlxPendingImport) {
                    const payload = window.__mtlxPendingImport;
                    window.__mtlxPendingImport = null;
                    handleImport(payload);
                }
                const onLoadDoc = (e) => {
                    const payload = e.detail;
                    if (!payload) return;
                    window.__mtlxPendingImport = null;
                    handleImport(payload);
                };
                window.addEventListener('mtlx-load-document', onLoadDoc);
                return () => window.removeEventListener('mtlx-load-document', onLoadDoc);
            }, []);

            // Set by the restore effect below just before it dispatches a
            // recovered document; consumed by the watcher right after,
            // once that load settles (loadDocument()/ingest() end in
            // markSaved(), which would otherwise leave a restored,
            // still-unsaved document looking clean).
            const pendingRestoreDirtyRef = React.useRef(false);

            // ---- Restore a session captured by js/shared/mtlx-autosave.js
            // (item 8): builds the fileMap like handleImport does, xml
            // overlaid LAST so no texture with the same key can clobber it.
            const restoreDraft = async (record, opts) => {
                if (!record || !record.id) return;
                const blobs = await window.MtlxAutosave.getBlobs(record.id);
                const map = Object.assign({}, blobs);
                const safeName = (record.name || 'material').replace(/[^a-z0-9_\-]+/gi, '_') || 'material';
                map[safeName + '.mtlx'] = new Blob([record.xml || ''], { type: 'application/xml' });
                const commit = () => {
                    // Crash-safe adoption: the orphan is only removed once
                    // the restored doc has been re-saved under this tab's
                    // own session id (autosaveNote, item 6).
                    pendingAdoptRef.current = record.id;
                    pendingRestoreDirtyRef.current = true;
                    ingestRef.current(map);
                    if (opts && opts.onCommit) opts.onCommit();
                };
                // Auto path: no confirm needed, nothing is loaded yet.
                // Modal path: confirmReplace DIRECTLY, not the event path,
                // so a cancelled dialog never runs onCommit at all.
                if (opts && opts.auto) commit();
                else confirmReplace(true, commit);
            };
            // AutosaveRestoreDialog wiring: onCommit only fires once
            // confirmReplace accepts, so a cancelled confirm keeps the
            // dialog open and every offered session untouched.
            const onRestoreDraft = (record) => {
                restoreDraft(record, { onCommit: () => { setRestoreOffer(null); refreshRestorable(); } });
            };
            const onDiscardDraft = (record) => {
                window.MtlxAutosave.removeSession(record.id);
                setRestoreOffer((q) => {
                    const next = (q || []).filter((r) => r.id !== record.id);
                    return next.length ? next : null;
                });
                refreshRestorable();
            };
            const onDiscardAllDrafts = () => {
                const queue = restoreOffer;
                if (!queue) return;
                queue.forEach((s) => window.MtlxAutosave.removeSession(s.id));
                setRestoreOffer(null);
                refreshRestorable();
            };

            // ---- Adopt this tab's autosave session, GC stale drafts, and
            // either silently continue a marked draft (explicit continue-
            // intent) or queue orphaned sessions for the modal (item 7).
            React.useEffect(() => {
                if (!AUTOSAVE_ON) return;
                const auto = window.MtlxAutosave.adoptSession();
                autosaveIdRef.current = auto.id;
                prevSessionIdRef.current = auto.prevId;
                const continueRecord = auto.continueId ? window.MtlxAutosave.readRecord(auto.continueId) : null;
                // Set BEFORE anything async: closes the default-doc fetch
                // race on a warm cache (localStorage reads are sync).
                if (continueRecord) draftPendingRef.current = true;
                window.MtlxAutosave.gcSweep(auto.id);
                if (continueRecord) {
                    restoreDraft(continueRecord, { auto: true });
                } else {
                    const offers = window.MtlxAutosave.offerable(auto.id, auto.prevId);
                    if (offers.length) setRestoreOffer(offers);
                }
                refreshRestorable();
                // Mount-time only: a modal popping over active editing
                // mid-session would be hostile. Orphans from a late-crashed
                // sibling tab surface on the next reload instead.
            }, []);
            React.useEffect(() => {
                if (pendingRestoreDirtyRef.current && parsed && !isDirty) {
                    pendingRestoreDirtyRef.current = false;
                    markDirty();
                }
            }, [parsed, isDirty]);

            // ------------------------------------------------------------
            // VS Code extension bridge (bootstrap.js) — inert in the
            // browser. Exposes the graph's XML for Ctrl+S and a markSaved
            // hook; undo/redo defers to VS Code's native document undo.
            React.useEffect(() => {
                window.__mtlxGetGraphXml = async () => {
                    const { xml, error } = await resolveDocXmlRef.current();
                    if (xml == null) throw new Error(error || 'serialize failed');
                    return xml;
                };
                window.__mtlxMarkGraphSaved = () => markSaved();
                return () => {
                    delete window.__mtlxGetGraphXml;
                    delete window.__mtlxMarkGraphSaved;
                };
            }, []);

            // Default document: fetched through the normal ingest() path so
            // the session behaves exactly as if the user dropped the file.
            // Skipped silently when offline or when the user was faster.
            // Skipped entirely under VS Code: the host always sends the
            // opened document, so an unrelated default would be misleading
            // (and could otherwise win a race against a slow host payload).
            React.useEffect(() => {
                if (IN_VSCODE) return;
                setBusy(true);
                fetch(DEFAULT_GRAPH_URL)
                    .then((r) => {
                        if (!r.ok) throw new Error('HTTP ' + r.status);
                        return r.text();
                    })
                    .then((xml) => {
                        const hasSession = Object.keys(fileMapRef.current)
                            .some((k) => /\.mtlx$/i.test(k));
                        // draftPendingRef (item 9): an async autosave
                        // restore may still be in flight, don't stomp it.
                        if (hasSession || draftPendingRef.current) return;
                        ingestRef.current({
                            'standard_surface_marble_solid.mtlx': new Blob([xml], { type: 'application/xml' }),
                        });
                    })
                    .catch(() => {
                        setBusy(false);
                        const hasSession = Object.keys(fileMapRef.current)
                            .some((k) => /\.mtlx$/i.test(k));
                        if (!hasSession && !draftPendingRef.current && !IN_VSCODE) {
                            setStatus("Couldn't reach GitHub for the default document. Drop a .mtlx or .mxsl anywhere, use Open, or pick a Preset (top left).");
                        }
                    });
            }, []);

            // File > Open / File > Import each drive their own hidden
            // input by ref: a menu row can't be the <label> the old
            // toolbar button was.
            const openInputRef = React.useRef(null);
            const importInputRef = React.useRef(null);

            const onPickFiles = (e) => {
                const files = Array.from(e.target.files || []);
                e.target.value = '';
                // Desktop: a single .mtlx opens through main like a drop or
                // Cmd+O, so the file on disk is watched for external edits.
                if (typeof window.__mtlxDesktopOpenFiles === 'function' && window.__mtlxDesktopOpenFiles({ files }, 'graph')) return;
                const map = {};
                for (const f of files) {
                    map[f.webkitRelativePath || f.name] = f;
                }
                guardedIngest(map);
            };

            // Import is additive (textures merge, .mtlx documents join the
            // candidates list) so it never discards anything: no
            // confirmReplace guard, straight to ingest().
            const onPickImportFiles = (e) => {
                const map = {};
                for (const f of Array.from(e.target.files || [])) {
                    map[f.webkitRelativePath || f.name] = f;
                }
                e.target.value = '';
                ingest(map, undefined, true);
            };

            // (Re)build the flow whenever the document or the scope changes.
            // Port-mode changes (per node or global) update nodes IN PLACE —
            // positions are preserved; the Arrange button re-lays out.
            React.useEffect(() => {
                // Soft external reload (softReloadSkipRef, set before
                // setParsed in externalReload): same document, keep the
                // current selection instead of wiping it.
                if (softReloadSkipRef.current.selection) { softReloadSkipRef.current.selection = false; return; }
                if (!parsed) return;
                const pending = pendingScopeSelectRef.current;
                if (pending) {
                    // Just stepped out via Backspace/breadcrumb — select/
                    // preview the nodegraph we left instead of wiping the
                    // selection (consumed by the flow-rebuild effect below).
                    setSelectedId(pending);
                    setPreviewSel({ scope, id: pending });
                } else {
                    setSelectedId(null); // the old selection belongs to the old scope
                }
            }, [parsed, scope]);
            // Where we came from: whether this rebuild is entering/leaving
            // a nodegraph (scope change) vs. a new document load — used to
            // decide whether to re-fit the viewport (see switchedScope).
            const lastScopeRef = React.useRef({ parsed: null, scope: '' });
            React.useEffect(() => {
                // [mtlx-perf] flow rebuild timing (off unless MTLX_PERF_LOG).
                const __perfStart = MTLX_PERF_LOG ? performance.now() : 0;
                const cameFrom = lastScopeRef.current;
                lastScopeRef.current = { parsed, scope };
                if (!parsed) {
                    // Nothing to build — but a changeScope() call could have
                    // set scopeBusy while a document was mid-unload; clear
                    // it unconditionally so the overlay can never get stuck.
                    setScopeBusy(false);
                    return;
                }
                const switchedScope = cameFrom.parsed === parsed
                    && cameFrom.scope !== scope;
                // Entering = a scope change, a new document or the first build. Undo/redo and
                // external reload on the same scope keep the previous "more than 50 cards" call.
                const keepThumbs = thumbKeepRef.current;
                thumbKeepRef.current = false;
                thumbEnterRef.current = !(keepThumbs && cameFrom.parsed && cameFrom.scope === scope);
                // Consume the pending post-scope-exit selection (set by
                // Backspace/breadcrumb) — mark it .selected on the freshly
                // built flow, the same way focusNode() does.
                const pendingSelect = pendingScopeSelectRef.current;
                pendingScopeSelectRef.current = null;
                // Set only by an undo/redo restore; consumed once, so the next
                // real load or scope change builds fresh from the global.
                const restoredModes = restorePortModesRef.current;
                restorePortModesRef.current = null;
                const fitRequested = pendingFitRef.current;
                pendingFitRef.current = false;
                try {
                    const { descs, edges } = buildScope(parsed, scope);
                    const built = toFlow(descs, edges, flowOpts(restoredModes || undefined));
                    setFlow(pendingSelect ? {
                        edges: built.edges,
                        nodes: built.nodes.map((n) =>
                            n.selected === (n.id === pendingSelect) ? n : Object.assign({}, n, { selected: n.id === pendingSelect })),
                    } : built);
                    setError(null);
                    // Queued after the setFlow above, so it acts on the flow
                    // we just built. A pending frame target (set by
                    // goUpScope when returning to a specific node) wins over
                    // the plain whole-scope fit.
                    const frameId = pendingFrameRef.current;
                    pendingFrameRef.current = null;
                    if (frameId && built.nodes.some((n) => n.id === frameId)) {
                        // A card hidden in a minimized box: once the scope's backdrops are read, the box is framed instead.
                        if (bdLoadedScopeRef.current !== scope && !pendingRevealRef.current) pendingRevealRef.current = { scope, id: frameId, frame: true };
                        focusNode(frameId, false);
                        scheduleViewSettle(() => fitViewSoon({ nodes: [{ id: frameId }], duration: 400, padding: 0.4, maxZoom: 1.2 }));
                    } else if (frameId && frameId.indexOf('b:') === 0) {
                        // A backdrop picked in the search (revealCard): its node comes from bdState, drawn next render.
                        scheduleViewSettle(() => fitViewSoon({ nodes: [{ id: frameId }], duration: 400, padding: 0.3 }));
                    } else if (switchedScope || fitRequested) {
                        scheduleViewSettle(() => fitViewSoon({ padding: 0.15, duration: 350 }));
                    }
                    // Docs "View implementation" handoff: jump into the
                    // imported node's implementation nodegraph, same path
                    // "Explore Node Graph" uses from inside the editor.
                    const pendingImpl = pendingImplRef.current;
                    if (pendingImpl) {
                        pendingImplRef.current = null;
                        const graphName = parsed.implGraphByNodedef && parsed.implGraphByNodedef.get(pendingImpl.nodedef);
                        if (graphName && built.nodes.some((n) => n.id === pendingImpl.fromId)) {
                            openImplGraph(graphName, pendingImpl.fromId, pendingImpl.returnHash);
                        }
                    }
                } catch (e) {
                    setFlow({ nodes: [], edges: [] });
                    setError(errMsg(e));
                } finally {
                    // Unconditional on every exit path so the "Loading
                    // graph…" overlay (changeScope) can never get stuck on;
                    // a no-op when already false (plain load/import).
                    setScopeBusy(false);
                    if (MTLX_PERF_LOG) {
                        console.log('[mtlx-perf] flow rebuild: '
                            + (performance.now() - __perfStart).toFixed(1) + 'ms (scope: ' + (scope || '(root)') + ')');
                    }
                }
            }, [parsed, scope]);

            // Toggle ONE node between 'authored' and 'all' — in place, no
            // re-layout. Kept behind a ref so node data callbacks never go
            // stale.
            const togglePortsRef = React.useRef(() => {});
            togglePortsRef.current = (id) => {
                setFlow((prev) => ({
                    edges: prev.edges,
                    nodes: prev.nodes.map((n) => {
                        if (n.id !== id) return n;
                        const mode = n.data.portMode === 'all' ? 'authored' : 'all';
                        return Object.assign({}, n, {
                            data: Object.assign({}, n.data, {
                                portMode: mode,
                                inputs: visiblePortsFor(n.data.allInputs || [], mode),
                            }),
                        });
                    }),
                }));
            };

            // Global set/all — applies to every node in place.
            const setAllPorts = (mode) => {
                setGlobalPorts(mode);
                setFlow((prev) => ({
                    edges: prev.edges,
                    nodes: prev.nodes.map((n) => Object.assign({}, n, {
                        data: Object.assign({}, n.data, {
                            portMode: mode,
                            inputs: visiblePortsFor(n.data.allInputs || [], mode),
                        }),
                    })),
                }));
            };

            // Re-run auto-layout on current node sizes (after expand/
            // collapse/drag), and snapshot the new positions as xpos/ypos
            // so the layout survives reload/export and marks unsaved.
            const reorganize = () => {
                if (scopeLockedRef.current) return;
                const hid = bdHiddenRef.current;
                const toDesc = (n) => ({
                    id: n.id,
                    inputs: (n.data && n.data.inputs) || [],
                    outputs: (n.data && n.data.outputs) || [],
                    slx: n.data && n.data.slx, // a code node's wider, taller card
                    thumb: !!(n.data && n.data.thumb),
                    thumbSize: n.data && n.data.thumbSize,
                    value: n.data && n.data.value,
                    pos: null, // ignore stored editor positions: full re-layout
                });
                // Each box is one block in the layout: an open box holds its members laid out on their own,
                // a minimized box is its header card. Hidden members belong to their minimized box first.
                const boxes = bdStateRef.current;
                const blockOf = {};
                const memberKey = (id) => (BD_MEMBER_PREFIXES.indexOf(id.slice(0, 2)) !== -1 ? id.slice(2) : null);
                for (const pass of [true, false]) {
                    for (const b of boxes) {
                        if (!!b.minimized !== pass) continue;
                        for (const n of flow.nodes) {
                            const k = memberKey(n.id);
                            if (k && !blockOf[n.id] && b.contains.indexOf(k) !== -1 && (pass ? hid.has(n.id) : !hid.has(n.id))) blockOf[n.id] = 'b:' + b.name;
                        }
                    }
                }
                const padPx = BD_PAD_UNITS * BD_UNIT, headPx = BD_HEADER_UNITS * BD_UNIT;
                const blocks = boxes.map((b) => {
                    const id = 'b:' + b.name;
                    const shown = backdropsShownRect(b);
                    const block = { id, box: b, w: shown.w * BD_UNIT, h: shown.h * BD_UNIT, local: {} };
                    if (b.minimized) return block;
                    const members = flow.nodes.filter((n) => blockOf[n.id] === id).map(toDesc);
                    if (!members.length) return block;
                    const ids = new Set(members.map((d) => d.id));
                    const inner = layoutScope(members, flow.edges.filter((e) => ids.has(e.source) && ids.has(e.target)));
                    const placed = members.filter((d) => inner[d.id]);
                    const x0 = Math.min.apply(null, placed.map((d) => inner[d.id].x)), y0 = Math.min.apply(null, placed.map((d) => inner[d.id].y));
                    let x1 = x0, y1 = y0;
                    for (const d of placed) {
                        block.local[d.id] = { x: inner[d.id].x - x0 + padPx, y: inner[d.id].y - y0 + padPx + headPx };
                        x1 = Math.max(x1, inner[d.id].x + nodeWidth(d)); y1 = Math.max(y1, inner[d.id].y + nodeHeight(d));
                    }
                    block.w = x1 - x0 + 2 * padPx; block.h = y1 - y0 + 2 * padPx + headPx;
                    return block;
                });
                const blockById = {};
                blocks.forEach((bl) => { blockById[bl.id] = bl; });
                // Top level: free cards plus one stand-in card per block; wires to members attach to their block.
                const descsLike = flow.nodes.filter((n) => !blockOf[n.id] && !hid.has(n.id)).map(toDesc);
                const top = descsLike.concat(blocks.map((bl) => ({ id: bl.id, blockW: bl.w, blockH: bl.h })));
                const endOf = (id) => blockOf[id] || id;
                const seen = new Set();
                const topEdges = [];
                for (const e of flow.edges) {
                    const s = endOf(e.source), t = endOf(e.target);
                    if (s === t || seen.has(s + '>' + t) || (!blockById[s] && hid.has(s)) || (!blockById[t] && hid.has(t))) continue;
                    seen.add(s + '>' + t);
                    topEdges.push({ source: s, target: t });
                }
                const posOf = layoutScope(top, topEdges);

                // Re-stack i:/o: pseudo-nodes so their vertical order
                // follows descriptor (declaration) order instead of
                // dagre's own layout order. x stays whatever dagre picked.
                const restackByPrefix = (prefix) => {
                    const ids = flow.nodes.filter((n) => n.id.indexOf(prefix) === 0).map((n) => n.id).filter((id) => posOf[id]);
                    const ys = ids.map((id) => posOf[id].y).sort((a, b) => a - b);
                    ids.forEach((id, i) => { posOf[id] = Object.assign({}, posOf[id], { y: ys[i] }); });
                };
                restackByPrefix('i:');
                restackByPrefix('o:');
                // The restack swaps y between cards of different heights (thumbnails), so push
                // down anything that now overlaps the card above it in its column.
                const columns = {};
                for (const d of top) if (posOf[d.id]) (columns[posOf[d.id].x] = columns[posOf[d.id].x] || []).push(d);
                for (const col of Object.values(columns)) {
                    col.sort((m, k) => posOf[m.id].y - posOf[k.id].y);
                    let floor = -Infinity;
                    for (const d of col) {
                        if (posOf[d.id].y < floor) posOf[d.id] = Object.assign({}, posOf[d.id], { y: floor });
                        floor = posOf[d.id].y + (d.blockH != null ? d.blockH : nodeHeight(d)) + 28;
                    }
                }

                // Unpack the blocks: open members sit at their place inside the box, hidden members move with
                // their minimized box so it expands around them. Boxes get their block's rect exactly.
                const boxWrites = [];
                for (const bl of blocks) {
                    const at = posOf[bl.id];
                    delete posOf[bl.id];
                    if (!at) continue;
                    const dx = at.x - bl.box.rect.x * BD_UNIT, dy = at.y - bl.box.rect.y * BD_UNIT;
                    for (const n of flow.nodes) {
                        if (blockOf[n.id] !== bl.id) continue;
                        if (bl.local[n.id]) posOf[n.id] = { x: at.x + bl.local[n.id].x, y: at.y + bl.local[n.id].y };
                        else if (bl.box.minimized) posOf[n.id] = { x: n.position.x + dx, y: n.position.y + dy };
                    }
                    const sized = !bl.box.minimized && Object.keys(bl.local).length;
                    boxWrites.push(Object.assign({ name: bl.box.name, x: at.x, y: at.y }, sized ? { w: bl.w, h: bl.h } : {}));
                }
                commitLayout(flow.nodes.filter((n) => posOf[n.id]).map((n) => Object.assign({}, n, { position: posOf[n.id] })), { boxes: boxWrites });
                if (boxWrites.length) setBdRev((r) => r + 1);

                setFlow((prev) => ({
                    edges: prev.edges,
                    nodes: prev.nodes.map((n) => (posOf[n.id] ? Object.assign({}, n, { position: posOf[n.id] }) : n)),
                }));
                // Glide the viewport to the fresh layout once applied.
                // fitView returns false while nodes are unmeasured (a few
                // frames after a scope-change remount) — retry until it lands.
                fitViewSoon({ padding: 0.15, duration: 350 });
            };
            // Kept current every render so [] -dep effects never call a
            // stale closure (same trick as openAddRef/deleteSelectionRef).
            const reorganizeRef = React.useRef(reorganize);
            reorganizeRef.current = reorganize;

            // Best-effort native "leave site?" prompt for tab/window
            // close — browsers don't allow custom async logic there.
            // In-app actions get the full custom dialog (confirmReplace).
            React.useEffect(() => {
                const onBeforeUnload = (e) => {
                    if (!isDirty || window.__mtlxSuppressUnloadPrompt) return;
                    e.preventDefault();
                    e.returnValue = '';
                };
                window.addEventListener('beforeunload', onBeforeUnload);
                return () => window.removeEventListener('beforeunload', onBeforeUnload);
            }, [isDirty]);

            // Autosave final write (item 11): pagehide stamps closedAt
            // (tab is actually going away); a hidden tab is still alive,
            // so visibilitychange->hidden doesn't.
            React.useEffect(() => {
                if (!AUTOSAVE_ON) return;
                const onPagehide = () => { writeFinalRef.current(true); };
                const onVisibility = () => {
                    if (document.visibilityState === 'hidden') writeFinalRef.current(false);
                };
                window.addEventListener('pagehide', onPagehide);
                document.addEventListener('visibilitychange', onVisibility);
                return () => {
                    window.removeEventListener('pagehide', onPagehide);
                    document.removeEventListener('visibilitychange', onVisibility);
                };
            }, []);

            // Autosave heartbeat (item 12): bumps `beat` every 20s while
            // dirty, so a background-throttled tab's staleness clock
            // (offerable's STALE_MS) doesn't fire while it's actually alive.
            React.useEffect(() => {
                if (!AUTOSAVE_ON) return;
                const id = setInterval(() => {
                    if (dirtyRevRef.current !== savedRevRef.current) window.MtlxAutosave.beat();
                }, window.MtlxAutosave.BEAT_MS);
                return () => clearInterval(id);
            }, []);

            // Refresh File > Restore Autosaved's count on a sibling tab's
            // autosave write ('storage' fires only in OTHER tabs, exactly
            // the crashed-tab case) and when the user refocuses this one.
            React.useEffect(() => {
                if (!AUTOSAVE_ON) return;
                let timer = null;
                const scheduleRefresh = () => {
                    if (timer) clearTimeout(timer);
                    timer = setTimeout(() => { timer = null; refreshRestorable(); }, 200);
                };
                const onStorage = (e) => {
                    if (e.key != null && e.key.indexOf(window.MtlxAutosave.LS_PREFIX) !== 0) return;
                    scheduleRefresh();
                };
                window.addEventListener('storage', onStorage);
                window.addEventListener('focus', scheduleRefresh);
                return () => {
                    window.removeEventListener('storage', onStorage);
                    window.removeEventListener('focus', scheduleRefresh);
                    if (timer) clearTimeout(timer);
                };
            }, []);

            // Refresh File > Open Recent's count on mount and whenever the
            // window regains focus, same idiom as restorableCount above.
            React.useEffect(() => {
                if (!IN_ELECTRON) return;
                refreshRecentsCount();
                window.addEventListener('focus', refreshRecentsCount);
                return () => window.removeEventListener('focus', refreshRecentsCount);
            }, []);

            // Autosave producer registration (item 13): the missing half
            // of the handoff contract. save() reuses writeFinal, then
            // arms the continue marker so next mount auto-restores.
            React.useEffect(() => {
                if (!AUTOSAVE_ON || !window.MtlxHandoff) return;
                window.MtlxHandoff.register('graph', {
                    hasWork: () => !!parsedRef.current && dirtyRevRef.current !== savedRevRef.current,
                    canSave: () => {
                        if (!window.MtlxAutosave.available()) {
                            return { ok: false, reason: 'Autosave storage is unavailable in this browser.', bytes: 0 };
                        }
                        const resolved = scanExportTexturesRef.current().resolved;
                        let bytes = 0;
                        for (const t of resolved) {
                            const blob = fileMapRef.current[t.key];
                            if (blob) bytes += blob.size || 0;
                        }
                        if (resolved.length) {
                            const probe = window.MtlxAutosave.probeStorageSync();
                            if (!probe.ok) {
                                return { ok: false, reason: 'Texture storage is unavailable, likely private browsing.', bytes };
                            }
                        }
                        if (bytes > window.MtlxAutosave.BYTES_BUDGET) {
                            return { ok: false, reason: 'Dropped textures exceed the 100MB autosave budget.', bytes };
                        }
                        const xml = docXmlRef.current.xml;
                        if (typeof xml === 'string' && xml.length > AUTOSAVE_XML_MAX) {
                            return { ok: false, reason: 'The document is too large to autosave.', bytes };
                        }
                        return { ok: true, reason: null, bytes };
                    },
                    save: () => {
                        const ok = writeFinalRef.current(false);
                        if (ok) window.MtlxAutosave.setContinueMarker();
                        return ok;
                    },
                    exportForUser: () => {
                        const p = parsedRef.current;
                        const name = String((p && p.label) || 'document').split('/').pop().replace(/\.(mtlx|mxsl)$/i, '');
                        const resolved = scanExportTexturesRef.current().resolved;
                        exportZipRef.current(name, resolved);
                    },
                });
            }, []);

            // Sidebar-aware replacement for inst.fitView(opts): the params
            // panel is a docked flex sibling of the canvas host, not an
            // overlay, so the host's own rect already excludes it.
            const smartFitView = (opts) => {
                const inst = rfInstRef.current;
                const host = canvasHostRef.current;
                if (!inst) return false;
                const getBounds = RF && RF.getNodesBounds;
                const getViewport = RF && RF.getViewportForBounds;
                if (!host || typeof getBounds !== 'function' || typeof getViewport !== 'function'
                    || typeof inst.setViewport !== 'function' || typeof inst.getNodes !== 'function') {
                    return typeof inst.fitView === 'function' ? inst.fitView(opts) : false;
                }
                // Members of minimized boxes are hidden and never measured: leave them out of the fit.
                const allNodes = inst.getNodes().filter((n) => !n.hidden);
                const targetNodes = (opts && opts.nodes)
                    ? allNodes.filter((n) => opts.nodes.some((t) => t.id === n.id))
                    : allNodes;
                if (!targetNodes.length || targetNodes.some((n) => !n.width || !n.height)) return false;
                const rect = host.getBoundingClientRect();
                if (!rect.width || !rect.height) return false;
                // Small margin only: the docked sidebar is already
                // excluded from the host's rect, so no 320 term here.
                const sidebarWidth = 15; // mirrors the MiniMap's own occlusion constant
                const visibleWidth = Math.max(50, rect.width - sidebarWidth);
                const bounds = getBounds(targetNodes);
                const padding = (opts && typeof opts.padding === 'number') ? opts.padding : 0.15;
                const minZoom = (opts && opts.minZoom) || 0.05;
                const maxZoom = (opts && opts.maxZoom) || 2;
                const viewport = getViewport(bounds, visibleWidth, rect.height, minZoom, maxZoom, padding);
                inst.setViewport(viewport, { duration: (opts && opts.duration) || 0 });
                return true;
            };

            const fitViewSoon = (opts, tries = 40) => {
                const attempt = (left) => {
                    const inst = rfInstRef.current;
                    const ok = inst && smartFitView(opts) !== false;
                    if (!ok && left > 0) requestAnimationFrame(() => attempt(left - 1));
                };
                requestAnimationFrame(() => attempt(tries));
            };

            // Retries a view-settling call (a fit or a frame) after 400ms
            // and 1500ms on top of its own immediate rAF retries, covers a
            // slow first preview compile blocking the main thread long
            // enough for fitViewSoon's own retry budget to run out before
            // React Flow has measured the freshly built nodes. A generation
            // counter drops stale retries once a newer scope change starts.
            const viewSettleGenRef = React.useRef(0);
            const scheduleViewSettle = (fn) => {
                const gen = ++viewSettleGenRef.current;
                fn();
                setTimeout(() => { if (viewSettleGenRef.current === gen) fn(); }, 400);
                setTimeout(() => { if (viewSettleGenRef.current === gen) fn(); }, 1500);
            };

            const onNodeDoubleClick = (evt, node) => {
                // Fires for the same double-click the native host listener
                // already handles — routed through changeScope (not
                // setScope) so this can't beat the overlay's rebuild.
                if (node.data && node.data.kind === 'nodegraph') { changeScope(node.data.name); return; }
                if (node.data && node.data.implGraph) openImplGraph(node.data.implGraph, node.id);
            };

            // Set by revealCard on a scope change (and by focusNode before the new scope's backdrops are read).
            const pendingRevealRef = React.useRef(null);
            // Select a node (panel + ring) and, for jump links, glide the
            // viewport to it. For programmatic call sites — forces exactly
            // one node selected, unlike onNodeClick's real pointer-click handling.
            const focusNode = (id, pan) => {
                // Navigating never opens a box: a card hidden in a minimized backdrop shows the box (bdPeekAt). Right after
                // a scope change the backdrop refs still hold the scope just left, so the pendingRevealRef effect peeks.
                if (id && bdLoadedScopeRef.current !== scopeRef.current) { if (!pendingRevealRef.current) pendingRevealRef.current = { scope: scopeRef.current, id, frame: false }; }
                else if (id && bdHiddenRef.current.has(id)) {
                    const boxes = backdropsMinimizedFor(bdStateRef.current, id);
                    if (boxes.length) { bdPeekAt(boxes[0], id, false); return; }
                }
                selectCard(id, pan);
            };
            // focusNode without the hidden-card check (an explicit expand selects the card it just showed).
            // Like a canvas click on the card: any selected backdrop and the peek chip go.
            const selectCard = (id, pan) => {
                bdDeselectAll();
                setBdPeek(null);
                setSelectedId(id);
                setSelectedEdgeId(null); // node and edge selection are exclusive
                setSelectedEdgeIds((cur) => (cur.length ? [] : cur));
                setParamsOpen(true);
                // Real nodes, nodegraphs, and interface input/output
                // pseudo-nodes all become the preview target —
                // buildPreviewRenderable knows how to tap each kind.
                if (id && (id.indexOf('n:') === 0 || id.indexOf('g:') === 0
                        || id.indexOf('i:') === 0 || id.indexOf('o:') === 0 || id.indexOf('d:') === 0)) {
                    setPreviewSel((prev) =>
                        (prev && prev.id === id && prev.scope === scope) ? prev : { scope, id });
                }
                setFlow((prev) => ({
                    edges: prev.edges,
                    nodes: prev.nodes.map((n) =>
                        n.selected === (n.id === id) ? n : Object.assign({}, n, { selected: n.id === id })),
                }));
                if (pan) {
                    const inst = rfInstRef.current;
                    if (inst && typeof inst.fitView === 'function') {
                        smartFitView({ nodes: [{ id }], duration: 400, padding: 0.4, maxZoom: 1.2 });
                    }
                }
            };

            // F: frame the selected cards (else the primary one, else selected backdrops); nothing selected fits all.
            // Cards hidden inside a minimized backdrop have no size, so they are left out.
            const frameSelection = () => {
                const hidden = bdHiddenRef.current;
                let ids = flowRef.current.nodes.filter((n) => n.selected && !hidden.has(n.id)).map((n) => n.id);
                if (!ids.length && selectedIdRef.current && !hidden.has(selectedIdRef.current)) ids = [selectedIdRef.current];
                if (!ids.length) ids = bdStateRef.current.filter((b) => b.selected).map((b) => 'b:' + b.name);
                const all = () => smartFitView({ padding: 0.15, duration: 350 });
                if (!ids.length) return all();
                const nodes = ids.map((id) => ({ id }));
                const ok = smartFitView(ids.length === 1
                    ? { nodes, duration: 400, padding: 0.4, maxZoom: 1.2 }
                    : { nodes, duration: 400, padding: 0.3 });
                return ok === false ? all() : ok;
            };
            // Select upstream / downstream (graph-select.js): the whole chain in this scope, backdrops never selected.
            // seedId null starts from the whole selection (multi-selection menu); add keeps what is selected.
            const selectChain = (dir, seedId, add) => {
                const cur = flowRef.current;
                const known = new Set(cur.nodes.map((n) => n.id));
                const sel = cur.nodes.filter((n) => n.selected).map((n) => n.id);
                const seeds = seedId ? [seedId] : sel;
                if (!seeds.length || !seeds.every((id) => known.has(id))) return;
                const ids = graphChainSelection(cur.edges, seeds, dir, { known, hidden: bdHiddenRef.current, add: !!add, current: sel });
                const set = new Set(ids);
                setFlow((prev) => ({
                    edges: prev.edges,
                    nodes: prev.nodes.map((n) => (!!n.selected === set.has(n.id) ? n : Object.assign({}, n, { selected: set.has(n.id) }))),
                }));
                if (!add) setBdState((prev) => (prev.some((b) => b.selected) ? prev.map((b) => (b.selected ? Object.assign({}, b, { selected: false }) : b)) : prev));
                setBdPeek(null);
                setSelectedId(ids.length === 1 ? ids[0] : null);
                setSelectedEdgeId(null);
                setSelectedEdgeIds((cur2) => (cur2.length ? [] : cur2));
                setParamsOpen(true);
                if (ids.length === 1) notifyHostSelection(ids[0]);
            };
            // Menu rows get no event, so the Shift state of the last press or key stands in for it.
            const chainShiftRef = React.useRef(false);
            React.useEffect(() => {
                const f = (e) => { chainShiftRef.current = !!e.shiftKey; };
                window.addEventListener('pointerdown', f, true);
                window.addEventListener('keydown', f, true);
                return () => { window.removeEventListener('pointerdown', f, true); window.removeEventListener('keydown', f, true); };
            }, []);

            // React Flow's own click handling already updated .selected
            // by the time this fires (plain click vs. Shift/Ctrl toggle);
            // this just updates which node the panel/preview targets.
            const onNodeClick = (evt, node) => {
                if (node && node.type === 'backdrop') { bdClicked(evt, node); return; }
                setBdPeek(null);
                setSelectedId(node.id);
                setSelectedEdgeId(null);
                setSelectedEdgeIds((cur) => (cur.length ? [] : cur));
                setParamsOpen(true);
                if (node.id.indexOf('n:') === 0 || node.id.indexOf('g:') === 0
                        || node.id.indexOf('i:') === 0 || node.id.indexOf('o:') === 0 || node.id.indexOf('d:') === 0) {
                    setPreviewSel((prev) =>
                        (prev && prev.id === node.id && prev.scope === scope) ? prev : { scope, id: node.id });
                }
                // A modifier click extends a multi-selection: nothing single to sync.
                if (evt && (evt.shiftKey || evt.ctrlKey || evt.metaKey)) return;
                // A plain click inside a multi-selection collapses it to the clicked node.
                if (flowRef.current.nodes.some((n) => n.selected && n.id !== node.id)) {
                    setFlow((prev) => ({
                        edges: prev.edges,
                        nodes: prev.nodes.map((n) => (n.selected === (n.id === node.id) ? n
                            : Object.assign({}, n, { selected: n.id === node.id }))),
                    }));
                    if (rfStoreRef.current) rfStoreRef.current.setState({ nodesSelectionActive: false });
                }
                notifyHostSelection(node.id);
            };

            // Click an edge → select it (Del disconnects); click the pane →
            // drop every selection.
            const selectEdge = (edgeId) => {
                bdDeselectAll();
                setBdPeek(null);
                setSelectedEdgeId(edgeId);
                setSelectedEdgeIds((cur) => (cur.length ? [] : cur));
                setSelectedId(null);
                setFlow((prev) => ({
                    edges: prev.edges,
                    nodes: prev.nodes.map((n) =>
                        n.selected ? Object.assign({}, n, { selected: false }) : n),
                }));
            };
            const onEdgeClick = (evt, edge) => {
                evt.stopPropagation();
                selectEdge(edge.id);
            };
            const bdDeselectAll = () => setBdState((prev) => (prev.some((b) => b.selected) ? prev.map((b) => (b.selected ? Object.assign({}, b, { selected: false }) : b)) : prev));
            const clearSelection = () => {
                bdDeselectAll();
                setBdPeek(null);
                setSelectedId(null);
                setSelectedEdgeId(null);
                setSelectedEdgeIds((cur) => (cur.length ? [] : cur));
                setFlow((prev) => ({
                    edges: prev.edges,
                    nodes: prev.nodes.map((n) =>
                        n.selected ? Object.assign({}, n, { selected: false }) : n),
                }));
            };

            // ---- Selection sync with the VS Code host (E18, bootstrap.js).
            // Only USER picks are reported (onNodeClick, pane click, node
            // list); host 'mtlx-select' goes through focusNode, which never reports.
            // inScope: the card's scope when it is not the current one yet (a search pick that changes scope).
            const notifyHostSelection = (id, inScope) => {
                if (!IN_VSCODE || typeof window.__mtlxNotifySelection !== 'function') return;
                const m = id ? /^[nogid]:(.+)$/.exec(id) : null;
                if (id && !m) return;
                const sc = typeof inScope === 'string' ? inScope : scopeRef.current;
                window.__mtlxNotifySelection(m ? (sc ? sc + '/' + m[1] : m[1]) : null);
            };
            // A click on empty canvas selects the topmost backdrop under it (bodies are click-through). Pointer
            // travel tells a click from a pan or box-select; boxSelectingRef is already set on mousedown.
            const bdHitAtClick = (evt) => {
                const inst = rfInstRef.current;
                if (!evt || !inst || !bdStateRef.current.length || pointerTravel(evt) >= DRAG_SLOP_PX) return null;
                const pt = typeof inst.screenToFlowPosition === 'function' ? inst.screenToFlowPosition({ x: evt.clientX, y: evt.clientY })
                    : typeof inst.project === 'function' && canvasHostRef.current
                        ? (() => { const r = canvasHostRef.current.getBoundingClientRect(); return inst.project({ x: evt.clientX - r.left, y: evt.clientY - r.top }); })()
                        : null;
                return pt ? backdropsHitTest(bdBoxes(), { x: pt.x / BD_UNIT, y: pt.y / BD_UNIT }) : null;
            };
            const onPaneClick = (evt) => {
                const hit = bdHitAtClick(evt);
                clearSelection();
                notifyHostSelection(null);
                if (hit) { bdSelectOnly(hit); setParamsOpen(true); }
            };
            bdBodyDblRef.current = (evt) => {
                const hit = scopeLockedRef.current ? null : bdHitAtClick(evt);
                const b = hit && bdStateRef.current.find((x) => x.name === hit);
                if (!b || b.minimized) return;
                bdSelectOnly(hit);
                setBdNoteEditing(hit);
            };
            const selectedIdRef = React.useRef(selectedId);
            selectedIdRef.current = selectedId;
            // Pans only when the card is not fully inside the canvas; keeps the zoom.
            const panIntoViewIfNeeded = (id) => {
                const inst = rfInstRef.current;
                const host = canvasHostRef.current;
                if (!inst || !host || typeof inst.getNode !== 'function') return;
                const n = inst.getNode(id);
                if (!n || !n.width || !n.height) return;
                const vp = inst.getViewport();
                const rect = host.getBoundingClientRect();
                const pos = n.positionAbsolute || n.position;
                const x0 = pos.x * vp.zoom + vp.x;
                const y0 = pos.y * vp.zoom + vp.y;
                if (x0 >= 0 && y0 >= 0 && x0 + n.width * vp.zoom <= rect.width && y0 + n.height * vp.zoom <= rect.height) return;
                inst.setCenter(pos.x + n.width / 2, pos.y + n.height / 2, { zoom: vp.zoom, duration: 300 });
            };
            // Navigation never edits the document: a card hidden in a minimized box is selected for the side panel only
            // (no canvas flag), while the box glows and is panned to (frame: framed) until the selection moves (bdPeek).
            const bdPeekAt = (box, id, frame) => {
                bdSelectOnly(null);
                setSelectedId(id);
                setParamsOpen(true);
                setPreviewSel((prev) => (prev && prev.id === id && prev.scope === scopeRef.current) ? prev : { scope: scopeRef.current, id });
                setBdPeek({ scope: scopeRef.current, box, id, name: id.slice(2) });
                peekFlashRef.current = bdFlashPlan([{ join: box, leave: [] }]);
                if (frame) scheduleViewSettle(() => fitViewSoon({ nodes: [{ id: 'b:' + box }], duration: 400, padding: 0.4, maxZoom: 1.2 }));
                else panIntoViewIfNeeded('b:' + box);
            };
            // The one navigation-side expand, an explicit double-click on a list or search row: opens every minimized box
            // hiding the card (one undo step), then selects and frames it. False = nothing to expand.
            const bdExpandTo = (id) => {
                const boxes = backdropsMinimizedFor(bdStateRef.current, id);
                if (!boxes.length || scopeLockedRef.current) return false;
                boxes.forEach((nm) => bdEdit(nm, { minimized: false }));
                setBdPeek(null);
                selectCard(id, false);
                // fitViewSoon retries until the card the expand shows is measured.
                fitViewSoon({ nodes: [{ id }], duration: 400, padding: 0.4, maxZoom: 1.2 });
                return true;
            };
            // A backdrop row's double-click opens a minimized box (one undo step), selected and framed. False = not minimized.
            const bdExpandBox = (name) => {
                const b = bdStateRef.current.find((x) => x.name === name);
                if (!b || !b.minimized || scopeLockedRef.current || !bdEdit(name, { minimized: false })) return false;
                bdSelectOnly(name);
                setParamsOpen(true);
                fitViewSoon({ nodes: [{ id: 'b:' + name }], duration: 400, padding: 0.3 });
                return true;
            };
            // Row double-click: rowScope undefined = the current scope. A pick still entering its scope expands once read.
            const expandReveal = (rowScope, id) => {
                const target = rowScope === undefined ? scopeRef.current : String(rowScope || '');
                if (target !== scopeRef.current || bdLoadedScopeRef.current !== target) {
                    const r = pendingRevealRef.current;
                    if (r && r.scope === target && r.id === id) { r.expand = true; return true; }
                    return false;
                }
                if (id.indexOf('b:') === 0) return bdExpandBox(id.slice(2));
                const nodes = flowRef.current.nodes || [];
                let node = nodes.find((n) => n.id === id);
                if (!node && id.indexOf('d:') === 0) node = nodes.find((n) => n.data && n.data.nodedef === id.slice(2));
                return !!node && bdHiddenRef.current.has(node.id) && bdExpandTo(node.id);
            };
            // Node-list hover glow on the card, or on the minimized box hiding it plus its hover chip (data-hover-peek on
            // the box and its hidden chip slot, revealed by CSS below). Plain DOM attributes: a hover re-renders nothing.
            const hoverGlowRef = React.useRef({ el: null, id: null });
            const hoverMark = (el, id, peek) => {
                if (id) el.setAttribute('data-hover-glow', id); else el.removeAttribute('data-hover-glow');
                [el, el.querySelector('[data-bd-hover-slot]')].forEach((x) => {
                    if (!x) return;
                    if (peek) x.setAttribute('data-hover-peek', peek); else x.removeAttribute('data-hover-peek');
                });
            };
            const setHoverGlow = (id) => {
                const host = canvasHostRef.current;
                let target = null, peek = null;
                if (id && host && bdLoadedScopeRef.current === scopeRef.current) {
                    const boxes = bdHiddenRef.current.has(id) ? backdropsMinimizedFor(bdStateRef.current, id) : null;
                    if (!boxes) target = id;
                    else if (boxes.length) {
                        target = 'b:' + boxes[0];
                        peek = id.slice(2);
                    }
                }
                const el = target ? host.querySelector('.react-flow__node[data-id="' + CSS.escape(target) + '"]') : null;
                const prev = hoverGlowRef.current.el;
                if (prev && prev !== el) hoverMark(prev, null, null);
                if (el) hoverMark(el, id, peek);
                hoverGlowRef.current = { el, id: el ? id : null };
            };
            React.useEffect(() => { setHoverGlow(null); }, [scope, parsed]);
            // A click peek, an edit, a rename or a delete under a still-hovered row re-aims (or drops) its marks.
            React.useEffect(() => { if (hoverGlowRef.current.id) setHoverGlow(hoverGlowRef.current.id); }, [bdState, bdPeek, docRev]);
            // R4 revealCard { scope, id }: enter the scope if needed, select the card, then frame it ('frame', sidebar
            // search) or pan to it ('pan', VS Code host select, keeps the zoom). A card hidden in a minimized box shows
            // the box instead (bdPeekAt), never expanding it. Unknown targets are ignored. False = no document yet.
            const revealCard = (detail, how) => {
                const p = parsedRef.current;
                if (!p) return false;
                const frame = how === 'frame';
                const target = String(detail.scope || '');
                let id = String(detail.id || '');
                if (!id) return true;
                if (target && !((p.nodegraphs && p.nodegraphs.indexOf(target) !== -1)
                        || (p.functionalGraphs && p.functionalGraphs.indexOf(target) !== -1))) return true;
                const isBd = id.indexOf('b:') === 0;
                if (target !== scopeRef.current) {
                    scopeOriginRef.current = null;
                    // Cards select through the rebuild's pending selection, backdrops once their scope is read.
                    if (!isBd) pendingScopeSelectRef.current = id;
                    if (frame) pendingFrameRef.current = id;
                    pendingRevealRef.current = { scope: target, id, frame, pan: !frame };
                    changeScope(target);
                    return true;
                }
                if (isBd) {
                    if (!bdStateRef.current.some((b) => b.name === id.slice(2))) return true;
                    bdSelectOnly(id.slice(2));
                    setParamsOpen(true);
                    if (frame) fitViewSoon({ nodes: [{ id }], duration: 400, padding: 0.3 });
                    else panIntoViewIfNeeded(id);
                    return true;
                }
                const nodes = flowRef.current.nodes || [];
                let node = nodes.find((n) => n.id === id);
                if (!node && id.indexOf('d:') === 0) node = nodes.find((n) => n.data && n.data.nodedef === id.slice(2));
                if (!node) return true;
                id = node.id;
                if (!frame && selectedIdRef.current === id && node.selected) return true;
                if (bdLoadedScopeRef.current !== scopeRef.current) {
                    pendingRevealRef.current = { scope: scopeRef.current, id, frame, pan: !frame };
                } else if (bdHiddenRef.current.has(id)) {
                    const boxes = backdropsMinimizedFor(bdStateRef.current, id);
                    if (boxes.length) { bdPeekAt(boxes[0], id, frame); return true; }
                }
                selectCard(id, false);
                if (frame) fitViewSoon({ nodes: [{ id }], duration: 400, padding: 0.4, maxZoom: 1.2 });
                else panIntoViewIfNeeded(id);
                return true;
            };
            const applyHostSelect = (detail) => revealCard(detail, 'pan');
            // pendingRevealRef: once this scope's backdrops are read (bdLoadedScopeRef), a minimized box holding the
            // card is shown instead (bdPeekAt, framed for a framing reveal), or expanded after a row double-click.
            React.useEffect(() => {
                const r = pendingRevealRef.current;
                if (!r || r.scope !== scopeRef.current || bdLoadedScopeRef.current !== r.scope) return;
                pendingRevealRef.current = null;
                // A backdrop target: the entered scope may have preselected its first output; the box wins.
                if (r.id.indexOf('b:') === 0) {
                    if (r.expand && bdExpandBox(r.id.slice(2))) return;
                    if (bdState.some((b) => b.name === r.id.slice(2))) { bdSelectOnly(r.id.slice(2)); setParamsOpen(true); }
                    return;
                }
                const boxes = backdropsMinimizedFor(bdState, r.id);
                if (!boxes.length || (r.expand && bdExpandTo(r.id))) return;
                bdPeekAt(boxes[0], r.id, !!r.frame);
            }, [bdState]);
            // The glow lasts while the hidden card stays the selection and its box stays minimized, in its scope; expanding
            // the box selects the card on the canvas too, like a row double-click's expand does.
            React.useEffect(() => {
                if (!bdPeek) return;
                const b = bdState.find((x) => x.name === bdPeek.box);
                const valid = scope === bdPeek.scope && bdLoadedScopeRef.current === scope && b && b.contains.indexOf(bdPeek.name) !== -1;
                if (valid && !b.minimized) { setBdPeek(null); focusNode(bdPeek.id, false); panIntoViewIfNeeded(bdPeek.id); return; }
                if (!valid || selectedId !== bdPeek.id || bdState.some((x) => x.selected) || selectedEdgeId || selectedEdgeIds.length) setBdPeek(null);
            }, [bdPeek, bdState, scope, selectedId, selectedEdgeId, selectedEdgeIds]);
            const applyHostSelectRef = React.useRef(applyHostSelect);
            applyHostSelectRef.current = applyHostSelect;
            React.useEffect(() => {
                if (!IN_VSCODE) return undefined;
                const consume = (detail) => {
                    if (detail && applyHostSelectRef.current(detail) && window.__mtlxPendingSelect === detail) {
                        delete window.__mtlxPendingSelect;
                    }
                };
                const onSelect = (e) => consume(e.detail);
                window.addEventListener('mtlx-select', onSelect);
                window.__mtlxGraphSelectionState = () => ({
                    loaded: !!parsedRef.current,
                    scope: scopeRef.current,
                    selectedId: selectedIdRef.current,
                    selectedCards: (flowRef.current.nodes || []).filter((n) => n.selected).map((n) => n.id),
                    cardCount: (flowRef.current.nodes || []).length,
                });
                return () => {
                    window.removeEventListener('mtlx-select', onSelect);
                    delete window.__mtlxGraphSelectionState;
                };
            }, []);
            // A select that arrived before the document (or this view) was ready.
            React.useEffect(() => {
                if (IN_VSCODE && parsed && window.__mtlxPendingSelect && applyHostSelectRef.current(window.__mtlxPendingSelect)) {
                    delete window.__mtlxPendingSelect;
                }
            }, [parsed]);

            // ---- Right-click context menus --------------------------------
            // Selection rule, as every desktop node editor does it: right-
            // clicking an UNSELECTED node takes over the selection; right-
            // clicking inside an existing one leaves it entirely alone.
            const onNodeContextMenu = (evt, node) => {
                if (node && node.type === 'backdrop') { bdOpenMenu(node.id.slice(2), evt.clientX, evt.clientY); return; }
                const already = flow.nodes.some((n) => n.id === node.id && n.selected);
                // pan=false: focusNode(id, true) animates the viewport, which
                // would slide the graph out from under a point-anchored menu.
                if (!already) focusNode(node.id, false);
                setCtxMenu({ kind: 'node', x: evt.clientX, y: evt.clientY, nodeId: node.id });
            };
            // The multi-selection rect: its existence means the selection is
            // already what the user meant, so nothing is re-selected.
            const onSelectionContextMenu = (evt) => {
                setCtxMenu({ kind: 'node', x: evt.clientX, y: evt.clientY, nodeId: selectedId });
            };
            const onEdgeContextMenu = (evt, edge) => {
                // No stopPropagation (unlike onEdgeClick): it would stop the
                // canvas host's preventDefault from ever running.
                if (selectedEdgeId !== edge.id && selectedEdgeIds.indexOf(edge.id) === -1) selectEdge(edge.id);
                setCtxMenu({ kind: 'edge', x: evt.clientX, y: evt.clientY, edgeId: edge.id });
            };
            // Deliberately no clearSelection: right-click never collapses a
            // selection, and the pane rows still act on it.
            const onPaneContextMenu = (evt) => {
                setCtxMenu({ kind: 'pane', x: evt.clientX, y: evt.clientY });
            };

            // The flow edge feeding a given input — the panel uses it to
            // label and jump to the connection's source node.
            const sourceOfInput = (nodeId, inputName) => {
                const e = flow.edges.find((e2) => e2.target === nodeId && e2.targetHandle === 'in:' + inputName);
                return e ? e.source : null;
            };

            const FAST_UNIFORM_TYPES = { float: 1, integer: 1, boolean: 1, vector2: 1, vector3: 1, color3: 1, vector4: 1, color4: 1 };
            // Push a committed value edit straight into the live preview's
            // uniforms (no rebuild); any non-match falls back to a full
            // rebuild — never wrong-but-fast.
            const tryFastUniformUpdate = (nodeId, inputName, newValue, type) => {
                if (thumbClientRef.current) thumbClientRef.current.noteActivity();
                const view = previewViewRef.current;
                // view.__outdated: an in-place material swap (APPLY path
                // in graph/preview.jsx) is in flight — bail and let the
                // docRev-triggered rebuild/apply pick up this edit instead.
                if (!view || view.__outdated || !FAST_UNIFORM_TYPES[type]) return false;
                if (nodeId.indexOf('i:') === 0) {
                    // A functional scope's interface pin is compiled from a
                    // transient copy of the nodedef; let docRev rebuild it
                    // rather than poke a uniform that may not even exist.
                    const o = ifaceOwner();
                    if (o && o.functional) return false;
                }
                const name = nodeId.slice(2);
                const path = nodeId.indexOf('i:') === 0
                    ? (scope ? scope + '/' : '') + name
                    : (nodeId.indexOf('g:') === 0 ? name : (scope ? scope + '/' : '') + name) + '/' + inputName;
                let matches = (view.introspected || []).filter((u) =>
                    u.path && (u.path === path || u.path.slice(-(path.length + 1)) === '/' + path)
                    && view.uniforms[u.name]);
                if (!matches.length && view.__compoundRoot && nodeId.indexOf('n:') === 0 && scope === '') {
                    // The compound wrapper promotes this node's inputs onto
                    // __pv_rootInst as <node>_<input>; match that flattened
                    // name before falling back to the plain loose match.
                    const promoted = (view.introspected || []).filter((u) =>
                        u.path && u.path.split('/').pop() === name + '_' + inputName && view.uniforms[u.name]);
                    const distinct = new Set(promoted.map((u) => u.name));
                    if (distinct.size === 1) matches = promoted;
                }
                if (!matches.length
                        && nodeId.indexOf('i:') !== 0
                        && previewTarget && previewTarget.id === nodeId
                        && (previewTarget.scope || '') === scope) {
                    // Codegen often drops the node prefix from surface-
                    // shader input paths; trusted only while previewing the
                    // edited node itself, and only when the name is unambiguous.
                    const loose = (view.introspected || []).filter((u) =>
                        u.path && u.path.split('/').pop() === inputName && view.uniforms[u.name]);
                    const distinct = new Set(loose.map((u) => u.name));
                    if (distinct.size === 1) matches = loose;
                }
                if (!matches.length) return false;
                let plain;
                if (type === 'float') { plain = parseFloat(newValue); if (isNaN(plain)) return false; }
                else if (type === 'integer') { plain = parseInt(newValue, 10); if (isNaN(plain)) return false; }
                else if (type === 'boolean') { plain = /^true$/i.test(String(newValue).trim()); }
                else {
                    const n = VEC_SIZE[type];
                    const parts = String(newValue || '').split(',').map((x) => parseFloat(x));
                    if (parts.length !== n || parts.some((x) => !isFinite(x))) return false;
                    plain = parts;
                }
                for (const m of matches) {
                    const u = view.uniforms[m.name];
                    if (Array.isArray(plain)) {
                        if (!u.value || !u.value.set) return false;
                        u.value.set.apply(u.value, plain);
                    } else u.value = plain;
                }
                graphMark('preview.uniform');
                return true; // continuous rAF shows it next frame
            };

            // Commit-time transparency re-check for uniform-fast-path edits:
            // the baked hwTransparency verdict may go stale (e.g. opacity
            // dragged 1.0->0.5); re-runs it and bumps docRev only if flipped.
            const transparencyRecheckRef = React.useRef({ running: false, queued: false });
            const scheduleTransparencyRecheck = () => {
                const st = transparencyRecheckRef.current;
                if (st.running) { st.queued = true; return; }
                st.running = true;
                (async () => {
                    try {
                        do {
                            st.queued = false;
                            const view = previewViewRef.current;
                            // Verdict flips don't matter while Force Transparency
                            // is off — skip (a regen on flip would be wasted work).
                            if (!(window.getForceTransparency && window.getForceTransparency())) continue;
                            if (!parsed || !view || view.__outdated) continue;
                            const wasTransparent = !!view.isTransparent;
                            let verdict = null;
                            try {
                                const { mx, gen } = await graphMxEnv();
                                verdict = await window.checkTargetTransparency({
                                    mx, gen,
                                    buildRenderable: () => window.buildPreviewRenderable(parsed, previewTarget),
                                });
                            } catch (e) { /* verdict stays null (indeterminate) */ }
                            const cur = previewViewRef.current;
                            if (verdict === null || cur !== view || cur.__outdated) continue;
                            if (!!verdict !== wasTransparent) setDocRev((r) => r + 1);
                        } while (st.queued);
                    } finally {
                        st.running = false;
                    }
                })();
            };

            // Resolve a flow id ('n:'/'g:') to its document element — a
            // real node via `container`, a nodegraph via `doc` regardless
            // of scope. Shared by applyParamEdit/applyColorspace.
            const elForFlowId = (container, doc, id) => {
                const name = id.slice(2);
                if (id.indexOf('n:') === 0 && container) return mxSafe(() => container.getNode(name), null);
                if (id.indexOf('g:') === 0) return docChild(doc, name) || mxSafe(() => doc.getNodeGraph(name), null);
                return null;
            };

            // Shared repatch tail: re-derive visible ports from updated
            // allInputs — re-deriving (not caching `inputs`) is what drops
            // a value-restored-to-default row out of "set inputs" mode.
            const withPatchedInputs = (n, upd) => {
                const allInputs = (n.data.allInputs || n.data.inputs || []).map(upd);
                return Object.assign({}, n, {
                    data: Object.assign({}, n.data, {
                        allInputs,
                        inputs: visiblePortsFor(allInputs, n.data.portMode || 'authored'),
                    }),
                });
            };

            // Write a new literal value onto an input — into the real doc
            // when bindings allow it, always into the on-screen flow. The
            // flow is patched IN PLACE so layout/positions survive.
            const applyParamEdit = (nodeId, inputName, newValue, undoTag) => {
                if (guardLocked()) return;
                // An edit that RESTORES the nodedef default un-sets the
                // input (element removed, row stops counting as "set");
                // interface-input pseudo nodes always keep their element.
                const fNode = flow.nodes.find((n) => n.id === nodeId);
                const fMeta = (fNode && nodeId.indexOf('i:') !== 0)
                    ? (fNode.data.allInputs || fNode.data.inputs || []).find((i) => i.name === inputName)
                    : null;
                const revertsToDefault = !!fMeta && nodeId.indexOf('n:') === 0
                    && !fMeta.connected && !fMeta.colorspace
                    && fMeta.defValue !== undefined && newValue === fMeta.defValue;
                if (parsed) {
                    const name = nodeId.slice(2);
                    const container = scopeContainer();
                    let wrote = false;
                    let fastType = '';
                    if (nodeId.indexOf('i:') === 0) {
                        // Interface-input pseudo node: the pin owner (nodedef
                        // when functional, else the graph) carries the value;
                        // mxWriteValue writes the raw attribute, not setValueString.
                        const o = ifaceOwner();
                        if (o && o.functional && !o.local) {
                            setError('This definition comes from the library. Copy it into the document to edit its interface.');
                            return;
                        }
                        const target = o && o.owner ? mxSafe(() => o.owner.getInput(name), null) : null;
                        wrote = !!target && mxSafe(() => { mxWriteValue(target, newValue, mxElType(target)); return true; }, false);
                        fastType = target ? mxSafe(() => mxElType(target), '') : '';
                    } else {
                        const el = elForFlowId(container, parsed.doc, nodeId);
                        if (revertsToDefault) {
                            // Drop the authored element (when there is one) —
                            // the nodedef default takes over again.
                            const target = el ? mxSafe(() => el.getInput(inputName), null) : null;
                            wrote = !target || mxSafe(() => { el.removeChild(inputName); return true; }, false);
                            fastType = fMeta.type;
                        } else if (el) {
                            // Create-or-fetch with a GUARANTEED type, then
                            // write the raw attribute — the old addInput+
                            // setValueString mistyped inputs, breaking recompiles.
                            const t = (fMeta && fMeta.type) || '';
                            const target = ensureTypedInput(parsed.doc, el, inputName, t);
                            wrote = !!target && mxSafe(() => { mxWriteValue(target, newValue, t || mxElType(target)); return true; }, false);
                            fastType = t || (target ? mxSafe(() => mxElType(target), '') : '');
                        }
                    }
                    if (wrote) {
                        // Value-only edits can update the live view's
                        // uniforms in place — skip the docRev-triggered
                        // rebuild (shader re-gen + view teardown) entirely.
                        if (!tryFastUniformUpdate(nodeId, inputName, newValue, fastType)) {
                            setDocRev((r) => r + 1); // document changed → re-render the material preview
                        } else {
                            scheduleTransparencyRecheck(); // fast path skipped regen — transparency verdict may be stale
                        }
                        markDirty(undoTag || ('param:' + nodeId + ':' + inputName));
                    } else console.warn('node-graph: value shown on screen, but the document element could not be written (' + nodeId + '/' + inputName + ')');
                }
                setFlow((prev) => ({
                    edges: prev.edges,
                    nodes: prev.nodes.map((n) => {
                        if (n.id !== nodeId) return n;
                        if (nodeId.indexOf('i:') === 0) {
                            return Object.assign({}, n, { data: Object.assign({}, n.data, { value: newValue }) });
                        }
                        const upd = (i) => i.name === inputName
                            ? Object.assign({}, i, { value: newValue, authored: !revertsToDefault })
                            : i;
                        return withPatchedInputs(n, upd);
                    }),
                }));
            };

            // Test-only hooks (counts spec, tests/perf/graph-baseline.mjs), installed
            // only when a test created window.__mtlxGraphCounters before load.
            const applyParamEditRef = React.useRef(applyParamEdit);
            applyParamEditRef.current = applyParamEdit;
            React.useEffect(() => {
                if (!window.__mtlxGraphCounters) return undefined;
                window.__mtlxGraphTest = {
                    applyParamEdit: (id, input, value) => applyParamEditRef.current(id, input, value),
                    // The VS Code host select ('mtlx-select' { scope, id }), for specs outside the webview.
                    hostSelect: (detail) => applyHostSelectRef.current(detail),
                    // Unconnected float inputs of the current scope's nodes, in card order.
                    paramCandidates: () => {
                        const out = [];
                        for (const n of flowRef.current.nodes) {
                            if (typeof n.id !== 'string' || n.id.indexOf('n:') !== 0 || !n.data) continue;
                            for (const i of (n.data.allInputs || n.data.inputs || [])) {
                                if (i.type !== 'float' || i.connected || i.nodename || i.nodegraph || i.interfacename) continue;
                                out.push({ id: n.id, input: i.name, value: i.value != null ? i.value : i.defValue });
                            }
                        }
                        return out;
                    },
                };
                return () => { delete window.__mtlxGraphTest; };
            }, []);

            // Names added via registerPickedFile never round-trip through
            // disk, so externalReload's host-resent map can't include them —
            // tracked here so externalReload can preserve them instead.
            const pickedFileNamesRef = React.useRef(new Set());

            // A texture picked from the parameter panel joins the session's
            // file map — the preview binds it by name, exactly like a
            // dropped file. Nothing re-parses; the map is a texture source.
            const registerPickedFile = (file) => {
                const merged = Object.assign({}, fileMapRef.current, { [file.name]: file });
                fileMapRef.current = merged;
                setFileMap(merged);
                pickedFileNamesRef.current.add(file.name);
                // Autosave (item 10): eager single-blob put, closing the
                // pick-then-wire race under the 350ms undo debounce.
                if (AUTOSAVE_ON && autosaveIdRef.current) {
                    window.MtlxAutosave.putBlobs(autosaveIdRef.current, [{ key: file.name, blob: file }])
                        .then((storedKeys) => { storedKeys.forEach((k) => lastPersistedKeysRef.current.add(k)); });
                }
            };

            // Tag an input with a COLORSPACE (or clear it) — a codegen
            // decision that recompiles. `inputType` defaults to 'filename'
            // but must be passed for color3/color4 inputs to avoid a mismatch.
            const applyColorspace = (nodeId, inputName, cs, inputType) => {
                if (!parsed) return;
                if (guardLocked()) return;
                const type = inputType || 'filename';
                const name = nodeId.slice(2);
                const container = scopeContainer();
                let target = null;
                if (nodeId.indexOf('i:') === 0) {
                    const o = ifaceOwner();
                    if (o && o.functional && !o.local) {
                        setError('This definition comes from the library. Copy it into the document to edit its interface.');
                        return;
                    }
                    target = o && o.owner ? mxSafe(() => o.owner.getInput(name), null) : null;
                } else {
                    const el = elForFlowId(container, parsed.doc, nodeId);
                    // The input must exist to carry the attribute (an empty
                    // value is valid); created with a guaranteed type.
                    if (el) target = ensureTypedInput(parsed.doc, el, inputName, type);
                }
                if (!target) {
                    console.warn('node-graph: could not tag a colorspace on ' + nodeId + '/' + inputName);
                    return;
                }
                if (cs) {
                    mxSetColorspace(target, cs);
                } else {
                    mxRemoveAttr(target, 'colorspace');
                    // An input element now carrying NOTHING reverts outright
                    // (same rule as severConnection / value reverts).
                    const bare = !mxElAttr(target, 'value')
                        && !CONN_ATTRS.some((a) => mxElAttr(target, a));
                    if (bare && nodeId.indexOf('n:') === 0) {
                        const par = mxSafe(() => target.getParent(), null);
                        if (par) mxSafe(() => { par.removeChild(inputName); return true; }, false);
                    }
                }
                setDocRev((r) => r + 1);
                markDirty();
                // Patch the flow meta in place so the row's select shows it.
                setFlow((prev) => ({
                    edges: prev.edges,
                    nodes: prev.nodes.map((n) => {
                        if (n.id !== nodeId) return n;
                        if (nodeId.indexOf('i:') === 0) {
                            // i: nodes store their scalar as flat data, not
                            // an inputs array, so withPatchedInputs would be
                            // a no-op here (see applyParamEdit's i: branch).
                            return Object.assign({}, n, { data: Object.assign({}, n.data, { colorspace: cs || '' }) });
                        }
                        const upd = (i) => i.name !== inputName ? i
                            : Object.assign({}, i, {
                                colorspace: cs || '',
                                authored: !!cs || i.connected
                                    || (i.defValue !== undefined && i.value !== i.defValue),
                            });
                        return withPatchedInputs(n, upd);
                    }),
                }));
            };

            // Interface-input pseudo node's UI metadata (uiname/uifolder/
            // uimin/uimax/uiadvanced) has no codegen effect, so this skips
            // setDocRev; markDirty still runs to push an undo snapshot.
            const applyInterfaceMeta = (nodeId, patch) => {
                if (!parsed || nodeId.indexOf('i:') !== 0) return;
                if (guardLocked()) return;
                const name = nodeId.slice(2);
                const o = ifaceOwner();
                if (o && o.functional && !o.local) {
                    setError('This definition comes from the library. Copy it into the document to edit its interface.');
                    return;
                }
                const target = o && o.owner ? mxSafe(() => o.owner.getInput(name), null) : null;
                if (!target) {
                    console.warn('node-graph: could not apply interface metadata on ' + nodeId);
                    return;
                }
                Object.keys(patch).forEach((key) => {
                    const value = patch[key];
                    if (key === 'uiadvanced') {
                        if (value) mxSetAttr(target, key, 'true');
                        else mxRemoveAttr(target, key);
                        return;
                    }
                    if (value) mxSetAttr(target, key, value);
                    else mxRemoveAttr(target, key);
                });
                markDirty('ifacemeta:' + nodeId);
                setFlow((prev) => ({
                    edges: prev.edges,
                    nodes: prev.nodes.map((n) => n.id === nodeId
                        ? Object.assign({}, n, { data: Object.assign({}, n.data, patch) })
                        : n),
                }));
            };

            // ---- Definition panel actions (nodedef/functional-graph cards) --
            // Shared tail for every mutating action below: refresh the
            // definitions inventory, mark the doc dirty, and rebuild the
            // whole scope so cards + the sidebar pick up the edit, the
            // same rebuild renameElement performs after a document mutation.
            const refreshAfterDefEdit = (nodedefName) => {
                refreshDefinitions(parsed);
                markDirty('def:' + nodedefName);
                setDocRev((r) => r + 1);
                const { descs, edges } = buildScope(parsed, scope);
                const rebuilt = toFlow(descs, edges, flowOpts(capturePortModes()));
                setFlow(rebuilt);
            };

            // Rename a nodedef, then rewrite every node/nodegraph that
            // pins it via nodedef=. MaterialX's setName does NOT do this.
            const renameDefinition = (oldName, newName) => {
                if (!parsed) return;
                const def = docChild(parsed.doc, oldName);
                if (!def) { setError('Definition "' + oldName + '" is not in this document.'); return; }
                if (newName === oldName) return;
                if (!isValidMtlxName(newName)) {
                    setError('"' + newName + '" is not a valid MaterialX name: ' + describeInvalidMtlxName(newName) + '.');
                    return;
                }
                if (docChild(parsed.doc, newName)) { setError('A sibling element already has this name.'); return; }
                mxSafe(() => { def.setName(newName); return true; }, false);
                for (const g of docChildren(parsed.doc).filter((el) => mxElCat(el) === 'nodegraph')) {
                    if (mxElAttr(g, 'nodedef') === oldName) mxSetAttr(g, 'nodedef', newName);
                    for (const n of vecToArray(mxSafe(() => g.getNodes(), []))) {
                        if (mxElAttr(n, 'nodedef') === oldName) mxSetAttr(n, 'nodedef', newName);
                    }
                }
                for (const n of vecToArray(mxSafe(() => parsed.doc.getNodes(), []))) {
                    if (mxElAttr(n, 'nodedef') === oldName) mxSetAttr(n, 'nodedef', newName);
                }
                if (selectedId === 'd:' + oldName) setSelectedId('d:' + newName);
                setPreviewSel((prev) => (prev && prev.id === 'd:' + oldName) ? { scope: prev.scope, id: 'd:' + newName } : prev);
                refreshAfterDefEdit(newName);
            };

            // Change the nodedef's node= string, refused while any node
            // in the document still resolves against the OLD string, since
            // that node would silently stop matching this definition.
            const setDefinitionNode = (nodedefName, nodeString) => {
                if (!parsed) return;
                const def = docChild(parsed.doc, nodedefName);
                if (!def) { setError('Definition "' + nodedefName + '" is not in this document.'); return; }
                if (!isValidMtlxName(nodeString)) {
                    setError('"' + nodeString + '" is not a valid MaterialX name: ' + describeInvalidMtlxName(nodeString) + '.');
                    return;
                }
                const oldNode = mxSafe(() => def.getNodeString(), '');
                if (nodeString === oldNode) return;
                const hasInstance = (container) => vecToArray(mxSafe(() => container.getNodes(), []))
                    .some((n) => mxElCat(n) === oldNode);
                let blocked = hasInstance(parsed.doc);
                if (!blocked) {
                    for (const g of docChildren(parsed.doc).filter((el) => mxElCat(el) === 'nodegraph')) {
                        if (hasInstance(g)) { blocked = true; break; }
                    }
                }
                if (blocked) { setError('Rename the instances first.'); return; }
                mxSafe(() => { def.setNodeString(nodeString); return true; }, false);
                refreshAfterDefEdit(nodedefName);
            };

            // nodegroup/version/isdefaultversion/uiname/doc on the nodedef
            // element itself, same mxSetAttr/mxRemoveAttr shape as applyInterfaceMeta.
            const applyDefinitionMeta = (nodedefName, patch) => {
                if (!parsed) return;
                const def = docChild(parsed.doc, nodedefName);
                if (!def) { setError('Definition "' + nodedefName + '" is not in this document.'); return; }
                Object.keys(patch).forEach((key) => {
                    const value = patch[key];
                    if (key === 'nodegroup') {
                        if (value) mxSafe(() => { def.setNodeGroup(value); return true; }, false);
                        else mxRemoveAttr(def, 'nodegroup');
                        return;
                    }
                    if (key === 'version') {
                        if (value) mxSafe(() => { def.setVersionString(value); return true; }, false);
                        else mxRemoveAttr(def, 'version');
                        return;
                    }
                    if (key === 'isdefaultversion') {
                        mxSafe(() => { def.setDefaultVersion(!!value); return true; }, false);
                        if (!value) mxRemoveAttr(def, 'isdefaultversion');
                        return;
                    }
                    if (value) mxSetAttr(def, key, value);
                    else mxRemoveAttr(def, key);
                });
                refreshAfterDefEdit(nodedefName);
            };

            const addDefinitionInput = (nodedefName, rawName, type) => {
                if (!parsed) return;
                const def = docChild(parsed.doc, nodedefName);
                if (!def) { setError('Definition "' + nodedefName + '" is not in this document.'); return; }
                const trimmed = (rawName || '').trim();
                let name;
                if (trimmed) {
                    if (!isValidMtlxName(trimmed)) {
                        setError('"' + trimmed + '" is not a valid MaterialX name: ' + describeInvalidMtlxName(trimmed) + '.');
                        return;
                    }
                    if (mxSafe(() => def.getInput(trimmed), null)) { setError('Input "' + trimmed + '" already exists.'); return; }
                    name = trimmed;
                } else {
                    name = mxSafe(() => def.createValidChildName('input1'), 'input1');
                }
                const el = mxSafe(() => def.addInput(name, type), null);
                if (!el) { setError('Could not add the input.'); return; }
                if (mxElType(el) !== type) {
                    mxSafe(() => {
                        if (typeof el.setType === 'function') el.setType(type);
                        else el.setAttribute('type', type);
                        return true;
                    }, false);
                    if (mxElType(el) !== type) mxSetAttr(el, 'type', type);
                }
                refreshAfterDefEdit(nodedefName);
            };

            // Removing an input the implementation graph(s) still reference
            // via interfacename= clears those references first, with a
            // confirm since it silently changes the graph's own wiring.
            const removeDefinitionInput = (nodedefName, name) => {
                if (!parsed) return;
                const def = docChild(parsed.doc, nodedefName);
                if (!def) { setError('Definition "' + nodedefName + '" is not in this document.'); return; }
                const entry = (parsed.definitions || []).find((e) => e.nodedef === nodedefName);
                const referrers = [];
                for (const gName of (entry && entry.graphs) || []) {
                    const g = docChild(parsed.doc, gName) || mxSafe(() => parsed.doc.getNodeGraph(gName), null);
                    if (!g) continue;
                    for (const p of collectConnectables(g)) {
                        if (mxElAttr(p, 'interfacename') === name) referrers.push(p);
                    }
                }
                if (referrers.length) {
                    const ok = window.confirm('Remove input "' + name + '"? ' + referrers.length
                        + ' connection(s) inside the implementation will be cleared.');
                    if (!ok) return;
                    referrers.forEach((el) => mxRemoveAttr(el, 'interfacename'));
                }
                mxSafe(() => { def.removeInput(name); return true; }, false);
                refreshAfterDefEdit(nodedefName);
            };

            // Rename an input, then rewrite interfacename= referrers inside
            // every graph implementing this nodedef.
            const renameDefinitionInput = (nodedefName, oldName, newName) => {
                if (!parsed || oldName === newName) return;
                if (!isValidMtlxName(newName)) {
                    setError('"' + newName + '" is not a valid MaterialX name: ' + describeInvalidMtlxName(newName) + '.');
                    return;
                }
                const def = docChild(parsed.doc, nodedefName);
                if (!def) { setError('Definition "' + nodedefName + '" is not in this document.'); return; }
                if (mxSafe(() => def.getInput(newName), null)) { setError('Input "' + newName + '" already exists.'); return; }
                const input = mxSafe(() => def.getInput(oldName), null);
                if (!input) return;
                mxSafe(() => { input.setName(newName); return true; }, false);
                const entry = (parsed.definitions || []).find((e) => e.nodedef === nodedefName);
                for (const gName of (entry && entry.graphs) || []) {
                    const g = docChild(parsed.doc, gName) || mxSafe(() => parsed.doc.getNodeGraph(gName), null);
                    if (!g) continue;
                    for (const p of collectConnectables(g)) {
                        if (mxElAttr(p, 'interfacename') === oldName) mxSetAttr(p, 'interfacename', newName);
                    }
                }
                refreshAfterDefEdit(nodedefName);
            };

            // Reorders `name` among `siblingNames` to land at `toIndex`
            // (clamped), via setChildIndex against the current occupant
            // of that slot. False when there's nothing to do.
            const moveChildAmong = (parent, siblingNames, name, toIndex) => {
                const clamped = Math.max(0, Math.min(toIndex, siblingNames.length - 1));
                const idx = siblingNames.indexOf(name);
                if (idx === -1 || idx === clamped) return false;
                return mxSafe(() => { parent.setChildIndex(name, parent.getChildIndex(siblingNames[clamped])); return true; }, false);
            };

            const moveDefinitionInputTo = (nodedefName, name, toIndex) => {
                if (!parsed) return;
                const def = docChild(parsed.doc, nodedefName);
                if (!def) { setError('Definition "' + nodedefName + '" is not in this document.'); return; }
                const names = vecToArray(mxSafe(() => def.getInputs(), [])).map(mxElName);
                if (!moveChildAmong(def, names, name, toIndex)) return;
                refreshAfterDefEdit(nodedefName);
            };

            // Reorder a declared input using swap semantics: this child's
            // index becomes its neighbour's, shifting the rest along.
            const moveDefinitionInput = (nodedefName, name, delta) => {
                if (!parsed) return;
                const def = docChild(parsed.doc, nodedefName);
                if (!def) { setError('Definition "' + nodedefName + '" is not in this document.'); return; }
                const names = vecToArray(mxSafe(() => def.getInputs(), [])).map(mxElName);
                const idx = names.indexOf(name);
                if (idx === -1) return;
                moveDefinitionInputTo(nodedefName, name, idx + delta);
            };

            const setDefinitionInputValue = (nodedefName, name, value) => {
                if (!parsed) return;
                const def = docChild(parsed.doc, nodedefName);
                if (!def) { setError('Definition "' + nodedefName + '" is not in this document.'); return; }
                const input = mxSafe(() => def.getInput(name), null);
                if (!input) return;
                if (value === '') mxRemoveAttr(input, 'value');
                else mxWriteValue(input, value, mxElType(input));
                refreshAfterDefEdit(nodedefName);
            };

            // uiname/uifolder/doc/uimin/uimax/uisoftmin/uisoftmax/uiadvanced/
            // defaultgeomprop/enum/enumvalues/colorspace on a declared input.
            const applyDefinitionInputMeta = (nodedefName, name, patch) => {
                if (!parsed) return;
                const def = docChild(parsed.doc, nodedefName);
                if (!def) { setError('Definition "' + nodedefName + '" is not in this document.'); return; }
                const input = mxSafe(() => def.getInput(name), null);
                if (!input) return;
                Object.keys(patch).forEach((key) => {
                    const value = patch[key];
                    if (key === 'uiadvanced') {
                        if (value) mxSetAttr(input, key, 'true');
                        else mxRemoveAttr(input, key);
                        return;
                    }
                    if (value) mxSetAttr(input, key, value);
                    else mxRemoveAttr(input, key);
                });
                refreshAfterDefEdit(nodedefName);
            };

            // Changing a declared input's type drops its old literal value
            // (and colorspace, unless the new type is still color-managed)
            // since neither necessarily fits the new type.
            const setDefinitionInputType = (nodedefName, name, type) => {
                if (!parsed) return;
                const def = docChild(parsed.doc, nodedefName);
                if (!def) { setError('Definition "' + nodedefName + '" is not in this document.'); return; }
                const input = mxSafe(() => def.getInput(name), null);
                if (!input) return;
                mxSafe(() => {
                    if (typeof input.setType === 'function') input.setType(type);
                    else input.setAttribute('type', type);
                    return true;
                }, false);
                if (mxElType(input) !== type) mxSetAttr(input, 'type', type);
                mxRemoveAttr(input, 'value');
                if (!ifaceColorManaged(type)) mxRemoveAttr(input, 'colorspace');
                refreshAfterDefEdit(nodedefName);
            };

            // Outputs are declared on the nodedef AND on every graph that
            // implements it (both name the same interface pin), so add/
            // remove/rename/retype all mirror across the whole set.
            const addDefinitionOutput = (nodedefName, rawName, type) => {
                if (!parsed) return;
                const def = docChild(parsed.doc, nodedefName);
                if (!def) { setError('Definition "' + nodedefName + '" is not in this document.'); return; }
                const trimmed = (rawName || '').trim();
                let name;
                if (trimmed) {
                    if (!isValidMtlxName(trimmed)) {
                        setError('"' + trimmed + '" is not a valid MaterialX name: ' + describeInvalidMtlxName(trimmed) + '.');
                        return;
                    }
                    if (mxSafe(() => def.getOutput(trimmed), null)) { setError('Output "' + trimmed + '" already exists.'); return; }
                    name = trimmed;
                } else {
                    name = mxSafe(() => def.createValidChildName('out'), 'out');
                }
                const el = mxSafe(() => def.addOutput(name, type), null);
                if (!el) { setError('Could not add the output.'); return; }
                if (mxElType(el) !== type) mxSetAttr(el, 'type', type);
                const entry = (parsed.definitions || []).find((e) => e.nodedef === nodedefName);
                for (const gName of (entry && entry.graphs) || []) {
                    const g = docChild(parsed.doc, gName) || mxSafe(() => parsed.doc.getNodeGraph(gName), null);
                    if (!g || mxSafe(() => g.getOutput(name), null)) continue;
                    const gOut = mxSafe(() => g.addOutput(name, type), null);
                    if (gOut && mxElType(gOut) !== type) mxSetAttr(gOut, 'type', type);
                }
                refreshAfterDefEdit(nodedefName);
            };

            const removeDefinitionOutput = (nodedefName, name) => {
                if (!parsed) return;
                const def = docChild(parsed.doc, nodedefName);
                if (!def) { setError('Definition "' + nodedefName + '" is not in this document.'); return; }
                if (vecToArray(mxSafe(() => def.getOutputs(), [])).length <= 1) return; // never remove the last output
                mxSafe(() => { def.removeOutput(name); return true; }, false);
                const entry = (parsed.definitions || []).find((e) => e.nodedef === nodedefName);
                for (const gName of (entry && entry.graphs) || []) {
                    const g = docChild(parsed.doc, gName) || mxSafe(() => parsed.doc.getNodeGraph(gName), null);
                    if (g) mxSafe(() => { g.removeOutput(name); return true; }, false);
                }
                refreshAfterDefEdit(nodedefName);
            };

            const renameDefinitionOutput = (nodedefName, oldName, newName) => {
                if (!parsed || oldName === newName) return;
                if (!isValidMtlxName(newName)) {
                    setError('"' + newName + '" is not a valid MaterialX name: ' + describeInvalidMtlxName(newName) + '.');
                    return;
                }
                const def = docChild(parsed.doc, nodedefName);
                if (!def) { setError('Definition "' + nodedefName + '" is not in this document.'); return; }
                if (mxSafe(() => def.getOutput(newName), null)) { setError('Output "' + newName + '" already exists.'); return; }
                const defOut = mxSafe(() => def.getOutput(oldName), null);
                if (!defOut) return;
                mxSafe(() => { defOut.setName(newName); return true; }, false);
                const entry = (parsed.definitions || []).find((e) => e.nodedef === nodedefName);
                for (const gName of (entry && entry.graphs) || []) {
                    const g = docChild(parsed.doc, gName) || mxSafe(() => parsed.doc.getNodeGraph(gName), null);
                    if (!g) continue;
                    const gOut = mxSafe(() => g.getOutput(oldName), null);
                    if (gOut) mxSafe(() => { gOut.setName(newName); return true; }, false);
                    // Root referrers: nodegraph=<gName> output=<oldName>.
                    for (const p of collectConnectables(parsed.doc)) {
                        if (mxElAttr(p, 'nodegraph') === gName && mxElAttr(p, 'output') === oldName) {
                            mxSetAttr(p, 'output', newName);
                        }
                    }
                }
                refreshAfterDefEdit(nodedefName);
            };

            // Reorders a declared output on the nodedef AND mirrors the
            // same move on every implementing graph (same enumeration as
            // renameDefinitionOutput above), since both name the same pin.
            const moveDefinitionOutputTo = (nodedefName, name, toIndex) => {
                if (!parsed) return;
                const def = docChild(parsed.doc, nodedefName);
                if (!def) { setError('Definition "' + nodedefName + '" is not in this document.'); return; }
                const names = vecToArray(mxSafe(() => def.getOutputs(), [])).map(mxElName);
                moveChildAmong(def, names, name, toIndex);
                const entry = (parsed.definitions || []).find((e) => e.nodedef === nodedefName);
                for (const gName of (entry && entry.graphs) || []) {
                    const g = docChild(parsed.doc, gName) || mxSafe(() => parsed.doc.getNodeGraph(gName), null);
                    if (!g) continue;
                    const gNames = vecToArray(mxSafe(() => g.getOutputs(), [])).map(mxElName);
                    moveChildAmong(g, gNames, name, toIndex);
                }
                refreshAfterDefEdit(nodedefName);
            };

            const moveDefinitionOutput = (nodedefName, name, delta) => {
                if (!parsed) return;
                const def = docChild(parsed.doc, nodedefName);
                if (!def) { setError('Definition "' + nodedefName + '" is not in this document.'); return; }
                const names = vecToArray(mxSafe(() => def.getOutputs(), [])).map(mxElName);
                const idx = names.indexOf(name);
                if (idx === -1) return;
                moveDefinitionOutputTo(nodedefName, name, idx + delta);
            };

            const setDefinitionOutputType = (nodedefName, name, type) => {
                if (!parsed) return;
                const def = docChild(parsed.doc, nodedefName);
                if (!def) { setError('Definition "' + nodedefName + '" is not in this document.'); return; }
                const defOut = mxSafe(() => def.getOutput(name), null);
                if (defOut && mxElType(defOut) !== type) mxSetAttr(defOut, 'type', type);
                const entry = (parsed.definitions || []).find((e) => e.nodedef === nodedefName);
                for (const gName of (entry && entry.graphs) || []) {
                    const g = docChild(parsed.doc, gName) || mxSafe(() => parsed.doc.getNodeGraph(gName), null);
                    const gOut = g ? mxSafe(() => g.getOutput(name), null) : null;
                    if (gOut && mxElType(gOut) !== type) mxSetAttr(gOut, 'type', type);
                }
                refreshAfterDefEdit(nodedefName);
            };

            // A fresh nodegraph wired to this nodedef via setNodeDefString,
            // seeded with one unconnected output per the nodedef's own:
            // the minimum shape buildScope needs to treat it as an implementation.
            const createImplementationGraph = (nodedefName) => {
                if (!parsed) return;
                const def = docChild(parsed.doc, nodedefName);
                if (!def) { setError('Definition "' + nodedefName + '" is not in this document.'); return; }
                const doc = parsed.doc;
                const base = nodedefName.replace(/^ND_/, 'NG_');
                const gName = mxSafe(() => doc.createValidChildName(base), base);
                const g = mxSafe(() => doc.addNodeGraph(gName), null);
                if (!g) { setError('Could not create an implementation graph.'); return; }
                mxSafe(() => { g.setNodeDefString(nodedefName); return true; }, false);
                for (const out of nodedefPorts(def).outputs) {
                    const gOut = mxSafe(() => g.addOutput(out.name, out.type), null);
                    if (gOut && mxElType(gOut) !== out.type) mxSetAttr(gOut, 'type', out.type);
                }
                refreshAfterDefEdit(nodedefName);
                changeScope(gName);
            };

            // Shadows the library nodedef with a document-local copy so
            // its interface becomes editable (mirrors the library-owned
            // guard used throughout renameElement/applyInterfaceMeta/etc).
            const copyLibraryDefinition = (nodedefName) => {
                if (!parsed) return;
                if (docChild(parsed.doc, nodedefName)) { setError('"' + nodedefName + '" is already in this document.'); return; }
                const libDef = mxSafe(() => parsed.doc.getNodeDef(nodedefName), null);
                if (!libDef) { setError('Could not find "' + nodedefName + '" in the library.'); return; }
                const outType = (nodedefPorts(libDef).outputs[0] || {}).type || 'color3';
                const nodeString = mxSafe(() => libDef.getNodeString(), '') || nodedefName;
                const copy = mxSafe(() => parsed.doc.addNodeDef(nodedefName, outType, nodeString), null);
                if (!copy) { setError('Could not copy the definition into the document.'); return; }
                mxSafe(() => { copy.copyContentFrom(libDef); return true; }, false);
                mxSafe(() => { copy.setName(nodedefName); return true; }, false);
                refreshAfterDefEdit(nodedefName);
            };

            // Creates a brand-new nodedef from scratch (Tab palette's
            // "node definition" row, or the Edit menu's "New Node
            // Definition…"), optionally paired with a fresh implementation
            // graph wired to it via setNodeDefString.
            const createDefinition = ({ node, type, nodegroup, withGraph }) => {
                if (!parsed) return;
                const trimmed = (node || '').trim();
                if (!isValidMtlxName(trimmed)) {
                    setError('"' + trimmed + '" is not a valid MaterialX name: ' + describeInvalidMtlxName(trimmed) + '.');
                    return;
                }
                const doc = parsed.doc;
                const ndName = mxSafe(() => doc.createValidChildName('ND_' + trimmed + '_' + type), 'ND_' + trimmed + '_' + type);
                const def = mxSafe(() => doc.addNodeDef(ndName, type, trimmed), null);
                if (!def) { setError('Could not create the node definition.'); return; }
                if (nodegroup) mxSafe(() => { def.setNodeGroup(nodegroup); return true; }, false);
                let ngName = '';
                if (withGraph) {
                    ngName = mxSafe(() => doc.createValidChildName('NG_' + trimmed + '_' + type), 'NG_' + trimmed + '_' + type);
                    const g = mxSafe(() => doc.addNodeGraph(ngName), null);
                    if (g) {
                        mxSafe(() => { g.setNodeDefString(ndName); return true; }, false);
                        const out = mxSafe(() => g.addOutput('out', type), null);
                        if (out && mxElType(out) !== type) mxSetAttr(out, 'type', type);
                    } else {
                        ngName = '';
                    }
                }
                refreshAfterDefEdit(ndName);
                if (ngName) {
                    changeScope(ngName);
                } else {
                    setSelectedId('d:' + ndName);
                    setPreviewSel({ scope: '', id: 'd:' + ndName });
                }
            };

            const openGraph = (gName) => { changeScope(gName); };

            // Serialize the CURRENT document with a retry against the
            // transient '__pv_*' preview-tap race: up to 8 retries, 250ms
            // apart. Shared by Export and the Document XML dialog (item 8).
            const resolveDocXml = async (attempt) => {
                if (!parsed) return { xml: null, error: 'no document' };
                try {
                    return { xml: serializeSlxSynced(parsed), error: null };
                } catch (e) {
                    if (e && e.transient) {
                        if ((attempt || 0) < 8) {
                            await new Promise((r) => setTimeout(r, 250));
                            return resolveDocXml((attempt || 0) + 1);
                        }
                        return { xml: null, error: 'a preview render is stuck mid-generation, please try again.' };
                    }
                    return { xml: null, error: errMsg(e) };
                }
            };

            // Kept current every render so the []-dep VS Code bridge
            // effect can serialize THIS render's document — capturing
            // resolveDocXml directly would pin the first render's null parsed.
            const resolveDocXmlRef = React.useRef(null);
            resolveDocXmlRef.current = resolveDocXml;

            // Derives the default export base name (no extension) from
            // the parsed document's label — shared by exportMtlx and the
            // Export dialog's prefilled filename field.
            const defaultExportBase = () => String((parsed && parsed.label) || 'document').split('/').pop().replace(/\.(mtlx|mxsl)$/i, '');

            // Hand the current document off to the material viewer (item
            // F2.2's "Send to Viewer"). Serializes through the same
            // resolveDocXml() as Export; `files` excludes the .mtlx itself.
            // View-only scene material: reload the same document editable, unsaved, named <base>_copy.
            const reopenAsCopy = async () => {
                if (!parsed) return;
                const { xml, error } = await resolveDocXml();
                if (xml == null) {
                    setError('Reopen as copy failed: ' + error);
                    return;
                }
                const files = looseFilesFrom(fileMapRef.current);
                const select = selectedId && selectedId.indexOf('n:') === 0 ? selectedId.slice(2) : null;
                pendingRestoreDirtyRef.current = true;
                const payload = {
                    xml, name: defaultExportBase() + '_copy', files, select,
                    implOf: null, readOnly: false, readOnlySource: null, mxsl: null,
                };
                window.__mtlxPendingImport = payload;
                window.dispatchEvent(new CustomEvent('mtlx-load-document', { detail: payload }));
            };

            const sendToViewer = async () => {
                if (!parsed) return;
                const { xml, error } = await resolveDocXml();
                if (xml == null) {
                    setError('Send to Viewer failed: ' + error);
                    return;
                }
                const files = looseFilesFrom(fileMapRef.current);
                // Carry the preview geometry across. 'pernode' is a graph-only
                // mode and 'buffer2d' is deliberately not offered in the
                // viewer, so neither travels: the viewer keeps its own.
                const mode = window.readGraphGeomMode ? window.readGraphGeomMode() : null;
                const geometry = (mode && mode !== 'pernode' && mode !== 'buffer2d') ? mode : null;
                // Carry the .mxsl Original across too, so the viewer's Export
                // dialog keeps offering it instead of losing it on handoff.
                const mxsl = mxslOriginal ? { source: mxslOriginal.source, filename: mxslOriginal.filename } : null;
                openInViewer({ xml, name: defaultExportBase(), files, geometry, mxsl });
            };

            // Serialize the CURRENT document (edits, connections, layout)
            // and write it as .mtlx; prefers a native save-file picker,
            // falling back to anchor-download when unavailable/failed.
            const doExportMtlx = async (nameOverride, { attribution = readExportAttributionPref() } = {}) => {
                if (!parsed) return false;
                const { xml, error } = await resolveDocXml();
                if (xml == null) {
                    setError('Export failed: ' + error);
                    return false;
                }
                const base = nameOverride || defaultExportBase();
                const exportedXml = attribution ? await attributeExportedXml(xml, activeGraphVersion()) : xml;
                const blob = new Blob([exportedXml], { type: 'application/xml' });
                if (IN_ELECTRON && window.mtlxDesktop) {
                    try {
                        const result = await window.mtlxDesktop.saveMtlx({ xml: exportedXml, suggestedName: base + '.mtlx' });
                        if (result && result.ok) {
                            markSaved();
                            return true;
                        }
                        if (result && result.canceled) return false;
                        // any other failure falls through to the picker/download path below
                    } catch (e) {
                        // bridge call itself failed, fall through the same way
                    }
                }
                if (typeof window.showSaveFilePicker === 'function') {
                    let handle = null;
                    try {
                        handle = await window.showSaveFilePicker({
                            suggestedName: base + '.mtlx',
                            types: [{ description: 'MaterialX document', accept: { 'application/xml': ['.mtlx'] } }],
                        });
                    } catch (e) {
                        if (e && e.name === 'AbortError') return false; // user canceled — no download, no markSaved
                        handle = null; // picker failed for some other reason — fall back to the anchor
                    }
                    if (handle) {
                        try {
                            const w = await handle.createWritable();
                            await w.write(blob);
                            await w.close();
                            markSaved();
                            return true;
                        } catch (e) {
                            setError('Export failed: ' + errMsg(e));
                            return false;
                        }
                    }
                }
                downloadBlob(blob, base + '.mtlx');
                markSaved(); // the just-downloaded file matches the current document
                return true;
            };
            // In-app Save / Save As (item 3a): the File menu's own entries,
            // since titleBarStyle 'hidden' means the native menu bar and its
            // Ctrl+S/Ctrl+Shift+S accelerators are the only other way in.
            // Sends the SAME bytes the accelerator sends (window.__mtlxGetGraphXml,
            // not doExportMtlx's post-attributeExportedXml string) so in-app
            // Save and Ctrl+S always write identical content.
            const doSaveInApp = async (forceDialog) => {
                if (!parsed || !IN_ELECTRON || !window.mtlxDesktop) return false;
                if (docReadOnlyRef.current) {
                    // Silent otherwise; the amber "View only" strip already
                    // explains the lock.
                    return false;
                }
                if (typeof window.__mtlxGetGraphXml !== 'function') {
                    setStatus('Save failed: graph view is not ready.');
                    return false;
                }
                let xml;
                try {
                    xml = await window.__mtlxGetGraphXml();
                } catch (e) {
                    setStatus('Save failed: ' + errMsg(e));
                    return false;
                }
                const suggestedName = defaultExportBase() + '.mtlx';
                let result;
                try {
                    result = await window.mtlxDesktop.saveMtlx({ xml, suggestedName, forceDialog: !!forceDialog });
                } catch (e) {
                    setStatus('Save failed: ' + errMsg(e));
                    return false;
                }
                if (result && result.ok) {
                    markSaved();
                    return true;
                }
                if (result && result.canceled) return false;
                setStatus('Save failed: ' + ((result && result.error) || 'unknown error'));
                return false;
            };
            // File > Open Recent's dialog picks a path and hands it here.
            // Routed through main's openMtlxRouted (via mtlx-open-recent),
            // which prunes and reports a missing file instead of failing silently.
            const onOpenRecentPath = async (filePath) => {
                if (typeof window.__mtlxOpenRecent !== 'function') return;
                let result;
                try {
                    result = await window.__mtlxOpenRecent(filePath);
                } catch (e) {
                    setStatus('Could not open recent file: ' + errMsg(e));
                    return;
                }
                if (result && result.ok) {
                    setRecentsDialogOpen(false);
                    refreshRecentsCount();
                    return;
                }
                if (result && result.missing) {
                    setStatus('That file no longer exists and was removed from Recent: ' + pathBasename(filePath));
                    refreshRecentsCount();
                    return;
                }
                setStatus('Could not open recent file.');
            };
            // File > Reveal/Copy Path (item 3, E3): main reports { ok: false }
            // when this window has no bound document yet; reuses the same
            // setStatus idiom onOpenRecentPath above uses for its own failures.
            const doRevealDocument = async () => {
                if (typeof window.__mtlxRevealDocument !== 'function') return;
                const result = await window.__mtlxRevealDocument();
                if (!result || !result.ok) setStatus('This document has not been saved to disk yet.');
            };
            const doCopyDocumentPath = async () => {
                if (typeof window.__mtlxCopyDocumentPath !== 'function') return;
                const result = await window.__mtlxCopyDocumentPath();
                if (!result || !result.ok) setStatus('This document has not been saved to disk yet.');
            };
            // Same document packaged as a .zip alongside every matched
            // texture (`resolvedTextures`, from scanExportTextures). Stored
            // under its authored ref path so re-dropping the zip resolves normally.
            const doExportZip = async (name, resolvedTextures, convertTo = 'keep', { attribution = readExportAttributionPref() } = {}) => {
                if (!parsed) return false;
                const { xml, error } = await resolveDocXml();
                if (xml == null) {
                    setError('Export failed: ' + error);
                    return false;
                }
                let JSZip;
                try {
                    JSZip = await loadJsZip();
                } catch (e) {
                    setError('Export failed: ' + errMsg(e));
                    return false;
                }
                const zip = new JSZip();
                let keptNote = null;
                // Relocates refs that would otherwise escape the zip root
                // (e.g. '../textures/foo.png') under textures/, collision-safe.
                const zipPathByRef = assignZipTexturePaths((resolvedTextures || []).map((t) => t.ref));
                const zipPathOf = (ref) => {
                    const entry = zipPathByRef[String(ref || '').replace(/\\/g, '/')];
                    return entry ? entry.zipPath : '';
                };

                if (!convertTo || convertTo === 'keep') {
                    const rewrittenXml = rewriteFilenameRefs(xml, zipPathByRef, null);
                    zip.file(name + '.mtlx', attribution ? await attributeExportedXml(rewrittenXml, activeGraphVersion()) : rewrittenXml);
                    const seenRefs = new Set();
                    for (const t of (resolvedTextures || [])) {
                        if (seenRefs.has(t.ref)) continue;
                        seenRefs.add(t.ref);
                        const zipPath = zipPathOf(t.ref);
                        if (!zipPath) continue;
                        const blob = fileMapRef.current[t.key];
                        if (blob) zip.file(zipPath, blob);
                    }
                } else {
                    // Experimental: swap every texture to convertTo's format.
                    // Pass 1 converts each source; pass 2 writes kept/failed
                    // originals first, then converted files, falling back to
                    // the original path+bytes on a collision with one of those.
                    const seenRefs = new Set();
                    const convertedByRef = {};
                    const kept = [];
                    const entries = [];
                    for (const t of (resolvedTextures || [])) {
                        if (seenRefs.has(t.ref)) continue;
                        seenRefs.add(t.ref);
                        const zipPath = zipPathOf(t.ref);
                        if (!zipPath) continue;
                        const blob = fileMapRef.current[t.key];
                        if (!blob) continue;
                        const srcExt = (t.key.split('.').pop() || t.ref.split('.').pop() || '').toLowerCase();
                        const result = await convertTextureBlob(blob, srcExt, convertTo);
                        entries.push({ zipPath, blob, result });
                    }
                    const writtenPaths = new Set();
                    for (const { zipPath, blob, result } of entries) {
                        if (result.keep || !result.ok) {
                            zip.file(zipPath, blob);
                            writtenPaths.add(zipPath);
                            if (!result.ok) kept.push(zipPath);
                        }
                    }
                    for (const { zipPath, blob, result } of entries) {
                        if (result.keep || !result.ok) continue;
                        const swappedPath = zipPath.replace(/\.[A-Za-z0-9]+$/, '.' + result.ext);
                        if (writtenPaths.has(swappedPath)) {
                            zip.file(zipPath, blob);
                            kept.push(zipPath);
                            continue;
                        }
                        zip.file(swappedPath, result.blob);
                        writtenPaths.add(swappedPath);
                        convertedByRef[zipPath] = result.ext;
                    }
                    const convertedXml = rewriteFilenameRefs(xml, zipPathByRef, (zipPath) => convertedByRef[zipPath]);
                    zip.file(name + '.mtlx', attribution ? await attributeExportedXml(convertedXml, activeGraphVersion()) : convertedXml);
                    if (kept.length > 0) {
                        keptNote = kept.length + ' texture(s) could not be converted and were packaged unchanged.';
                    }
                }

                let blob;
                try {
                    blob = await zip.generateAsync({ type: 'blob' });
                } catch (e) {
                    setError('Export failed: ' + errMsg(e));
                    return false;
                }
                downloadBlob(blob, name + '.zip');
                markSaved(); // the just-downloaded zip's document matches the current one
                if (keptNote) setStatus(keptNote);
                return true;
            };
            // A second picker opening mid-export would race the first —
            // guard exportMtlx/exportZip so only one export runs at a time
            // (shared across both formats); resolveDocXml's retry stays unguarded.
            const exportBusyRef = React.useRef(false);
            const exportMtlx = async (nameOverride, opts) => {
                if (exportBusyRef.current) return false;
                exportBusyRef.current = true;
                try {
                    return await doExportMtlx(nameOverride, opts);
                } finally {
                    exportBusyRef.current = false;
                }
            };
            const exportZip = async (name, resolvedTextures, convertTo = 'keep', opts) => {
                if (exportBusyRef.current) return false;
                exportBusyRef.current = true;
                try {
                    return await doExportZip(name, resolvedTextures, convertTo, opts);
                } finally {
                    exportBusyRef.current = false;
                }
            };
            // ref-trampoline (item 13): the handoff's exportForUser hook
            // is registered once at mount, so it must call THIS render's
            // exportZip, not the first render's (parsed was null then).
            const exportZipRef = React.useRef(exportZip);
            exportZipRef.current = exportZip;

            // Walks the WHOLE document (root + every nodegraph's nodes) for authored
            // `filename` inputs and calls visit(ref, scope, cardId, cardName) for each,
            // no dedupe. Shared by the export scan and the Issues panel.
            const walkTextureRefs = (visit) => {
                if (!parsed) return;
                const docPrefix = mxElAttr(parsed.doc, 'fileprefix') || '';
                const refOf = (el, prefix) => {
                    if (el && typeof el.getResolvedValueString === 'function') {
                        const r = mxSafe(() => el.getResolvedValueString(), '');
                        if (r) return r;
                    }
                    const v = mxSafe(() => (el && el.getValueString ? el.getValueString() : ''), '');
                    return v ? prefix + v : '';
                };
                const scanNode = (n, prefix, pinByName, sc) => {
                    for (const i of collectPorts(n, { authoredOnly: true }).inputs) {
                        if (i.type !== 'filename') continue;
                        const nm = mxElName(n);
                        if (i.interfacename) {
                            const pin = pinByName ? pinByName[i.interfacename] : null;
                            if (pin) visit(refOf(pin, prefix), sc, 'n:' + nm, nm);
                        } else if (i.value) {
                            visit(refOf(i.el, prefix), sc, 'n:' + nm, nm);
                        }
                    }
                };
                for (const n of vecToArray(mxSafe(() => parsed.doc.getNodes(), []))) scanNode(n, docPrefix, null, '');
                for (const g of docChildren(parsed.doc).filter((el) => mxElCat(el) === 'nodegraph')) {
                    const gName = mxElName(g);
                    const prefix = docPrefix + (mxElAttr(g, 'fileprefix') || '');
                    const isFunctional = !!(parsed.functionalGraphs && parsed.functionalGraphs.indexOf(gName) !== -1);
                    const pinByName = {};
                    if (isFunctional) {
                        // A functional graph's interfacename inputs resolve
                        // through the NODEDEF's declared inputs, not the
                        // graph's own (which it may author none of).
                        const def = resolveNodedefFor(parsed.doc, g);
                        if (def) {
                            for (const inp of nodedefPorts(def).inputs) {
                                const pinEl = mxSafe(() => def.getInput(inp.name), null);
                                if (pinEl) pinByName[inp.name] = pinEl;
                            }
                        }
                    } else {
                        for (const pin of vecToArray(mxSafe(() => g.getInputs(), []))) {
                            pinByName[mxElName(pin)] = pin;
                            if (mxElType(pin) === 'filename') visit(refOf(pin, prefix), gName, 'i:' + mxElName(pin), mxElName(pin));
                        }
                    }
                    for (const n of vecToArray(mxSafe(() => g.getNodes(), []))) scanNode(n, prefix, pinByName, gName);
                }
            };
            // The export dialog's scan: each distinct reference resolved against fileMapRef.current.
            const scanExportTextures = () => {
                const resolved = [];
                const unresolved = [];
                const seenRefs = new Set();
                walkTextureRefs((ref) => {
                    if (!ref || seenRefs.has(ref)) return;
                    seenRefs.add(ref);
                    // UDIM references expand to one entry per tile so the zip
                    // carries every tile under its concrete path.
                    const hits = findFilesForRef(fileMapRef.current, ref);
                    if (hits.length) hits.forEach((hit) => resolved.push({ ref: hit.ref, key: hit.key }));
                    else unresolved.push(ref);
                });
                return { resolved, unresolved };
            };
            // ref-trampoline (item 13): canSave()/exportForUser are wired
            // once at mount, so they must call THIS render's scan, not the
            // first render's (parsed was null then).
            const scanExportTexturesRef = React.useRef(scanExportTextures);
            scanExportTexturesRef.current = scanExportTextures;

            // Autosave dirty-flush (item 6): ref-trampoline idiom like
            // resolveDocXmlRef, so a stale debounce closure always notes
            // THIS render's parsed/fileMap via autosaveNoteRef.
            const autosaveNote = (xml, forceDirty) => {
                if (!AUTOSAVE_ON) return;
                const dirty = forceDirty || dirtyRevRef.current !== savedRevRef.current;
                if (!dirty) {
                    window.MtlxAutosave.clearCurrent();
                    return;
                }
                const ok = window.MtlxAutosave.writeRecord({
                    name: defaultExportBase(),
                    xml,
                    closedAt: null, // a flush proves the tab is alive
                    textureKeys: Array.from(lastPersistedKeysRef.current),
                });
                if (!ok) return; // xml over cap or no session id, nothing more to persist
                const finishAdoption = () => {
                    if (!pendingAdoptRef.current) return;
                    const orphanId = pendingAdoptRef.current;
                    pendingAdoptRef.current = null;
                    window.MtlxAutosave.removeSession(orphanId);
                    refreshRestorable();
                };
                const { resolved } = scanExportTextures();
                const missing = [];
                for (const t of resolved) {
                    if (lastPersistedKeysRef.current.has(t.key)) continue;
                    const blob = fileMapRef.current[t.key];
                    if (blob) missing.push({ key: t.key, blob });
                }
                if (!missing.length) {
                    finishAdoption();
                    return;
                }
                const id = autosaveIdRef.current;
                window.MtlxAutosave.putBlobs(id, missing).then((storedKeys) => {
                    storedKeys.forEach((k) => lastPersistedKeysRef.current.add(k));
                    window.MtlxAutosave.writeRecord({ textureKeys: Array.from(lastPersistedKeysRef.current) });
                    finishAdoption();
                });
            };
            autosaveNoteRef.current = autosaveNote;

            // Final autosave write (item 11), shared by the handoff's
            // save() hook (item 13). Sync only (no await at pagehide):
            // fresh serializeDocXml, else docXmlRef, else the undo top.
            const writeFinal = (isPagehide) => {
                if (!AUTOSAVE_ON || !autosaveIdRef.current) return false;
                const dirty = dirtyRevRef.current !== savedRevRef.current;
                if (!dirty) {
                    window.MtlxAutosave.clearCurrent();
                    return true;
                }
                let xml = null;
                if (parsedRef.current) {
                    try { xml = serializeSlxSynced(parsedRef.current); } catch (e) { xml = null; }
                }
                if (xml == null) xml = docXmlRef.current.xml;
                if (xml == null) {
                    const u = undoStateRef.current;
                    const top = u.stack[u.index];
                    xml = top ? top.xml : null;
                }
                if (xml == null) return false;
                const fields = {
                    name: defaultExportBase(),
                    xml,
                    textureKeys: Array.from(lastPersistedKeysRef.current),
                };
                if (isPagehide) fields.closedAt = Date.now();
                return window.MtlxAutosave.writeRecord(fields);
            };
            // ref-trampoline: both the pagehide/visibility effect (item 11,
            // declared earlier in this file) and the handoff registration
            // (item 13) call THIS render's writeFinal via the ref.
            const writeFinalRef = React.useRef(writeFinal);
            writeFinalRef.current = writeFinal;

            // Picker onSelect ({ xml, name, files }, already fetched by the
            // picker itself): gated behind confirmReplace like every other
            // doc-replacing action, same map-building recipe as the
            // 'mtlx-load-document' handoff's handleImport above.
            const handlePresetPickerSelect = (picked) => {
                confirmReplace(true, () => {
                    const safeName = (picked.name || 'material').replace(/[^a-z0-9_\-]+/gi, '_') || 'material';
                    const map = Object.assign({}, picked.files || {}, {
                        [safeName + '.mtlx']: new Blob([picked.xml], { type: 'application/xml' }),
                    });
                    ingestRef.current(map);
                    setPresetPickerOpen(false);
                });
            };

            // Toolbar "Export" button (item B1): opens the Export dialog
            // with a prefilled filename and a preview of which textures a
            // ZIP export would bundle, instead of exporting immediately.
            const openExportDialog = () => {
                if (!parsed) return;
                setExportDialog({ defaultName: defaultExportBase(), textures: scanExportTextures() });
            };
            // Toolbar "Shader Code" button: lists renderable materials
            // and opens ShaderExportDialog. mxExclusive is deliberate —
            // preview's transient __pv_* wrappers stay inside their own hold.
            const openShaderExport = async () => {
                if (!parsed) return;
                let rs = [];
                try {
                    rs = await mxExclusive(() => listDocRenderables(parsed.doc));
                } catch (e) {
                    setError('Export Shader Code failed: ' + errMsg(e));
                    return;
                }
                if (!rs.length) {
                    setError('Export Shader Code: the document contains no renderable material (no surfacematerial or surfaceshader node).');
                    return;
                }
                setShaderExport({ renderables: rs });
            };

            // ShaderExportDialog's `generate()` for the ShadingLanguageX
            // target: unlike the shadergen targets, this is whole-document
            // (no `renderable` scoping — mxslc's decompiler has no concept
            // of "just this material") and runs against the SEPARATE mxsl
            // WASM module (js/mxslc-engine.js), never `parsed.mx`. "Original"
            // is the as-authored .mxsl source IF this document was compiled
            // from one (mxslOriginal, set in loadDocument()); "Decompiled"
            // re-decompiles the CURRENT (possibly hand-edited) document via
            // resolveDocXml(), the same serializer Export/Document XML use.
            const generateSlxExportStages = async () => {
                const { xml, error } = await resolveDocXml();
                if (xml == null) throw new Error('Could not build the document XML: ' + error);
                return slxExportStages(xml, mxslOriginal && mxslOriginal.source);
            };

            // Code view "Decompile": replace the code with the CURRENT
            // document decompiled to SLX (same serializer and decompiler as
            // the export target above). Also fills a freshly opened panel.
            const decompileToCodeView = async () => {
                const id = ++slxRunRef.current;
                setSlxBusy('decompile');
                setSlxMessage(null);
                try {
                    const { xml, error } = await resolveDocXml();
                    if (xml == null) throw new Error('Could not build the document XML: ' + error);
                    // Resolves { code, ms } (it runs in js/mxslc-worker.js).
                    // No abort signal: aborting terminates the one decompile
                    // worker, which the export dialog may be using too; a
                    // superseded run is just dropped below.
                    const { code } = await decompileMtlxToSlx(xml);
                    if (slxRunRef.current !== id) return;
                    // Replacing code that's there goes through the editor,
                    // as one step in its own undo history: Ctrl+Z in the
                    // code (or Undo on the message) puts the old code back.
                    // The first fill, or with the panel closed meanwhile,
                    // just sets it.
                    const { code: before, baseline: beforeBaseline } = slxStateRef.current;
                    // Not while the editor holds a code node's code instead.
                    const editor = slxNodeEntryRef.current ? null : slxEditorRef.current;
                    let undoable = false;
                    if (before != null && before !== code && editor) {
                        slxDecompileRef.current = { before, beforeBaseline, after: code };
                        undoable = editor.replaceText(code);
                        if (!undoable) slxDecompileRef.current = null;
                    }
                    if (!undoable) setSlxCode(code);
                    setSlxBaseline(code);
                    markSlxDocSynced(xml);
                    setSlxMessage({ kind: 'ok', text: 'Decompiled from the current node graph.', undoable });
                } catch (e) {
                    if (slxRunRef.current !== id) return;
                    // '' rather than null, so the auto-decompile effect
                    // doesn't retry in a loop; Decompile retries by hand.
                    setSlxCode((c) => (c == null ? '' : c));
                    setSlxMessage({ kind: 'error', text: errMsg(e) });
                } finally {
                    if (slxRunRef.current === id) setSlxBusy(null);
                }
            };

            // Whether card id `id` ('n:name', 'g:', 'i:', 'o:', 'd:') still
            // names an element of document `p` in `scope` ('' = the root).
            const scopeHasElement = (p, scope, id) => {
                const doc = p.doc;
                const name = id.slice(2);
                const graph = scope ? (docChild(doc, scope) || mxSafe(() => doc.getNodeGraph(scope), null)) : null;
                if (scope && !graph) return false;
                if (mxSafe(() => (graph || doc).getChild(name), null)) return true;
                // A functional graph's interface pins are its nodedef's inputs.
                if (graph && id.indexOf('i:') === 0) {
                    const nd = mxSafe(() => doc.getNodeDef(mxElAttr(graph, 'nodedef')), null);
                    return !!(nd && mxSafe(() => nd.getChild(name), null));
                }
                return false;
            };

            // Code view "Compile": compile the code to MaterialX and swap it
            // in as the document. An ordinary undoable edit, not a document
            // load: the label (and so the ReactFlow instance) is kept, the
            // scope is kept if it still exists, as are the selected,
            // previewed and pinned nodes (by name), and Ctrl+Z restores the
            // graph as it was right before the compile.
            const compileFromCodeView = async () => {
                if (!parsedRef.current || slxCode == null) return;
                const source = slxCode;
                const id = ++slxRunRef.current;
                setSlxBusy('compile');
                setSlxMessage(null);
                let compiled = false;
                try {
                    // A .mxsl document's sibling files stay available to
                    // its #include/#library directives.
                    const xml = await compileMxslcSource(source, mxslOriginal && mxslOriginal.files, null);
                    compiled = true;
                    const p = await parseMtlxDocument(xml);
                    const slxCarry = parsedRef.current
                        ? await prepareSlxCarry(p.mx, parsedRef.current.doc).catch(() => null) : null;
                    if (slxRunRef.current !== id) return;
                    // Land a still-debounced earlier edit as its own undo
                    // step first (same as undoDoc), so it isn't folded into
                    // the compile's step.
                    if (snapshotTimerRef.current) {
                        clearTimeout(snapshotTimerRef.current);
                        snapshotTimerRef.current = null;
                        flushUndoSnapshot(null);
                    }
                    // ShadingLanguageX nodes stay code nodes: the decompile
                    // left their own code out of this code (js/mxslc-engine.js).
                    if (parsedRef.current) carrySlxSources(slxCarry, p.mx, parsedRef.current.doc, p.doc);
                    p.label = parsedRef.current ? parsedRef.current.label : 'untitled.mtlx';
                    const scopeValid = !scopeRef.current
                        || (p.nodegraphs && p.nodegraphs.indexOf(scopeRef.current) !== -1)
                        || (p.functionalGraphs && p.functionalGraphs.indexOf(scopeRef.current) !== -1);
                    // Recompiling mustn't throw the selection and preview
                    // back to the defaults: whatever still exists stays,
                    // the rest resets as it would on a load.
                    const kept = (t) => !!t && scopeHasElement(p, t.scope, t.id);
                    const sel = selectedIdRef.current;
                    if (sel && kept({ scope: scopeValid ? scopeRef.current : '', id: sel })) pendingScopeSelectRef.current = sel;
                    softReloadSkipRef.current.preview = true;
                    setPreviewSel((t) => (kept(t) ? t : null));
                    setPinnedTarget((t) => (kept(t) ? t : null));
                    pendingFitRef.current = true;
                    setParsed(p);
                    if (!scopeValid) setScope('');
                    setDocRev((r) => r + 1);
                    markDirty();
                    slxDecompileRef.current = null;
                    setSlxBaseline(source);
                    let synced = null;
                    try { synced = serializeDocXml(p); } catch (e) { /* tracked from the next decompile */ }
                    markSlxDocSynced(synced);
                    setSlxMessage({ kind: 'ok', text: 'Compiled into the node graph.' });
                } catch (e) {
                    if (slxRunRef.current !== id) return;
                    // mxslc's own errors carry line numbers into `source`,
                    // which the code view squiggles; later ones don't.
                    setSlxMessage({ kind: 'error', text: errMsg(e), source: compiled ? null : source });
                } finally {
                    if (slxRunRef.current === id) setSlxBusy(null);
                }
            };

            const onSlxCodeChange = (code) => {
                setSlxCode(code);
                const d = slxDecompileRef.current;
                if (d && code === d.before) setSlxBaseline(d.beforeBaseline);
                else if (d && code === d.after) setSlxBaseline(d.after);
                // A stale "Compiled"/"Decompiled" note would misdescribe
                // the edited text; an error stays up while it's being fixed.
                setSlxMessage((m) => (m && m.kind === 'ok' ? null : m));
            };

            // Fill the code view the first time it's shown for a document.
            React.useEffect(() => {
                if (!CODE_VIEW_ON || !codeViewOpen || !parsed || slxCode != null) return;
                decompileToCodeView();
                // eslint-disable-next-line react-hooks/exhaustive-deps
            }, [codeViewOpen, parsed, slxCode]);

            // ---- The code view on a code node (slxNodeView) ----------------
            // The code node whose graph is open, if any.
            const slxNodeScope = (CODE_VIEW_ON && parsed && scope && isSlxGraph(docChild(parsed.doc, scope))) ? scope : null;
            // { name } of the open code node, as the view last saw it.
            const slxNodeEntryRef = React.useRef(null);
            // A code node renamed while open (its entry function renamed by a
            // compile, or the graph renamed) keeps its code view.
            const renameSlxNodeView = (from, to) => {
                const entry = slxNodeEntryRef.current;
                if (entry && entry.name === from) entry.name = to;
                setSlxNodeView((v) => (v && v.name === from ? Object.assign({}, v, { name: to }) : v));
            };
            // Entering a code node's graph puts its code in the view, or the
            // unsaved draft its card kept; an undo, redo or compile that
            // changes the code moves an untouched text along. Before paint,
            // so the document's code never flashes in between. Leaving it
            // decompiles the edits made inside into the node's code
            // (syncSlxCode), in one snapshot with any edit still waiting on
            // its debounce; not when an undo, redo or load moved the view,
            // whose document is as it was. The document's code is left as
            // it was.
            const slxNodeParsedRef = React.useRef(parsed);
            React.useLayoutEffect(() => {
                const reparsed = slxNodeParsedRef.current !== parsed;
                slxNodeParsedRef.current = parsed;
                const entry = slxNodeEntryRef.current;
                if (entry && entry.name !== slxNodeScope) {
                    slxNodeEntryRef.current = null;
                    slxNodeRunRef.current++; // a compile or decompile still running lands nowhere
                    if (!reparsed && (snapshotTimerRef.current || slxGraphStale(entry.name))) {
                        if (snapshotTimerRef.current) {
                            clearTimeout(snapshotTimerRef.current);
                            snapshotTimerRef.current = null;
                        }
                        flushUndoSnapshot(null);
                    }
                }
                if (!slxNodeScope) { setSlxNodeView(null); return; }
                const g = docChild(parsed.doc, slxNodeScope);
                const source = mxElAttr(g, SLX_SOURCE_ATTR);
                if (!slxNodeEntryRef.current) {
                    slxNodeEntryRef.current = { name: slxNodeScope };
                    slxNodeRunRef.current++;
                    // The editor starts afresh on the node's code, so its
                    // history no longer holds the document's last Decompile.
                    slxDecompileRef.current = null;
                    setSlxMessage((m) => (m && m.undoable ? Object.assign({}, m, { undoable: false }) : m));
                }
                const v = slxNodeViewRef.current;
                if (v && v.name === slxNodeScope) {
                    followSlxNodeView(slxNodeScope, source);
                    noteSlxNodeViewStale();
                    return;
                }
                const d = slxDraftFor(slxNodeScope, source);
                // `stale`: the text is an edit over code the node no longer
                // has; `graphStale`: the graph moved off the node's code.
                setSlxNodeView({
                    name: slxNodeScope, code: d ? d.draft : source, baseline: source, busy: null,
                    stale: false, graphStale: slxGraphStale(slxNodeScope),
                    message: d && d.failed ? { kind: 'error', text: d.failed.text, source: d.failed.code } : null,
                });
                // eslint-disable-next-line react-hooks/exhaustive-deps
            }, [slxNodeScope, parsed, docRev]);

            // The node's draft is its card's draft too, so leaving the graph
            // with uncompiled code shows it on the card. A failed compile's
            // error goes with it.
            const keepSlxNodeDraft = (v, code, message) => {
                const failed = message && message.kind === 'error' ? { code: message.source, text: message.text } : null;
                setSlxDraft(v.name, code === v.baseline ? null : { base: v.baseline, draft: code, failed });
            };
            const patchSlxNodeView = (patch) => setSlxNodeView((v) => (v ? Object.assign({}, v, patch) : v));
            const onSlxNodeCodeChange = (code) => {
                const v = slxNodeViewRef.current;
                if (!v) return;
                // A stale "Compiled"/"Decompiled" note would misdescribe the
                // edited text; an error stays up while it's being fixed.
                const message = v.message && v.message.kind === 'ok' ? null : v.message;
                patchSlxNodeView(Object.assign({ code, message }, code === v.baseline ? { stale: false } : null));
                keepSlxNodeDraft(v, code, message);
            };
            // Compile: the code becomes the node's, through the same path as
            // its card's Compile (compileSlxNode).
            const compileSlxNodeFromCodeView = async () => {
                const v = slxNodeViewRef.current;
                if (!v || v.busy) return;
                const code = v.code;
                const id = ++slxNodeRunRef.current;
                patchSlxNodeView({ busy: 'compile', message: null });
                let res;
                try { res = await compileSlxNodeRef.current(v.name, code); } catch (e) { res = { ok: false, error: errMsg(e) }; }
                if (slxNodeRunRef.current !== id) return;
                if (res && res.ok) {
                    patchSlxNodeView({ busy: null, baseline: code, stale: false, graphStale: false, message: { kind: 'ok', text: 'Compiled into the node graph.' } });
                    return;
                }
                // mxslc's errors carry line numbers into `code`, squiggled.
                const message = { kind: 'error', text: (res && res.error) || 'The code did not compile.', source: code };
                patchSlxNodeView({ busy: null, message });
                const cur = slxNodeViewRef.current;
                if (cur) keepSlxNodeDraft(cur, code, message);
            };
            // Decompile: the node's code is rebuilt from its graph, as an
            // edit inside it would, and replaces the text as one undoable
            // step in the editor.
            const decompileSlxNodeToCodeView = async () => {
                const v = slxNodeViewRef.current;
                if (!v || v.busy) return;
                const id = ++slxNodeRunRef.current;
                patchSlxNodeView({ busy: 'decompile', message: null });
                try {
                    const mxslc = await ensureSlxCompiler();
                    const p = parsedRef.current;
                    const g = p && docChild(p.doc, v.name);
                    if (!isSlxGraph(g)) throw new Error('This node is no longer in the document.');
                    // The parameter defaults its code declares, which wired
                    // inputs keep (decompileSlxGraph).
                    await slxDefaultsOf(p.mx, mxElAttr(g, SLX_SOURCE_ATTR), v.name);
                    if (slxNodeRunRef.current !== id || parsedRef.current !== p) return;
                    const before = mxElAttr(g, SLX_SOURCE_ATTR);
                    const code = scopeLockedRef.current ? decompileSlxGraph(mxslc, p.mx, g) : rebuildSlxCode(mxslc, p, v.name, g);
                    if (!scopeLockedRef.current) {
                        noteSlxSynced(v.name, code, slxGraphSignature(g));
                        setSlxDraft(v.name, null);
                        if (code !== before) markDirty();
                    }
                    const cur = slxNodeViewRef.current;
                    const editor = slxEditorRef.current;
                    const undoable = !!cur && cur.code !== code && !!editor && editor.replaceText(code);
                    patchSlxNodeView(Object.assign(
                        { busy: null, stale: false, message: { kind: 'ok', text: 'Decompiled from the node’s graph.', undoable } },
                        scopeLockedRef.current ? { baseline: before } : { baseline: code, graphStale: false },
                        undoable ? null : { code }));
                } catch (e) {
                    if (slxNodeRunRef.current !== id) return;
                    patchSlxNodeView({ busy: null, message: { kind: 'error', text: slxErrorText(e) } });
                }
            };
            // What the code view shows: the open code node's code (null for
            // the moment before it's read in), else the document's.
            const slxNodeShown = (slxNodeView && slxNodeView.name === slxNodeScope) ? slxNodeView : null;
            const slxCodeShown = slxNodeScope
                ? (slxNodeShown ? Object.assign({}, slxNodeShown, { stale: slxNodeShown.stale || slxNodeShown.graphStale })
                    : { code: null, baseline: null, busy: null, message: null, stale: false })
                : { code: slxCode, baseline: slxBaseline, busy: slxBusy, message: slxMessage, stale: slxCode != null && slxDocStale };

            // The code view's function library (underlines, completion,
            // parameter hints, hover), built from the node catalog the Tab
            // palette also uses and the node docs; loaded once it's opened.
            const [slxLibrary, setSlxLibrary] = React.useState(null);
            React.useEffect(() => {
                if (!CODE_VIEW_ON || !codeViewOpen || slxLibrary) return;
                loadSlxLibrary().then(setSlxLibrary).catch(() => { /* no assists; the palette reports catalog load errors */ });
            }, [codeViewOpen, slxLibrary]);

            // Export dialog's onExport: routes to .mtlx/.zip through the
            // same exportBusyRef-guarded wrappers as the toolbar. Errors
            // thrown here are caught by ExportDialog, keeping it open to retry.
            const handleExportDialogSubmit = async ({ name, format, convertTo, attribution }) => {
                const ok = format === 'zip'
                    ? await exportZip(name, (exportDialog && exportDialog.textures.resolved) || [], convertTo, { attribution })
                    : await exportMtlx(name, { attribution });
                if (!ok) throw new Error('export failed');
            };

            // View-only XML dialog (item 8's "Document" button): same
            // transient-node handling as Export (resolveDocXml above), but
            // just opens the popup instead of downloading anything.
            const openXmlDialog = async () => {
                if (!parsed) return;
                const { xml, error } = await resolveDocXml();
                if (xml == null) {
                    setError('Could not build the document XML: ' + error);
                    return;
                }
                setXmlDialogXml(xml);
                setXmlDialogOpen(true);
            };

            // Same toolbar/menu action, split by host: VS Code already has a
            // real text editor for this file, so open that instead of the
            // read-only XML dialog (web/desktop have no such editor).
            const openXmlOrTextEditor = IN_VSCODE
                ? () => { if (window.__mtlxOpenTextEditor) window.__mtlxOpenTextEditor(); }
                : openXmlDialog;

            // Background validation: recomputes validateStatus from
            // docXmlRef's cached text via validateMtlxXml, which builds a
            // THROWAWAY doc — parsed.doc itself gets healed on serialize.
            React.useEffect(() => {
                const { xml, rev } = docXmlRef.current;
                if (!xml) { setValidateStatus(null); return; } // nothing loaded yet — don't spam validation attempts
                const t = setTimeout(() => {
                    validateMtlxXml(xml).then((res) => {
                        // Stale guard: a newer edit landed (rev bumped)
                        // while this validation was in flight — drop this
                        // result; the superseding effect run applies its own.
                        if (docXmlRef.current.rev !== rev) return;
                        setValidateStatus(Object.assign({}, res, { rev }));
                    });
                }, VALIDATE_DEBOUNCE_MS);
                return () => clearTimeout(t);
            }, [docXmlRev]);

            // Validation popup: forces an immediate (non-debounced) pass
            // when the dialog opens, so it doesn't show a stale result for
            // up to VALIDATE_DEBOUNCE_MS; same staleness guard as above.
            React.useEffect(() => {
                if (!validateOpen) return;
                const { xml, rev } = docXmlRef.current;
                if (!xml) { setValidateStatus(null); return; }
                validateMtlxXml(xml).then((res) => {
                    if (docXmlRef.current.rev !== rev) return;
                    setValidateStatus(Object.assign({}, res, { rev }));
                });
            }, [validateOpen]);

            // Issues: rebuilt from each fresh validation result (same docXmlRev gate), so a clean document costs
            // a document walk. The check-against runtime loads lazily; the notes and values are never changed.
            const diagTargetNamesRef = React.useRef(new Map());
            const loadDiagTarget = (version) => {
                const cache = diagTargetNamesRef.current;
                if (!cache.has(version)) {
                    cache.set(version, getMxEnv(version)
                        .then(({ stdlib }) => new Set(vecToArray(mxSafe(() => stdlib.getNodeDefs(), [])).map(mxElName)))
                        .catch(() => null));
                }
                return cache.get(version);
            };
            React.useEffect(() => {
                const D = window.MtlxGraphDiagnostics;
                const p = parsedRef.current;
                if (!validateStatus || !p || !D) { setDiagIssues([]); setCompat(null); return undefined; }
                if (validateStatus.rev !== docXmlRef.current.rev) return undefined;
                let live = true;
                const resolve = (el) => MtlxPreviewBuild.resolveVersionedNodeDef(el);
                const base = [];
                if (validateStatus.kind === 'invalid') {
                    base.push(...(validateStatus.located || (validateStatus.issues || []).map((m) => D.issue('error', 'validation', '', null, '', m))));
                }
                base.push(...D.missingDefinitions(p.doc, resolve));
                const seen = new Set();
                walkTextureRefs((ref, sc, id, nm) => {
                    if (!ref || /^https?:\/\//i.test(ref)) return;
                    const key = sc + '|' + id + '|' + ref;
                    if (seen.has(key)) return;
                    seen.add(key);
                    if (!findFilesForRef(fileMapRef.current, ref).length) base.push(D.textureIssue(ref, sc, id, nm));
                });
                base.push(...D.notes(p.doc, typeof ALL_COLORSPACES !== 'undefined' ? ALL_COLORSPACES : []));
                setDiagIssues(base);
                if (!checkTarget) { setCompat(null); return undefined; }
                // A re-check of the same version keeps the last results on screen until the new ones land.
                setCompatRaw((prev) => (prev && prev.version === checkTarget ? prev : { version: checkTarget, list: null }));
                loadDiagTarget(checkTarget).then((names) => {
                    if (!live || docXmlRef.current.rev !== validateStatus.rev) return;
                    setCompat(names
                        ? { version: checkTarget, list: D.sortIssues(D.versionIssues(p.doc, {
                            version: checkTarget, names, resolve, isLocal: isDocLocal,
                            since1396: typeof COLORSPACES_SINCE_1396 !== 'undefined' ? COLORSPACES_SINCE_1396 : null,
                        })) }
                        : { version: checkTarget, list: [], failed: true });
                });
                return () => { live = false; };
            }, [validateStatus, fileMap, checkTarget]);
            const allIssues = React.useMemo(() => {
                const D = window.MtlxGraphDiagnostics;
                if (!D) return [];
                // A node with no definition always fails to preview: one row for that cause, not two.
                const explained = previewErr && diagIssues.some((i) => i.source === 'definition' && i.scope === previewErr.scope && i.id === previewErr.id);
                return D.sortIssues(previewErr && !explained ? diagIssues.concat([D.previewIssue(previewErr.scope, previewErr.id, previewErr.text)]) : diagIssues);
            }, [diagIssues, previewErr]);
            // Card data per id for the current scope; entries keep identity while their content is unchanged.
            const cardIssueRef = React.useRef(new Map());
            const cardIssues = React.useMemo(() => {
                const D = window.MtlxGraphDiagnostics;
                const prev = cardIssueRef.current;
                const next = new Map();
                if (D) {
                    // Compatibility results badge their cards too, once a version has been chosen.
                    D.cardSummary(compat && compat.list ? allIssues.concat(compat.list) : allIssues, scope).forEach((v, id) => {
                        const k = v.errors + '|' + v.warnings + '|' + v.first;
                        const old = prev.get(id);
                        next.set(id, old && old.k === k ? old : { k, v });
                    });
                }
                cardIssueRef.current = next;
                return next;
            }, [allIssues, compat, scope]);
            const onPreviewError = (t, text) => setPreviewErr((prev) => {
                const next = t && text ? { scope: t.scope || '', id: t.id, text } : null;
                return prev && next && prev.scope === next.scope && prev.id === next.id && prev.text === next.text ? prev : next;
            });
            const setBottomTabPersist = (v) => {
                setBottomTab(v);
                try { window.localStorage.setItem(BOTTOM_TAB_STORAGE_KEY, v); } catch (e) { /* private mode */ }
            };
            // The bottom bar's Disclaimer tab stands in for the site footer strip (web only), so the
            // footer hides while this view is active and comes back on leaving it (views are keep-alive).
            const DISCLAIMER_HTML = window.SITE_DISCLAIMER_HTML || '';
            React.useEffect(() => {
                const el = active && DISCLAIMER_HTML ? document.getElementById('site-footer') : null;
                if (!el) return undefined;
                el.style.display = 'none';
                return () => { el.style.display = ''; };
            }, [active, DISCLAIMER_HTML]);
            const setCheckTargetPersist = (v) => {
                setCheckTarget(v);
                try { window.localStorage.setItem(CHECK_AGAINST_STORAGE_KEY, v); } catch (e) { /* private mode */ }
            };

            // ---- Graph editing: connect / disconnect / delete ------------
            // Same contract as applyParamEdit: every edit writes into the
            // real doc (docRev bumps the preview) and patches the flow
            // in place, so layout/viewport/positions survive.

            // A document-local nodegraph by name, falling back to the
            // ambiguous getNodeGraph() only when it isn't doc-local (a
            // library graph, e.g. before a functional graph is copied in).
            const graphByName = (name) => !parsed ? null
                : (docChild(parsed.doc, name) || mxSafe(() => parsed.doc.getNodeGraph(name), null));

            // The container the current scope's elements live in.
            const scopeContainer = () => !parsed ? null
                : (scope ? graphByName(scope) : parsed.doc);

            // The current scope's interface-pin OWNER: the graph itself for
            // a plain instance nodegraph, or its NODEDEF for a functional
            // one (whose pins are the nodedef's inputs, not the graph's).
            const ifaceOwner = () => {
                if (!parsed || !scope) return null;
                const g = graphByName(scope);
                if (!g) return null;
                // Mirrors buildScope's isFunctionalScope: a library graph's
                // own nodedef= attribute makes it functional even though
                // parsed.functionalGraphs only lists doc-local graphs.
                const functional = !!(parsed.functionalGraphs && parsed.functionalGraphs.indexOf(scope) !== -1)
                    || !!mxSafe(() => g.getNodeDef(), null);
                const def = functional ? resolveNodedefFor(parsed.doc, g) : null;
                return { graph: g, functional, def, owner: functional ? def : g, local: functional ? isDocLocal(def) : isDocLocal(g) };
            };

            // True when the current scope's underlying graph isn't
            // doc-local, a standard-library nodegraph opened for viewing,
            // e.g. NG_standard_surface_surfaceshader. Every mutating action
            // in this scope must bail when this is true.
            const scopeLocked = React.useMemo(() => {
                if (docReadOnly) return true; // whole-document view-only handoff
                if (!scope || !parsed) return false;
                return !isDocLocal(graphByName(scope));
            }, [parsed, scope, docRev, docReadOnly]);
            const scopeLockedRef = React.useRef(false);
            scopeLockedRef.current = scopeLocked;
            // Shared guard for every writer below: tells the caller to bail.
            // Silent, since the amber "View only" strip already explains the lock.
            const guardLocked = () => scopeLockedRef.current;

            // ---- Node thumbnails: cards, in-place toggles, visible set ----
            const thumbMenuKeyRef = React.useRef('');
            // Registers every card of the scope (the 50-card rule counts all of them) and
            // decides the enable state before toFlow lays the cards out. Targets are built
            // exactly like the idle-warm walk's.
            const thumbCardOf = (d) => {
                const sc = scopeRef.current;
                const origin = scopeOriginRef.current;
                const hasOrigin = !!(origin && origin.graph === sc);
                return {
                    id: d.id, eligible: thumbEligible(d), kind: thumbKind(d) || 'pattern', x: 0, y: 0,
                    target: { id: d.id, scope: sc, originId: hasOrigin ? origin.id : null, originScope: hasOrigin ? origin.scope : null },
                };
            };
            const prepThumbs = (descs) => {
                const c = getThumbs();
                if (!c) return;
                const sc = scopeRef.current;
                const cards = descs.map(thumbCardOf);
                thumbCardsRef.current = cards;
                const entered = thumbEnterRef.current;
                thumbEnterRef.current = false;
                c.setScope(sc, cards, { entered });
                const ms = c.menuState(sc);
                const sm = c.shaderMenuState(sc);
                const mk = [ms.checked, ms.big, ms.disabled, ms.title, sm.checked, sm.disabled, sm.title].join('|');
                if (mk !== thumbMenuKeyRef.current) { thumbMenuKeyRef.current = mk; setThumbRev((r) => r + 1); }
            };
            const thumbFor = (d) => {
                const c = thumbClientRef.current;
                if (!c) return null;
                const kind = thumbKind(d);
                const eligible = !!kind;
                return {
                    on: c.isEnabled(scopeRef.current, d.id, eligible, kind || 'pattern'), eligible, kind, size: c.sizeOf(scopeRef.current, d.id),
                    key: c.keyOf(scopeRef.current, d.id), store: thumbStoreRef.current,
                };
            };
            // Card added in place (no toFlow rebuild): registers it with the client and
            // returns its data with the same thumbnail fields toFlow would set.
            const withThumb = (data) => {
                const c = getThumbs();
                if (!c) return data;
                thumbCardsRef.current = thumbCardsRef.current.filter((x) => x.id !== data.id).concat([thumbCardOf(data)]);
                c.setScope(scopeRef.current, thumbCardsRef.current, { entered: false });
                const th = thumbFor(data);
                return Object.assign({}, data, {
                    thumb: th.on, thumbSize: th.size, thumbElig: th.eligible, thumbKind: th.kind, thumbKey: th.key, thumbStore: th.store,
                });
            };
            // After a menu or override change: flips data.thumb on the affected cards only.
            // Positions are kept (no relayout), so a card that grows may sit close to its neighbour.
            const patchThumbCards = () => {
                const c = thumbClientRef.current;
                if (!c) return;
                const sc = scopeRef.current;
                setFlow((prev) => {
                    let changed = false;
                    const nodes = prev.nodes.map((n) => {
                        if (!n.data || n.data.thumbElig === undefined) return n;
                        const on = !!n.data.thumbElig && c.isEnabled(sc, n.id, true, n.data.thumbKind || 'pattern');
                        const size = c.sizeOf(sc, n.id);
                        if (on === !!n.data.thumb && size === n.data.thumbSize) return n;
                        changed = true;
                        return Object.assign({}, n, { data: Object.assign({}, n.data, { thumb: on, thumbSize: size }) });
                    });
                    return changed ? { edges: prev.edges, nodes } : prev;
                });
                setThumbRev((r) => r + 1);
            };
            // Toggles thumbnails for the eligible nodes of ids; true when it acted.
            const toggleThumbsForIds = (ids) => {
                const c = getThumbs();
                if (!c) return false;
                const sc = scopeRef.current;
                const nodes = flowRef.current.nodes;
                const kindOf = (id) => ((nodes.find((n2) => n2.id === id) || {}).data || {}).thumbKind || 'pattern';
                const elig = ids.filter((id) => {
                    const n = nodes.find((n2) => n2.id === id);
                    return !!(n && n.data && n.data.thumbElig);
                });
                if (!elig.length || c.menuState(sc).disabled) return false;
                const allOn = elig.every((id) => c.isEnabled(sc, id, true, kindOf(id)));
                for (const kind of ['pattern', 'shader']) {
                    const group = elig.filter((id) => kindOf(id) === kind);
                    if (group.length) c.setOverrides(sc, group, !allOn, kind);
                }
                patchThumbCards();
                return true;
            };
            // Cards intersecting the viewport render first.
            const updateThumbVisible = () => {
                const c = thumbClientRef.current;
                if (!c) return;
                const nodes = flowRef.current.nodes;
                const inst = rfInstRef.current;
                const host = canvasHostRef.current;
                if (!inst || !host || typeof inst.getViewport !== 'function') { c.setVisible(nodes.map((n) => n.id)); return; }
                const vp = inst.getViewport();
                const x0 = -vp.x / vp.zoom, y0 = -vp.y / vp.zoom;
                const x1 = x0 + host.clientWidth / vp.zoom, y1 = y0 + host.clientHeight / vp.zoom;
                c.setVisible(nodes.filter((n) => n.position
                    && n.position.x + (n.width || NODE_W) > x0 && n.position.x < x1
                    && n.position.y + (n.height || nodeHeight(n.data)) > y0 && n.position.y < y1).map((n) => n.id));
            };
            const toggleThumbSizeMenu = () => {
                const c = getThumbs();
                if (!c) return;
                c.toggleMenuSize();
                patchThumbCards();
            };
            const toggleShaderThumbsMenu = () => {
                const c = getThumbs();
                if (!c) return;
                c.toggleShaderMenu();
                patchThumbCards();
            };
            const toggleThumbsMenu = () => {
                const c = getThumbs();
                if (!c) return;
                c.toggleMenu(scopeRef.current);
                patchThumbCards();
            };
            const thumbActivity = () => { if (thumbClientRef.current) thumbClientRef.current.noteActivity(); };
            const thumbCanvasIdle = () => {
                if (thumbClientRef.current) thumbClientRef.current.noteCanvasIdle();
                updateThumbVisible();
            };
            // Keeps the cards' sort positions and the visible set current without a re-registration.
            React.useEffect(() => {
                const c = thumbClientRef.current;
                if (!c || !flow.nodes.some((n) => n.data && n.data.thumb)) return;
                const byId = new Map(flow.nodes.map((n) => [n.id, n]));
                for (const card of thumbCardsRef.current) {
                    const n = byId.get(card.id);
                    if (n && n.position) { card.x = n.position.x; card.y = n.position.y; }
                }
                updateThumbVisible();
            }, [flow]);

            // Shared toFlow() options, built fresh for every rebuild site
            // (7 of them) so a locked (library) scope always renders inert
            // cards: no rename affordance, no port-add popover. Navigation
            // (onOpenScope/onOpenImpl) stays live, viewing is still allowed.
            const flowOpts = (portModes) => {
                const locked = scopeLockedRef.current;
                const base = {
                    portMode: globalPortsRef.current,
                    portModes,
                    onOpenScope: changeScope,
                    onOpenImpl: openImplGraph,
                    viewOnly: locked,
                    onTogglePorts: (id) => togglePortsRef.current(id),
                    // Ctrl/Cmd+click on a library call in a ShadingLanguageX node.
                    onOpenNodeDocs: (category) => openCategoryDocsRef.current(category),
                    thumbPrep: prepThumbs,
                    thumbFor,
                };
                if (locked) return base;
                const slxEditable = slxCompilerAvailable();
                return Object.assign(base, {
                    onPortAdd: (info) => onPortAddRef.current(info),
                    onValueEdit: (id, input, value, tag) => applyParamEditRef.current(id, input, value, tag),
                    onRenameStart: (id) => inlineRenameStartRef.current(id),
                    onRenameCommit: (id, nm) => inlineRenameCommitRef.current(id, nm),
                    onRenameCancel: () => inlineRenameCancelRef.current(),
                    renameIssueFor: (id, nm) => renameIssueRef.current(id, nm),
                    onSlxCompile: slxEditable ? (name, src) => compileSlxNodeRef.current(name, src) : undefined,
                    onSlxDraft: setSlxDraft,
                    slxDraftFor,
                    slxUnavailable: !slxEditable,
                });
            };

            // Other local graphs implementing the same nodedef as the
            // current functional scope: output edits mirror onto them too.
            const siblingImplGraphs = (o) => {
                if (!parsed || !o || !o.functional || !o.def) return [];
                const ndName = mxElName(o.def);
                return docChildren(parsed.doc).filter((el) => mxElCat(el) === 'nodegraph'
                    && mxElName(el) !== scope && mxSafe(() => el.getNodeDefString(), '') === ndName);
            };

            // Rebuilds the current scope's flow from the document, same
            // tail renameElement runs after a non-rename mutation: no
            // definitions-inventory refresh, unlike refreshAfterDefEdit.
            const rebuildScopeFlow = () => {
                markDirty();
                setDocRev((r) => r + 1);
                const { descs, edges } = buildScope(parsed, scope);
                const rebuilt = toFlow(descs, edges, flowOpts(capturePortModes()));
                setFlow(rebuilt);
            };

            // Reorders an 'i:'/'o:' pseudo-node in the CURRENT scope. Inputs
            // live on the interface owner (graph or, for a functional scope,
            // its nodedef); outputs live on the graph and, for a functional
            // scope, mirror onto the nodedef and every sibling impl graph.
            const moveInterfacePinTo = (id, toIndex) => {
                if (!parsed) return;
                const o = ifaceOwner();
                if (!o) return;
                if (!o.local) { setError('This interface belongs to a library definition and cannot be reordered.'); return; }
                const kind = id.slice(0, 2);
                const name = id.slice(2);
                if (kind === 'i:') {
                    const names = vecToArray(mxSafe(() => o.owner.getInputs(), [])).map(mxElName);
                    moveChildAmong(o.owner, names, name, toIndex);
                } else if (kind === 'o:') {
                    const gNames = vecToArray(mxSafe(() => o.graph.getOutputs(), [])).map(mxElName);
                    moveChildAmong(o.graph, gNames, name, toIndex);
                    if (o.functional && o.def) {
                        const dNames = vecToArray(mxSafe(() => o.def.getOutputs(), [])).map(mxElName);
                        moveChildAmong(o.def, dNames, name, toIndex);
                        for (const sib of siblingImplGraphs(o)) {
                            const sNames = vecToArray(mxSafe(() => sib.getOutputs(), [])).map(mxElName);
                            moveChildAmong(sib, sNames, name, toIndex);
                        }
                    }
                } else return;
                if (o.functional && o.def) refreshAfterDefEdit(mxElName(o.def));
                else rebuildScopeFlow();
            };

            const moveInterfacePin = (id, delta) => {
                if (!parsed) return;
                const o = ifaceOwner();
                if (!o) return;
                const kind = id.slice(0, 2);
                const name = id.slice(2);
                const names = kind === 'i:'
                    ? vecToArray(mxSafe(() => o.owner.getInputs(), [])).map(mxElName)
                    : vecToArray(mxSafe(() => o.graph.getOutputs(), [])).map(mxElName);
                const idx = names.indexOf(name);
                if (idx === -1) return;
                moveInterfacePinTo(id, idx + delta);
            };

            // The document ELEMENT that carries a connection's attributes
            // — the target <input>, or the <output> itself for output
            // pseudo-nodes; `create` authors a default input on first use.
            const connectionPoint = (targetId, targetHandle, create) => {
                const c = scopeContainer();
                if (!c) return null;
                const name = targetId.slice(2);
                if (targetId.indexOf('o:') === 0) {
                    return mxSafe(() => c.getOutput(name), null) || mxSafe(() => c.getChild(name), null);
                }
                let el = null;
                if (targetId.indexOf('n:') === 0) el = mxSafe(() => c.getNode(name), null) || mxSafe(() => c.getChild(name), null);
                else if (targetId.indexOf('g:') === 0) el = graphByName(name);
                if (!el) return null;
                const inputName = String(targetHandle || '').replace(/^in:/, '');
                let inp = mxSafe(() => el.getInput(inputName), null);
                if (!inp && create) {
                    const node = flow.nodes.find((n) => n.id === targetId);
                    const meta = node && (node.data.allInputs || node.data.inputs || [])
                        .find((i) => i.name === inputName);
                    // Guaranteed-type creation — a mistyped input would break
                    // nodedef resolution and every recompile after it.
                    inp = ensureTypedInput(parsed.doc, el, inputName, (meta && meta.type) || '');
                }
                return inp;
            };

            const clearConnAttrs = (point) => {
                for (const a of CONN_ATTRS) {
                    if (!mxElAttr(point, a)) continue;
                    const ok = mxRemoveAttr(point, a);
                    if (!ok) mxSetAttr(point, a, '');
                }
            };

            // Stash a connection point's about-to-be-destroyed literal
            // (item 4a), called before every mxRemoveAttr(...,'value') a
            // new connection triggers, so severConnection can restore it.
            const stashValueBeforeRemoval = (point) => {
                const val = mxElAttr(point, 'value');
                if (!val) return;
                const key = mxSafe(() => point.getNamePath(), '');
                if (!key) return;
                stashedValuesRef.current[key] = val;
            };

            // Fully sever a connection point: clears attrs, restores any
            // stashed literal, else removes a now-empty <input> — EXCEPT an
            // interface pin still interfacename-referenced, which must survive.
            const severConnection = (point, targetId) => {
                clearConnAttrs(point);
                const key = mxSafe(() => point.getNamePath(), '');
                const stashed = key && stashedValuesRef.current[key];
                if (stashed) {
                    mxSetAttr(point, 'value', stashed);
                    delete stashedValuesRef.current[key];
                    return stashed;
                }
                const kind = String(targetId || '').slice(0, 2);
                if (kind !== 'n:' && kind !== 'g:') return null;
                const curVal = mxElAttr(point, 'value');
                if (curVal) return curVal;
                if (mxElAttr(point, 'colorspace')) return null;
                const par = mxSafe(() => point.getParent(), null);
                const nm = mxElName(point);
                if (par && nm) {
                    if (kind === 'g:') {
                        // Scan the nodegraph's nodes/outputs (same
                        // traversal as renameElement's connectables) for
                        // interfacename refs — '' (not null) means kept-but-valueless.
                        for (const n of vecToArray(mxSafe(() => par.getNodes(), []))) {
                            for (const inp of vecToArray(mxSafe(() => n.getInputs(), []))) {
                                if (mxElAttr(inp, 'interfacename') === nm) return '';
                            }
                        }
                        for (const o of vecToArray(mxSafe(() => par.getOutputs(), []))) {
                            if (mxElAttr(o, 'interfacename') === nm) return '';
                        }
                    }
                    mxSafe(() => { par.removeChild(nm); return true; }, false);
                }
                return null;
            };

            // A port's type, read from the on-screen flow.
            const flowPortType = (nodeId, handle, isSource) => {
                const n = flow.nodes.find((n2) => n2.id === nodeId);
                if (!n) return '';
                const nm = String(handle || '').replace(isSource ? /^out:/ : /^in:/, '');
                const p = isSource
                    ? (n.data.outputs || []).find((o) => o.name === nm)
                    : (n.data.allInputs || n.data.inputs || []).find((i) => i.name === nm);
                return (p && p.type) || '';
            };

            // MaterialX is strictly typed — only same-typed ports connect
            // (ports whose type is still unresolved act as wildcards).
            // Interface inputs are sources only; a node can't feed itself.
            const isValidConnection = (c) => {
                if (scopeLockedRef.current) return false;
                if (!c || !c.source || !c.target || !c.targetHandle) return false;
                if (c.source === c.target) return false;
                if (c.target.indexOf('i:') === 0) return false;
                // Definition cards (functional graphs / bare nodedefs) are
                // read-only signatures, not wireable graph content.
                const isDefCard = (id) => {
                    const n = flow.nodes.find((n2) => n2.id === id);
                    return !!n && (n.data.functional || n.data.kind === 'nodedef');
                };
                if (isDefCard(c.source) || isDefCard(c.target)) return false;
                const ts = flowPortType(c.source, c.sourceHandle, true);
                const td = flowPortType(c.target, c.targetHandle, false);
                return !ts || !td || ts === td;
            };

            // Patch ONE input's connected flag, re-deriving visible rows.
            // Connecting SETS the input; disconnecting reverts to default
            // UNLESS restored (item 4c); interface/output nodes just flip the flag.
            const patchInputConn = (n, inputName, connected, restoredValue) => {
                const reverts = !connected && (n.id.indexOf('n:') === 0 || n.id.indexOf('g:') === 0);
                const upd = (i) => i.name !== inputName ? i
                    : Object.assign({}, i, connected
                        ? { connected: true, authored: true, value: '' }
                        : (restoredValue != null
                            ? { connected: false, authored: true, value: restoredValue }
                            : (reverts
                                // keepRow (flow-state only): keeps a
                                // just-disconnected port visible so the
                                // user can reconnect it; a rebuild drops the flag.
                                ? { connected: false, authored: false, keepRow: true,
                                    value: i.defValue !== undefined ? i.defValue : i.value }
                                : { connected: false })));
                return withPatchedInputs(n, upd);
            };

            // Switch the displayed node to another SIGNATURE (distinct
            // input/output type set). Authored inputs surviving name+type
            // keep values unless untouched (still at the OLD default).
            const applySignature = (flowId, group) => {
                if (!parsed || !group || String(flowId).indexOf('n:') !== 0) return;
                if (guardLocked()) return;
                const c = scopeContainer();
                const el = c && mxSafe(() => c.getNode(flowId.slice(2)), null);
                if (!el) return;
                const def = group.versions[0]; // the signature's default version
                const oldType = mxElType(el);

                // The OLD nodedef's defaults, captured BEFORE retyping —
                // collectPorts resolves against the CURRENT type/version,
                // so retyping first would report NEW defaults instead.
                const oldDefault = {};
                for (const i of collectPorts(el).inputs) oldDefault[i.name] = i.defValue;

                // Raw attribute write first — the binding's setType has
                // produced wrong types in this build (see ensureTypedInput).
                mxSetAttr(el, 'type', def.type);
                if (mxElType(el) !== def.type) {
                    mxSafe(() => { el.setType(def.type); return true; }, false);
                }
                if (mxElType(el) !== def.type) { console.warn('node-graph: could not re-type ' + flowId); return; }
                // Pin the exact nodedef when the output type alone is
                // ambiguous; otherwise keep the document clean. Any version
                // pinned to the OLD signature no longer applies.
                if (group.ambiguous) mxSetAttr(el, 'nodedef', def.name);
                else mxRemoveAttr(el, 'nodedef');
                mxRemoveAttr(el, 'version');

                // Authored inputs: name+type matches survive UNLESS
                // unconnected AND still equal the OLD default (untouched —
                // reverts to resurface at the NEW default); else reverts too.
                const wanted = {};
                def.inputs.forEach((i) => { wanted[i.name] = i; });
                const droppedInputs = new Set();
                for (const inp of vecToArray(mxSafe(() => el.getInputs(), []))) {
                    const nm = mxElName(inp);
                    const w = wanted[nm];
                    if (w && mxElType(inp) === w.type) {
                        const isWired = mxElAttr(inp, 'nodename') || mxElAttr(inp, 'nodegraph') || mxElAttr(inp, 'interfacename');
                        const val = mxSafe(() => (inp.getValueString ? inp.getValueString() : ''), '');
                        if (isWired || val !== oldDefault[nm]) continue; // customized or wired: keep as-is
                    }
                    droppedInputs.add(nm);
                    mxSafe(() => { el.removeChild(nm); return true; }, false);
                }
                // Output type changed → sever what this node fed.
                const typeChanged = def.type !== oldType;
                const severedDownstream = [];
                if (typeChanged) {
                    for (const e of flow.edges) {
                        if (e.source !== flowId) continue;
                        const point = connectionPoint(e.target, e.targetHandle, false);
                        // Tag the pushed copy with whatever severConnection
                        // restored (item 4c) — the nodes.map pass below
                        // reads it back to show it instead of guessing the default.
                        const restored = point ? severConnection(point, e.target) : null;
                        severedDownstream.push(Object.assign({}, e, { __restoredValue: restored }));
                    }
                }
                setDocRev((r) => r + 1);
                markDirty();

                // Rebuild THIS node's flow data from the document (the new
                // nodedef resolves now), keeping position and port mode; drop
                // the edges whose ports went away; revert downstream inputs.
                const ports = collectPorts(el);
                if (!ports.outputs.length) ports.outputs = [{ name: 'out', type: mxElType(el) }];
                setFlow((prev) => {
                    const edges = prev.edges.filter((e) => {
                        if (e.target === flowId) {
                            return !droppedInputs.has(String(e.targetHandle || '').replace(/^in:/, ''));
                        }
                        if (e.source === flowId) return !typeChanged;
                        return true;
                    });
                    const stillIn = new Set(edges.filter((e) => e.target === flowId)
                        .map((e) => String(e.targetHandle || '').replace(/^in:/, '')));
                    const cur = prev.nodes.find((n) => n.id === flowId);
                    const mode = (cur && cur.data.portMode) || 'authored';
                    const withConn = ports.inputs.map((i) => Object.assign({}, i, { connected: stillIn.has(i.name) }));
                    return {
                        edges,
                        nodes: prev.nodes.map((n) => {
                            if (n.id === flowId) {
                                return Object.assign({}, n, {
                                    data: Object.assign({}, n.data, {
                                        type: mxElType(el) || def.type,
                                        allInputs: withConn,
                                        inputs: visiblePortsFor(withConn, mode),
                                        outputs: ports.outputs,
                                        lib: ports.lib || n.data.lib,
                                        group: ports.group || n.data.group,
                                    }),
                                });
                            }
                            let out = n;
                            for (const e of severedDownstream) {
                                if (e.target !== n.id) continue;
                                out = patchInputConn(out, String(e.targetHandle || '').replace(/^in:/, ''), false, e.__restoredValue);
                            }
                            return out;
                        }),
                    };
                });
            };

            // Switch the displayed node to another VERSION of its CURRENT
            // signature. Ports are identical across versions (shared
            // signature key), so only the version attribute changes.
            const applyVersion = (flowId, versionDef) => {
                if (!parsed || !versionDef || String(flowId).indexOf('n:') !== 0) return;
                if (guardLocked()) return;
                const c = scopeContainer();
                const el = c && mxSafe(() => c.getNode(flowId.slice(2)), null);
                if (!el) return;
                if (versionDef.isDefaultVersion) mxRemoveAttr(el, 'version');
                else mxSetAttr(el, 'version', versionDef.version);
                setDocRev((r) => r + 1);
                markDirty();

                const ports = collectPorts(el);
                if (!ports.outputs.length) ports.outputs = [{ name: 'out', type: mxElType(el) }];
                setFlow((prev) => {
                    const stillIn = new Set(prev.edges.filter((e) => e.target === flowId)
                        .map((e) => String(e.targetHandle || '').replace(/^in:/, '')));
                    const cur = prev.nodes.find((n) => n.id === flowId);
                    const mode = (cur && cur.data.portMode) || 'authored';
                    const withConn = ports.inputs.map((i) => Object.assign({}, i, { connected: stillIn.has(i.name) }));
                    return {
                        edges: prev.edges,
                        nodes: prev.nodes.map((n) => n.id !== flowId ? n : Object.assign({}, n, {
                            data: Object.assign({}, n.data, {
                                allInputs: withConn,
                                inputs: visiblePortsFor(withConn, mode),
                                outputs: ports.outputs,
                                lib: ports.lib || n.data.lib,
                                group: ports.group || n.data.group,
                            }),
                        })),
                    };
                });
            };

            // A connection from a still-bare `i:` pin onto an input that
            // already carries a literal/colorspace would otherwise just
            // discard it (writeConnSource strips the target); migrate it onto the pin first.
            const migrateLiteralToIfacePin = (point, srcId) => {
                if (!point || String(srcId).indexOf('i:') !== 0) return null;
                const o = ifaceOwner();
                const owner = o ? o.owner : scopeContainer();
                const pinName = srcId.slice(2);
                const pin = owner && (mxSafe(() => owner.getInput(pinName), null) || mxSafe(() => owner.getChild(pinName), null));
                if (!pin) return null;
                if (mxElAttr(pin, 'value') || mxElAttr(pin, 'colorspace')) return null;
                const v = mxElAttr(point, 'value');
                const cs = mxElAttr(point, 'colorspace');
                if (!v && !cs) return null;
                if (v) mxSafe(() => { mxWriteValue(pin, v, mxElType(point)); return true; }, false);
                if (cs) { mxSetColorspace(pin, cs); mxRemoveAttr(point, 'colorspace'); }
                return { value: v, colorspace: cs, colorManaged: ifaceColorManaged(mxElType(pin)) };
            };

            // Write a connection SOURCE onto a connection point (shared
            // by onConnect and wirePendingConnection): sets interfacename/
            // nodegraph/nodename + output=, then stashes/strips any literal.
            const writeConnSource = (point, srcId, outName, srcOutputs) => {
                clearConnAttrs(point);
                const srcName = srcId.slice(2);
                if (srcId.indexOf('i:') === 0) {
                    mxSetAttr(point, 'interfacename', srcName);
                } else {
                    mxSetAttr(point, srcId.indexOf('g:') === 0 ? 'nodegraph' : 'nodename', srcName);
                    if (outName && (srcOutputs || []).length > 1) {
                        mxSetAttr(point, 'output', outName);
                    }
                }
                stashValueBeforeRemoval(point);
                mxRemoveAttr(point, 'value');
            };

            // Drag-completed connection: write the connection attributes
            // onto the target input, replace any edge already feeding it
            // (an input has exactly one source), and add the new edge.
            const onConnect = (params) => {
                // React Flow only calls onConnect when the drop actually
                // resolved to a handle — mark the gesture as "connected" so
                // onConnectEnd skips the port-picker/add-search popup.
                connectDidRunRef.current = true;
                if (guardLocked()) return;
                if (!isValidConnection(params)) return;
                const { source, sourceHandle, target, targetHandle } = params;
                const inputName = String(targetHandle || '').replace(/^in:/, '');
                const outName = String(sourceHandle || '').replace(/^out:/, '');
                const type = flowPortType(target, targetHandle, false)
                    || flowPortType(source, sourceHandle, true) || '';
                let migrated = null;
                if (parsed) {
                    const point = connectionPoint(target, targetHandle, true);
                    if (point) {
                        // A node target's port can be an unauthored default
                        // row; ensureTypedInput would then have synthesized
                        // `point` from the nodedef default, not a real literal.
                        const targetNode = flow.nodes.find((n) => n.id === target);
                        const targetMeta = targetNode && (targetNode.data.allInputs || targetNode.data.inputs || []).find((i) => i.name === inputName);
                        const targetAuthored = target.indexOf('n:') !== 0 || (targetMeta && targetMeta.authored);
                        if (targetAuthored) migrated = migrateLiteralToIfacePin(point, source);
                        const srcNode = flow.nodes.find((n) => n.id === source);
                        writeConnSource(point, source, outName, srcNode && srcNode.data.outputs);
                        setDocRev((r) => r + 1);
                        markDirty();
                    } else {
                        console.warn('node-graph: connection shown on screen, but the document element could not be written (' + target + '/' + targetHandle + ')');
                    }
                }
                setFlow((prev) => ({
                    edges: prev.edges
                        .filter((e) => !(e.target === target && e.targetHandle === targetHandle))
                        .concat([toRfEdge({
                            id: source + '.' + outName + '\u2192' + target + '.' + inputName,
                            source, sourceHandle, target, targetHandle, type,
                        })]),
                    nodes: prev.nodes.map((n) => {
                        if (n.id === target) return patchInputConn(n, inputName, true);
                        if (migrated && n.id === source) return Object.assign({}, n, { data: Object.assign({}, n.data, migrated) });
                        return n;
                    }),
                }));
                setSelectedEdgeId(null);
            };

            // Remove one edge — the connection attributes on the target
            // input in the document, and the edge in the flow.
            const disconnectEdge = (edge) => {
                if (!edge) return;
                if (guardLocked()) return;
                let restored = null; // a stashed literal severConnection brought back (item 4c)
                if (parsed) {
                    const point = connectionPoint(edge.target, edge.targetHandle, false);
                    if (point) { restored = severConnection(point, edge.target); setDocRev((r) => r + 1); markDirty(); }
                }
                const inputName = String(edge.targetHandle || '').replace(/^in:/, '');
                setFlow((prev) => ({
                    edges: prev.edges.filter((e) => e.id !== edge.id),
                    nodes: prev.nodes.map((n) => n.id === edge.target ? patchInputConn(n, inputName, false, restored) : n),
                }));
                setSelectedEdgeId((cur) => (cur === edge.id ? null : cur));
                setSelectedEdgeIds((cur) => (cur.indexOf(edge.id) !== -1 ? cur.filter((id) => id !== edge.id) : cur));
            };

            // Where a connection/edge drag actually ended, as { el,
            // client }. Touch events keep `target`/coords pinned to where
            // the touch STARTED, so the drop point needs elementFromPoint.
            const resolveDropPoint = (event) => {
                const touchPoint = (event && event.changedTouches && event.changedTouches.length)
                    ? event.changedTouches[0] : null;
                return {
                    el: touchPoint
                        ? document.elementFromPoint(touchPoint.clientX, touchPoint.clientY)
                        : (event && event.target),
                    client: touchPoint
                        ? { x: touchPoint.clientX, y: touchPoint.clientY }
                        : (event ? { x: event.clientX, y: event.clientY } : null),
                };
            };

            // Dragging an edge END: same port keeps it, another compatible
            // port reconnects, a node body opens a port-picker (moves the
            // wire via replaceEdge), the void disconnects.
            const edgeUpdateDone = React.useRef(true);
            const onEdgeUpdateStart = () => { edgeUpdateDone.current = false; };
            const onEdgeUpdate = (oldEdge, conn) => {
                edgeUpdateDone.current = true;
                // Any onEdgeUpdate invocation means the drop landed on a
                // handle — mark the gesture handled so onConnectEnd's popup
                // machinery stays out (else a same-port drop-back spawned the add-search).
                connectDidRunRef.current = true;
                if (!isValidConnection(conn)) return;
                if (oldEdge.source === conn.source && oldEdge.sourceHandle === conn.sourceHandle
                    && oldEdge.target === conn.target && oldEdge.targetHandle === conn.targetHandle) return;
                disconnectEdge(oldEdge);
                onConnect(conn);
            };
            const onEdgeUpdateEnd = (evt, edge) => {
                if (!edgeUpdateDone.current) {
                    const { el: dropEl, client: dropClient } = resolveDropPoint(evt);
                    const nodeEl = dropEl && dropEl.closest && dropEl.closest('.react-flow__node');
                    if (nodeEl) {
                        // Dropped the grabbed wire on a NODE BODY: offer
                        // the same port-picker as a new-connection drag.
                        // NO disconnect here — dismissing keeps the wire; picking moves it (replaceEdge).
                        const targetId = nodeEl.getAttribute('data-id');
                        const targetNode = targetId ? flow.nodes.find((n) => n.id === targetId) : null;
                        const candidates = [];
                        if (targetNode) {
                            const inputs = targetNode.data.allInputs || targetNode.data.inputs || [];
                            for (const inp of inputs) {
                                const params = {
                                    source: edge.source, sourceHandle: edge.sourceHandle,
                                    target: targetId, targetHandle: 'in:' + inp.name,
                                };
                                // isValidConnection also rejects self-loops,
                                // so dropping on the wire's own SOURCE node
                                // yields no candidates.
                                if (isValidConnection(params)) {
                                    candidates.push({ label: inp.name, type: inp.type, connected: !!inp.connected, params });
                                }
                            }
                        }
                        if (candidates.length) {
                            setPortPicker({
                                x: dropClient ? dropClient.x : 0, y: dropClient ? dropClient.y : 0,
                                candidates, targetName: targetNode.data.name,
                                replaceEdge: edge,
                            });
                        }
                        // No compatible port on this node → silent no-op:
                        // the wire snaps back. Less destructive than
                        // deleting; the pane is the delete gesture.
                    } else {
                        // Pane/void (anything that isn't a node) → delete,
                        // as before.
                        disconnectEdge(edge);
                    }
                }
                edgeUpdateDone.current = true;
            };

            // Drag a connection into EMPTY canvas (item 5): reuses the
            // port-dot add-node flow (openPortAdd) instead of dropping it;
            // a node-body drop offers a port-picker popover instead.
            const connectOriginRef = React.useRef(null);
            // Tracks whether onConnect actually fired: React Flow's
            // connectionRadius (~20px) can complete a connection even when
            // the DOM element under the cursor is the node body/pane.
            const connectDidRunRef = React.useRef(false);
            const onConnectStart = (event, params) => {
                connectDidRunRef.current = false;
                connectOriginRef.current = params;
            };
            const onConnectEnd = (event) => {
                const origin = connectOriginRef.current;
                connectOriginRef.current = null;
                // This drag is an edge UPDATE — React Flow runs the same
                // handle-drag machinery, so onConnectStart/End fire too;
                // onEdgeUpdateEnd (after us) handles the actual disconnect.
                if (!edgeUpdateDone.current) return;
                // The drag actually completed a connection (connectionRadius
                // snapped it onto a nearby handle) — no popup either way.
                if (connectDidRunRef.current) return;
                if (!origin || !origin.nodeId) return;
                // Touch-vs-mouse drop resolution (resolveDropPoint above).
                // dropClient lets addNodeFromCatalog place the new node
                // under the cursor instead of the viewport center.
                const { el: dropEl, client: dropClient } = resolveDropPoint(event);
                // FIRST: dropped on a handle → React Flow already handled
                // it; nothing to do — this also keeps port single-clicks
                // inert so DOUBLE-clicks reach openPortAdd instead of being swallowed.
                if (dropEl && dropEl.closest && dropEl.closest('.react-flow__handle')) return;
                // SECOND: dropped on a NODE BODY — checked before the pane
                // below since nodes are DOM descendants of the pane in RF 11
                // (closest('.react-flow__pane') would match every drop).
                const nodeEl = dropEl && dropEl.closest && dropEl.closest('.react-flow__node');
                if (nodeEl) {
                    const targetId = nodeEl.getAttribute('data-id');
                    if (!targetId || targetId === origin.nodeId) return;
                    const targetNode = flow.nodes.find((n) => n.id === targetId);
                    if (!targetNode) return;
                    const candidates = [];
                    if (origin.handleType === 'source') {
                        // Dragging FROM an output: candidates are the target
                        // node's inputs.
                        const inputs = targetNode.data.allInputs || targetNode.data.inputs || [];
                        for (const inp of inputs) {
                            const params = {
                                source: origin.nodeId, sourceHandle: origin.handleId,
                                target: targetId, targetHandle: 'in:' + inp.name,
                            };
                            if (isValidConnection(params)) {
                                candidates.push({ label: inp.name, type: inp.type, connected: !!inp.connected, params });
                            }
                        }
                    } else {
                        // Dragging FROM an input: candidates are the target
                        // node's outputs.
                        const outputs = targetNode.data.outputs || [];
                        for (const out of outputs) {
                            const params = {
                                source: targetId, sourceHandle: 'out:' + out.name,
                                target: origin.nodeId, targetHandle: origin.handleId,
                            };
                            if (isValidConnection(params)) {
                                candidates.push({ label: out.name, type: out.type, connected: false, params });
                            }
                        }
                    }
                    if (!candidates.length) return; // nothing compatible — silent no-op drop
                    setPortPicker({
                        x: dropClient ? dropClient.x : 0, y: dropClient ? dropClient.y : 0,
                        candidates, targetName: targetNode.data.name,
                    });
                    return;
                }
                // LAST: dropped on the pane. Handles/nodes are ruled out
                // above, so closest() is safe here and covers pane
                // descendants (edges SVG, background) as an empty-canvas drop.
                const paneEl = dropEl && dropEl.closest && dropEl.closest('.react-flow__pane');
                if (paneEl) {
                    const node = flow.nodes.find((n) => n.id === origin.nodeId);
                    if (!node) return;
                    const isTarget = origin.handleType === 'target';
                    // Handle ids are 'in:'/'out:'-prefixed port names (see
                    // node-component.jsx's <Handle id={'in:' + inp.name}> /
                    // <Handle id={'out:' + out.name}>).
                    const portName = String(origin.handleId || '').replace(isTarget ? /^in:/ : /^out:/, '');
                    const list = isTarget ? (node.data.inputs || []) : (node.data.outputs || []);
                    const port = list.find((p) => p.name === portName);
                    if (!port) return;
                    onPortAddRef.current({
                        nodeId: origin.nodeId, port: portName, portType: port.type,
                        dir: isTarget ? 'in' : 'out',
                        dropClient,
                    });
                    return;
                }
            };

            // Port-picker popover: Escape and outside-pointerdown both
            // close it (same pattern as ColorSwatch) — the popover stops
            // propagation on its own pointerdown, so this only sees outside clicks.
            useEscapeToClose(() => setPortPicker(null), !!portPicker);

            // A context menu whose target was deleted out from under it (Del,
            // an undo, a scope rebuild) has nothing left to act on. Those keys
            // still reach the window binds: MtlxMenu's capture handler only
            // claims Escape, the arrows, Home/End and Enter/Space.
            React.useEffect(() => {
                if (!ctxMenu) return;
                if (ctxMenu.kind === 'node' && ctxMenu.nodeId
                    && !flow.nodes.some((n) => n.id === ctxMenu.nodeId)) setCtxMenu(null);
                else if (ctxMenu.kind === 'edge'
                    && !flow.edges.some((e) => e.id === ctxMenu.edgeId)) setCtxMenu(null);
                else if (ctxMenu.kind === 'backdrop'
                    && !bdState.some((b) => b.name === ctxMenu.name)) setCtxMenu(null);
            }, [ctxMenu, flow, bdState]);
            React.useEffect(() => {
                if (!portPicker) return undefined;
                const onDown = (e) => {
                    if (portPickerRef.current && portPickerRef.current.contains(e.target)) return;
                    setPortPicker(null);
                };
                window.addEventListener('pointerdown', onDown);
                return () => window.removeEventListener('pointerdown', onDown);
            }, [portPicker]);
            // Commit a candidate pick: wire it exactly like a completed
            // drag-to-handle connection, then close the popover.
            const pickPort = (candidate) => {
                // A picker opened by dropping a GRABBED wire (replaceEdge)
                // MOVES the wire on pick: remove the old edge, then wire
                // the chosen port. Dismiss/Escape never gets here — wire stays.
                if (portPicker.replaceEdge) disconnectEdge(portPicker.replaceEdge);
                onConnect(candidate.params);
                setPortPicker(null);
            };

            // Syntax validity of a candidate name: prefers the binding's
            // checker, else a conservative regex. mx.isValidName does NOT
            // enforce no-leading-digit (confirmed empirically) — checked first regardless.
            const isValidMtlxName = (name) => {
                if (!name) return false;
                if (/^[0-9]/.test(name)) return false; // native mx.isValidName does NOT enforce this rule (confirmed empirically) — must always check it ourselves
                const checker = parsed && parsed.mx && typeof parsed.mx.isValidName === 'function'
                    ? parsed.mx.isValidName : null;
                if (checker) {
                    const r = mxSafe(() => checker(name), null);
                    if (r !== null) return !!r;
                }
                return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);
            };

            // Human-readable reason a name fails isValidMtlxName —
            // messaging only, never the validity decision itself. Only
            // meaningful to call once isValidMtlxName === false.
            const describeInvalidMtlxName = (name) => {
                if (!name) return 'Name cannot be empty';
                if (/^[0-9]/.test(name)) return 'Names cannot start with a number';
                if (/[^A-Za-z0-9_]/.test(name)) return 'Names can only contain letters, numbers, and underscores';
                return 'Invalid MaterialX name';
            };

            // Read by the card's inline editor through node data; declared
            // here because the assignment below runs during the render body.
            const renameIssueRef = React.useRef(null);
            // Why a proposed rename of `id` to `newName` can't commit yet —
            // null when it's fine. Drives both the commit gate and the red-
            // border tooltip in the panel header.
            const renameIssue = (id, newName) => {
                if (!parsed || !id) return 'Invalid MaterialX name';
                if (!isValidMtlxName(newName)) return describeInvalidMtlxName(newName);
                const oldName = id.slice(2);
                if (newName === oldName) return null; // unchanged — a no-op commit
                const container = id.indexOf('g:') === 0 ? parsed.doc : scopeContainer();
                if (!container) return null;
                const existing = mxSafe(() => container.getChild(newName), null);
                if (existing) return 'A sibling element already has this name';
                return null;
            };
            renameIssueRef.current = renameIssue;

            // Rename a node/nodegraph/interface-input/output, then
            // rewrite every reference — MaterialX's setName does NOT
            // update referrers (nodename/nodegraph/interfacename/output).
            const renameElement = (flowId, newName) => {
                if (!parsed || !flowId) return false;
                if (guardLocked()) return false;
                if (renameIssue(flowId, newName)) return false;
                const kind = flowId.slice(0, 2);
                const oldName = flowId.slice(2);
                if (newName === oldName) return true; // nothing to do

                const c = scopeContainer();
                // 'i:'/'o:' pins inside a functional scope live on the
                // NODEDEF (or, for 'o:', on both the graph and the nodedef);
                // refuse the rename outright when that nodedef is library-owned.
                const o = (kind === 'i:' || kind === 'o:') ? ifaceOwner() : null;
                if (o && o.functional && !o.local) {
                    setError('This definition comes from the library. Copy it into the document to edit its interface.');
                    return false;
                }
                let el = null;
                if (kind === 'n:' && c) el = mxSafe(() => c.getNode(oldName), null) || mxSafe(() => c.getChild(oldName), null);
                else if (kind === 'g:') el = docChild(parsed.doc, oldName) || mxSafe(() => parsed.doc.getNodeGraph(oldName), null) || mxSafe(() => parsed.doc.getChild(oldName), null);
                else if (kind === 'i:') {
                    const ownerEl = o ? o.owner : c;
                    el = ownerEl ? (mxSafe(() => ownerEl.getInput(oldName), null) || mxSafe(() => ownerEl.getChild(oldName), null)) : null;
                }
                else if (kind === 'o:' && c) el = mxSafe(() => c.getOutput(oldName), null) || mxSafe(() => c.getChild(oldName), null);
                if (!el) return false;

                const renamed = mxSafe(() => { el.setName(newName); return true; }, false);
                if (!renamed || mxElName(el) !== newName) {
                    console.warn('node-graph: rename failed for "' + oldName + '" -> "' + newName + '" (' + flowId + ')');
                    return false;
                }
                if (kind === 'o:' && o && o.functional && o.local && o.def) {
                    // Keep the nodedef's declared output name in lockstep
                    // with the graph's own, since both name the same pin.
                    mxSafe(() => { const defOut = o.def.getOutput(oldName); if (defOut) defOut.setName(newName); return true; }, false);
                    for (const sib of siblingImplGraphs(o)) {
                        mxSafe(() => { const so = sib.getOutput(oldName); if (so) so.setName(newName); return true; }, false);
                        for (const p of collectConnectables(parsed.doc)) {
                            if (mxElAttr(p, 'nodegraph') === mxElName(sib) && mxElAttr(p, 'output') === oldName) mxSetAttr(p, 'output', newName);
                        }
                    }
                }

                if (kind === 'n:' && c) {
                    // Referrers live in the SAME container as the node.
                    for (const p of collectConnectables(c)) {
                        if (mxElAttr(p, 'nodename') === oldName) mxSetAttr(p, 'nodename', newName);
                    }
                    backdropsRenameNode(c, oldName, newName);
                } else if (kind === 'g:') {
                    backdropsRenameNode(parsed.doc, oldName, newName);
                    // Referrers to a nodegraph live at the DOC ROOT.
                    for (const p of collectConnectables(parsed.doc)) {
                        if (mxElAttr(p, 'nodegraph') === oldName) mxSetAttr(p, 'nodegraph', newName);
                    }
                    refreshDefinitions(parsed); // scope dropdown + definition cards
                    if (scope === oldName) setScope(newName);
                    if (isSlxGraph(el)) {
                        // A code node's entry function that was named after
                        // its graph (NG_<function>, see slx-node.jsx) follows
                        // the rename, so the code keeps describing the node.
                        const src = mxElAttr(el, SLX_SOURCE_ATTR);
                        const fn = slxFunctionForGraph(newName);
                        let next = null;
                        if (slxEntryName(src) === slxFunctionForGraph(oldName) && isSlxIdentifier(fn)) {
                            next = renameSlxEntry(src, fn);
                            if (next != null) mxSetAttr(el, SLX_SOURCE_ATTR, next);
                        }
                        renameSlxSynced(oldName, newName, src, next != null ? next : src);
                        slxDraftsRef.current.delete(oldName);
                        renameSlxNodeView(oldName, newName);
                    }
                } else if (kind === 'i:') {
                    // Interface input referrers live inside the SAME graph.
                    for (const p of collectConnectables(c)) {
                        if (mxElAttr(p, 'interfacename') === oldName) mxSetAttr(p, 'interfacename', newName);
                    }
                } else if (kind === 'o:' && scope !== '') {
                    // A nodegraph output — referenced from the doc root
                    // as nodegraph=<scope> output=<name>; a root <output>
                    // isn't referenced by name, so nothing to rewrite there.
                    for (const p of collectConnectables(parsed.doc)) {
                        if (mxElAttr(p, 'nodegraph') === scope && mxElAttr(p, 'output') === oldName) {
                            mxSetAttr(p, 'output', newName);
                        }
                    }
                }

                setPreviewSel((prev) => (prev && prev.id === flowId && prev.scope === scope)
                    ? { scope, id: kind + newName } : prev);
                setDocRev((r) => r + 1);
                markDirty();

                // Rebuild the whole scope from the document — same reason
                // pasteClipboard does: the simplest correct way to pick up
                // the renamed element and every rewritten reference.
                const { descs, edges } = buildScope(parsed, scope);
                // The renamed node comes back under a NEW id, so carry its own
                // visibility across to that key or it alone would fall back to
                // the global mode — the one node the user just acted on.
                const keptModes = capturePortModes();
                if (keptModes[flowId] !== undefined) {
                    keptModes[kind + newName] = keptModes[flowId];
                    delete keptModes[flowId];
                }
                if (thumbClientRef.current) {
                    thumbClientRef.current.remapNode(scope, flowId, kind + newName);
                    if (kind === 'g:') thumbClientRef.current.remapScope(oldName, newName);
                }
                const rebuilt = toFlow(descs, edges, flowOpts(keptModes));
                setFlow(rebuilt);
                focusNode(kind + newName, false);
                return true;
            };

            // ---- Inline rename on the node card ---------------------------
            // The flag is patched onto ONE node in place, like togglePorts, so
            // starting an edit costs no rebuild. renameElement's own rebuild
            // then clears it, since toFlow never sets `renaming`.
            const setRenamingNode = (id) => {
                setFlow((prev) => ({
                    edges: prev.edges,
                    nodes: prev.nodes.map((n) => {
                        const want = n.id === id;
                        if (!!n.data.renaming === want) return n;
                        return Object.assign({}, n, {
                            data: Object.assign({}, n.data, { renaming: want }),
                        });
                    }),
                }));
            };
            const startInlineRename = (id) => { if (!scopeLockedRef.current) setRenamingNode(id); };
            const cancelInlineRename = () => setRenamingNode(null);
            const commitInlineRename = (id, name) => {
                // Leave edit mode first: renameElement rebuilds and drops the
                // flag on its own, but an unchanged or invalid name doesn't.
                setRenamingNode(null);
                const trimmed = String(name == null ? '' : name).trim();
                if (trimmed && !renameIssue(id, trimmed)) renameElement(id, trimmed);
            };
            const inlineRenameStartRef = React.useRef(startInlineRename);
            inlineRenameStartRef.current = startInlineRename;
            const inlineRenameCommitRef = React.useRef(commitInlineRename);
            inlineRenameCommitRef.current = commitInlineRename;
            const inlineRenameCancelRef = React.useRef(cancelInlineRename);
            inlineRenameCancelRef.current = cancelInlineRename;

            // Delete a node of ANY kind (real node, collapsed nodegraph,
            // interface input/output — all real document elements). Inputs
            // it fed lose their connection attrs to avoid dangling refs.
            const deleteNode = (id) => {
                if (!id) return;
                if (guardLocked()) return;
                // [mtlx-perf] timing (item 3) — off unless MTLX_PERF_LOG.
                const __perfStart = MTLX_PERF_LOG ? performance.now() : 0;
                const name = id.slice(2);
                // Values severConnection restored from the stash (item
                // 4c), keyed by [targetFlowId][inputName] — read back below
                // so a restored literal shows instead of the guessed default.
                const restoredMap = {};
                if (parsed) {
                    // 'i:'/'o:' pins inside a functional scope live on the
                    // NODEDEF; refuse outright when that nodedef is library-
                    // owned, before severing anything downstream.
                    const ifaceKind = id.indexOf('i:') === 0 || id.indexOf('o:') === 0;
                    const o = ifaceKind ? ifaceOwner() : null;
                    if (o && o.functional && !o.local) {
                        setError('This definition comes from the library. Copy it into the document to edit its interface.');
                        return;
                    }
                    // Sever downstream references FIRST (the elements are
                    // still resolvable while the node exists).
                    for (const e of flow.edges) {
                        if (e.source !== id) continue;
                        const point = connectionPoint(e.target, e.targetHandle, false);
                        if (point) {
                            const restored = severConnection(point, e.target);
                            if (restored != null) {
                                const nm = String(e.targetHandle || '').replace(/^in:/, '');
                                (restoredMap[e.target] = restoredMap[e.target] || {})[nm] = restored;
                            }
                        }
                    }
                    const c = scopeContainer();
                    let removed = false;
                    if (id.indexOf('n:') === 0 && c) {
                        removed = mxSafe(() => { c.removeNode(name); return true; }, false)
                            || mxSafe(() => { c.removeChild(name); return true; }, false);
                    } else if (id.indexOf('g:') === 0) {
                        removed = mxSafe(() => { parsed.doc.removeNodeGraph(name); return true; }, false)
                            || mxSafe(() => { parsed.doc.removeChild(name); return true; }, false);
                        if (removed) refreshDefinitions(parsed); // scope dropdown + definition cards
                    } else if (id.indexOf('d:') === 0) {
                        removed = mxSafe(() => { parsed.doc.removeChild(name); return true; }, false);
                        if (removed) refreshDefinitions(parsed);
                    } else if (id.indexOf('i:') === 0) {
                        const ownerEl = o ? o.owner : c;
                        removed = !!ownerEl && (mxSafe(() => { ownerEl.removeInput(name); return true; }, false)
                            || mxSafe(() => { ownerEl.removeChild(name); return true; }, false));
                    } else if (id.indexOf('o:') === 0 && c) {
                        removed = mxSafe(() => { c.removeOutput(name); return true; }, false)
                            || mxSafe(() => { c.removeChild(name); return true; }, false);
                        if (removed && o && o.functional && o.local && o.def) {
                            // Drop the matching declared output on the
                            // nodedef too, since both name the same pin.
                            mxSafe(() => { o.def.removeOutput(name); return true; }, false);
                            for (const sib of siblingImplGraphs(o)) mxSafe(() => { sib.removeOutput(name); return true; }, false);
                        }
                    }
                    if (removed && (id.indexOf('n:') === 0 || id.indexOf('g:') === 0 || id.indexOf('d:') === 0)) {
                        backdropsRemoveNames(id.indexOf('n:') === 0 ? c : parsed.doc, [name]);
                    }
                    if (removed) { setDocRev((r) => r + 1); markDirty(); }
                    else console.warn('node-graph: node removed on screen, but the document element could not be removed (' + id + ')');
                }
                setSelectedId((cur) => (cur === id ? null : cur));
                setSelectedEdgeId(null);
                setPreviewSel((prev) => !prev ? prev
                    : ((prev.id === id && prev.scope === scope)
                        || (id.indexOf('g:') === 0 && prev.scope === name)) ? null : prev);
                setPinnedTarget((prev) => !prev ? prev
                    : ((prev.id === id && prev.scope === scope)
                        || (id.indexOf('g:') === 0 && prev.scope === name)) ? null : prev);
                setFlow((prev) => {
                    // inputs the deleted node fed fall back to unconnected
                    const fed = {};
                    for (const e of prev.edges) {
                        if (e.source !== id) continue;
                        (fed[e.target] = fed[e.target] || new Set())
                            .add(String(e.targetHandle || '').replace(/^in:/, ''));
                    }
                    return {
                        edges: prev.edges.filter((e) => e.source !== id && e.target !== id),
                        nodes: prev.nodes.filter((n) => n.id !== id).map((n) => {
                            const names = fed[n.id];
                            if (!names) return n;
                            let out = n;
                            const rmap = restoredMap[n.id] || {};
                            names.forEach((nm) => { out = patchInputConn(out, nm, false, rmap[nm]); });
                            return out;
                        }),
                    };
                });
                if (MTLX_PERF_LOG) {
                    console.log('[mtlx-perf] deleteNode(' + id + '): '
                        + (performance.now() - __perfStart).toFixed(1) + 'ms');
                }
            };

            // What Delete acts on. Deleting a NODEGRAPH is the slow path
            // (shader regen), so it flashes actionBusy and defers behind a
            // double-rAF; plain node deletes stay synchronous.
            deleteSelectionRef.current = (withBackdropNodes) => {
                // A selected backdrop goes alone; Shift also deletes the nodes it lists.
                const bdSel = bdStateRef.current.filter((b) => b.selected).map((b) => b.name);
                if (bdSel.length) {
                    bdRemove(bdSel, !!withBackdropNodes);
                    if (!flow.nodes.some((n) => n.selected)) return true;
                }
                // Everything currently selected acts at once: nodes (box or
                // click) are deleted, edges (box or click) are disconnected.
                const ids = flow.nodes.filter((n) => n.selected).map((n) => n.id);
                // ANY React Flow selection wins (a box-select of a single
                // node leaves selectedId null — it must still delete);
                // selectedId is only the fallback for click-selection.
                const targets = ids.length > 0 ? ids : (selectedId ? [selectedId] : []);
                const edgeIdSet = new Set(selectedEdgeIds);
                if (selectedEdgeId) edgeIdSet.add(selectedEdgeId);
                const nodeSet = new Set(targets);
                // Edges whose endpoint is being deleted anyway are skipped —
                // deleteNode already removes them from doc and flow.
                const edgeTargets = flow.edges.filter((e) =>
                    edgeIdSet.has(e.id) && !bdReroutedRef.current.has(e.id) && !nodeSet.has(e.source) && !nodeSet.has(e.target));
                if (!targets.length && !edgeTargets.length) return false;
                edgeTargets.forEach(disconnectEdge);
                setSelectedEdgeIds([]);
                if (!targets.length) return true;
                // A card hidden in a minimized box (picked from the list) opens its boxes first, same undo step, so the delete shows.
                const openBoxes = new Set();
                targets.forEach((id) => { if (bdHiddenRef.current.has(id)) backdropsMinimizedFor(bdStateRef.current, id).forEach((nm) => openBoxes.add(nm)); });
                openBoxes.forEach((nm) => bdEdit(nm, { minimized: false }));
                const hasNodegraph = targets.some((id) => id.indexOf('g:') === 0);
                if (hasNodegraph) {
                    setActionBusy('Deleting' + '\u2026');
                    (async () => {
                        // Same double-rAF idiom as changeScope — lets the
                        // overlay actually paint before the deletion (and
                        // the preview regen it triggers) runs.
                        await nextFrame();
                        await nextFrame();
                        try {
                            targets.forEach((id) => deleteNode(id));
                        } finally {
                            setActionBusy(null);
                        }
                    })();
                    return true;
                }
                targets.forEach((id) => deleteNode(id));
                return true;
            };

            // A screen point (default: viewport center) converted to
            // flow-space via the live RF instance, falling back to
            // project() for older RF builds; null when neither is available.
            const viewportCenterFlow = (inst, host, point) => {
                if (!inst || !host) return null;
                const r = host.getBoundingClientRect();
                const p = point || { x: r.left + r.width / 2, y: r.top + r.height / 2 };
                if (typeof inst.screenToFlowPosition === 'function') return inst.screenToFlowPosition(p);
                if (typeof inst.project === 'function') return inst.project({ x: p.x - r.left, y: p.y - r.top });
                return null;
            };

            // Write a flow-space (pixel) position as an element's xpos/
            // ypos, converted to the MaterialX Graph Editor convention (1
            // unit = 240px, rounded to 4 decimals — see layoutScope).
            const writeFlowPos = (el, x, y) => {
                mxSetAttr(el, 'xpos', String(Math.round((x / 240) * 10000) / 10000));
                mxSetAttr(el, 'ypos', String(Math.round((y / 240) * 10000) / 10000));
            };

            // Add a stdlib node (picked in the Tab palette) to the
            // CURRENT scope, patched into the flow IN PLACE at the
            // viewport center — layout/positions survive; Arrange re-lays out.
            const addNodeFromCatalog = (entry, typeHint) => {
                setAddOpen(false);
                setAddInitialMode(null);
                if (!parsed) return null;
                if (guardLocked()) return null;
                const doc = parsed.doc;
                const container = scope ? (docChild(doc, scope) || mxSafe(() => doc.getNodeGraph(scope), null)) : doc;
                if (!container) { setError('Cannot add a node: scope "' + scope + '" was not found.'); return null; }
                let def = (entry.defs && entry.defs[0]) || null;
                let pinNodedef = false;
                if (typeHint) {
                    // A signature group's `versions` array is built from
                    // the same nodeDefInfo objects as entry.defs, so
                    // versions[0] IS a defs[] entry (default/first version).
                    // Exact output type first, else a multi-output signature
                    // with a matching output (the wiring picks that output).
                    const sigs = entry.signatures || [];
                    const sig = sigs.find((sg) => sg.type === typeHint) || sigs.find((sg) => sigHasOutputType(sg, typeHint));
                    if (sig && sig.versions && sig.versions[0]) {
                        def = sig.versions[0];
                        pinNodedef = true;
                    }
                }
                const type = (def && def.type) || 'color3';
                let name = entry.category + '1';
                if (typeof container.createValidChildName === 'function') {
                    name = mxSafe(() => container.createValidChildName(name), name);
                } else {
                    let i = 1;
                    while (mxSafe(() => container.getChild(name), null)) name = entry.category + (++i);
                }
                const el = mxSafe(() => container.addNode(entry.category, name, type), null);
                if (!el) { setError('Could not add a "' + entry.category + '" node.'); return null; }
                if (pinNodedef && def) {
                    // A type hint was used to disambiguate — lock in that
                    // exact signature explicitly.
                    mxSetAttr(el, 'nodedef', def.name);
                } else if (entry.local && def) {
                    // A document-local definition can share its node string
                    // with a library one; pin the exact local nodedef so
                    // shader gen resolves to it, not the library's.
                    mxSetAttr(el, 'nodedef', def.name);
                } else if (def && def.ambiguous) {
                    // When several signatures share this output type, pin the
                    // exact one — otherwise MaterialX could resolve a sibling.
                    mxSetAttr(el, 'nodedef', def.name);
                }
                // Descriptor → flow node, exactly the shape toFlow builds.
                const ports = collectPorts(el);
                if (!ports.outputs.length) ports.outputs = [{ name: 'out', type: mxElType(el) }];
                const id = 'n:' + name;
                const withConn = ports.inputs.map((inp) => Object.assign({}, inp, { connected: false }));
                // A fresh node starts with ALL inputs showing — every port is
                // visible and connectable right away.
                const mode = 'all';
                const data = withThumb({
                    id, kind: kindOfNode(el), name, category: entry.category, type: mxElType(el),
                    lib: ports.lib, group: ports.group,
                    allInputs: withConn,
                    inputs: visiblePortsFor(withConn, mode),
                    outputs: ports.outputs,
                    portMode: mode,
                    onTogglePorts: () => togglePortsRef.current(id),
                    onPortAdd: (info) => onPortAddRef.current(info),
                    onValueEdit: (id, input, value, tag) => applyParamEditRef.current(id, input, value, tag),
                });
                // Drop position (item A3): when resolving a drag-to-empty
                // connection, place the node so the handle about to be
                // WIRED lands under the cursor instead of viewport center.
                let pos = { x: 40, y: 40 };
                const inst = rfInstRef.current;
                const pending = pendingConnRef.current;
                let placedAtDrop = false;
                if (pending && pending.dropClient && inst) {
                    // Mirror wirePendingConnection's own match just far
                    // enough to predict which row the wired port renders
                    // at — exact-pixel alignment isn't required.
                    let wiredRowIndex;
                    if (pending.dir === 'in') {
                        // The new node's OUTPUT feeds the existing input —
                        // its row comes after every visible input row.
                        const outIdx = Math.max(0, data.outputs.findIndex((o) => o.type === pending.portType));
                        wiredRowIndex = data.inputs.length + outIdx;
                    } else {
                        // dir === 'out': the new node's INPUT is fed by the
                        // existing output — match against visible inputs.
                        wiredRowIndex = Math.max(0, data.inputs.findIndex((i) => i.type === pending.portType));
                    }
                    const host = canvasHostRef.current;
                    const hostRect = host ? host.getBoundingClientRect() : null;
                    const P = typeof inst.screenToFlowPosition === 'function'
                        ? inst.screenToFlowPosition(pending.dropClient)
                        : (typeof inst.project === 'function' && hostRect
                            ? inst.project({ x: pending.dropClient.x - hostRect.left, y: pending.dropClient.y - hostRect.top })
                            : null);
                    if (P) {
                        // Output handles sit on the right edge (dir 'in' —
                        // new node feeds the drop target — needs its output
                        // there); input handles sit on the left (dir 'out').
                        const x = pending.dir === 'in' ? P.x - NODE_W : P.x;
                        // 38 = header height, 2 = the port list's top
                        // padding, 22 = row height, 11 = half a row (handle
                        // vertical center) — see node-component.jsx.
                        const y = P.y - (38 + 2 + wiredRowIndex * 22 + 11);
                        pos = { x, y };
                        placedAtDrop = true;
                    }
                }
                if (!placedAtDrop && pending && pending.nodeId) {
                    // Port-dblclick adds (no dropClient): put the new
                    // node beside the double-clicked node — feeding nodes
                    // LEFT (dir 'in'), consumers RIGHT (dir 'out').
                    const origin = flow.nodes.find((n) => n.id === pending.nodeId);
                    if (origin && origin.position) {
                        // Deliberately roomier than the auto-layout
                        // ranksep (70, js/graph/style.jsx) so the new node
                        // reads as a clearly separate column.
                        const GAP = 120;
                        pos = {
                            x: pending.dir === 'in' ? origin.position.x - NODE_W - GAP : origin.position.x + NODE_W + GAP,
                            y: origin.position.y,
                        };
                        placedAtDrop = true;
                    }
                }
                if (!placedAtDrop) {
                    // Drop it at the center of the current viewport.
                    const host = canvasHostRef.current;
                    // addAtPointRef: a right-click "Add Node here" drops at the cursor;
                    // every other entry point leaves it null and stays centred.
                    const centered = viewportCenterFlow(inst, host, addAtPointRef.current || undefined);
                    if (centered) pos = centered;
                    pos = {
                        x: pos.x - NODE_W / 2,
                        y: pos.y - nodeHeight({ inputs: data.inputs, outputs: data.outputs }) / 2,
                    };
                }
                // Persist the drop position right away (same convention as
                // onNodeDragStop), so a scope round-trip keeps it.
                writeFlowPos(el, pos.x, pos.y);
                setFlow((prev) => ({
                    edges: prev.edges,
                    nodes: prev.nodes.concat([{ id, type: 'mtlx', position: pos, data }]),
                }));
                markDirty();
                focusNode(id, false); // select it → the preview shows it
                // Returned so callers that need to auto-wire a connection
                // right after creation (the port-dot double-click flow) can
                // find the new node's element/ports without re-querying.
                return { id, name, el, container, doc, outputs: ports.outputs, inputs: withConn };
            };

            // Auto-wire the connection implied by a port-dot double-click
            // (item 4), once addNodeFromCatalog creates the node. Writes
            // connections like onConnect does (ensureTypedInput + writeConnSource).
            const wirePendingConnection = (created, pending) => {
                if (!created || !pending || !parsed) return;
                const doc = parsed.doc;
                let point, srcId, srcOutName, targetFlowId, targetInputName, migrated = null;
                if (pending.dir === 'in') {
                    // The double-clicked port is an INPUT on an existing
                    // node (or collapsed nodegraph) — feed it from the new
                    // node's matching output.
                    const existingName = pending.nodeId.slice(2);
                    if (pending.nodeId.indexOf('o:') === 0) {
                        // An <output> target is itself the connection point
                        // (same resolution as connectionPoint's 'o:' branch).
                        point = mxSafe(() => created.container.getOutput(existingName), null)
                            || mxSafe(() => created.container.getChild(existingName), null);
                        if (!point) return;
                    } else {
                        const existingEl = pending.nodeId.indexOf('g:') === 0
                            ? (docChild(doc, existingName) || mxSafe(() => doc.getNodeGraph(existingName), null))
                            : mxSafe(() => created.container.getNode(existingName), null);
                        if (!existingEl) return;
                        point = ensureTypedInput(doc, existingEl, pending.port, pending.portType);
                        if (!point) return;
                    }
                    const outs = created.outputs || [];
                    const outMatch = outs.find((o) => o.type === pending.portType) || outs[0];
                    writeConnSource(point, created.id, outMatch && outMatch.name, outs);
                    targetFlowId = pending.nodeId;
                    targetInputName = pending.port;
                    srcId = created.id;
                    srcOutName = (outMatch && outMatch.name) || 'out';
                } else {
                    // dir === 'out': the double-clicked port is an OUTPUT —
                    // feed the new node's matching input from it.
                    const inputs = created.inputs || [];
                    const inMatch = inputs.find((i) => i.type === pending.portType) || inputs[0];
                    if (!inMatch) return;
                    point = ensureTypedInput(doc, created.el, inMatch.name, pending.portType);
                    if (!point) return;
                    // A nodegraph interface input as source is a pin
                    // reference, not a node — same distinction onConnect
                    // makes (writeConnSource above); authored-gated the same way too.
                    if (inMatch.authored) migrated = migrateLiteralToIfacePin(point, pending.nodeId);
                    const srcNode = flow.nodes.find((n) => n.id === pending.nodeId);
                    writeConnSource(point, pending.nodeId, pending.port, srcNode && srcNode.data.outputs);
                    targetFlowId = created.id;
                    targetInputName = inMatch.name;
                    srcId = pending.nodeId;
                    srcOutName = pending.port;
                }
                setDocRev((r) => r + 1);
                markDirty();
                setFlow((prev) => ({
                    edges: prev.edges
                        .filter((e) => !(e.target === targetFlowId && e.targetHandle === 'in:' + targetInputName))
                        .concat([toRfEdge({
                            id: srcId + '.' + srcOutName + '\u2192' + targetFlowId + '.' + targetInputName,
                            source: srcId, sourceHandle: 'out:' + srcOutName,
                            target: targetFlowId, targetHandle: 'in:' + targetInputName,
                            type: pending.portType,
                        })]),
                    nodes: prev.nodes.map((n) => {
                        if (n.id === targetFlowId) return patchInputConn(n, targetInputName, true);
                        if (migrated && n.id === srcId) return Object.assign({}, n, { data: Object.assign({}, n.data, migrated) });
                        return n;
                    }),
                }));
            };

            // AddNodeSearch's onPick — creates the node, then (when the
            // search was opened from a port-dot double-click) auto-wires the
            // connection implied by that port and clears the pending state.
            const handleCatalogPick = (entry, typeHint) => {
                const created = addNodeFromCatalog(entry, typeHint);
                const pending = pendingConnRef.current;
                pendingConnRef.current = null;
                addAtPointRef.current = null;
                setPortAddFilter(null);
                if (created && pending) wirePendingConnection(created, pending);
            };

            // Add an interface input or output (Tab palette's synthetic
            // rows, only while a nodegraph scope is open) — written into
            // the doc, then appended to the flow IN PLACE like addNodeFromCatalog.
            const addInterfacePin = (kind, rawName, type, meta) => {
                if (!parsed || !scope) return;
                const o = ifaceOwner();
                if (!o || !o.owner) { setError('Cannot add an interface pin: scope "' + scope + '" was not found.'); return; }
                if (!o.local) {
                    setError(o.functional
                        ? 'This definition comes from the library. Copy it into the document to edit its interface.'
                        : 'This nodegraph is part of the standard library and is view only.');
                    return;
                }
                if (rawName && rawName.trim() && !isValidMtlxName(rawName.trim())) {
                    setError('"' + rawName + '" is not a valid MaterialX name: ' + describeInvalidMtlxName(rawName.trim()) + '.');
                    return;
                }
                const base = (rawName && rawName.trim()) ? rawName.trim() : (kind === 'iface-input' ? 'input1' : 'output1');
                let name = base;
                if (typeof o.owner.createValidChildName === 'function') {
                    name = mxSafe(() => o.owner.createValidChildName(base), base);
                } else {
                    let i = 1;
                    while (mxSafe(() => o.owner.getChild(name), null)) name = base + (++i);
                }
                const el = kind === 'iface-input'
                    ? mxSafe(() => o.owner.addInput(name, type), null)
                    : mxSafe(() => o.graph.addOutput(name, type), null);
                if (!el) { setError('Could not add the interface ' + (kind === 'iface-input' ? 'input' : 'output') + '.'); return; }
                if (kind === 'iface-output' && o.functional && o.def) {
                    // The nodedef declares the same output alongside the
                    // graph's, since both name the same interface pin.
                    mxSafe(() => { o.def.addOutput(name, type); return true; }, false);
                    for (const sib of siblingImplGraphs(o)) {
                        if (mxSafe(() => sib.getOutput(name), null)) continue;
                        const so = mxSafe(() => sib.addOutput(name, type), null);
                        if (so && mxElType(so) !== type) mxSetAttr(so, 'type', type);
                    }
                }
                if (mxElType(el) !== type) {
                    mxSafe(() => {
                        if (typeof el.setType === 'function') el.setType(type);
                        else el.setAttribute('type', type);
                        return true;
                    }, false);
                    if (mxElType(el) !== type) mxSetAttr(el, 'type', type);
                }

                // Interface-input metadata from the Tab palette's "More
                // options" disclosure: value/colorspace/ui* attrs, all
                // optional. Outputs never carry meta.
                if (kind === 'iface-input' && meta) {
                    if (meta.value && ifaceLiteralType(type)) mxWriteValue(el, meta.value, type);
                    if (meta.colorspace && ifaceColorManaged(type)) mxSetColorspace(el, meta.colorspace);
                    if (meta.uiname) mxSetAttr(el, 'uiname', meta.uiname);
                    if (meta.uifolder) mxSetAttr(el, 'uifolder', meta.uifolder);
                    if (meta.uimin && ifaceNumericType(type)) mxSetAttr(el, 'uimin', meta.uimin);
                    if (meta.uimax && ifaceNumericType(type)) mxSetAttr(el, 'uimax', meta.uimax);
                    if (meta.uiadvanced) mxSetAttr(el, 'uiadvanced', 'true');
                }

                const id = (kind === 'iface-input' ? 'i:' : 'o:') + name;
                const data = withThumb(kind === 'iface-input'
                    ? {
                        id, kind: 'input', name, category: 'interface input', type,
                        inputs: [], allInputs: [], value: (ifaceLiteralType(type) && meta && meta.value) || '',
                        outputs: [{ name: 'out', type }], portMode: 'authored',
                        colorspace: (meta && meta.colorspace) || '', colorManaged: ifaceColorManaged(type),
                        uiname: (meta && meta.uiname) || '', uifolder: (meta && meta.uifolder) || '',
                        uimin: (ifaceNumericType(type) && meta && meta.uimin) || '',
                        uimax: (ifaceNumericType(type) && meta && meta.uimax) || '',
                        uisoftmin: '', uisoftmax: '', defColorspace: '',
                        uiadvanced: !!(meta && meta.uiadvanced),
                        ifaceOwner: o.functional ? 'nodedef' : 'graph', readOnly: false,
                    }
                    : {
                        id, kind: 'output', name, category: 'output', type,
                        inputs: [{ name: 'in', type, value: '', connected: false }],
                        allInputs: [{ name: 'in', type, value: '', connected: false }],
                        outputs: [], portMode: 'authored',
                    });

                // Drop it at the center of the current viewport (same block
                // as addNodeFromCatalog).
                let pos = { x: 40, y: 40 };
                const inst = rfInstRef.current;
                const host = canvasHostRef.current;
                // addAtPointRef: a right-click "Add Node here" drops at the cursor;
                // every other entry point leaves it null and stays centred.
                const centered = viewportCenterFlow(inst, host, addAtPointRef.current || undefined);
                if (centered) pos = centered;
                pos = {
                    x: pos.x - NODE_W / 2,
                    y: pos.y - nodeHeight({ inputs: data.inputs, outputs: data.outputs }) / 2,
                };
                writeFlowPos(el, pos.x, pos.y);

                setDocRev((r) => r + 1);
                markDirty();
                setFlow((prev) => ({
                    edges: prev.edges,
                    nodes: prev.nodes.concat([{ id, type: 'mtlx', position: pos, data }]),
                }));
                focusNode(id, false);
            };

            // ---- ShadingLanguageX code nodes ---------------------------------
            // Rebuilds the current scope's cards and wires from the document
            // like rebuildScopeFlow, except every card already on screen keeps
            // its place and selection: a plain rebuild re-runs the auto layout
            // whenever the scope has no stored positions. opts.rename {from,
            // to} carries a renamed card's place and port mode across its id
            // change, opts.place {id, pos} positions a new card, and
            // opts.patchData(id, data) adjusts a card's data.
            const softRebuildScope = (opts) => {
                const o = opts || {};
                const modes = capturePortModes();
                if (o.rename && modes[o.rename.from] !== undefined) {
                    modes[o.rename.to] = modes[o.rename.from];
                    delete modes[o.rename.from];
                }
                const { descs, edges } = buildScope(parsed, scope);
                const built = toFlow(descs, edges, flowOpts(modes));
                setFlow((prev) => {
                    const prevById = new Map(prev.nodes.map((n) => [n.id, n]));
                    return {
                        edges: built.edges,
                        nodes: built.nodes.map((n) => {
                            const was = prevById.get((o.rename && n.id === o.rename.to) ? o.rename.from : n.id);
                            return Object.assign({}, n, {
                                position: (o.place && o.place.id === n.id) ? o.place.pos : (was ? was.position : n.position),
                                selected: !!(was && was.selected),
                                data: o.patchData ? o.patchData(n.id, n.data) : n.data,
                            });
                        }),
                    };
                });
            };

            // Renames a code node's graph and every root wire reading it,
            // carrying its selection, preview target, baseline and draft
            // along. False (nothing renamed) when MaterialX refuses the name.
            const renameSlxGraph = (g, from, to) => {
                if (!mxSafe(() => { g.setName(to); return true; }, false) || mxElName(g) !== to) return false;
                for (const p of collectConnectables(parsed.doc)) {
                    if (mxElAttr(p, 'nodegraph') === from) mxSetAttr(p, 'nodegraph', to);
                }
                backdropsRenameNode(parsed.doc, from, to);
                refreshDefinitions(parsed); // scope dropdown
                renameSlxSynced(from, to);
                slxDraftsRef.current.delete(from);
                renameSlxNodeView(from, to);
                const fromId = 'g:' + from, toId = 'g:' + to;
                const remap = (t) => (!t ? t
                    : t.scope === from ? Object.assign({}, t, { scope: to })
                    : (t.scope === '' && t.id === fromId) ? Object.assign({}, t, { id: toId }) : t);
                setSelectedId((cur) => (cur === fromId ? toId : cur));
                setPreviewSel(remap);
                setPinnedTarget(remap);
                if (scopeRef.current === from) setScope(to);
                return true;
            };

            // Compiles a code node's edited source and swaps its graph's
            // interior for the result; resolves { ok } or { ok: false, error }
            // for the card. Cards call it through compileSlxNodeRef, and the
            // document work after the compile goes through applySlxCompileRef,
            // so both run in the latest render's closure.
            const compileSlxNode = async (gName, source) => {
                const p0 = parsedRef.current;
                if (!p0 || scopeLockedRef.current) return { ok: false, error: 'This document is view only.' };
                const g0 = docChild(p0.doc, gName);
                if (!isSlxGraph(g0)) return { ok: false, error: 'This node is no longer in the document.' };
                const oldSource = mxElAttr(g0, SLX_SOURCE_ATTR);
                let compiled;
                try {
                    compiled = await compileSlxGraph(p0.mx, source, gName);
                } catch (e) {
                    return { ok: false, error: errMsg(e) };
                }
                return applySlxCompileRef.current(p0, gName, source, oldSource, compiled.graph);
            };
            const compileSlxNodeRef = React.useRef(compileSlxNode);
            compileSlxNodeRef.current = compileSlxNode;

            const applySlxCompile = (p0, gName, source, oldSource, compiled) => {
                if (!parsed || parsed !== p0) return { ok: false, error: 'The document changed while compiling: compile again.' };
                if (guardLocked()) return { ok: false, error: 'This document is view only.' };
                const doc = parsed.doc;
                const g = docChild(doc, gName);
                if (!isSlxGraph(g)) return { ok: false, error: 'This node is no longer in the document.' };
                try {
                    applySlxGraph(doc, g, compiled, source);
                } catch (e) {
                    return { ok: false, error: 'The node could not be updated: ' + errMsg(e) };
                }
                setSlxDraft(gName, null);
                // Renaming the entry function renames the graph to match,
                // the compiler's own NG_<function>.
                const newFn = slxFunctionForGraph(mxElName(compiled));
                const want = (newFn && newFn !== slxEntryName(oldSource)) ? slxGraphNameFor(doc, newFn, gName) : gName;
                const name = (want !== gName && renameSlxGraph(g, gName, want)) ? want : gName;
                noteSlxSynced(name, source, slxGraphSignature(g));
                setDocRev((r) => r + 1);
                markDirty();
                if (scope === gName) {
                    // Inside the graph, whose nodes were all replaced, with no
                    // stored places: laid out afresh, so a node that kept its
                    // name doesn't keep its old place among the new ones. When
                    // renamed, setScope already rebuilds.
                    if (name === gName) {
                        const { descs, edges } = buildScope(parsed, scope);
                        setFlow(toFlow(descs, edges, flowOpts(capturePortModes())));
                        scheduleViewSettle(() => fitViewSoon({ padding: 0.15, duration: 350 }));
                    }
                } else {
                    softRebuildScope(name !== gName ? { rename: { from: 'g:' + gName, to: 'g:' + name } } : undefined);
                }
                return { ok: true };
            };
            const applySlxCompileRef = React.useRef(applySlxCompile);
            applySlxCompileRef.current = applySlxCompile;

            // Adds a code node at the document root (where nodegraphs live),
            // compiled from the starter code, and puts the caret in it.
            const addSlxNode = () => {
                setAddOpen(false);
                setAddInitialMode(null);
                const point = addAtPointRef.current;
                addAtPointRef.current = null;
                if (!parsed || guardLocked()) return;
                if (scope !== '') {
                    setError('A ShadingLanguageX node is a nodegraph, so it can only be added at the document root.');
                    return;
                }
                if (!slxCompilerAvailable()) {
                    setError('The ShadingLanguageX compiler is not available here.');
                    return;
                }
                const p0 = parsed;
                let fn = 'slx_node';
                for (let i = 2; docChild(p0.doc, 'NG_' + fn); i++) fn = 'slx_node' + i;
                const source = slxTemplateSource(fn);
                setActionBusy('Adding a ShadingLanguageX node' + '\u2026');
                (async () => {
                    try {
                        const compiled = await compileSlxGraph(p0.mx, source, 'NG_' + fn);
                        insertSlxNodeRef.current(p0, compiled.graph, source, point);
                    } catch (e) {
                        setError('Could not add a ShadingLanguageX node: ' + errMsg(e));
                    } finally {
                        setActionBusy(null);
                    }
                })();
            };
            const insertSlxNode = (p0, compiled, source, point) => {
                if (!parsed || parsed !== p0 || scope !== '' || guardLocked()) return;
                const doc = parsed.doc;
                const name = slxGraphNameFor(doc, slxFunctionForGraph(mxElName(compiled)), null);
                const g = mxSafe(() => doc.addNodeGraph(name), null);
                if (!g) { setError('Could not create a nodegraph.'); return; }
                applySlxGraph(doc, g, compiled, source);
                // Centered on the viewport, or on a right-click "add here".
                const size = { slx: { source }, inputs: vecToArray(mxSafe(() => g.getInputs(), [])), outputs: vecToArray(mxSafe(() => g.getOutputs(), [])) };
                const center = viewportCenterFlow(rfInstRef.current, canvasHostRef.current, point || undefined) || { x: 40, y: 40 };
                const pos = { x: center.x - SLX_NODE_W / 2, y: center.y - nodeHeight(size) / 2 };
                writeFlowPos(g, pos.x, pos.y);
                refreshDefinitions(parsed); // scope dropdown
                noteSlxSynced(name, source, slxGraphSignature(g));
                setDocRev((r) => r + 1);
                markDirty();
                const id = 'g:' + name;
                softRebuildScope({
                    place: { id, pos },
                    patchData: (nid, data) => (nid === id ? Object.assign({}, data, { slx: Object.assign({}, data.slx, { focus: true }) }) : data),
                });
                focusNode(id, false);
            };
            const insertSlxNodeRef = React.useRef(insertSlxNode);
            insertSlxNodeRef.current = insertSlxNode;

            // Opening a code node's graph with no record of what its code
            // describes (slxSyncedRef): the two agree at this point, so that
            // is what edits made inside are compared against. Also warms the
            // compiler, which the synchronous decompile needs loaded, and the
            // code's parameter defaults, which wired inputs keep
            // (decompileSlxGraph).
            React.useEffect(() => {
                if (!parsed || !scope) return;
                const g = docChild(parsed.doc, scope);
                if (!isSlxGraph(g)) return;
                const source = mxElAttr(g, SLX_SOURCE_ATTR);
                if (slxSyncedSig(scope, source) === undefined) noteSlxSynced(scope, source, slxGraphSignature(g));
                if (!slxCompilerAvailable()) return;
                ensureSlxCompiler().catch(() => {});
                slxDefaultsOf(parsed.mx, source, scope);
            }, [parsed, scope]);

            // ---- Copy / paste (in-page clipboard, Ctrl/Cmd+C / Ctrl/Cmd+V) --
            // Snapshots selected real nodes' full param set (collectPorts)
            // plus selected nodegraph instances (name+pos, deep-copied via
            // copyContentFrom on paste). Copy also writes a <materialx> document to the
            // system clipboard (below); paste reads one back, else uses this in-page copy.
            const clipboardRef = React.useRef(null);
            // Mirrors "the clipboard holds something" into render state so
            // Edit > Paste can grey out; the ref alone never re-renders.
            const [clipboardFilled, setClipboardFilled] = React.useState(false);

            const isCopyableId = (id) => id.indexOf('n:') === 0 || id.indexOf('g:') === 0;
            // Definition cards (functional graphs / bare nodedefs) aren't
            // copyable content: they're signatures, not graph nodes.
            const isCopyableNode = (n) => isCopyableId(n.id) && !n.data.functional && n.data.kind !== 'nodedef';

            // Snapshot ids (copyable nodes or nodegraphs) as clipboard entries; posById overrides live positions.
            const entriesForIds = (ids, posById) => {
                const idSet = new Set(ids);
                const container = scopeContainer();
                if (!container) return [];
                // Prefer React Flow's live position over xpos/ypos:
                // auto-laid-out/never-dragged nodes have no xpos/ypos, so
                // storedPos() would collapse them all onto { x:0, y:0 }.
                const flowPosById = Object.assign({}, posById || {});
                flow.nodes.forEach((n) => {
                    if (idSet.has(n.id) && !flowPosById[n.id]) flowPosById[n.id] = n.position;
                });
                const entries = [];
                for (const id of ids) {
                    const name = id.slice(2);
                    if (id.indexOf('g:') === 0) {
                        // Nodegraph instance — g: ids only ever appear at
                        // the doc root (buildScope never emits them for a
                        // nested scope), so the source is looked up on doc.
                        const gEl = docChild(parsed.doc, name) || mxSafe(() => parsed.doc.getNodeGraph(name), null);
                        if (!gEl) continue;
                        const pos = flowPosById[id] || storedPos(gEl) || { x: 0, y: 0 };
                        entries.push({ kind: 'nodegraph', name, pos });
                        continue;
                    }
                    const el = mxSafe(() => container.getNode(name), null);
                    if (!el) continue;
                    const ports = collectPorts(el);
                    // Only what's actually authored: an edge survives
                    // only when BOTH ends are in the copied set; other
                    // wires are dropped, keeping the input's literal value instead.
                    const inputs = ports.inputs
                        .filter((i) => i.authored !== false)
                        .map((i) => {
                            const srcId = i.nodename ? 'n:' + i.nodename : (i.nodegraph ? 'g:' + i.nodegraph : null);
                            const internal = srcId && idSet.has(srcId);
                            return {
                                name: i.name, type: i.type,
                                value: internal ? '' : (i.value || ''),
                                colorspace: i.colorspace || '',
                                nodename: (internal && i.nodename) ? i.nodename : '',
                                nodegraph: (internal && i.nodegraph) ? i.nodegraph : '',
                                output: internal ? (i.output || '') : '',
                            };
                        });
                    const pos = flowPosById[id] || storedPos(el) || { x: 0, y: 0 };
                    entries.push({
                        kind: 'node',
                        name, category: mxElCat(el), type: mxElType(el),
                        nodedef: mxElAttr(el, 'nodedef') || '',
                        version: mxElAttr(el, 'version') || '',
                        pos, inputs,
                    });
                }
                return entries;
            };

            const copySelection = () => {
                if (!parsed) return;
                const selected = flow.nodes.filter((n) => n.selected);
                const ids = selected.filter(isCopyableNode).map((n) => n.id);
                sysClipRef.current = null; // never let an older copy reach the system clipboard
                if (!ids.length) {
                    if (selected.some((n) => isCopyableId(n.id) && (n.data.functional || n.data.kind === 'nodedef'))) {
                        setError('Definitions cannot be copied; use New Node Definition instead.');
                    }
                    return;
                }
                const entries = entriesForIds(ids);
                if (entries.length) {
                    clipboardRef.current = { nodes: entries };
                    setClipboardFilled(true);
                    const xml = clipboardXmlFor(entries);
                    if (xml) sysClipRef.current = { xml, at: Date.now() };
                }
            };

            // Text for the system clipboard, set by copySelection and taken by the copy event (keyboard) or the menu.
            const sysClipRef = React.useRef(null);
            const takeSysClip = () => {
                const c = sysClipRef.current;
                sysClipRef.current = null;
                return c && Date.now() - c.at < 2000 ? c.xml : null;
            };
            // The copied elements as a self-contained <materialx> document, written by the app's own serializer
            // and escaping (null when nothing could be written). Positions use the document's xpos/ypos units.
            const clipboardXmlFor = (entries) => {
                if (!parsed || !parsed.mx || typeof parsed.mx.createDocument !== 'function') return null;
                let tmp = null;
                try {
                    tmp = parsed.mx.createDocument();
                    let count = 0;
                    for (const entry of entries) {
                        let el = null;
                        if (entry.kind === 'nodegraph') {
                            const src = docChild(parsed.doc, entry.name) || mxSafe(() => parsed.doc.getNodeGraph(entry.name), null);
                            el = src && mxSafe(() => tmp.addNodeGraph(entry.name), null);
                            if (!el || !mxSafe(() => { el.copyContentFrom(src); return true; }, false)) continue;
                        } else {
                            el = mxSafe(() => tmp.addNode(entry.category, entry.name, entry.type), null);
                            if (!el) continue;
                            if (entry.nodedef) mxSetAttr(el, 'nodedef', entry.nodedef);
                            if (entry.version) mxSetAttr(el, 'version', entry.version);
                            for (const inp of entry.inputs) {
                                const t = mxSafe(() => el.addInput(inp.name), null);
                                if (!t) continue;
                                if (inp.type) mxSetAttr(t, 'type', inp.type);
                                if (inp.nodename) mxSetAttr(t, 'nodename', inp.nodename);
                                else if (inp.nodegraph) mxSetAttr(t, 'nodegraph', inp.nodegraph);
                                else if (inp.value !== '') mxSafe(() => { mxWriteValue(t, inp.value, inp.type); return true; }, false);
                                if ((inp.nodename || inp.nodegraph) && inp.output) mxSetAttr(t, 'output', inp.output);
                                if (inp.colorspace) mxSetColorspace(t, inp.colorspace);
                            }
                        }
                        writeFlowPos(el, entry.pos.x, entry.pos.y);
                        count++;
                    }
                    if (!count) return null;
                    return escapeXmlAttrSpecials(parsed.mx.writeToXmlString(tmp));
                } catch (e) {
                    return null;
                } finally {
                    if (tmp && typeof tmp.delete === 'function') mxSafe(() => tmp.delete(), null);
                }
            };
            // Menu Copy: the in-page copy plus the system clipboard (no copy event fires for a menu click).
            const copySelectionMenu = () => {
                copySelection();
                const xml = takeSysClip();
                if (xml && navigator.clipboard && navigator.clipboard.writeText) {
                    try { navigator.clipboard.writeText(xml).catch(() => {}); } catch (e) { /* denied: in-page copy still works */ }
                }
            };

            // opts.mode: 'viewportCenter' (paste), 'absolute' (entry.pos) or 'offset' (entry.pos + dx, dy).
            const duplicateEntries = (entries, opts) => {
                const mode = (opts && opts.mode) || 'viewportCenter';
                if (guardLocked()) return;
                const clip = { nodes: entries || [] };
                if (!clip.nodes.length || !parsed) return;
                const container = scopeContainer();
                if (!container) return;
                const doc = parsed.doc;
                // First pass: create every node/nodegraph with a fresh
                // unique name so the second pass can remap old->new wires.
                // A nodegraph entry is skipped (with warning) outside root scope.
                const nameMap = {};
                const created = [];
                const createdGraphs = [];
                let skippedNodegraphScope = false;
                for (const entry of clip.nodes) {
                    if (entry.kind === 'nodegraph') {
                        if (scope !== '') { skippedNodegraphScope = true; continue; }
                        // Look up the ORIGINAL by the name captured at copy
                        // time — if it's gone/renamed since, skip gracefully
                        // (same handling as a missing source in the node path).
                        const originalGraph = entry.srcGraph || docChild(doc, entry.name) || mxSafe(() => doc.getNodeGraph(entry.name), null);
                        if (!originalGraph) continue;
                        let newName = entry.name;
                        if (typeof doc.createValidChildName === 'function') {
                            newName = mxSafe(() => doc.createValidChildName(entry.name), entry.name);
                        } else {
                            let i = 1;
                            while (mxSafe(() => doc.getChild(newName), null)) newName = entry.name + '_copy' + (i++);
                        }
                        const newGraph = mxSafe(() => doc.addNodeGraph(newName), null);
                        if (!newGraph) continue;
                        // Deep-copy the interior in one call rather than
                        // replaying attributes port by port.
                        const copied = mxSafe(() => { newGraph.copyContentFrom(originalGraph); return true; }, false);
                        if (!copied) {
                            mxSafe(() => { doc.removeNodeGraph(newName); return true; }, false);
                            continue;
                        }
                        if (isSlxGraph(newGraph)) {
                            // A code node's entry function follows its graph's
                            // name (NG_<function>, as renameElement keeps it):
                            // the copy's fresh name renames its function, in
                            // the paste's own undo step. A copy whose function
                            // never matched its name keeps it unless another
                            // code node already defines it.
                            const src = mxElAttr(newGraph, SLX_SOURCE_ATTR);
                            const fn = slxEntryName(src);
                            const wanted = slxFunctionForGraph(newName);
                            const clash = docChildren(doc).some((g) => mxElName(g) !== newName && isSlxGraph(g)
                                && slxEntryName(mxElAttr(g, SLX_SOURCE_ATTR)) === fn);
                            if (fn && wanted !== fn && isSlxIdentifier(wanted)
                                && (fn === slxFunctionForGraph(entry.name) || clash)) {
                                const next = renameSlxEntry(src, wanted);
                                if (next != null) mxSetAttr(newGraph, SLX_SOURCE_ATTR, next);
                            }
                        }
                        refreshDefinitions(parsed); // scope dropdown + definitions
                        nameMap[entry.name] = newName;
                        createdGraphs.push({ el: newGraph, entry, newName });
                        continue;
                    }
                    let newName = entry.name;
                    if (typeof container.createValidChildName === 'function') {
                        newName = mxSafe(() => container.createValidChildName(entry.name), entry.name);
                    } else {
                        let i = 1;
                        while (mxSafe(() => container.getChild(newName), null)) newName = entry.name + '_copy' + (i++);
                    }
                    const el = mxSafe(() => container.addNode(entry.category, newName, entry.type), null);
                    if (!el) continue;
                    if (entry.nodedef) mxSetAttr(el, 'nodedef', entry.nodedef);
                    if (entry.version) mxSetAttr(el, 'version', entry.version);
                    nameMap[entry.name] = newName;
                    created.push({ el, entry, newName });
                }
                if (skippedNodegraphScope) setError('Pasting a nodegraph is only available at the document root.');
                if (!created.length && !createdGraphs.length) return;
                // Second pass: write every input now that new names are
                // known — internal wires remap to the pasted copies, values
                // and colorspace are written as-is via the non-retyping pattern.
                for (const { el, entry } of created) {
                    for (const inp of entry.inputs) {
                        const target = ensureTypedInput(parsed.doc, el, inp.name, inp.type);
                        if (!target) continue;
                        if (inp.nodename && nameMap[inp.nodename]) {
                            mxSetAttr(target, 'nodename', nameMap[inp.nodename]);
                            if (inp.output) mxSetAttr(target, 'output', inp.output);
                            // Item 9: ensureTypedInput above may have copied the
                            // nodedef default VALUE onto this freshly-created
                            // input — a connected input must not also carry one.
                            mxRemoveAttr(target, 'value');
                        } else if (inp.nodegraph && nameMap[inp.nodegraph]) {
                            mxSetAttr(target, 'nodegraph', nameMap[inp.nodegraph]);
                            if (inp.output) mxSetAttr(target, 'output', inp.output);
                            // Item 9: same as the nodename branch above.
                            mxRemoveAttr(target, 'value');
                        } else if (inp.value !== '') {
                            mxSafe(() => { mxWriteValue(target, inp.value, inp.type); return true; }, false);
                        }
                        if (inp.colorspace) {
                            mxSetColorspace(target, inp.colorspace);
                        }
                    }
                }
                // The rebuild below re-lays out a scope unless every element has xpos/ypos: pin the live layout first.
                writeLayoutToDoc(flowRef.current.nodes.filter((n) => n.id.indexOf('x:') !== 0));
                // Paste centres the group in the viewport, keeping its relative layout.
                let place;
                if (mode === 'absolute') place = (e) => ({ x: e.pos.x, y: e.pos.y });
                else if (mode === 'offset') place = (e) => ({ x: e.pos.x + (opts.dx || 0), y: e.pos.y + (opts.dy || 0) });
                else {
                    const xs = clip.nodes.map((e) => e.pos.x), ys = clip.nodes.map((e) => e.pos.y);
                    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
                    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
                    let center = { x: 40, y: 40 };
                    const centered = viewportCenterFlow(rfInstRef.current, canvasHostRef.current);
                    if (centered) center = centered;
                    place = (e) => ({ x: center.x + (e.pos.x - cx), y: center.y + (e.pos.y - cy) });
                }
                for (const { el, entry } of created.concat(createdGraphs)) {
                    const at = place(entry);
                    writeFlowPos(el, at.x, at.y);
                }
                setDocRev((r) => r + 1);
                markDirty();
                // Rebuild the whole scope from the document — the simplest
                // correct way to pick up the new nodes AND any internal
                // edges between them without hand-crafting edge ids.
                const { descs, edges } = buildScope(parsed, scope);
                const rebuilt = toFlow(descs, edges, flowOpts(capturePortModes()));
                const pastedIds = new Set(created.map((c) => 'n:' + c.newName)
                    .concat(createdGraphs.map((c) => 'g:' + c.newName)));
                setFlow({
                    edges: rebuilt.edges,
                    nodes: rebuilt.nodes.map((n) => (n.selected === pastedIds.has(n.id) ? n
                        : Object.assign({}, n, { selected: pastedIds.has(n.id) }))),
                });
                const totalCreated = created.length + createdGraphs.length;
                setSelectedId(totalCreated === 1
                    ? (created.length ? 'n:' + created[0].newName : 'g:' + createdGraphs[0].newName)
                    : null);
                setSelectedEdgeId(null);
                setParamsOpen(true);
                if (opts && opts.copyThumbs) {
                    const tc = thumbClientRef.current;
                    if (tc) {
                        const nodesNow = flowRef.current.nodes;
                        for (const { entry, newName } of created.concat(createdGraphs)) {
                            const pre = entry.kind === 'nodegraph' ? 'g:' : 'n:';
                            const kind = ((nodesNow.find((n) => n.id === pre + entry.name) || {}).data || {}).thumbKind || 'pattern';
                            tc.setOverride(scope, pre + newName, tc.isEnabled(scope, pre + entry.name, true, kind), kind);
                        }
                        patchThumbCards();
                    }
                }
                return pastedIds;
            };

            const pasteClipboard = () => {
                if (guardLocked()) return;
                const clip = clipboardRef.current;
                if (!clip || !clip.nodes.length || !parsed) return;
                duplicateEntries(clip.nodes, { mode: 'viewportCenter' });
            };

            // Entries for a pasted MaterialX document, read by the same parser as file open (parseMtlxDocument,
            // no includes). null = could not be parsed. Nodegraphs carry their parsed element in srcGraph.
            const entriesFromClipboardXml = async (text) => {
                let tmp;
                try { tmp = await parseMtlxDocument(text); } catch (e) { return null; }
                const C = window.MtlxGraphClipboard;
                const entries = [];
                const posFor = (el) => {
                    const p = storedPos(el);
                    return p ? { x: p.x * 240, y: p.y * 240 } : C.gridPos(entries.length);
                };
                for (const el of docChildren(tmp.doc)) {
                    const cat = mxElCat(el), name = mxElName(el);
                    if (!name || /^__pv_/.test(name)) continue;
                    if (cat === 'nodegraph') {
                        if (mxElAttr(el, 'nodedef')) continue;
                        entries.push({ kind: 'nodegraph', name, pos: posFor(el), srcGraph: el });
                    } else if (mxSafe(() => tmp.doc.getNode(name), null)) {
                        const inputs = collectPorts(el, { authoredOnly: true }).inputs
                            .filter((i) => i.authored !== false)
                            .map((i) => ({
                                name: i.name, type: i.type, value: i.value || '', colorspace: i.colorspace || '',
                                nodename: i.nodename || '', nodegraph: i.nodegraph || '', output: i.output || '',
                            }));
                        entries.push({
                            kind: 'node', name, category: cat, type: mxElType(el),
                            nodedef: mxElAttr(el, 'nodedef') || '', version: mxElAttr(el, 'version') || '',
                            pos: posFor(el), inputs,
                        });
                    }
                }
                return entries;
            };

            // Paste with clipboard text in hand: a MaterialX document goes in as one undo step, anything else
            // uses the in-page copy.
            const pasteFromText = async (text) => {
                if (!parsed || guardLocked()) return;
                if (window.MtlxGraphClipboard.looksLikeMaterialX(text)) {
                    const entries = await entriesFromClipboardXml(text);
                    if (parsedRef.current !== parsed) return; // the document changed while parsing
                    if (entries === null) { setError('The clipboard holds a MaterialX document that could not be read.'); return; }
                    if (entries.length) { duplicateEntries(entries, { mode: 'viewportCenter' }); return; }
                }
                pasteClipboard();
            };
            // Menu Paste: the system clipboard when readable, else the in-page copy.
            const pasteFromMenu = async () => {
                let text = '';
                try { if (navigator.clipboard && navigator.clipboard.readText) text = await navigator.clipboard.readText(); } catch (e) { text = ''; }
                await pasteFromText(text);
            };

            // Duplicate the selection (or the single selected node) 40 px down-right; no clipboard use.
            const duplicateSelection = () => {
                if (!parsed || guardLocked()) return false;
                const sel = flow.nodes.filter((n) => n.selected && isCopyableNode(n)).map((n) => n.id);
                const ids = sel.length ? sel : flow.nodes.filter((n) => n.id === selectedId && isCopyableNode(n)).map((n) => n.id);
                if (!ids.length) return false;
                const entries = entriesForIds(ids);
                if (!entries.length) return false;
                duplicateEntries(entries, { mode: 'offset', dx: 40, dy: 40, copyThumbs: true });
                return true;
            };

            // Create input `name` on `container` and clone `srcEl` onto
            // it wholesale (type, value, colorspace, connection attrs, ...)
            // via copyContentFrom, so any authored attribute round-trips.
            const cloneInput = (container, name, srcEl) => {
                const target = mxSafe(() => container.addInput(name), null);
                if (!target || !srcEl) return target;
                const copied = mxSafe(() => { target.copyContentFrom(srcEl); return true; }, false);
                if (!copied) {
                    mxSetAttr(target, 'type', mxElType(srcEl));
                    const v = mxElAttr(srcEl, 'value');
                    if (v) mxSafe(() => { mxWriteValue(target, v, mxElType(srcEl)); return true; }, false);
                    const cs = mxElAttr(srcEl, 'colorspace');
                    if (cs) mxSetColorspace(target, cs);
                }
                return target;
            };

            // ---- Encapsulate (Ctrl/Cmd+G) -----------------------------------
            // Collapses selected root-level nodes into a new nodegraph:
            // internal edges recreate verbatim; inbound/outbound edges
            // become interface inputs/outputs. Root-only; deferred (actionBusy).
            const encapsulateSelection = () => {
                if (!parsed) return;
                if (scope !== '') {
                    setError('Encapsulation is only available at the document root.');
                    return;
                }
                const ids = flow.nodes.filter((n) => n.selected && n.id.indexOf('n:') === 0).map((n) => n.id);
                if (!ids.length) return;
                const idSet = new Set(ids);
                const names = ids.map((id) => id.slice(2));
                const nameSet = new Set(names);
                setActionBusy('Grouping' + '\u2026');
                (async () => {
                    await nextFrame();
                    await nextFrame();
                    // [mtlx-perf] timing (item 2) — off unless MTLX_PERF_LOG.
                    const __perfStart = MTLX_PERF_LOG ? performance.now() : 0;
                    try {
                    const doc = parsed.doc;
                    const gName = mxSafe(() => doc.createValidChildName('nodegraph1'), 'nodegraph1');
                    const g = mxSafe(() => doc.addNodeGraph(gName), null);
                    if (!g) { setError('Could not create a nodegraph.'); return; }
                    refreshDefinitions(parsed); // scope dropdown + definitions

                    // Snapshot every selected node's full description BEFORE
                    // any mutation — collectPorts/storedPos read live
                    // document state, and step 7 below removes these nodes.
                    const entries = [];
                    for (const name of names) {
                        const el = mxSafe(() => doc.getNode(name), null);
                        if (!el) continue;
                        // authoredOnly (item A4.2): this snapshot filters
                        // `i.authored !== false` anyway, so skip collectPorts'
                        // unauthored enumeration instead of building/discarding it.
                        const ports = collectPorts(el, { authoredOnly: true });
                        entries.push({
                            name, category: mxElCat(el), type: mxElType(el),
                            nodedef: mxElAttr(el, 'nodedef') || '',
                            version: mxElAttr(el, 'version') || '',
                            pos: storedPos(el) || { x: 0, y: 0 },
                            inputs: ports.inputs.filter((i) => i.authored !== false),
                        });
                    }
                    if (!entries.length) { setError('Could not read the selected nodes.'); return; }

                    // 3: recreate every node INSIDE g under its ORIGINAL
                    // name — a fresh container, so no collisions.
                    const inner = {};
                    for (const entry of entries) {
                        const el = mxSafe(() => g.addNode(entry.category, entry.name, entry.type), null);
                        if (!el) continue;
                        if (entry.nodedef) mxSetAttr(el, 'nodedef', entry.nodedef);
                        if (entry.version) mxSetAttr(el, 'version', entry.version);
                        mxSetAttr(el, 'xpos', String(entry.pos.x));
                        mxSetAttr(el, 'ypos', String(entry.pos.y));
                        inner[entry.name] = el;
                    }

                    // 4: wire inner inputs — internal edges kept verbatim,
                    // external connections promoted to interface inputs,
                    // pure literals copied as-is.
                    for (const entry of entries) {
                        const el = inner[entry.name];
                        if (!el) continue;
                        for (const inp of entry.inputs) {
                            const internalSrc = inp.nodename && nameSet.has(inp.nodename);
                            if (internalSrc) {
                                // Inner nodes keep their original name, so
                                // the clone's nodename already points at the
                                // right sibling — no overrides needed.
                                cloneInput(el, inp.name, inp.el);
                                continue;
                            }
                            const external = inp.nodename || inp.nodegraph || inp.interfacename;
                            if (external) {
                                const pinBase = entry.name + '_' + inp.name;
                                const pinName = mxSafe(() => g.createValidChildName(pinBase), pinBase);
                                // Seed the new interface pin from the
                                // connecting input itself (not hand-copied
                                // fields), so extra authored attrs survive.
                                const gin = cloneInput(g, pinName, inp.el);
                                if (!gin) continue;

                                // Clone brings the ORIGINAL's own connection
                                // along too — replace it with a reference to
                                // the new interface pin instead.
                                const target = cloneInput(el, inp.name, inp.el);
                                if (!target) continue;
                                clearConnAttrs(target);
                                mxRemoveAttr(target, 'value');
                                mxSetAttr(target, 'interfacename', pinName);
                                continue;
                            }
                            if ((inp.value !== '' && inp.value != null) || inp.colorspace) {
                                cloneInput(el, inp.name, inp.el);
                            }
                        }
                    }

                    // 5+6 (merged, item A4.1): outbound boundary + rewrite
                    // of external consumers in one pass. One graph output
                    // per distinct (source, outname) pair; outPins caches it.
                    const nodesById = new Map(flow.nodes.map((n) => [n.id, n]));
                    const outPins = {}; // "srcName␟outname" -> pin name
                    for (const e of flow.edges) {
                        if (!idSet.has(e.source) || idSet.has(e.target)) continue;
                        const srcName = e.source.slice(2);
                        const outName = String(e.sourceHandle || '').replace(/^out:/, '');
                        const key = srcName + '␟' + outName;
                        let outPin = outPins[key];
                        if (!outPin) {
                            const innerEl = inner[srcName];
                            if (innerEl) {
                                const srcNode = nodesById.get(e.source);
                                const outs = (srcNode && srcNode.data.outputs) || [];
                                const type = flowPortType(e.source, e.sourceHandle, true) || entries.find((en) => en.name === srcName).type;
                                const pinBase = srcName + '_out';
                                const newPin = mxSafe(() => g.createValidChildName(pinBase), pinBase);
                                const gout = mxSafe(() => g.addOutput(newPin, type), null);
                                if (gout) {
                                    if (mxElType(gout) !== type) {
                                        mxSafe(() => {
                                            if (typeof gout.setType === 'function') gout.setType(type);
                                            else gout.setAttribute('type', type);
                                            return true;
                                        }, false);
                                        if (mxElType(gout) !== type) mxSetAttr(gout, 'type', type);
                                    }
                                    mxSetAttr(gout, 'nodename', srcName);
                                    if (outName && outs.length > 1) mxSetAttr(gout, 'output', outName);
                                    outPin = newPin;
                                    outPins[key] = outPin;
                                }
                            }
                        }
                        if (!outPin) continue;
                        const point = connectionPoint(e.target, e.targetHandle, true);
                        if (!point) continue;
                        clearConnAttrs(point);
                        mxSetAttr(point, 'nodegraph', gName);
                        mxSetAttr(point, 'output', outPin);
                        stashValueBeforeRemoval(point); // item 4a
                        mxRemoveAttr(point, 'value');
                    }

                    // 7: remove the original root nodes WITHOUT severing the
                    // references just rewired above — deleteNode() would
                    // sever them, so this does the raw removal itself.
                    for (const name of names) {
                        mxSafe(() => { doc.removeNode(name); return true; }, false)
                            || mxSafe(() => { doc.removeChild(name); return true; }, false);
                    }
                    backdropsMoveToGraph(doc, g, names);

                    // 8: place the collapsed node at the selection centroid.
                    const xs = entries.map((en) => en.pos.x), ys = entries.map((en) => en.pos.y);
                    const cx = xs.reduce((a, b) => a + b, 0) / xs.length;
                    const cy = ys.reduce((a, b) => a + b, 0) / ys.length;
                    mxSetAttr(g, 'xpos', String(cx));
                    mxSetAttr(g, 'ypos', String(cy));

                    setDocRev((r) => r + 1);
                    markDirty();

                    // Full scope rebuild — the simplest correct way to pick
                    // up the new nodegraph and every rewritten reference
                    // (same reason pasteClipboard/renameElement do this).
                    const { descs, edges } = buildScope(parsed, scope);
                    const rebuilt = toFlow(descs, edges, flowOpts(capturePortModes()));
                    const newId = 'g:' + gName;
                    setFlow({
                        edges: rebuilt.edges,
                        nodes: rebuilt.nodes.map((n) => (n.selected === (n.id === newId) ? n
                            : Object.assign({}, n, { selected: n.id === newId }))),
                    });
                    setSelectedId(newId);
                    setSelectedEdgeId(null);
                    setParamsOpen(true);
                    } catch (e) {
                        setError('Encapsulation failed: ' + errMsg(e));
                    } finally {
                        setActionBusy(null);
                        if (MTLX_PERF_LOG) {
                            console.log('[mtlx-perf] encapsulate: '
                                + (performance.now() - __perfStart).toFixed(1) + 'ms (' + names.length + ' nodes)');
                        }
                    }
                })();
            };

            // ---- Ungroup (Ctrl/Cmd+Shift+G) — inverse of Encapsulate ---------
            // Dissolves a collapsed nodegraph back into root-level nodes,
            // the mirror image of encapsulateSelection: pin connections
            // flow back onto recreated inputs, consumers rewrite to the node.
            const ungroupNodegraph = (gName) => {
                if (!parsed || !gName) return;
                if (scope !== '') {
                    setError('Ungrouping is only available at the document root.');
                    return;
                }
                const doc = parsed.doc;
                const g = docChild(doc, gName) || mxSafe(() => doc.getNodeGraph(gName), null);
                if (!g) return; // stale target (renamed/removed since) — no-op
                // Implementation graphs (nodedef= functional definitions,
                // not a user-made group) are never ungroupable.
                if (mxElAttr(g, 'nodedef')) return;
                setActionBusy('Ungrouping' + '\u2026');
                (async () => {
                    await nextFrame();
                    await nextFrame();
                    // [mtlx-perf] timing — off unless MTLX_PERF_LOG.
                    const __perfStart = MTLX_PERF_LOG ? performance.now() : 0;
                    let __nodeCount = 0;
                    try {
                        // 1: snapshot EVERYTHING before any mutation —
                        // collectPorts/storedPos read live document state,
                        // and step 6 below removes g.
                        const pinsSnapshot = vecToArray(mxSafe(() => g.getInputs(), [])).map((p) => ({
                            name: mxElName(p), type: mxElType(p),
                            value: mxElAttr(p, 'value'),
                            colorspace: mxElAttr(p, 'colorspace'),
                            nodename: mxElAttr(p, 'nodename'),
                            nodegraph: mxElAttr(p, 'nodegraph'),
                            output: mxElAttr(p, 'output'),
                        }));
                        const pinsByName = {};
                        for (const p of pinsSnapshot) pinsByName[p.name] = p;

                        const innerNodes = vecToArray(mxSafe(() => g.getNodes(), []));
                        const innerNameSet = new Set(innerNodes.map((n) => mxElName(n)));
                        const entries = innerNodes.map((n) => {
                            // Full-mode collectPorts (no authoredOnly) —
                            // filtered to authored inputs below anyway, but
                            // also needs `outputs` for outputsCount (diagnostics).
                            const ports = collectPorts(n);
                            return {
                                name: mxElName(n), category: mxElCat(n), type: mxElType(n),
                                nodedef: mxElAttr(n, 'nodedef') || '',
                                version: mxElAttr(n, 'version') || '',
                                pos: storedPos(n),
                                inputs: ports.inputs.filter((i) => i.authored !== false),
                                outputsCount: ports.outputs.length,
                            };
                        });
                        __nodeCount = entries.length;
                        const outputsSnapshot = vecToArray(mxSafe(() => g.getOutputs(), [])).map((o) => ({
                            name: mxElName(o),
                            nodename: mxElAttr(o, 'nodename'),
                            output: mxElAttr(o, 'output'),
                            interfacename: mxElAttr(o, 'interfacename'),
                        }));
                        const graphPos = storedPos(g) || { x: 0, y: 0 };

                        if (!entries.length) { setError('This nodegraph has no nodes to ungroup.'); return; }

                        // 2: reserve every recreated node's new root-level
                        // name BEFORE creating any — createValidChildName
                        // can't see reserved-but-uncreated names, so `reserved` dedups by hand.
                        const nameMap = {};
                        const reserved = new Set();
                        for (const entry of entries) {
                            let nm = mxSafe(() => doc.createValidChildName(entry.name), entry.name);
                            while (reserved.has(nm)) {
                                nm = mxSafe(() => doc.createValidChildName(nm + '1'), nm + '1');
                            }
                            reserved.add(nm);
                            nameMap[entry.name] = nm;
                        }

                        // Interior centroid of the inner nodes' stored
                        // positions — nodes missing a stored pos don't
                        // contribute (layout picks them up instead).
                        const posEntries = entries.filter((e) => e.pos);
                        const centroid = posEntries.length
                            ? {
                                x: posEntries.reduce((a, e) => a + e.pos.x, 0) / posEntries.length,
                                y: posEntries.reduce((a, e) => a + e.pos.y, 0) / posEntries.length,
                            }
                            : { x: 0, y: 0 };

                        // 3: recreate every inner node AT ROOT under its
                        // reserved name.
                        const created = {}; // old inner name -> new root element
                        for (const entry of entries) {
                            const el = mxSafe(() => doc.addNode(entry.category, nameMap[entry.name], entry.type), null);
                            if (!el) continue;
                            if (entry.nodedef) mxSetAttr(el, 'nodedef', entry.nodedef);
                            if (entry.version) mxSetAttr(el, 'version', entry.version);
                            if (entry.pos) {
                                const x = entry.pos.x + (graphPos.x - centroid.x);
                                const y = entry.pos.y + (graphPos.y - centroid.y);
                                mxSetAttr(el, 'xpos', String(x));
                                mxSetAttr(el, 'ypos', String(y));
                            }
                            created[entry.name] = el;
                        }
                        if (!Object.keys(created).length) { setError('Could not recreate the grouped nodes.'); return; }

                        // Apply a pin's resolved source (external
                        // connection, else literal, else nothing) onto
                        // `point`. Shared by step 4 and step 5's pass-through case.
                        const applyPinSource = (point, pin) => {
                            clearConnAttrs(point);
                            if (pin.nodename || pin.nodegraph) {
                                if (pin.nodename) mxSetAttr(point, 'nodename', pin.nodename);
                                if (pin.nodegraph) mxSetAttr(point, 'nodegraph', pin.nodegraph);
                                if (pin.output) mxSetAttr(point, 'output', pin.output);
                                if (pin.colorspace) mxSetColorspace(point, pin.colorspace);
                            } else if (pin.value !== '' && pin.value != null) {
                                mxSafe(() => { mxWriteValue(point, pin.value, pin.type); return true; }, false);
                                if (pin.colorspace) {
                                    mxSetColorspace(point, pin.colorspace);
                                }
                            }
                            // else: the pin itself carried neither — leave
                            // `point` as freshly created (unauthored).
                        };

                        // 4: rewire each recreated node's authored inputs —
                        // the inverse of encapsulate's inbound-wiring trio.
                        for (const entry of entries) {
                            const el = created[entry.name];
                            if (!el) continue;
                            for (const inp of entry.inputs) {
                                if (inp.interfacename) {
                                    // Interface pin — resolve what THAT pin
                                    // itself was fed by, one level up.
                                    const pin = pinsByName[inp.interfacename];
                                    if (!pin) continue;
                                    const hasSource = !!(pin.nodename || pin.nodegraph)
                                        || (pin.value !== '' && pin.value != null);
                                    if (!hasSource) continue; // pin had neither -> leave input unauthored
                                    // Clone the original (carries
                                    // interfacename=X plus other authored
                                    // attrs), then replace it with the pin's resolved source.
                                    const target = cloneInput(el, inp.name, inp.el);
                                    if (!target) continue;
                                    clearConnAttrs(target);
                                    // A nodegraph interface pin can carry
                                    // defaultgeomprop; a node input never
                                    // can — strip it (clearConnAttrs doesn't; not a CONN_ATTRS member).
                                    mxRemoveAttr(target, 'defaultgeomprop');
                                    applyPinSource(target, pin);
                                    continue;
                                }
                                if (!inp.nodegraph && inp.nodename && innerNameSet.has(inp.nodename)) {
                                    // Sibling wire, kept verbatim except
                                    // the nodename remap: siblings get
                                    // renamed at root, unlike encapsulate's inner nodes.
                                    const target = cloneInput(el, inp.name, inp.el);
                                    if (!target) continue;
                                    mxSetAttr(target, 'nodename', nameMap[inp.nodename]);
                                    continue;
                                }
                                if (inp.nodegraph) {
                                    // Interior input wired directly to a
                                    // sibling nodegraph — outside the graph
                                    // being dissolved, so the clone's reference needs no remapping.
                                    cloneInput(el, inp.name, inp.el);
                                    continue;
                                }
                                if (inp.value !== '' && inp.value != null) {
                                    cloneInput(el, inp.name, inp.el);
                                }
                            }
                        }

                        // 5: rewrite every ROOT-level consumer pointed at
                        // g (nodegraph=gName) to read from the recreated
                        // node — same traversal as renameElement, other
                        // nodegraphs' pins included.
                        const connectables = (container) => {
                            const out = collectConnectables(container);
                            // Also recurse into every OTHER nodegraph's
                            // interior — a sibling nodegraph's node can
                            // legally reference this graph too, else it'd dangle after deletion.
                            for (const sib of docChildren(container).filter((el) => mxElCat(el) === 'nodegraph')) {
                                if (mxElName(sib) === gName) continue; // the graph being dissolved itself
                                out.push.apply(out, collectConnectables(sib));
                            }
                            return out;
                        };
                        // Consumers with an empty `output` attr when the
                        // dissolved graph has multiple outputs can't be
                        // resolved — left as-is, surfaced as a single warning after.
                        const ambiguousConsumers = [];
                        for (const point of connectables(doc)) {
                            if (mxElAttr(point, 'nodegraph') !== gName) continue;
                            const outAttr = mxElAttr(point, 'output');
                            const outSnap = outAttr
                                ? outputsSnapshot.find((o) => o.name === outAttr)
                                : (outputsSnapshot.length === 1 ? outputsSnapshot[0] : null);
                            if (!outSnap) {
                                // Identify the consumer as parent.self
                                // (e.g. a node's "in1" input) — same
                                // getParent() pattern used elsewhere to name a point.
                                const par = mxSafe(() => point.getParent(), null);
                                const parName = par ? mxElName(par) : '';
                                const ptName = mxElName(point) || '(unnamed)';
                                ambiguousConsumers.push(parName ? (parName + '.' + ptName) : ptName);
                                continue;
                            }
                            if (outSnap.nodename) {
                                const newName = nameMap[outSnap.nodename];
                                if (!newName) continue;
                                clearConnAttrs(point);
                                mxSetAttr(point, 'nodename', newName);
                                // output= whenever the ORIGINAL graph
                                // output explicitly named a port, even if
                                // outputsCount reads 0 (unresolved nodedef).
                                if (outSnap.output) {
                                    mxSetAttr(point, 'output', outSnap.output);
                                }
                            } else if (outSnap.interfacename) {
                                // Pass-through output: the graph's
                                // <output> reads an interface pin straight
                                // through, so the consumer inherits that pin's source.
                                const pin = pinsByName[outSnap.interfacename];
                                if (pin) applyPinSource(point, pin);
                            }
                        }

                        // Backdrops inside the graph follow their nodes to the root.
                        backdropsCopyMapped(g, doc, nameMap,
                            posEntries.length ? graphPos.x - centroid.x : 0, posEntries.length ? graphPos.y - centroid.y : 0);
                        // 6: remove the emptied graph RAW — NOT
                        // deleteNode(), which would sever the references
                        // just rewired above (same as encapsulate's step 7).
                        mxSafe(() => { doc.removeNodeGraph(gName); return true; }, false)
                            || mxSafe(() => { doc.removeChild(gName); return true; }, false);
                        refreshDefinitions(parsed); // scope dropdown + definitions

                        setDocRev((r) => r + 1);
                        markDirty();

                        // 7: full scope rebuild — same reason encapsulate/
                        // pasteClipboard/renameElement do this: simplest
                        // correct way to pick up every recreated/rewritten reference.
                        const { descs, edges } = buildScope(parsed, scope);
                        const rebuilt = toFlow(descs, edges, flowOpts(capturePortModes()));
                        const recreatedIds = Object.keys(created).map((old) => 'n:' + nameMap[old]);
                        const recreatedIdSet = new Set(recreatedIds);
                        setFlow({
                            edges: rebuilt.edges,
                            nodes: rebuilt.nodes.map((n) => (n.selected === recreatedIdSet.has(n.id) ? n
                                : Object.assign({}, n, { selected: recreatedIdSet.has(n.id) }))),
                        });
                        setSelectedId(recreatedIds.length === 1 ? recreatedIds[0] : null);
                        setSelectedEdgeId(null);
                        setParamsOpen(true);
                        // Surface any ambiguous consumers found in step 5 —
                        // doesn't block the rest of the operation, which has
                        // already completed successfully by this point.
                        if (ambiguousConsumers.length) {
                            setError('Ungrouped, but ' + ambiguousConsumers.length
                                + ' reference(s) with no explicit output selector could not be resolved, check the XML view.');
                        }
                    } catch (e) {
                        setError('Ungroup failed: ' + errMsg(e));
                    } finally {
                        setActionBusy(null);
                        if (MTLX_PERF_LOG) {
                            console.log('[mtlx-perf] ungroup: '
                                + (performance.now() - __perfStart).toFixed(1) + 'ms (' + __nodeCount + ' nodes)');
                        }
                    }
                })();
            };

            // No-arg entry point for the Ctrl/Cmd+Shift+G keybind: applies
            // to the single selected g: node (inherently single-target,
            // unlike encapsulate's multi-select); no-op otherwise.
            const ungroupSelection = () => {
                if (!selectedId || selectedId.indexOf('g:') !== 0) return;
                ungroupNodegraph(selectedId.slice(2));
            };

            // Seeds the sidebar/menu "Convert to Node Definition" name
            // field from the nodegraph's own name: strip a generated-name
            // prefix, keep only valid identifier characters, lower-case,
            // and guarantee the result parses as a MaterialX name.
            const defaultDefinitionNodeName = (gName) => {
                let s = String(gName || '');
                if (s.indexOf('NG_') === 0) s = s.slice(3);
                else if (s.indexOf('nodegraph') === 0) s = s.slice('nodegraph'.length);
                s = s.replace(/[^A-Za-z0-9_]/g, '').toLowerCase();
                if (!s) s = 'custom_node';
                if (!isValidMtlxName(s)) s = /^[0-9]/.test(s) ? ('n_' + s) : 'custom_node';
                return s;
            };

            // ---- Convert to Node Definition, the mirror image of
            // createDefinition: promotes an existing INSTANCE nodegraph to
            // a nodedef plus a renamed implementation graph, then replaces
            // the original graph in place with an instance node of it.
            // The graph's real outputs (types) and input count, as promotion
            // maps them onto the nodedef. Feeds both the panel and promoteNodegraph.
            const nodegraphInterface = (g) => ({
                outputs: vecToArray(mxSafe(() => g.getOutputs(), []))
                    .filter((o) => mxElName(o).indexOf('__pv_') !== 0)
                    .map((o) => ({ name: mxElName(o), type: mxElType(o) })),
                inputCount: vecToArray(mxSafe(() => g.getInputs(), [])).length,
            });
            const promotionNamesFor = (doc, g, gName, nodeName) => computePromotionNames({
                nodeName, gName,
                outputTypes: nodegraphInterface(g).outputs.map((o) => o.type),
                childNames: docChildren(doc).map((el) => mxElName(el)),
            });

            const promoteNodegraph = (gName, nodeName, extra) => {
                if (!parsed) return;
                if (scope !== '') {
                    setError('Converting is only available at the document root.');
                    return;
                }
                if (!gName || (parsed.nodegraphs || []).indexOf(gName) === -1) return;
                const trimmed = (nodeName || '').trim();
                if (!isValidMtlxName(trimmed)) {
                    setError('"' + trimmed + '" is not a valid MaterialX name: ' + describeInvalidMtlxName(trimmed) + '.');
                    return;
                }
                setActionBusy('Converting' + '\u2026');
                (async () => {
                    await nextFrame();
                    await nextFrame();
                    try {
                        const doc = parsed.doc;
                        const g = docChild(doc, gName);
                        if (!g) { setError('Nodegraph "' + gName + '" is not in this document.'); return; }

                        // 1: snapshot everything BEFORE any mutation. The
                        // input elements themselves (`el`) are still read
                        // from below, so they must survive until step 3.
                        const outputsSnapshot = nodegraphInterface(g).outputs;
                        const names = promotionNamesFor(doc, g, gName, trimmed);
                        const inputsSnapshot = vecToArray(mxSafe(() => g.getInputs(), [])).map((p) => ({
                            name: mxElName(p), type: mxElType(p), el: p,
                            nodename: mxElAttr(p, 'nodename'), nodegraph: mxElAttr(p, 'nodegraph'),
                            output: mxElAttr(p, 'output'), interfacename: mxElAttr(p, 'interfacename'),
                            channel: mxElAttr(p, 'channel'),
                        }));

                        // 2: the nodedef, typed off the first output (or
                        // color3 when the graph has none yet); extra
                        // outputs and a missing default "out" reconcile after.
                        const { outType, ndName } = names;
                        const def = mxSafe(() => doc.addNodeDef(ndName, outputsSnapshot[0] ? outputsSnapshot[0].type : 'color3', trimmed), null);
                        if (!def) { setError('Could not create the node definition.'); return; }
                        const ndGroup = extra && extra.nodegroup ? String(extra.nodegroup) : '';
                        const ndDoc = extra && extra.doc ? String(extra.doc).trim() : '';
                        if (ndGroup) mxSafe(() => { def.setNodeGroup(ndGroup); return true; }, false);
                        if (ndDoc) mxSetAttr(def, 'doc', ndDoc);
                        for (const o of outputsSnapshot) {
                            const existing = mxSafe(() => def.getOutput(o.name), null);
                            if (existing) {
                                if (mxElType(existing) !== o.type) mxSetAttr(existing, 'type', o.type);
                            } else {
                                const added = mxSafe(() => def.addOutput(o.name, o.type), null);
                                if (added && mxElType(added) !== o.type) mxSetAttr(added, 'type', o.type);
                            }
                        }
                        if (!outputsSnapshot.some((o) => o.name === 'out')) {
                            mxSafe(() => { def.removeOutput('out'); return true; }, false);
                        }

                        // 3: mirror each graph input onto the nodedef as a
                        // plain (unconnected) input, connections never belong on a nodedef.
                        for (const inp of inputsSnapshot) {
                            const ndIn = mxSafe(() => def.addInput(inp.name, inp.type), null);
                            if (!ndIn) continue;
                            mxSafe(() => { ndIn.copyContentFrom(inp.el); return true; }, false);
                            mxRemoveAttr(ndIn, 'nodename');
                            mxRemoveAttr(ndIn, 'nodegraph');
                            mxRemoveAttr(ndIn, 'output');
                            mxRemoveAttr(ndIn, 'interfacename');
                            mxRemoveAttr(ndIn, 'channel');
                            if (mxElType(ndIn) !== inp.type) mxSetAttr(ndIn, 'type', inp.type);
                        }

                        // 4: strip the graph down to a pure implementation,
                        // wired to the new nodedef, and rename it out of the way.
                        for (const inp of inputsSnapshot) {
                            mxSafe(() => { g.removeInput(inp.name); return true; }, false);
                        }
                        mxSafe(() => { g.setNodeDefString(ndName); return true; }, false);
                        // A definition's implementation is no longer a code node.
                        mxRemoveAttr(g, SLX_SOURCE_ATTR);
                        mxSafe(() => { g.setName(names.ngName); return true; }, false);

                        // 5: a root instance takes the OLD graph name (now
                        // free) and its xpos/ypos, then re-authors every
                        // connection the graph's boundary inputs used to carry.
                        const instName = names.instName;
                        const inst =mxSafe(() => doc.addNode(trimmed, instName, outType), null);
                        if (!inst) { setError('Could not create the instance node.'); return; }
                        mxSafe(() => { inst.setNodeDefString(ndName); return true; }, false);
                        const gxpos = mxElAttr(g, 'xpos');
                        const gypos = mxElAttr(g, 'ypos');
                        if (gxpos) mxSetAttr(inst, 'xpos', gxpos);
                        if (gypos) mxSetAttr(inst, 'ypos', gypos);
                        for (const inp of inputsSnapshot) {
                            if (!inp.nodename && !inp.nodegraph) continue;
                            const ii = ensureTypedInput(doc, inst, inp.name, inp.type);
                            if (!ii) continue;
                            if (inp.nodename) mxSetAttr(ii, 'nodename', inp.nodename);
                            if (inp.nodegraph) mxSetAttr(ii, 'nodegraph', inp.nodegraph);
                            if (inp.output) mxSetAttr(ii, 'output', inp.output);
                            if (inp.channel) mxSetAttr(ii, 'channel', inp.channel);
                        }

                        // 6: every root referrer that pointed at the old
                        // graph now points at the instance instead.
                        for (const p of collectConnectables(doc)) {
                            if (mxElAttr(p, 'nodegraph') !== gName) continue;
                            mxRemoveAttr(p, 'nodegraph');
                            mxSetAttr(p, 'nodename', instName);
                            if (outType !== 'multioutput') mxRemoveAttr(p, 'output');
                        }

                        refreshAfterDefEdit(ndName);
                        setSelectedId('n:' + instName);
                        setPreviewSel({ scope: '', id: 'n:' + instName });
                    } catch (e) {
                        setError('Convert to definition failed: ' + errMsg(e));
                    } finally {
                        setActionBusy(null);
                    }
                })();
            };

            // Kept current every render so menus and [] -dep effects never
            // call a stale closure (same trick as openAddRef/deleteSelectionRef).
            const copySelectionRef = React.useRef(copySelection);
            copySelectionRef.current = copySelection;
            const pasteClipboardRef = React.useRef(pasteClipboard);
            pasteClipboardRef.current = pasteClipboard;
            const copyMenuRef = React.useRef(copySelectionMenu);
            copyMenuRef.current = copySelectionMenu;
            const pasteFromTextRef = React.useRef(pasteFromText);
            pasteFromTextRef.current = pasteFromText;
            const pasteFromMenuRef = React.useRef(pasteFromMenu);
            pasteFromMenuRef.current = pasteFromMenu;
            const sysClipTakeRef = React.useRef(takeSysClip);
            sysClipTakeRef.current = takeSysClip;
            const pasteEventSeenRef = React.useRef(false);
            const duplicateSelectionRef = React.useRef(duplicateSelection);
            duplicateSelectionRef.current = duplicateSelection;
            const encapsulateSelectionRef = React.useRef(encapsulateSelection);
            encapsulateSelectionRef.current = encapsulateSelection;
            const ungroupRef = React.useRef(ungroupSelection);
            ungroupRef.current = ungroupSelection;

            // Kept current every render, same trick as copySelectionRef etc.
            const undoDocRef = React.useRef(undoDoc);
            undoDocRef.current = undoDoc;
            const redoDocRef = React.useRef(redoDoc);
            redoDocRef.current = redoDoc;

            // Native desktop menu commands (Electron only): New/Export/Undo/Redo
            // forwarded from main.js via glue.js's onMenuCommand, routed to the
            // exact same handlers the in-app File/Edit menu items already call.
            const guardedNewDocumentRef = React.useRef(guardedNewDocument);
            guardedNewDocumentRef.current = guardedNewDocument;
            const openExportDialogRef = React.useRef(openExportDialog);
            openExportDialogRef.current = openExportDialog;
            React.useEffect(() => {
                if (!IN_ELECTRON) return;
                const onCommand = (e) => {
                    if (!activeRef.current) return;
                    const cmd = e.detail && e.detail.cmd;
                    if (cmd === 'new') guardedNewDocumentRef.current();
                    else if (cmd === 'export') openExportDialogRef.current();
                    else if (cmd === 'undo') undoDocRef.current();
                    else if (cmd === 'redo') redoDocRef.current();
                };
                window.addEventListener('mtlx-desktop-command', onCommand);
                return () => window.removeEventListener('mtlx-desktop-command', onCommand);
            }, [IN_ELECTRON]);

            // ReactFlow's `.dragging` class (grab cursor) sticks if the
            // mouseup happens OUTSIDE the window. Self-heal: strip it when
            // the pointer moves with no buttons held, or on window blur.
            const dragMayBeStuckRef = React.useRef(false);
            React.useEffect(() => {
                const onMouseDown = (e) => {
                    if (e.target && e.target.closest && e.target.closest('.react-flow')) {
                        dragMayBeStuckRef.current = true;
                    }
                };
                const onMouseUp = () => { dragMayBeStuckRef.current = false; };
                const stripStuckDragging = () => {
                    document.querySelectorAll('.react-flow__pane.dragging, .react-flow__node.dragging')
                        .forEach((el) => el.classList.remove('dragging'));
                };
                const onMouseMove = (e) => {
                    if (!dragMayBeStuckRef.current || e.buttons !== 0) return;
                    dragMayBeStuckRef.current = false;
                    stripStuckDragging();
                };
                const onBlur = () => {
                    dragMayBeStuckRef.current = false;
                    stripStuckDragging();
                };
                document.addEventListener('mousedown', onMouseDown, true);
                window.addEventListener('mouseup', onMouseUp);
                document.addEventListener('mousemove', onMouseMove);
                window.addEventListener('blur', onBlur);
                return () => {
                    document.removeEventListener('mousedown', onMouseDown, true);
                    window.removeEventListener('mouseup', onMouseUp);
                    document.removeEventListener('mousemove', onMouseMove);
                    window.removeEventListener('blur', onBlur);
                };
            }, []);

            const nodegraphs = (parsed && parsed.nodegraphs) || [];
            const functionalGraphs = (parsed && parsed.functionalGraphs) || [];
            // Scope dropdown options: instance graphs plus functional
            // graphs (definitions), labeled so the two read apart.
            const scopeOptionsBase = nodegraphs.map((n) => ({ value: n, label: n }))
                .concat(functionalGraphs.map((n) => ({ value: n, label: n + ' (definition)' })));
            // A locked (library) scope isn't in either list above (both are
            // doc-local inventories), append it so the dropdown can still
            // show where the user currently is.
            const scopeOptions = (scopeLocked && scope && !scopeOptionsBase.some((o) => o.value === scope))
                ? scopeOptionsBase.concat([{ value: scope, label: scope + ' (library)' }])
                : scopeOptionsBase;
            // Remounting on this key re-runs fitView for every new graph.
            const graphKey = (parsed ? parsed.label : 'empty') + '\u241F' + scope;
            // Centered hint while nothing is loaded (and nothing loading):
            // the drop zone is the whole stage now, so it explains itself.
            const emptyHint = !parsed && !busy;

            // Legend: every type in the CURRENT scope, MaterialX data types
            // plus nodegraph/generic node kinds (legendTypesFor). Alphabetical;
            // each type's color is intrinsic to its name (typeColor).
            const legendTypes = React.useMemo(() => legendTypesFor(flow.nodes), [flow]);

            // What the legend actually renders: just the in-scope types, or
            // (via "+") every type in TYPE_COLORS merged with any extra
            // (hash-colored) types the current graph uses.
            const legendDisplayTypes = React.useMemo(() =>
                legendDisplayTypesFor(legendTypes, legendShowAll), [legendTypes, legendShowAll]);

            // MiniMap/legend collision, re-measured every render: Stage 1
            // hides the MiniMap for the pill on legend overlap; Stage 2
            // auto-collapses the legend (see legendOpenRightEdge below).
            // Flat 8: the docked sidebar is a flex sibling of the canvas
            // host, already excluded from its rect, so no 320 term here.
            // While the sidebar is open a 6px resize handle sits between the
            // canvas and the aside, so the margin has to give that back or
            // the minimap reads 14px from the sidebar against 8px from the
            // bottom. SIDEBAR_HANDLE_W keeps the two in step.
            const SIDEBAR_HANDLE_W = 6;
            const minimapMarginRight = paramsOpen ? 8 - SIDEBAR_HANDLE_W : 8;
            const legendBoxRef = React.useRef(null);
            const pillRef = React.useRef(null);
            const prevPillOverlapRef = React.useRef(false);
            // True only while the legend is minimized BECAUSE stage-2's
            // geometry check closed it, not because the user minimized it
            // — drives the symmetric restore once room opens back up.
            const autoCollapsedLegendRef = React.useRef(false);
            // The pill's own rendered width is effectively constant (fixed
            // icon + "Map" label, no variable content) but subject to
            // sub-pixel/font-settling jitter and to going to 0 while
            // unmounted. Cached on the first good (non-zero) measurement
            // and reused after that instead of re-reading the live rect on
            // every pass — stage 2 must use fixed, known geometry, never a
            // live rect that this same effect's own state changes can move
            // (mounting/unmounting the pill via minimapBlocked below).
            const pillWidthRef = React.useRef(0);
            // Loop breaker (defense in depth, not a substitute for the
            // fixes above): counts consecutive animation frames in which
            // measure() actually changed some state. If real geometry has
            // settled, this returns to 0 within a frame or two. If it
            // hasn't past a small threshold, something is oscillating —
            // stop adjusting and leave the layout as-is rather than let a
            // no-deps effect spin forever (React error #185).
            const consecutiveChangeFramesRef = React.useRef(0);
            const loopBreakerTrippedRef = React.useRef(false);
            const [minimapBlocked, setMinimapBlocked] = React.useState(false);
            // The Map pill's own right-margin: flat 15, same as the
            // MiniMap's above (the collapsed preview chip lives at the
            // canvas's top right now, so it no longer shares this corner).
            const [pillMarginRight, setPillMarginRight] = React.useState(15);
            React.useLayoutEffect(() => {
                const host = canvasHostRef.current;
                if (!host) return;
                let rafId = null;
                const measure = () => {
                    if (loopBreakerTrippedRef.current) return;
                    let changed = false;
                    const paneRect = host.getBoundingClientRect();
                    if (!paneRect.width) return;
                    const GAP = 8; // small breathing room, not a flush touch

                    // Stage 1: MiniMap's box vs. the legend AS CURRENTLY SHOWN.
                    const legendRect = legendBoxRef.current ? legendBoxRef.current.getBoundingClientRect() : null;
                    const legendRightEdge = legendRect ? (legendRect.right - paneRect.left) : 0;
                    const minimapLeftEdge = paneRect.width - minimapMarginRight - 200 - GAP;
                    const blocked = minimapLeftEdge < legendRightEdge + GAP;
                    setMinimapBlocked((prev) => {
                        if (prev === blocked) return prev;
                        changed = true;
                        return blocked;
                    });

                    // The pill's own margin (item 3): flat 15, same as the
                    // MiniMap's above. The preview chip now sits at the
                    // canvas's TOP right, so this corner is never occluded.
                    const pillMarginRightNow = 15;
                    setPillMarginRight((prev) => {
                        if (prev === pillMarginRightNow) return prev;
                        changed = true;
                        return pillMarginRightNow;
                    });

                    // Stage 2: the collapsed pill vs. a HYPOTHETICALLY OPEN
                    // legend card. ALWAYS uses the card's known fixed
                    // geometry (left-2 + w-80 = 8 + 320px) — NEVER the live
                    // rect, even while the legend happens to be open right
                    // now. The two crossings below (collapse / restore) must
                    // share this one predicate: a live rect can differ from
                    // the constant by a pixel or two (borders, subpixel
                    // rounding, backdrop-blur), and that alone is enough for
                    // "open legend measures as overlapping" and "closed
                    // hypothetical measures as clear" to disagree at the
                    // same pane width — collapse fires, restore fires,
                    // collapse fires, ... an infinite setState loop inside
                    // this no-deps effect (React error #185, hit in
                    // production). One constant, shared by both directions,
                    // can't disagree with itself.
                    const legendOpenRightEdge = 8 + 320;
                    // Invariant: this 320 is the legend card's own w-80,
                    // now defined in js/graph/legend.jsx's MtlxTypeLegend,
                    // unrelated to the sidebar (never derived from this effect).

                    // Skip stage 2 entirely while the pill isn't mounted —
                    // there is nothing to measure, and treating a 0-width
                    // phantom pill as "clear" was spuriously firing the
                    // restore branch below. Leaves prevPillOverlapRef/
                    // autoCollapsedLegendRef untouched; they pick back up
                    // correctly once the pill remounts.
                    if (pillRef.current) {
                        const liveWidth = pillRef.current.getBoundingClientRect().width;
                        if (liveWidth > 0) pillWidthRef.current = liveWidth;
                        const pillWidth = pillWidthRef.current;
                        const pillLeftEdge = paneRect.width - pillMarginRightNow - pillWidth;
                        const pillOverlap = pillLeftEdge < legendOpenRightEdge + GAP;
                        // Comfortable clearance, not just "not overlapping"
                        // — hysteresis so residual jitter at the collapse
                        // threshold can't immediately re-trigger and oscillate.
                        const pillClear = pillLeftEdge > legendOpenRightEdge + GAP + 16;

                        // Collapse: fires once on the crossing INTO overlap
                        // (prevPillOverlapRef), remembering GEOMETRY closed it.
                        // Restore: level-triggered on that same latch — safe since it self-clears.
                        if (pillOverlap && !prevPillOverlapRef.current && legendOpen) {
                            setLegendOpen(false);
                            autoCollapsedLegendRef.current = true;
                            changed = true;
                        } else if (pillClear && autoCollapsedLegendRef.current) {
                            setLegendOpen(true);
                            autoCollapsedLegendRef.current = false;
                            changed = true;
                        }
                        prevPillOverlapRef.current = pillOverlap;
                    }

                    if (changed) {
                        consecutiveChangeFramesRef.current += 1;
                        if (consecutiveChangeFramesRef.current > 5) {
                            loopBreakerTrippedRef.current = true;
                            console.warn('[graph] legend/minimap layout effect: '
                                + consecutiveChangeFramesRef.current
                                + ' consecutive frames changed state — stopping auto-adjustment '
                                + '(loop breaker tripped) and leaving the current layout as-is.');
                        }
                    } else {
                        consecutiveChangeFramesRef.current = 0;
                    }
                };
                // Coalesced with rAF so at most one measurement runs per
                // frame: this effect has no deps and reruns on every
                // render, and panOnDrag={[1]}/selectionOnDrag mean a
                // left-drag box-select re-renders every node per pointer
                // tick — without coalescing, measure() (and any state
                // change it makes) would run once per tick instead of once
                // per frame.
                const scheduleMeasure = () => {
                    if (rafId != null) return;
                    rafId = requestAnimationFrame(() => { rafId = null; measure(); });
                };
                scheduleMeasure();
                // Covers pane resizes (params panel drag, preview panel
                // toggle, window resize) without a React re-render — same
                // rationale as the toolbar clusters' own ResizeObservers.
                const ro = new ResizeObserver(scheduleMeasure);
                ro.observe(host);
                return () => {
                    ro.disconnect();
                    if (rafId != null) cancelAnimationFrame(rafId);
                };
                // Intentionally no deps: paramsOpen/legendOpen/narrow/
                // minimapOpen already trigger renders, so this re-runs
                // whenever any change — math is microseconds, like the toolbar effects.
            });

            const selectedNode = selectedId
                ? flow.nodes.find((n) => n.id === selectedId) || null
                : null;
            // Every currently-selected node id — React Flow's own
            // .selected flags (via onNodesChange below) are the single
            // source of truth for multi-select (shift-click, shift-drag).
            const selectedIds = flow.nodes.filter((n) => n.selected).map((n) => n.id);
            const selBdList = bdState.filter((b) => b.selected);
            const selBd = selBdList.length === 1 && selectedIds.length === 0 ? selBdList[0] : null;
            const canDuplicate = !!parsed && !scopeLocked
                && flow.nodes.some((n) => (n.selected || n.id === selectedId) && isCopyableNode(n));

            // Mirrors deleteSelectionRef.current()'s own target resolution
            // (selected edges — click or box — the multi-selection, or the
            // single selected node) — gates the Delete Nodes toolbar button.
            const canDelete = !!selectedEdgeId || selectedEdgeIds.length > 0 || selectedIds.length > 0 || !!selectedId;

            // Box select also marks every edge touching the selected nodes
            // in React Flow's INTERNAL store (cloned objects — swallowing
            // the change events isn't enough). Edge selection in this app
            // is exclusively the click-selected selectedEdgeId plus the
            // path-sampled selectedEdgeIds (below), so a RF-internal mark
            // that disagrees with our own state bumps this epoch, forcing
            // rfEdges below to re-emit fresh objects whose explicit
            // selected flags overwrite the store's clones on the prop resync.
            const [edgeDeselectEpoch, setEdgeDeselectEpoch] = React.useState(0);
            // The last set of edge ids a resync was already issued for —
            // keyed by content, not time. The app is a controlled flow, so
            // every resync round-trips through render; if RF reasserts the
            // SAME disagreeing set right back (a ping-pong reaction to our
            // own prop update, not new user input), bumping again would
            // provoke another reassertion with no iteration cap (React
            // error #185). A genuinely new disagreement has a different
            // id set and so a different key, and isn't blocked by this.
            const lastEdgeResyncKeyRef = React.useRef(null);
            const onEdgesChange = (changes) => {
                const incoming = changes.filter((c) => c.type === 'select' && c.selected).map((c) => c.id);
                if (!incoming.length) return;
                // Only a genuine disagreement needs correcting — RF's own
                // touching-node auto-selection can legitimately differ
                // from our own selection (click or path-sampled box), and
                // agreement there is not a problem to resync away.
                const disagreeing = incoming.filter((id) =>
                    id !== selectedEdgeId && selectedEdgeIds.indexOf(id) === -1);
                if (!disagreeing.length) {
                    // RF agrees with us — settled, so a later disagreement
                    // over these same ids is genuinely new, not a ping-pong.
                    lastEdgeResyncKeyRef.current = null;
                    return;
                }
                // Key on the disagreeing ids AND our own current selection.
                // A ping-pong reassertion arrives while our selection is
                // unchanged, so it keys identically and is blocked; a later
                // interaction with a different selection keys differently
                // and is allowed through. Keying on the ids alone would
                // block that set from ever resyncing again for the life of
                // the page, leaving RF's store stale.
                const key = disagreeing.slice().sort().join(',')
                    + '|' + (selectedEdgeId || '')
                    + '|' + selectedEdgeIds.slice().sort().join(',');
                if (lastEdgeResyncKeyRef.current === key) return;
                lastEdgeResyncKeyRef.current = key;
                setEdgeDeselectEpoch((n) => n + 1);
            };

            // What React Flow renders: the flow edges, with the selection
            // flag layered on (the .selected CSS turns the edge blue) —
            // the click-selected edge plus any box-selected ones.
            // Always fresh objects with an explicit boolean — see
            // edgeDeselectEpoch above for why identity must change.
            // Minimized boxes: their members hide and the wires crossing the box redraw onto it (backdrops.js).
            const bdCollapse = React.useMemo(() => (bdState.some((b) => b.minimized)
                ? backdropsCollapse(bdState, flow.nodes.map((n) => n.id), flow.edges) : null), [bdState, flow.nodes, flow.edges]);
            bdHiddenRef.current = bdCollapse ? bdCollapse.hidden : BD_NO_IDS;
            bdReroutedRef.current = bdCollapse ? bdCollapse.rerouted : BD_NO_IDS;
            // Wires between two selected cards are drawn thicker in their own type colour (CSS .mtlx-edge-between).
            // Keyed by the sorted selection string, so a drag (new flow.nodes, same selection) does not rebuild the edges.
            const betweenKey = selectedIds.length > 1 ? selectedIds.slice().sort().join('|') : '';
            // B3: the wire a dragged card would be inserted into on drop (CSS .mtlx-edge-insert, wire-insert.js).
            const [wireInsertId, setWireInsertId] = React.useState(null);
            const rfEdges = React.useMemo(() => {
                const between = betweenKey ? new Set(betweenKey.split('|')) : null;
                return (bdCollapse ? bdCollapse.edges : flow.edges).map((e) => {
                    const cls = [between && between.has(e.source) && between.has(e.target) ? 'mtlx-edge-between' : '',
                        e.id === wireInsertId ? 'mtlx-edge-insert' : ''].filter(Boolean).join(' ');
                    return Object.assign({}, e, {
                        selected: e.id === selectedEdgeId || selectedEdgeIds.indexOf(e.id) !== -1,
                        className: cls || undefined,
                    });
                });
            }, [flow.edges, bdCollapse, selectedEdgeId, selectedEdgeIds, edgeDeselectEpoch, betweenKey, wireInsertId]);

            // Geometric edge box-selection. React Flow's box only selects
            // NODES (its every-edge-touching-a-selected-node auto-selection
            // is suppressed above); edges are instead hit-tested against
            // the drag rectangle itself: points sampled along each rendered
            // edge path, mapped to screen space, tested against the rect.
            // A box over just edges selects just edges; over just a node,
            // just that node; over both, both.
            // Containment rule: a box snugly drawn around a NODE always
            // clips the tips of its edges at the handles — geometrically
            // "intersecting", humanly not selected. So when the box
            // fully contains at least one node, edges must be FULLY
            // inside to count; a box containing no node (an edge-only
            // sweep, however thin) selects on any intersection.
            const boxSelCacheRef = React.useRef(null);
            const edgesInRect = (rect) => {
                const nodeInBox = [...document.querySelectorAll('.react-flow__node:not(.react-flow__node-backdrop)')].some((el) => {
                    const r = el.getBoundingClientRect();
                    return r.left >= rect.left && r.right <= rect.right && r.top >= rect.top && r.bottom <= rect.bottom;
                });
                const hits = [];
                let samples = 0;
                // Bounds skip edges fully outside or inside the box; straddlers test samples
                // cached in path coordinates for the drag (box-select.js), so zoom stays exact.
                const cache = boxSelCacheRef.current || boxSelCache();
                for (const g of document.querySelectorAll('.react-flow__edge')) {
                    // React Flow stamps the edge id on data-testid="rf__edge-<id>".
                    const tid = g.getAttribute('data-testid') || '';
                    if (tid.indexOf('rf__edge-') !== 0) continue;
                    const path = g.querySelector('path');
                    if (!path || !path.getTotalLength) continue;
                    let m = null;
                    try { m = path.getScreenCTM(); } catch (e) { m = null; }
                    if (!m) continue;
                    const id = tid.slice('rf__edge-'.length);
                    const ent = boxSelEntry(cache, id, path.getAttribute('d') || '');
                    if (ent.bounds) {
                        const k = boxSelClassify(boxSelMapBounds(ent.bounds, m), rect);
                        if (k === 'out') continue;
                        if (k === 'in') { hits.push(id); continue; }
                    }
                    if (!ent.pts) {
                        ent.pts = boxSelSamplePath(path.getTotalLength(), (d) => path.getPointAtLength(d));
                        samples += ent.pts.length / 2;
                    }
                    if (!ent.pts.length) continue;
                    const r = boxSelTestPoints(ent.pts, m, rect, nodeInBox);
                    if (nodeInBox ? r.allIn : r.anyIn) hits.push(id);
                }
                graphCount('boxSelect.frames');
                graphCount('boxSelect.pointSamples', samples);
                return hits;
            };
            // Replace-only-if-changed so the per-frame live preview below
            // doesn't churn renders while the hit set is stable.
            const applyEdgeHits = (hits) => setSelectedEdgeIds((cur) =>
                (cur.length === hits.length && cur.every((id, i) => id === hits[i])) ? cur : hits);
            const selStartRef = React.useRef(null);
            const selMoveCleanupRef = React.useRef(null);
            const onSelectionStart = (evt) => {
                boxSelectingRef.current = true;
                setBdPeek(null);
                selStartRef.current = { x: evt.clientX, y: evt.clientY };
                boxSelCacheRef.current = boxSelCache();
                // A fresh box supersedes a click-selected edge.
                setSelectedEdgeId(null);
                // LIVE preview while the box is being dragged: nodes
                // already highlight live (React Flow's own selection);
                // edges get the same treatment via a rAF-throttled
                // pointermove hit test, detached again in onSelectionEnd.
                if (selMoveCleanupRef.current) selMoveCleanupRef.current();
                let raf = null;
                const onMove = (e) => {
                    const pt = { x: e.clientX, y: e.clientY };
                    if (raf) return;
                    raf = requestAnimationFrame(() => {
                        raf = null;
                        const start = selStartRef.current;
                        if (!start) return;
                        applyEdgeHits(edgesInRect({
                            left: Math.min(start.x, pt.x), right: Math.max(start.x, pt.x),
                            top: Math.min(start.y, pt.y), bottom: Math.max(start.y, pt.y),
                        }));
                    });
                };
                window.addEventListener('pointermove', onMove);
                selMoveCleanupRef.current = () => {
                    window.removeEventListener('pointermove', onMove);
                    if (raf) { cancelAnimationFrame(raf); raf = null; }
                    selMoveCleanupRef.current = null;
                };
            };
            const onSelectionEnd = (evt) => {
                setTimeout(() => { boxSelectingRef.current = false; }, 0);
                if (selMoveCleanupRef.current) selMoveCleanupRef.current();
                const start = selStartRef.current;
                selStartRef.current = null;
                if (!start) { boxSelCacheRef.current = null; return; }
                const rect = {
                    left: Math.min(start.x, evt.clientX), right: Math.max(start.x, evt.clientX),
                    top: Math.min(start.y, evt.clientY), bottom: Math.max(start.y, evt.clientY),
                };
                // Degenerate drag (a plain click) — clears, selects nothing.
                if (rect.right - rect.left < 4 && rect.bottom - rect.top < 4) {
                    setSelectedEdgeIds((cur) => (cur.length ? [] : cur));
                    boxSelCacheRef.current = null;
                    return;
                }
                applyEdgeHits(edgesInRect(rect));
                boxSelCacheRef.current = null;
            };

            // Controlled React Flow needs position changes applied by us
            // or dragging is inert. 'select' changes also pass through —
            // React Flow's own click/box-select logic sets .selected.
            const onNodesChange = (allChanges) => {
                const bdChanges = allChanges.filter((c) => typeof c.id === 'string' && c.id.indexOf('b:') === 0);
                if (bdChanges.length) bdApplyChanges(bdChanges);
                const changes = bdChanges.length ? allChanges.filter((c) => bdChanges.indexOf(c) === -1) : allChanges;
                const relevant = changes.filter((c) =>
                    c.type === 'position' || c.type === 'dimensions' || c.type === 'select');
                if (!relevant.length) return;
                if (relevant.some((c) => c.type === 'position' && c.dragging)) graphCount('drag.moves');
                setFlow((prev) => ({
                    edges: prev.edges,
                    nodes: RF.applyNodeChanges(relevant, prev.nodes),
                }));
            };

            // A finished drag SNAPSHOTS the whole on-screen layout into
            // the document as xpos/ypos (1 unit = 240px). Purely spatial —
            // no docRev bump, but it changes Export's output, so it marks dirty.
            // A click is not a move: real mice jitter 1-3 px between down and
            // up, so a pointer travel under DRAG_SLOP_PX (screen px) snaps the
            // nodes back and never touches the document.
            const DRAG_SLOP_PX = 5;
            const dragStartPosRef = React.useRef(null);
            const pointerDownRef = React.useRef(null);
            const onCanvasPointerDownCapture = (e) => { pointerDownRef.current = { x: e.clientX, y: e.clientY }; };
            const dragPositions = (nodes) => {
                const m = {};
                (nodes || []).forEach((n) => { if (n && n.position) m[n.id] = { x: n.position.x, y: n.position.y }; });
                return m;
            };
            // ---- B3: insert a dragged node onto a wire (wire-insert.js) ------------------------------------
            // A single card with no wires lights up the compatible wire it crosses nearest the cursor; the drop
            // splices it in (layout and both connections in one undo step). Alt drags without inserting.
            const wireInsertRef = React.useRef(null);
            // Ports for the splice; uniform inputs (nodedef or nodegraph interface) never take a node output.
            const wireInsertPorts = (n) => {
                const c = scopeContainer();
                const name = n.id.slice(2);
                const isNode = n.id.indexOf('n:') === 0;
                const el = !c ? null : isNode ? mxSafe(() => c.getNode(name), null) : graphByName(name);
                const def = isNode && el ? (resolveVersionedNodeDef(el) || mxSafe(() => el.getNodeDef(), null) || mxSafe(() => el.getNodeDef(''), null)) : null;
                const owner = isNode ? def : el;
                const uniform = (nm) => {
                    const p = owner && (mxSafe(() => owner.getActiveInput(nm), null) || mxSafe(() => owner.getInput(nm), null));
                    return !!p && mxElAttr(p, 'uniform') === 'true';
                };
                return {
                    inputs: (n.data.allInputs || n.data.inputs || []).map((i) => ({ name: i.name, type: i.type, defIndex: i.defIndex, uniform: uniform(i.name) })),
                    outputs: n.data.outputs || [],
                };
            };
            const wireInsertBegin = (node, nodes) => {
                wireInsertEnd();
                const list = nodes && nodes.length ? nodes : [node];
                if (!node || list.length !== 1 || list[0].id !== node.id || scopeLockedRef.current || !parsed) return;
                const cur = flowRef.current;
                const live = cur.nodes.find((n) => n.id === node.id);
                if (!live || bdHiddenRef.current.has(live.id) || !wireInsertEligible(live, cur.edges)) return;
                wireInsertRef.current = {
                    id: live.id, ports: wireInsertPorts(live), edges: new Map(cur.edges.map((e) => [e.id, e])),
                    plans: new Map(), cache: boxSelCache(), raf: 0, edgeId: null, node: null, client: null, alt: false,
                };
            };
            // The splice for one wire, cached for the drag; null for a wire it cannot take (rerouted onto a
            // minimized backdrop, hidden, or no type-compatible input and output).
            const wireInsertPlanFor = (s, id) => {
                if (s.plans.has(id)) return s.plans.get(id);
                const e = s.edges.get(id);
                const plan = e && !e.hidden && !bdReroutedRef.current.has(id)
                    ? wireInsertPlan(e, s.ports, s.id, isValidConnection, flowPortType) : null;
                s.plans.set(id, plan);
                return plan;
            };
            // Hit test in flow coordinates (edge paths are drawn in them): the card's rect against each wire.
            const wireInsertFind = (s) => {
                const host = canvasHostRef.current;
                const n = s.node;
                if (!host || !n) return null;
                const pos = n.positionAbsolute || n.position;
                if (!pos) return null;
                const w = n.width || nodeWidth(n.data), h = n.height || nodeHeight(n.data);
                const rect = { left: pos.x, top: pos.y, right: pos.x + w, bottom: pos.y + h };
                const at = (s.client && viewportCenterFlow(rfInstRef.current, host, s.client)) || { x: pos.x + w / 2, y: pos.y + h / 2 };
                let best = null, bestD = Infinity;
                for (const g of host.querySelectorAll('.react-flow__edge')) {
                    const tid = g.getAttribute('data-testid') || '';
                    if (tid.indexOf('rf__edge-') !== 0) continue;
                    const id = tid.slice('rf__edge-'.length);
                    const path = g.querySelector('path.react-flow__edge-path') || g.querySelector('path');
                    if (!path || !path.getTotalLength) continue;
                    const ent = boxSelEntry(s.cache, id, path.getAttribute('d') || '');
                    if (ent.bounds && boxSelClassify(ent.bounds, rect) === 'out') continue;
                    if (!wireInsertPlanFor(s, id)) continue;
                    if (!ent.pts) ent.pts = boxSelSamplePath(path.getTotalLength(), (d) => path.getPointAtLength(d));
                    const d2 = wireInsertHit(ent.pts, rect, at);
                    if (d2 >= 0 && d2 < bestD) { bestD = d2; best = id; }
                }
                graphCount('wireInsert.frames');
                return best;
            };
            const wireInsertMove = (evt, node) => {
                const s = wireInsertRef.current;
                if (!s || !node || node.id !== s.id) return;
                s.node = node;
                s.alt = !!(evt && evt.altKey);
                s.client = evt && typeof evt.clientX === 'number' ? { x: evt.clientX, y: evt.clientY } : null;
                if (s.raf) return;
                s.raf = requestAnimationFrame(() => {
                    s.raf = 0;
                    if (wireInsertRef.current !== s) return;
                    const id = s.alt ? null : wireInsertFind(s);
                    if (id !== s.edgeId) { s.edgeId = id; setWireInsertId(id); }
                });
            };
            // Ends the drag's highlight; returns { nodeId, edgeId } when the drop should splice.
            const wireInsertEnd = (evt) => {
                const s = wireInsertRef.current;
                wireInsertRef.current = null;
                if (!s) return null;
                if (s.raf) cancelAnimationFrame(s.raf);
                if (s.edgeId) setWireInsertId(null);
                return s.edgeId && !(evt && evt.altKey) ? { nodeId: s.id, edgeId: s.edgeId } : null;
            };
            // Re-checks the rule on the live flow, then wires output into the old target and old source into
            // the input through onConnect, so the type checks, literals and edge styling are the usual ones.
            const wireInsertSplice = (hit) => {
                if (!hit || scopeLockedRef.current || !parsed) return false;
                const cur = flowRef.current;
                const node = cur.nodes.find((n) => n.id === hit.nodeId);
                const edge = cur.edges.find((e) => e.id === hit.edgeId);
                if (!node || !edge || edge.hidden || bdReroutedRef.current.has(edge.id) || !wireInsertEligible(node, cur.edges)) return false;
                const plan = wireInsertPlan(edge, wireInsertPorts(node), node.id, isValidConnection, flowPortType);
                if (!plan) return false;
                plan.connections.forEach((c) => onConnect(c));
                graphCount('wireInsert.splices');
                return true;
            };
            // A scope change, document load or undo never keeps a stale highlight.
            React.useEffect(() => { wireInsertEnd(); }, [scope, parsed]);
            const onNodeDragStart = (evt, node, nodes) => {
                thumbActivity();
                bdDragBegin(evt, node);
                dragStartPosRef.current = dragPositions(nodes && nodes.length ? nodes : [node]);
                wireInsertBegin(node, nodes);
            };
            const onSelectionDragStart = (evt, nodes) => {
                thumbActivity();
                dragStartPosRef.current = dragPositions(nodes);
            };
            const pointerTravel = (evt) => {
                const down = pointerDownRef.current;
                const p = evt && evt.changedTouches && evt.changedTouches[0] ? evt.changedTouches[0] : evt;
                if (!down || !p || typeof p.clientX !== 'number') return Infinity;
                return Math.hypot(p.clientX - down.x, p.clientY - down.y);
            };
            const dragMoved = (evt, nodes) => {
                const start = dragStartPosRef.current;
                dragStartPosRef.current = null;
                if (!start) return pointerTravel(evt) >= DRAG_SLOP_PX;
                const end = dragPositions(nodes);
                const moved = Object.keys(end).some((id) => !start[id] || start[id].x !== end[id].x || start[id].y !== end[id].y);
                if (!moved) return false;
                if (pointerTravel(evt) >= DRAG_SLOP_PX) return true;
                setFlow((prev) => ({
                    edges: prev.edges,
                    nodes: prev.nodes.map((n) => (start[n.id] ? { ...n, position: { ...start[n.id] } } : n)),
                }));
                return false;
            };
            const onNodeDragStopMoved = (evt, node, nodes) => {
                const insert = wireInsertEnd(evt);
                if (node && node.type === 'backdrop') { bdDragEnd(evt, node); return; }
                setBdHl(BD_NO_HL);
                const list = nodes && nodes.length ? nodes : [node];
                if (dragMoved(evt, list)) { onNodeDragStop(list); if (insert) wireInsertSplice(insert); return; }
                // d3-drag swallows the click after any pointer travel, so a jittery click selects here.
                if (node && pointerTravel(evt) > 0) onNodeClick(evt, node);
            };
            const onSelectionDragStopMoved = (evt, nodes) => {
                setBdHl(BD_NO_HL);
                if (dragMoved(evt, nodes)) onNodeDragStop(nodes);
            };
            // Snapshots the given on-screen layout into the document as xpos/ypos; true when anything was written.
            const writeLayoutToDoc = (nodeList) => {
                const c = scopeContainer();
                if (!c || !parsed) return false;
                let wrote = false;
                for (const n of nodeList) {
                    const name = n.id.slice(2);
                    let el = null;
                    if (n.id.indexOf('n:') === 0) el = mxSafe(() => c.getNode(name), null) || mxSafe(() => c.getChild(name), null);
                    else if (n.id.indexOf('g:') === 0) el = docChild(parsed.doc, name) || mxSafe(() => parsed.doc.getNodeGraph(name), null);
                    else if (n.id.indexOf('i:') === 0) el = mxSafe(() => c.getInput(name), null) || mxSafe(() => c.getChild(name), null);
                    else if (n.id.indexOf('o:') === 0) el = mxSafe(() => c.getOutput(name), null) || mxSafe(() => c.getChild(name), null);
                    if (!el) continue;
                    mxSetAttr(el, 'xpos', String(graphLayoutUnits(n.position.x)));
                    mxSetAttr(el, 'ypos', String(graphLayoutUnits(n.position.y)));
                    wrote = true;
                }
                return wrote;
            };
            // R3: the one layout commit (drag, align, distribute, box drag, auto layout): every card of nodeList, then
            // opts.boxes ([{ name, x, y, w?, h? }] px), then the drop rule for opts.moved ids (opts.flash: show its
            // join/leave briefly). One markDirty: one serialize, one undo step.
            const commitLayout = (nodeList, opts) => {
                const o = opts || {};
                if (scopeLockedRef.current) return false;
                let wrote = writeLayoutToDoc(nodeList);
                const c = scopeContainer();
                (o.boxes || []).forEach((b) => {
                    const el = c && backdropByName(c, b.name);
                    if (el) { backdropsWrite(el, { x: b.x / BD_UNIT, y: b.y / BD_UNIT, w: b.w != null ? b.w / BD_UNIT : undefined, h: b.h != null ? b.h / BD_UNIT : undefined }); wrote = true; }
                });
                const plan = o.moved && o.moved.length ? bdApplyDrop(o.moved, nodeList) : null;
                if (plan && o.flash) bdFlashPlan(plan);
                if (wrote || plan) markDirty();
                return !!(wrote || plan);
            };
            const onNodeDragStop = (dropped) => {
                thumbActivity();
                const list = (dropped || []).filter(Boolean);
                // React Flow hands over the dropped positions; flow.nodes can be a render behind the last move.
                const at = {};
                list.forEach((n) => { if (n.position) at[n.id] = n.position; });
                const nodes = flow.nodes.map((n) => (at[n.id] ? Object.assign({}, n, { position: { x: at[n.id].x, y: at[n.id].y } }) : n));
                // A box dragged along with a multi-selection (without its members) keeps its new spot.
                commitLayout(nodes, {
                    boxes: list.filter((n) => n.type === 'backdrop').map((n) => ({ name: n.id.slice(2), x: n.position.x, y: n.position.y })),
                    moved: list.filter((n) => n.type !== 'backdrop').map((n) => n.id),
                });
            };
            // A6: align or distribute the selected cards (align.js). Committed like a drag of the cards that moved:
            // one undo step, the drop rule for them only; backdrops and hidden members never move.
            const arrangeSizeOf = (n) => mxSafe(() => ({ w: nodeWidth(n.data), h: nodeHeight(n.data) }), null);
            const arrangeSelection = (op) => {
                if (scopeLockedRef.current || !parsedLiveRef.current) return false;
                const nodes = flowRef.current.nodes;
                const rects = graphArrangeRects(nodes, bdHiddenRef.current, arrangeSizeOf);
                if (rects.length < graphArrangeMin(op)) return false;
                const pos = graphArrange(rects, op);
                const ids = Object.keys(pos);
                if (!ids.length) return false;
                thumbActivity();
                const at = (n) => (pos[n.id] ? Object.assign({}, n, { position: { x: pos[n.id].x, y: pos[n.id].y } }) : n);
                setFlow((prev) => ({ edges: prev.edges, nodes: prev.nodes.map(at) }));
                return commitLayout(nodes.map(at), { moved: ids, flash: true });
            };
            const arrangeSelectionRef = React.useRef(arrangeSelection);
            arrangeSelectionRef.current = arrangeSelection;

            // ---- Backdrops: drawing, membership on drop, create/remove/rename ----------------------------
            const BD_UNIT = BD_PX_UNIT;
            const BD_NO_HL = { t: [], l: [] };
            // How long align/distribute flashes the join/leave highlight on the boxes it changed (owner to tune).
            const BD_ARRANGE_FLASH_MS = 800;
            const isBdMember = (n) => !!n && typeof n.id === 'string'
                && (n.id.indexOf('n:') === 0 || (n.id.indexOf('g:') === 0 && !(n.data && n.data.functional)));
            const nodeRectUnits = (n) => ({
                x: n.position.x / BD_UNIT, y: n.position.y / BD_UNIT,
                w: (n.width || nodeWidth(n.data)) / BD_UNIT, h: (n.height || nodeHeight(n.data)) / BD_UNIT,
            });
            // Boxes for the membership rule; z grows with drawing order and a selected box is drawn above the rest.
            const bdBoxes = (override) => bdStateRef.current.map((b) => ({
                name: b.name, rect: (override && override[b.name]) || backdropsShownRect(b), contains: b.contains, z: b.index + (b.selected ? 1000 : 0),
            }));
            const bdItemsFor = (ids, source) => {
                const set = ids ? new Set(ids) : null;
                return (source || flowRef.current.nodes).filter((n) => isBdMember(n) && !bdHiddenRef.current.has(n.id) && (!set || set.has(n.id)))
                    .map((n) => ({ name: n.id.slice(2), rect: nodeRectUnits(n) }));
            };
            const bdPlanHl = (plan) => {
                const t = [], l = [];
                plan.forEach((p) => {
                    if (p.join && t.indexOf(p.join) === -1) t.push(p.join);
                    p.leave.forEach((x) => { if (l.indexOf(x) === -1) l.push(x); });
                });
                return { t, l };
            };
            const bdUpdateHighlight = (ids) => {
                if (!bdStateRef.current.length) return;
                const { t, l } = bdPlanHl(backdropsPlanDrop(bdBoxes(), bdItemsFor(ids)));
                setBdHl((cur) => (cur.t.join() + '|' + cur.l.join() === t.join() + '|' + l.join() ? cur : { t, l }));
            };
            // Align/distribute: the drag's join/leave highlight for BD_ARRANGE_FLASH_MS. A drag that starts meanwhile
            // owns the highlight, so the timer only clears the flash it set.
            const bdFlashPlan = (plan) => {
                const hl = bdPlanHl(plan);
                clearTimeout(bdFlashTimerRef.current);
                setBdHl(hl);
                bdFlashTimerRef.current = setTimeout(() => setBdHl((cur) => (cur === hl ? BD_NO_HL : cur)), BD_ARRANGE_FLASH_MS);
                return hl;
            };
            // A peek that ends takes its flash with it; a scope change, document load or undo drops every flash and peek.
            React.useEffect(() => {
                const hl = peekFlashRef.current;
                if (bdPeek || !hl) return;
                peekFlashRef.current = null;
                setBdHl((cur) => (cur === hl ? BD_NO_HL : cur));
            }, [bdPeek]);
            React.useEffect(() => {
                clearTimeout(bdFlashTimerRef.current);
                peekFlashRef.current = null;
                setBdHl((cur) => (cur.t.length || cur.l.length ? BD_NO_HL : cur));
                setBdPeek(null);
            }, [scope, parsed]);
            // Applies the drop rule to the given card ids, rects from source (default: the live cards); returns the plan
            // when a `contains` list changed, else null. Callers pass the nodes they just positioned (flowRef lags).
            const bdApplyDrop = (ids, source) => {
                const c = scopeContainer();
                if (!c || !bdStateRef.current.length) return null;
                const plan = backdropsPlanDrop(bdBoxes(), bdItemsFor(ids, source));
                if (!plan.length) return null;
                backdropsApplyPlan(c, plan);
                setBdRev((r) => r + 1);
                return plan;
            };
            const bdApplyChanges = (chs) => {
                setBdState((prev) => prev.map((b) => {
                    let nb = b;
                    for (const c of chs) {
                        if (c.id !== 'b:' + b.name) continue;
                        if (c.type === 'select') {
                            if (c.selected && boxSelectingRef.current) continue;
                            if (nb.selected !== c.selected) nb = Object.assign({}, nb, { selected: c.selected });
                        } else if (c.type === 'position' && c.position) {
                            nb = Object.assign({}, nb, { rect: Object.assign({}, nb.rect, { x: c.position.x / BD_UNIT, y: c.position.y / BD_UNIT }) });
                        } else if (c.type === 'dimensions' && c.resizing && c.dimensions) {
                            nb = Object.assign({}, nb, { rect: Object.assign({}, nb.rect, { w: c.dimensions.width / BD_UNIT, h: c.dimensions.height / BD_UNIT }) });
                        }
                    }
                    return nb;
                }));
            };
            // Header drag: the box moves with exactly its listed members (Alt: the box alone).
            const bdDragBegin = (evt, node) => {
                bdDragRef.current = null;
                if (!node || node.type !== 'backdrop') return;
                const b = bdStateRef.current.find((x) => 'b:' + x.name === node.id);
                if (!b) return;
                const names = new Set(evt && evt.altKey ? [] : b.contains);
                const byId = {};
                flowRef.current.nodes.forEach((n) => {
                    if (n.id.length > 2 && names.has(n.id.slice(2)) && ['n:', 'g:', 'i:', 'o:'].indexOf(n.id.slice(0, 2)) !== -1) {
                        byId[n.id] = { x: n.position.x, y: n.position.y };
                    }
                });
                bdDragRef.current = { name: b.name, x: node.position.x, y: node.position.y, byId };
            };
            const onNodeDragLive = (evt, node, nodes) => {
                const d = bdDragRef.current;
                if (node && node.type === 'backdrop') {
                    if (!d || !Object.keys(d.byId).length) return;
                    const dx = node.position.x - d.x, dy = node.position.y - d.y;
                    setFlow((prev) => ({
                        edges: prev.edges,
                        nodes: prev.nodes.map((n) => (d.byId[n.id]
                            ? Object.assign({}, n, { position: { x: d.byId[n.id].x + dx, y: d.byId[n.id].y + dy } }) : n)),
                    }));
                    return;
                }
                bdUpdateHighlight((nodes && nodes.length ? nodes : [node]).filter((n) => n && n.type !== 'backdrop').map((n) => n.id));
                wireInsertMove(evt, node);
            };
            const onSelectionDragLive = (evt, nodes) => {
                bdUpdateHighlight((nodes || []).filter((n) => n && n.type !== 'backdrop').map((n) => n.id));
            };
            const bdDragEnd = (evt, node) => {
                const d = bdDragRef.current;
                bdDragRef.current = null;
                dragStartPosRef.current = null;
                setBdHl(BD_NO_HL);
                if (!d) return;
                const revert = () => {
                    setBdState((prev) => prev.map((b) => (b.name === d.name
                        ? Object.assign({}, b, { rect: Object.assign({}, b.rect, { x: d.x / BD_UNIT, y: d.y / BD_UNIT }) }) : b)));
                    setFlow((prev) => ({
                        edges: prev.edges,
                        nodes: prev.nodes.map((n) => (d.byId[n.id] ? Object.assign({}, n, { position: Object.assign({}, d.byId[n.id]) }) : n)),
                    }));
                };
                if (pointerTravel(evt) < DRAG_SLOP_PX || scopeLockedRef.current) {
                    revert();
                    setParamsOpen(true);
                    return;
                }
                const c = scopeContainer();
                const el = c && backdropByName(c, d.name);
                if (!el) return;
                // Moving a box never changes membership: only positions are written. Members get the drag's own start
                // positions plus the box delta (as onNodeDragLive), since flowRef can be a move behind the drop.
                const dx = node.position.x - d.x, dy = node.position.y - d.y;
                const nodes = flowRef.current.nodes.map((n) => (d.byId[n.id]
                    ? Object.assign({}, n, { position: { x: d.byId[n.id].x + dx, y: d.byId[n.id].y + dy } }) : n));
                commitLayout(nodes, { boxes: [{ name: d.name, x: node.position.x, y: node.position.y }] });
            };
            const bdEdit = (name, attrs, undoTag) => {
                if (scopeLockedRef.current) return false;
                const c = scopeContainer();
                const el = c && backdropByName(c, name);
                if (!el) return false;
                backdropsWrite(el, attrs);
                setBdRev((r) => r + 1);
                markDirty(undoTag);
                return true;
            };
            const bdResizeEnd = (name, p) => {
                if (scopeLockedRef.current) return;
                const c = scopeContainer();
                const el = c && backdropByName(c, name);
                if (!el) return;
                const rect = { x: p.x / BD_UNIT, y: p.y / BD_UNIT, w: p.width / BD_UNIT, h: p.height / BD_UNIT };
                backdropsWrite(el, rect);
                // Resizing never moves cards; every card in scope follows the drop rule against the new size.
                const plan = backdropsPlanDrop(bdBoxes({ [name]: rect }), bdItemsFor(null));
                if (plan.length) backdropsApplyPlan(c, plan);
                setBdState((prev) => prev.map((b) => (b.name === name ? Object.assign({}, b, { rect }) : b)));
                setBdRev((r) => r + 1);
                markDirty();
            };
            // A plain box selection: never a peek (bdPeekAt sets its own right after).
            const bdSelectOnly = (name) => {
                setBdPeek(null);
                setBdState((prev) => prev.map((b) => (b.selected === (b.name === name) ? b : Object.assign({}, b, { selected: b.name === name }))));
                setFlow((prev) => (prev.nodes.some((n) => n.selected) ? {
                    edges: prev.edges,
                    nodes: prev.nodes.map((n) => (n.selected ? Object.assign({}, n, { selected: false }) : n)),
                } : prev));
                setSelectedId(null);
                setSelectedEdgeId(null);
                setSelectedEdgeIds((cur) => (cur.length ? [] : cur));
            };
            const bdClicked = (evt, node) => {
                setParamsOpen(true);
                if (evt && (evt.shiftKey || evt.ctrlKey || evt.metaKey)) return;
                bdSelectOnly(node.id.slice(2));
            };
            const bdSelectContents = (name) => {
                const b = bdStateRef.current.find((x) => x.name === name);
                if (!b) return;
                const names = new Set(b.contains);
                const ids = flowRef.current.nodes.filter((n) => isBdMember(n) && !bdHiddenRef.current.has(n.id) && names.has(n.id.slice(2))).map((n) => n.id);
                const set = new Set(ids);
                setFlow((prev) => ({
                    edges: prev.edges,
                    nodes: prev.nodes.map((n) => (!!n.selected === set.has(n.id) ? n : Object.assign({}, n, { selected: set.has(n.id) }))),
                }));
                setBdState((prev) => (prev.some((x) => x.selected) ? prev.map((x) => (x.selected ? Object.assign({}, x, { selected: false }) : x)) : prev));
                setBdPeek(null);
                setSelectedId(ids.length === 1 ? ids[0] : null);
                setSelectedEdgeId(null);
                setSelectedEdgeIds((cur) => (cur.length ? [] : cur));
            };
            const bdFitToContents = (name) => {
                const b = bdStateRef.current.find((x) => x.name === name);
                if (!b) return;
                const names = new Set(b.contains);
                const rects = bdItemsFor(null).filter((it) => names.has(it.name)).map((it) => it.rect);
                const r = backdropsBoundsOf(rects, BD_PAD_UNITS, BD_HEADER_UNITS);
                if (r) bdEdit(name, r);
            };
            const bdRenameIssue = (oldName, newName) => {
                if (!isValidMtlxName(newName)) return describeInvalidMtlxName(newName);
                if (newName === oldName) return null;
                const c = scopeContainer();
                if (!c) return null;
                if (mxSafe(() => c.getChild(newName), null) || backdropsOf(c).some((x) => mxElName(x) === newName)) return 'A sibling element already has this name';
                return null;
            };
            const bdCommitRename = (oldName, newName, force) => {
                if (!force && bdEditingRef.current !== oldName) return;
                setBdEditing(null);
                const fresh = bdFreshRef.current === oldName;
                bdFreshRef.current = null;
                const nm = String(newName == null ? '' : newName).trim();
                if (!nm || nm === oldName || bdRenameIssue(oldName, nm) || scopeLockedRef.current) return;
                const c = scopeContainer();
                const el = c && backdropByName(c, oldName);
                if (!el || !mxSafe(() => { el.setName(nm); return true; }, false)) return;
                bdPendingSelRef.current = nm;
                setBdRev((r) => r + 1);
                // The rename right after Ctrl+B shares the creation's undo step.
                markDirty(fresh ? 'bd-create:' + oldName : undefined);
            };
            const bdStartRename = (name) => {
                if (scopeLockedRef.current) return;
                bdSelectOnly(name);
                setBdEditing(name);
            };
            const bdOpenMenu = (name, x, y) => {
                const b = bdStateRef.current.find((q) => q.name === name);
                if (b && !b.selected) bdSelectOnly(name);
                setCtxMenu({ kind: 'backdrop', x, y, name });
            };
            // Edits the note on the box itself; a minimized box has no body, so it uses the panel field.
            const bdFocusNote = (name) => {
                bdSelectOnly(name);
                const b = bdStateRef.current.find((q) => q.name === name);
                if (b && !b.minimized) { setBdNoteEditing(name); return; }
                setParamsOpen(true);
                setTimeout(() => { if (bdDocFieldRef.current) bdDocFieldRef.current.focus(); }, 60);
            };
            // Removes the boxes; their nodes stay unless withNodes.
            const bdRemove = (names, withNodes) => {
                if (guardLocked() || !names.length) return false;
                const c = scopeContainer();
                if (!c) return false;
                const members = new Set();
                names.forEach((nm) => {
                    const b = bdStateRef.current.find((q) => q.name === nm);
                    if (withNodes && b) b.contains.forEach((m) => members.add(m));
                    backdropsRemove(c, nm);
                });
                setBdRev((r) => r + 1);
                markDirty();
                if (withNodes) {
                    flowRef.current.nodes.filter((n) => isBdMember(n) && members.has(n.id.slice(2))).forEach((n) => deleteNode(n.id));
                }
                return true;
            };
            // Ctrl+Shift+B: the selected boxes, else the boxes holding the selected nodes.
            const bdRemoveForSelection = () => {
                let names = bdStateRef.current.filter((b) => b.selected).map((b) => b.name);
                if (!names.length) {
                    const sel = new Set(flowRef.current.nodes.filter((n) => n.selected && isBdMember(n)).map((n) => n.id.slice(2)));
                    names = bdStateRef.current.filter((b) => b.contains.some((m) => sel.has(m))).map((b) => b.name);
                }
                return bdRemove(names, false);
            };
            // Ctrl+B: a box around the selected nodes (they leave any other box), or an empty one at the cursor.
            // `at` (client point, from the canvas menu): always an empty box with its corner there.
            const bdAddAround = (at) => {
                if (!parsed || guardLocked()) return false;
                const c = scopeContainer();
                if (!c) return false;
                const sel = at ? [] : flowRef.current.nodes.filter((n) => n.selected && isBdMember(n) && !bdHiddenRef.current.has(n.id));
                let rect;
                if (sel.length) {
                    rect = backdropsBoundsOf(sel.map(nodeRectUnits), BD_PAD_UNITS, BD_HEADER_UNITS);
                } else if (at) {
                    const pt = viewportCenterFlow(rfInstRef.current, canvasHostRef.current, at);
                    if (!pt) return false;
                    rect = { x: pt.x / BD_UNIT, y: pt.y / BD_UNIT, w: 3, h: 2 };
                } else {
                    const host = canvasHostRef.current;
                    const lp = lastPointerRef.current;
                    const hr = host ? host.getBoundingClientRect() : null;
                    const inside = lp && hr && lp.x >= hr.left && lp.x <= hr.right && lp.y >= hr.top && lp.y <= hr.bottom;
                    const pt = viewportCenterFlow(rfInstRef.current, host, inside ? lp : null);
                    if (!pt) return false;
                    rect = { x: pt.x / BD_UNIT - 1.5, y: pt.y / BD_UNIT - 1, w: 3, h: 2 };
                }
                const members = sel.map((n) => n.id.slice(2));
                const made = backdropsCreate(c, 'Backdrop1', Object.assign({}, rect, { contains: members }));
                if (!made) { setError('Could not add a backdrop here.'); return false; }
                if (members.length) backdropsDetach(c, members, made.name);
                bdPendingSelRef.current = made.name;
                setFlow((prev) => (prev.nodes.some((n) => n.selected) ? {
                    edges: prev.edges,
                    nodes: prev.nodes.map((n) => (n.selected ? Object.assign({}, n, { selected: false }) : n)),
                } : prev));
                setSelectedId(null);
                setSelectedEdgeId(null);
                setSelectedEdgeIds((cur) => (cur.length ? [] : cur));
                setBdEditing(made.name);
                bdFreshRef.current = made.name;
                setBdRev((r) => r + 1);
                markDirty('bd-create:' + made.name);
                return true;
            };
            // Minimizing deselects the members it hides; expanding is the same attribute flipped back (one undo step).
            const bdToggleMinimized = (name) => {
                const b = bdStateRef.current.find((q) => q.name === name);
                if (!b || !bdEdit(name, { minimized: !b.minimized })) return;
                if (b.minimized) return;
                const names = new Set(b.contains);
                const hit = (n) => n.selected && isBdMember(n) && names.has(n.id.slice(2));
                setFlow((prev) => (prev.nodes.some(hit) ? { edges: prev.edges, nodes: prev.nodes.map((n) => (hit(n) ? Object.assign({}, n, { selected: false }) : n)) } : prev));
                setSelectedId((cur) => (cur && cur.length > 2 && names.has(cur.slice(2)) ? null : cur));
            };
            bdApiRef.current = {
                renameIssue: bdRenameIssue, commitRename: bdCommitRename, cancelRename: () => { bdFreshRef.current = null; setBdEditing(null); },
                select: (evt, name) => bdClicked(evt, { id: 'b:' + name }),
                startRename: bdStartRename, selectContents: bdSelectContents,
                toggleMinimized: (name) => bdToggleMinimized(name),
                openMenu: bdOpenMenu, resizeEnd: bdResizeEnd,
                // text null = cancelled.
                finishNote: (name, text) => {
                    setBdNoteEditing(null);
                    const b = bdStateRef.current.find((q) => q.name === name);
                    if (text !== null && b && text !== b.doc) bdEdit(name, { doc: text });
                },
            };
            const bdAddAroundRef = React.useRef(bdAddAround);
            bdAddAroundRef.current = bdAddAround;
            const bdRemoveForSelectionRef = React.useRef(bdRemoveForSelection);
            bdRemoveForSelectionRef.current = bdRemoveForSelection;
            const bdStartRenameRef = React.useRef(bdStartRename);
            bdStartRenameRef.current = bdStartRename;
            // Stage shortcuts: one listener and focus guard over js/graph/keymap.js rows, commands rebuilt every
            // render. 'handled' rows return true when they acted; 'ready' rows are { ready, run }, prevented
            // between the two like the old handlers. Hidden keep-alive views never react.
            // Ctrl+F and View > Search Nodes: focus the node list's search box, opening the list first if hidden.
            const docSearchInputRef = React.useRef(null);
            const docSearchFocusPendingRef = React.useRef(false);
            const focusDocSearch = () => {
                const el = docSearchInputRef.current;
                if (leftOpenRef.current && el) { el.focus(); el.select(); return; }
                docSearchFocusPendingRef.current = true;
                setLeftOpen(true);
            };
            React.useEffect(() => {
                const el = docSearchInputRef.current;
                if (!leftOpen || !docSearchFocusPendingRef.current || !el) return;
                docSearchFocusPendingRef.current = false;
                el.focus();
                el.select();
            }, [leftOpen]);
            keyCommandsRef.current = {
                addNode: { ready: () => !!parsedLiveRef.current, run: () => openAddRef.current() },
                goUp: () => { goUpScope(); return true; },
                deleteSel: (e) => !scopeLockedRef.current && !!deleteSelectionRef.current(e.shiftKey),
                fitAll: {
                    ready: () => !!(rfInstRef.current && typeof rfInstRef.current.fitView === 'function'),
                    run: () => smartFitView({ padding: 0.15, duration: 350 }),
                },
                frameSel: {
                    ready: () => !!(rfInstRef.current && typeof rfInstRef.current.fitView === 'function'),
                    run: () => frameSelection(),
                },
                toggleThumbs: () => {
                    const sel = flowRef.current.nodes.filter((n) => n.selected).map((n) => n.id);
                    return !!toggleThumbsForIds(sel.length ? sel : (selectedIdRef.current ? [selectedIdRef.current] : []));
                },
                autoLayout: () => { reorganizeRef.current(); return true; },
                toggleList: () => { setLeftOpen(!leftOpenRef.current); return true; },
                find: {
                    ready: () => !!parsedRef.current,
                    run: () => focusDocSearch(),
                },
                copy: () => { copySelectionRef.current(); return true; },
                // The paste event does the work; if none arrives (some webview hosts) fall back to the in-page copy.
                paste: () => {
                    pasteEventSeenRef.current = false;
                    setTimeout(() => { if (!pasteEventSeenRef.current) pasteClipboardRef.current(); }, 80);
                    return true;
                },
                duplicate: () => !!duplicateSelectionRef.current(),
                group: () => { encapsulateSelectionRef.current(); return true; },
                ungroup: () => { ungroupRef.current(); return true; },
                undo: () => { undoDocRef.current(); return true; },
                redo: () => { redoDocRef.current(); return true; },
                bdAdd: () => { bdAddAroundRef.current(); return true; },
                bdRemove: () => { bdRemoveForSelectionRef.current(); return true; },
                bdRename: {
                    ready: () => bdStateRef.current.filter((b) => b.selected).length === 1 && !flowRef.current.nodes.some((n) => n.selected),
                    run: () => bdStartRenameRef.current(bdStateRef.current.find((b) => b.selected).name),
                },
            };
            // System clipboard events. Editable fields keep their own copy and paste; only stage focus is ours.
            React.useEffect(() => {
                const ours = (e) => activeRef.current && !window.MtlxGraphClipboard.isEditableTarget(e.target)
                    && graphStageFocus(e, panelRef.current);
                const onCopy = (e) => {
                    if (!ours(e) || !e.clipboardData) return;
                    const xml = sysClipTakeRef.current();
                    if (!xml) return;
                    e.clipboardData.setData('text/plain', xml);
                    e.preventDefault();
                };
                const onPaste = (e) => {
                    if (!ours(e)) return;
                    pasteEventSeenRef.current = true;
                    e.preventDefault();
                    let text = '';
                    try { text = e.clipboardData ? e.clipboardData.getData('text/plain') : ''; } catch (err) { text = ''; }
                    pasteFromTextRef.current(text);
                };
                document.addEventListener('copy', onCopy);
                document.addEventListener('paste', onPaste);
                return () => {
                    document.removeEventListener('copy', onCopy);
                    document.removeEventListener('paste', onPaste);
                };
            }, []);
            React.useEffect(() => {
                const onKey = (e) => {
                    if (!activeRef.current) return;
                    const row = graphKeyMatch(e);
                    if (!row || !graphStageFocus(e, panelRef.current)) return;
                    const fn = keyCommandsRef.current[row.cmd];
                    if (!fn) return;
                    if (row.prevent === 'ready') {
                        if (!fn.ready()) return;
                        e.preventDefault();
                        fn.run(e);
                        return;
                    }
                    if (row.prevent === 'always') e.preventDefault();
                    if (fn(e) === true && row.prevent === 'handled') e.preventDefault();
                };
                window.addEventListener('keydown', onKey);
                return () => window.removeEventListener('keydown', onKey);
            }, []);
            React.useEffect(() => {
                const c = parsed ? scopeContainer() : null;
                const list = c ? backdropsRead(c) : [];
                const pending = bdPendingSelRef.current;
                bdPendingSelRef.current = null;
                bdLoadedScopeRef.current = parsed ? scope : null;
                setBdState((prev) => {
                    const sel = new Set(prev.filter((b) => b.selected).map((b) => b.name));
                    return list.map((b) => Object.assign({}, b, { selected: pending ? b.name === pending : sel.has(b.name) }));
                });
            }, [parsed, scope, docRev, bdRev]);
            // Shared node geometry (backdrops.js) plus the editor's live state; data.api makes the box interactive.
            const bdNodes = React.useMemo(() => bdState.map((b) => backdropFlowNode(b, {
                selected: !!b.selected, selectable: true, focusable: undefined, dragHandle: '.mtlx-bd-header', draggable: !scopeLocked,
                data: {
                    locked: scopeLocked,
                    editing: bdEditing === b.name, noteEditing: bdNoteEditing === b.name, api: bdApiRef,
                    hl: bdHl.t.indexOf(b.name) !== -1 ? 'target' : (bdHl.l.indexOf(b.name) !== -1 ? 'leaving' : ''),
                    peek: bdPeek && bdPeek.box === b.name && b.minimized ? bdPeek.name : null,
                },
            })), [bdState, bdHl, bdEditing, bdNoteEditing, scopeLocked, bdPeek]);
            const rfNodes = React.useMemo(() => {
                let cards = bdCollapse ? flow.nodes.map((n) => (bdCollapse.hidden.has(n.id) ? Object.assign({}, n, { hidden: true }) : n)) : flow.nodes;
                // Cards with issues get data.issues; the others keep their data object untouched.
                if (cardIssues.size) {
                    cards = cards.map((n) => {
                        const e = cardIssues.get(n.id);
                        return e && n.data && n.data.issues !== e.v ? Object.assign({}, n, { data: Object.assign({}, n.data, { issues: e.v }) }) : n;
                    });
                }
                return bdNodes.length ? bdNodes.concat(cards) : cards;
            }, [bdNodes, flow.nodes, bdCollapse, cardIssues]);

            // Shift/Ctrl+press on a node never reaches React Flow. Shift+click adds, Ctrl+click removes;
            // Shift+drag past DRAG_SLOP_PX duplicates once (the node, or its selection) on the spot and
            // moves the copies while the originals stay. One undo step for the whole gesture.
            const rfStoreRef = React.useRef(null);
            const swallowClickRef = React.useRef(0);
            const gestureApiRef = React.useRef(null);
            const deselectNode = (id) => {
                const nodes = flowRef.current.nodes;
                const self = nodes.find((n) => n.id === id);
                if (!self || !self.selected) return;
                const remaining = nodes.filter((n) => n.selected && n.id !== id).map((n) => n.id);
                setFlow((prev) => ({
                    edges: prev.edges,
                    nodes: prev.nodes.map((n) => (n.id === id && n.selected ? Object.assign({}, n, { selected: false }) : n)),
                }));
                if (remaining.length === 1) setSelectedId(remaining[0]);
                else if (selectedIdRef.current === id) setSelectedId(null);
            };
            const addToSelection = (id) => {
                const node = flowRef.current.nodes.find((n) => n.id === id);
                if (!node) return;
                if (!node.selected) {
                    setFlow((prev) => ({
                        edges: prev.edges,
                        nodes: prev.nodes.map((n) => (n.id === id && !n.selected ? Object.assign({}, n, { selected: true }) : n)),
                    }));
                }
                onNodeClick({ shiftKey: true }, node); // primary + inspector follow the added node
            };
            gestureApiRef.current = {
                entriesForIds, duplicateEntries, onNodeClick, deselectNode, addToSelection,
                zoom: () => {
                    const inst = rfInstRef.current;
                    const z = inst && typeof inst.getZoom === 'function' ? inst.getZoom() : 1;
                    return z > 0 ? z : 1;
                },
            };
            React.useEffect(() => {
                const host = canvasHostRef.current;
                if (!host) return undefined;
                const api = () => gestureApiRef.current;
                const nodeIdAt = (t, x, y) => {
                    let el = t.closest('.react-flow__node');
                    if (!el && t.closest('.react-flow__nodesselection-rect')) {
                        const hit = (document.elementsFromPoint(x, y) || []).find((d) => d.closest && d.closest('.react-flow__node'));
                        el = hit ? hit.closest('.react-flow__node') : null;
                    }
                    return el && host.contains(el) ? el.getAttribute('data-id') : null;
                };
                const track = (onMove, onUp) => {
                    const up = (e) => {
                        window.removeEventListener('mousemove', onMove, true);
                        window.removeEventListener('mouseup', up, true);
                        onUp(e);
                    };
                    window.addEventListener('mousemove', onMove, true);
                    window.addEventListener('mouseup', up, true);
                };
                const onDown = (e) => {
                    if (e.button !== 0 || e.altKey) return;
                    const t = e.target;
                    if (!t || !t.closest || t.closest('.react-flow__handle, input, textarea, select, button, [contenteditable="true"], .nodrag')) return;
                    const id = nodeIdAt(t, e.clientX, e.clientY);
                    if (!id || id.indexOf('b:') === 0) return;
                    const x0 = e.clientX, y0 = e.clientY;
                    const travel = (ev) => Math.hypot(ev.clientX - x0, ev.clientY - y0);
                    const remove = e.ctrlKey || e.metaKey;
                    if (!e.shiftKey && !remove) {
                        // The box-selection overlay hides the cards from onNodeClick: a plain click on it collapses here.
                        if (!t.closest('.react-flow__nodesselection-rect')) return;
                        track(() => {}, (ev) => {
                            const node = travel(ev) < DRAG_SLOP_PX && flowRef.current.nodes.find((n) => n.id === id);
                            if (node) api().onNodeClick(ev, node);
                        });
                        return;
                    }
                    e.stopPropagation();
                    e.preventDefault();
                    const self = flowRef.current.nodes.find((n) => n.id === id);
                    const g = { wasSelected: !!(self && self.selected), started: false, dup: null, dx: 0, dy: 0 };
                    const onMove = (ev) => {
                        if (!g.started) {
                            if (travel(ev) < DRAG_SLOP_PX) return;
                            g.started = true;
                            if (remove || scopeLockedRef.current) return;
                            const nodes = flowRef.current.nodes;
                            const src = nodes.filter((n) => (g.wasSelected ? n.selected : n.id === id) && isCopyableNode(n));
                            if (!src.length) return;
                            // Cheap stand-ins (cloned cards, 'x:' ids) move during the gesture; the real copies
                            // are created once, on release, at the dropped positions (one undo step).
                            const base = {};
                            src.forEach((n) => { base['x:' + n.id] = { x: n.position.x, y: n.position.y }; });
                            g.dup = { src: src.map((n) => n.id), base };
                            const ghostIds = new Set(Object.keys(base));
                            setFlow((prev) => ({
                                edges: prev.edges.concat(prev.edges
                                    .filter((e) => ghostIds.has('x:' + e.source) && ghostIds.has('x:' + e.target))
                                    .map((e) => Object.assign({}, e, { id: 'x:' + e.id, source: 'x:' + e.source, target: 'x:' + e.target, selected: false }))),
                                nodes: prev.nodes.map((n) => (n.selected ? Object.assign({}, n, { selected: false }) : n))
                                    .concat(prev.nodes.filter((n) => ghostIds.has('x:' + n.id)).map((n) => Object.assign({}, n, {
                                        id: 'x:' + n.id, selected: true, dragging: false, position: { x: n.position.x, y: n.position.y },
                                    }))),
                            }));
                            if (rfStoreRef.current) rfStoreRef.current.setState({ nodesSelectionActive: false });
                            thumbActivity();
                        }
                        if (!g.dup) return;
                        const z = api().zoom();
                        const dx = (ev.clientX - x0) / z, dy = (ev.clientY - y0) / z;
                        g.dx = dx; g.dy = dy;
                        const base = g.dup.base;
                        setFlow((prev) => ({
                            edges: prev.edges,
                            nodes: prev.nodes.map((n) => (base[n.id]
                                ? Object.assign({}, n, { position: { x: base[n.id].x + dx, y: base[n.id].y + dy } }) : n)),
                        }));
                    };
                    track(onMove, (ev) => {
                        swallowClickRef.current = performance.now() + 400;
                        if (g.dup) {
                            const dropped = {};
                            g.dup.src.forEach((sid) => {
                                const b = g.dup.base['x:' + sid];
                                dropped[sid] = { x: b.x + g.dx, y: b.y + g.dy };
                            });
                            const entries = api().entriesForIds(g.dup.src, dropped);
                            const pasted = entries.length ? api().duplicateEntries(entries, { mode: 'absolute', copyThumbs: true }) : null;
                            if (!pasted || !pasted.size) {
                                setFlow((prev) => ({
                                    edges: prev.edges.filter((e) => e.id.indexOf('x:') !== 0),
                                    nodes: prev.nodes.filter((n) => n.id.indexOf('x:') !== 0),
                                }));
                            }
                        } else if (!g.started && remove) {
                            if (g.wasSelected) api().deselectNode(id);
                        } else if (!g.started) {
                            api().addToSelection(id);
                        }
                    });
                };
                // The click that follows a Shift gesture must not reach onNodeClick.
                const onClick = (e) => {
                    if (performance.now() > swallowClickRef.current) return;
                    swallowClickRef.current = 0;
                    e.stopPropagation();
                };
                host.addEventListener('mousedown', onDown, true);
                host.addEventListener('click', onClick, true);
                return () => {
                    host.removeEventListener('mousedown', onDown, true);
                    host.removeEventListener('click', onClick, true);
                };
            }, [canvasHostRef.current]);

            // The document-default preview target: the surface shader, else
            // the material itself, else the end of a chain in the current
            // view (the last node, then nodegraph, feeding no other one;
            // feeding an output is fine), else the first node.
            const defaultPreviewId = React.useMemo(() => {
                if (!parsed) return null;
                if (!scope) {
                    const r = findDocRenderable(parsed.doc);
                    if (r) return 'n:' + mxElName(r);
                    const mat = vecToArray(mxSafe(() => parsed.doc.getNodes(), []))
                        .find((n) => mxElType(n) === 'material');
                    if (mat) return 'n:' + mxElName(mat);
                }
                const nodes = flow.nodes.filter((n) => n.id.indexOf('n:') === 0);
                const graphs = flow.nodes.filter((n) => n.id.indexOf('g:') === 0);
                const feeding = new Set();
                for (const e of flow.edges) {
                    if (e.source !== e.target && (e.target.indexOf('n:') === 0 || e.target.indexOf('g:') === 0)) feeding.add(e.source);
                }
                const lastEnd = (list) => {
                    for (let i = list.length - 1; i >= 0; i--) if (!feeding.has(list[i].id)) return list[i];
                    return null;
                };
                const pick = lastEnd(nodes) || lastEnd(graphs) || nodes[0] || graphs[0];
                return pick ? pick.id : null;
            }, [parsed, scope, flow]);

            // What the ALWAYS-ON preview renders: the selection, else the
            // last selection, else the document default. Keyed so the
            // target keeps identity across content-equal transitions.
            const previewTargetKey = React.useMemo(() => {
                // A pin (item 10) wins over everything else \u2014 the panel
                // stays frozen on it no matter what gets selected next.
                if (pinnedTarget) return pinnedTarget.scope + '\u241F' + pinnedTarget.id;
                if (selectedId && (selectedId.indexOf('n:') === 0 || selectedId.indexOf('g:') === 0
                        || selectedId.indexOf('i:') === 0 || selectedId.indexOf('o:') === 0
                        || selectedId.indexOf('d:') === 0)) {
                    return scope + '\u241F' + selectedId;
                }
                if (previewSel) return previewSel.scope + '\u241F' + previewSel.id;
                if (defaultPreviewId) return scope + '\u241F' + defaultPreviewId;
                return '';
            }, [pinnedTarget, selectedId, scope, previewSel, defaultPreviewId]);
            const previewTarget = React.useMemo(() => {
                if (!previewTargetKey) return null;
                const i = previewTargetKey.indexOf('\u241F');
                // A library implementation graph opened from a node instance
                // (scopeOriginRef.graph === this scope) carries that node's
                // id/scope so previews can pull the instance's own values.
                const origin = scopeOriginRef.current;
                const hasOrigin = !!(origin && origin.graph === scope);
                return {
                    scope: previewTargetKey.slice(0, i),
                    id: previewTargetKey.slice(i + 1),
                    originId: hasOrigin ? origin.id : null,
                    originScope: hasOrigin ? origin.scope : null,
                };
            }, [previewTargetKey, scope]);

            // Idle-warm: once a build settles, silently pre-compile OTHER
            // nodes' preview shaders in the background (~0.3s warm vs ~3s
            // cold) at low priority, deferring to any real edit in flight.
            const idleWarmTokenRef = React.useRef(null);
            React.useEffect(() => {
                // Cancel whatever walk the PREVIOUS parsed/docRev/scope
                // generation left running — its queued targets are for a
                // now-stale document/scope.
                if (idleWarmTokenRef.current) idleWarmTokenRef.current.cancelled = true;
                if (!parsed) return undefined;

                const token = { cancelled: false };
                idleWarmTokenRef.current = token;

                // The current selection is read ONCE, DELIBERATELY NOT a
                // dep of this effect — if it were, every click would
                // restart the idle walk from scratch and it'd never finish.
                const startTarget = previewTarget;
                const startId = (startTarget && startTarget.scope === scope) ? startTarget.id : null;

                // Candidate targets: every previewable node in the
                // CURRENT scope (n:/g:/i:/o:) other than the one the main
                // build that just settled already warmed.
                const VALID_PREFIXES = ['n:', 'g:', 'i:', 'o:', 'd:'];
                const candidateIds = [];
                const candidateSet = new Set();
                for (const n of flow.nodes) {
                    if (VALID_PREFIXES.indexOf(n.id.slice(0, 2)) === -1) continue;
                    if (n.id === startId) continue;
                    candidateIds.push(n.id);
                    candidateSet.add(n.id);
                }

                // Order by BFS distance from the current selection over
                // flow.edges (UNDIRECTED), so nodes closest to what the
                // user is looking at warm first; capped to avoid an unbounded walk.
                const IDLE_WARM_MAX = 40;
                const ordered = [];
                if (startId && candidateSet.size) {
                    const adjacency = new Map();
                    const link = (a, b) => {
                        // `a` may be the start id itself (excluded from
                        // candidateSet above) or any other candidate; `b`
                        // must be a real candidate to be worth visiting.
                        if (a !== startId && !candidateSet.has(a)) return;
                        if (!candidateSet.has(b)) return;
                        if (!adjacency.has(a)) adjacency.set(a, []);
                        adjacency.get(a).push(b);
                    };
                    for (const e of flow.edges) {
                        link(e.source, e.target);
                        link(e.target, e.source);
                    }
                    const visited = new Set([startId]);
                    const queue = [startId];
                    while (queue.length) {
                        const cur = queue.shift();
                        const neighbors = adjacency.get(cur) || [];
                        for (const nb of neighbors) {
                            if (visited.has(nb)) continue;
                            visited.add(nb);
                            ordered.push(nb);
                            queue.push(nb);
                        }
                    }
                    for (const id of candidateIds) {
                        if (!visited.has(id)) ordered.push(id);
                    }
                } else {
                    // No usable start point (nothing selected yet, or the
                    // selection lives in a different scope than the one
                    // being viewed) — flow order is the best we've got.
                    for (const id of candidateIds) ordered.push(id);
                }
                const targets = ordered.slice(0, IDLE_WARM_MAX);

                if (!targets.length) {
                    return () => { token.cancelled = true; };
                }
                if (window.MTLX_PERF_LOG) {
                    console.log('[mtlx-perf] idle-warm: ' + targets.length + ' targets queued');
                }

                // Serial per-target step. `idx` advances only after a
                // target's prewarm actually runs (bailing for
                // hidden/outdated reschedules the SAME target instead).
                const runTarget = (idx) => {
                    if (token.cancelled) return; // permanent bail
                    if (idx >= targets.length) {
                        if (window.MTLX_PERF_LOG && !token.cancelled) {
                            console.log('[mtlx-perf] idle-warm: walk complete (' + targets.length + ' targets)');
                        }
                        return;
                    }
                    // A backgrounded tab: don't burn the idle budget on
                    // warm compiles nobody can see yet.
                    if (document.hidden) { setTimeout(() => runTarget(idx), 1000); return; }
                    // An in-flight material swap (preview.jsx's APPLY
                    // path) owns the warm context/wasm queue for a build
                    // the user IS looking at — defer rather than contend.
                    if (previewViewRef.current && previewViewRef.current.__outdated) {
                        setTimeout(() => runTarget(idx), 500);
                        return;
                    }
                    const id = targets[idx];
                    (async () => {
                        try {
                            const env = await graphMxEnv();
                            const { mx, gen } = env;
                            // Compound implementations cache by graph name
                            // per context: local definitions and compound taps
                            // inside a nodegraph scope need a fresh context.
                            const needsFreshCtx = !!(parsed && (parsed.hasDefinitions || scope) && typeof env.createGenContext === 'function');
                            const freshCtx = needsFreshCtx ? env.createGenContext() : null;
                            const genContext = freshCtx || env.genContext;
                            try {
                                if (token.cancelled) return;
                                const origin = scopeOriginRef.current;
                                const hasOrigin = !!(origin && origin.graph === scope);
                                await window.prewarmPreviewTarget({
                                    mx, gen, genContext, surface: 'graph',
                                    buildRenderable: () => window.buildPreviewRenderable(parsed, {
                                        scope, id,
                                        originId: hasOrigin ? origin.id : null,
                                        originScope: hasOrigin ? origin.scope : null,
                                    }),
                                    label: 'idle:' + id,
                                    isMounted: () => !token.cancelled,
                                });
                            } finally {
                                // Fresh contexts are per-target here (compound
                                // impls cache by name), never reused after this.
                                if (freshCtx) mxSafe(() => { freshCtx.delete(); return true; }, false);
                            }
                        } catch (e) {
                            // Defensive only — prewarmPreviewTarget is
                            // documented to never throw; this just keeps
                            // one bad target from stalling the whole walk.
                        }
                        if (token.cancelled) return;
                        const next = () => runTarget(idx + 1);
                        if (window.requestIdleCallback) window.requestIdleCallback(next, { timeout: 500 });
                        else setTimeout(next, 250);
                    })();
                };

                // Let the main build that triggered this effect get the
                // wasm queue/warm GL context first — idle-warm only
                // contends for scraps. Cleared on cleanup as belt-and-suspenders.
                const kickoffTimer = setTimeout(() => runTarget(0), 1500);

                return () => {
                    token.cancelled = true;
                    clearTimeout(kickoffTimer);
                };
            }, [parsed, docRev, scope]);

            // The node the panel DISPLAYS: the selection, else the
            // preview target when it lives in the current view. Interface-
            // input pseudo nodes surface their value as a single field; outputs are read-only.
            const displayNode = React.useMemo(() => {
                if (selectedNode) return selectedNode;
                if (previewSel && previewSel.scope === scope) {
                    const n = flow.nodes.find((n2) => n2.id === previewSel.id);
                    if (n) return n;
                }
                if (previewSel) return null; // previewed node is in another scope
                return defaultPreviewId
                    ? flow.nodes.find((n2) => n2.id === defaultPreviewId) || null
                    : null;
            }, [selectedNode, previewSel, scope, flow, defaultPreviewId]);
            // A different element is now displayed (or none) — drop any
            // in-progress rename edit rather than let it re-target.
            React.useEffect(() => { setNameEditing(false); }, [displayNode && displayNode.id]);
            const panelReadOnly = scopeLocked || (!!displayNode && (displayNode.id.indexOf('o:') === 0
                || !!displayNode.data.readOnly || !!displayNode.data.functional || displayNode.data.kind === 'nodedef'));
            // A code node's inputs and definition come from its code, so the
            // panel shows them disabled.
            const panelSlx = !!displayNode && !!displayNode.data.slx;
            const SLX_PANEL_DISABLED = 'Set by the node’s ShadingLanguageX code';
            // A definition card (functional graph or bare nodedef): the
            // Definition panel replaces the plain param-row list for these.
            const isDefinitionCard = !!displayNode && (displayNode.data.functional || displayNode.data.kind === 'nodedef');
            // The definitions-inventory entry backing a definition card:
            // 'g:' cards match by graph membership, 'd:' cards by nodedef
            // name with no implementation graph yet (see js/graph/model.jsx).
            const definitionEntryFor = (node) => {
                if (!parsed || !node) return null;
                const defs = parsed.definitions || [];
                if (node.data.kind === 'nodedef') {
                    return defs.find((e) => e.nodedef === node.data.nodedef && (!e.graphs || !e.graphs.length)) || null;
                }
                return defs.find((e) => e.graphs && e.graphs.indexOf(node.data.name) !== -1) || null;
            };
            const definitionActions = {
                renameDefinition, setDefinitionNode, applyDefinitionMeta,
                addDefinitionInput, removeDefinitionInput, renameDefinitionInput, moveDefinitionInput, moveDefinitionInputTo,
                setDefinitionInputValue, applyDefinitionInputMeta, setDefinitionInputType,
                addDefinitionOutput, removeDefinitionOutput, renameDefinitionOutput, setDefinitionOutputType,
                moveDefinitionOutput, moveDefinitionOutputTo,
                createImplementationGraph, copyLibraryDefinition, openGraph,
            };
            const interfaceActions = { moveInterfacePin, moveInterfacePinTo };

            // Left sidebar's node list: one row per current-scope card, in
            // document order (flow.nodes' own order). kind/type/color read
            // the same fields toFlow/buildScope already put on data.
            const scopeRows = React.useMemo(() => flow.nodes.map((n) => {
                const d = n.data || {};
                const prefix = n.id.slice(0, 2);
                const kind = prefix === 'i:' ? 'input'
                    : prefix === 'o:' ? 'output'
                    : (prefix === 'g:' || prefix === 'd:') ? (d.functional || prefix === 'd:' ? 'def' : 'graph')
                    : 'node';
                const outTypes = (d.outputs || []).map((o) => o.type).filter(Boolean);
                const type = kind === 'input' || kind === 'output' ? (d.type || '')
                    : (d.outputs && d.outputs[0] && d.outputs[0].type) || d.type || '';
                const color = (kind === 'input' || kind === 'output') ? typeColor(type) : getNodeColor(d);
                return {
                    id: n.id, kind, name: n.id.slice(2), category: d.category || '',
                    type, outTypes, color, implGraph: d.implGraph || null,
                };
            }).concat(bdState.map((b) => ({
                id: 'b:' + b.name, kind: 'backdrop', name: b.name, category: 'backdrop', type: '', outTypes: [],
                color: '', implGraph: null, count: b.contains.length, minimized: b.minimized, selected: b.selected,
            }))), [flow.nodes, bdState]);
            // Document-wide search (doc-index.js): built only while the box holds text, then once per document change.
            const docSearching = !!docSearchQuery;
            const docIndex = React.useMemo(() => (docSearching && parsed
                ? graphDocIndex(parsed, { nodedefFor: (g) => resolveNodedefFor(parsed.doc, g) }) : null), [docSearching, parsed, docRev, bdRev]);
            const docSearch = React.useMemo(() => {
                if (!docIndex) return null;
                const res = graphDocSearch(docIndex, docSearchQuery, { scope, typeFilter: scopeListType, filter: searchFilter });
                const color = (r) => (r.kind === 'input' || r.kind === 'output' ? typeColor(r.type)
                    : getNodeColor({ kind: r.kind === 'graph' ? 'nodegraph' : (r.kind === 'def' ? 'nodedef' : r.kind), type: r.type }));
                res.groups.forEach((g) => { g.rows = g.rows.map((r) => Object.assign({}, r, { color: r.kind === 'backdrop' ? '' : color(r) })); });
                return res;
            }, [docIndex, docSearchQuery, scope, scopeListType]);
            const functional = !!(parsed && parsed.functionalGraphs && parsed.functionalGraphs.indexOf(scope) !== -1);
            // This pin's position among its siblings of the same kind, in
            // document child order (== flow.nodes' array order): drives the
            // Interface group's order row for both 'i:' and 'o:' pseudo-nodes.
            const ifacePinPos = (() => {
                if (!displayNode) return null;
                const kind = displayNode.id.indexOf('i:') === 0 ? 'i:' : (displayNode.id.indexOf('o:') === 0 ? 'o:' : null);
                if (!kind) return null;
                const ids = flow.nodes.filter((n) => n.id.indexOf(kind) === 0).map((n) => n.id);
                const idx = ids.indexOf(displayNode.id);
                return idx === -1 ? null : { pos: idx, count: ids.length };
            })();
            const panelInputs = !displayNode ? [] :
                (displayNode.id.indexOf('i:') === 0
                    ? (ifaceLiteralType(displayNode.data.type)
                        ? [{ name: 'value', type: displayNode.data.type,
                             value: displayNode.data.value || '', connected: false,
                             colorspace: displayNode.data.colorspace, colorManaged: displayNode.data.colorManaged,
                             uimin: displayNode.data.uimin, uimax: displayNode.data.uimax,
                             uisoftmin: displayNode.data.uisoftmin, uisoftmax: displayNode.data.uisoftmax,
                             defColorspace: '' }]
                        : [])
                    : (displayNode.data.allInputs || displayNode.data.inputs || []));
            // Group panelInputs by uifolder (item F2.3): ungrouped inputs
            // render first; foldered ones bucket under a collapsible
            // header, preserving first-appearance folder order.
            const panelParamGroups = React.useMemo(() => {
                // Sort by nodedef declaration order (item F3.0) before
                // grouping, on a COPY only — collectPorts' own array order
                // stays untouched (node cards/layout consume it directly).
                const sortedInputs = panelInputs.slice().sort((a, b) => {
                    const ai = a.defIndex === undefined ? Infinity : a.defIndex;
                    const bi = b.defIndex === undefined ? Infinity : b.defIndex;
                    return ai - bi;
                });
                const ungrouped = [];
                const folderOrder = [];
                const byFolder = new Map();
                for (const inp of sortedInputs) {
                    // Advanced-and-unfoldered inputs bucket into a synthetic
                    // trailing "Advanced" folder instead of the ungrouped list.
                    // A real uifolder literally named "Advanced" merges in too.
                    const folder = inp.uifolder || (inp.uiadvanced ? 'Advanced' : '');
                    if (!folder) { ungrouped.push(inp); continue; }
                    if (!byFolder.has(folder)) { byFolder.set(folder, []); folderOrder.push(folder); }
                    byFolder.get(folder).push(inp);
                }
                return {
                    ungrouped,
                    folders: folderOrder.map((name) => ({
                        name, inputs: byFolder.get(name),
                        // Only the synthetic Advanced bucket defaults closed;
                        // normal folders leave this undefined (open).
                        defaultOpen: name === 'Advanced' ? false : undefined,
                    })),
                };
            }, [panelInputs]);
            // Open/closed state per folder name, default expanded (absent
            // reads as open, see `!== false` below). Reset per displayed
            // node so a collapsed folder doesn't leak onto another node.
            const [panelFoldersOpen, setPanelFoldersOpen] = React.useState({});
            // Downstream Connections group: its own boolean (not a
            // reserved panelFoldersOpen key — a real uifolder named
            // "Downstream Connections" would collide), same per-node reset.
            const [downstreamOpen, setDownstreamOpen] = React.useState(true);
            // Interface metadata group (i: nodes only), same per-node reset.
            const [ifaceMetaOpen, setIfaceMetaOpen] = React.useState(true);
            React.useEffect(() => { setPanelFoldersOpen({}); setDownstreamOpen(true); setIfaceMetaOpen(true); }, [displayNode && displayNode.id]);
            // Convert to Node Definition sidebar draft: the proposed root
            // node= name, reseeded from the nodegraph's own name whenever
            // the displayed card changes (same reset trigger as above).
            const [promoteNameDraft, setPromoteNameDraft] = React.useState('');
            React.useEffect(() => {
                if (displayNode) setPromoteNameDraft(defaultDefinitionNodeName(displayNode.data.name));
            }, [displayNode && displayNode.id]);
            // Convert to Node Def panel: closed until the button is pressed.
            const [promoteOpen, setPromoteOpen] = React.useState(false);
            const [promoteGroup, setPromoteGroup] = React.useState('');
            const [promoteDocText, setPromoteDocText] = React.useState('');
            const [promoteLib, setPromoteLib] = React.useState(null);
            const promoteBtnRef = React.useRef(null);
            const promoteNameRef = React.useRef(null);
            React.useEffect(() => {
                setPromoteOpen(false); setPromoteGroup(''); setPromoteDocText('');
            }, [displayNode && displayNode.id]);
            // Library node names and node groups, from the memoized stdlib catalog.
            React.useEffect(() => {
                if (!promoteOpen || promoteLib) return;
                let live = true;
                buildNodeCatalog().then((cat) => {
                    if (!live) return;
                    const groups = [];
                    cat.forEach((c) => { if (c.group && groups.indexOf(c.group) === -1) groups.push(c.group); });
                    setPromoteLib({ nodes: new Set(cat.map((c) => c.category)), groups: groups.sort() });
                }).catch(() => {});
                return () => { live = false; };
            }, [promoteOpen, promoteLib]);
            React.useEffect(() => {
                if (!promoteOpen || !promoteNameRef.current) return;
                promoteNameRef.current.focus();
                promoteNameRef.current.select();
                const panel = promoteNameRef.current.closest('[data-testid="promote-panel"]');
                if (panel && panel.scrollIntoView) panel.scrollIntoView({ block: 'nearest' });
            }, [promoteOpen]);
            const promoteInfo = React.useMemo(() => {
                if (!promoteOpen || !parsed || !displayNode) return null;
                const g = docChild(parsed.doc, displayNode.data.name);
                if (!g) return null;
                const iface = nodegraphInterface(g);
                const name = promoteNameDraft.trim();
                const error = promoteNameError(name, isValidMtlxName, describeInvalidMtlxName);
                const localNodes = new Set((docCatalog || []).map((c) => c.category));
                return {
                    error,
                    warning: error ? '' : promoteShadowWarning(name, promoteLib && promoteLib.nodes, localNodes),
                    names: error ? null : promotionNamesFor(parsed.doc, g, displayNode.data.name, name),
                    summary: promoteInterfaceSummary(iface.inputCount, iface.outputs.map((o) => o.type)),
                };
            }, [promoteOpen, promoteNameDraft, promoteLib, parsed, docRev, docCatalog, displayNode && displayNode.id]);
            const closePromote = (refocus) => {
                setPromoteOpen(false);
                if (refocus) setTimeout(() => { if (promoteBtnRef.current) promoteBtnRef.current.focus(); }, 0);
            };
            const confirmPromote = () => {
                if (!promoteInfo || promoteInfo.error || !displayNode) return;
                promoteNodegraph(displayNode.data.name, promoteNameDraft, { nodegroup: promoteGroup, doc: promoteDocText });
                setPromoteOpen(false);
            };
            // Edges leaving the displayed element — feeds the Downstream
            // Connections group. Empty for o: pseudo-nodes (no outputs)
            // and unconnected nodes, which hides the group entirely.
            const downstreamEdges = React.useMemo(
                () => (displayNode ? flow.edges.filter((e) => e.source === displayNode.id) : []),
                [flow.edges, displayNode]
            );
            const hasUpChain = React.useMemo(() => (displayNode ? graphHasChain(flow.edges, displayNode.id, 'up') : false), [flow.edges, displayNode]);
            // One ParamRow, shared by the ungrouped list and every
            // folder so markup doesn't drift — only called once displayNode
            // is known truthy (both call sites are inside that branch).
            const renderParamRow = (inp) => (
                <ParamRow
                    key={displayNode.id + '/' + inp.name}
                    nodeId={displayNode.id}
                    inp={inp}
                    readOnly={panelReadOnly}
                    disabled={panelSlx ? SLX_PANEL_DISABLED : null}
                    sourceId={inp.connected ? sourceOfInput(displayNode.id, inp.name) : null}
                    onJump={(id) => focusNode(id, true)}
                    onCommit={(v) => applyParamEdit(displayNode.id, inp.name, v)}
                    onLive={panelReadOnly || inp.connected ? undefined : (v) => { tryFastUniformUpdate(displayNode.id, inp.name, v, inp.type); }}
                    onPickFile={(f) => {
                        registerPickedFile(f);
                        applyParamEdit(displayNode.id, inp.name, f.name);
                    }}
                    onSetColorspace={(cs) => applyColorspace(displayNode.id, inp.name, cs, inp.type)}
                />
            );

            // ---- Signature / version picker -------------------------------
            // Every nodedef sharing the category groups into SIGNATURES
            // (distinct type sets) each with its own VERSIONS. Only real
            // nodes are overloaded — pseudo nodes/nodegraphs have neither.
            const panelSigGroups = React.useMemo(() => {
                if (!parsed || !displayNode || displayNode.id.indexOf('n:') !== 0) return null;
                const cat = displayNode.data.category;
                if (!cat) return null;
                const seen = new Set();
                const defs = [];
                for (const def of vecToArray(mxSafe(() => parsed.doc.getMatchingNodeDefs(cat), []))) {
                    const info = nodeDefInfo(def);
                    if (!info.name || seen.has(info.name)) continue;
                    seen.add(info.name);
                    defs.push(info);
                }
                return defs.length ? groupSignatures(defs) : null;
            }, [parsed, displayNode, docRev]);

            // The exact nodedef the node currently RESOLVES to — the
            // explicit nodedef= when pinned, else MaterialX's own
            // resolution (honoring an authored version=) — then its SIGNATURE/VERSION.
            const currentDefName = React.useMemo(() => {
                if (!panelSigGroups) return '';
                const c = scopeContainer();
                const el = c && mxSafe(() => c.getNode(displayNode.id.slice(2)), null);
                if (!el) return '';
                const def = resolveVersionedNodeDef(el, parsed.doc);
                return def ? mxElName(def) : '';
            }, [panelSigGroups, parsed, scope, displayNode, docRev]);
            const currentSigGroup = React.useMemo(() => {
                if (!panelSigGroups || !currentDefName) return null;
                return panelSigGroups.find((g) => g.versions.some((v) => v.name === currentDefName)) || null;
            }, [panelSigGroups, currentDefName]);
            // Show a Signature picker only when the category has more
            // than one signature, a Version picker only when the resolved
            // signature has more than one version — never a single-option dropdown.
            const showSigPicker = !!panelSigGroups && panelSigGroups.length > 1;
            const showVersionPicker = !!currentSigGroup && currentSigGroup.versions.length > 1;

            // Opens the docs dialog for the node the panel is showing, carrying
            // the signature and version it currently resolves to so the docs
            // land on the same one instead of the node's first/default.
            const openNodeDocs = () => {
                if (!displayNode) return;
                const params = [];
                if (currentSigGroup && currentSigGroup.type) {
                    const ins = (displayNode.data.inputs || [])
                        .filter((i) => i.name && i.type)
                        .map((i) => i.name + ':' + i.type)
                        .join(',');
                    params.push('sig=' + encodeURIComponent(
                        currentSigGroup.type + (ins ? '(' + ins + ')' : '')));
                    const cur = currentSigGroup.versions
                        && currentSigGroup.versions.find((v) => v.name === currentDefName);
                    if (cur && cur.version) params.push('ver=' + encodeURIComponent(cur.version));
                }
                const full = nodeDocsUrl(displayNode.data)
                    + (params.length ? '?' + params.join('&') : '');
                showDocsDialog(full, displayNode.data.category);
            };
            const showDocsDialog = (full, label) => {
                setDocsDialog({ hash: full.slice(full.indexOf('#')), fullUrl: full, label });
                setDocsDialogOpen(true);
            };
            // The same dialog for a node category alone (the code view's
            // Ctrl/Cmd+click on a standard library call): a name-only link,
            // which the docs resolve preferring the standard library.
            const openCategoryDocs = (category) => showDocsDialog(nodeDocsUrl({ category }), category);
            // For the ShadingLanguageX nodes' cards (flowOpts), which keep
            // their callbacks between rebuilds.
            const openCategoryDocsRef = React.useRef(openCategoryDocs);
            openCategoryDocsRef.current = openCategoryDocs;

            // Header name editing — only real document elements (nodes,
            // nodegraphs, interface inputs, outputs) can be renamed.
            const nameEditable = !scopeLocked && !selBd && !!displayNode && ['n:', 'g:', 'i:', 'o:'].indexOf(displayNode.id.slice(0, 2)) !== -1;
            const nameIssue = nameEditable ? renameIssue(displayNode.id, nameDraft) : null;
            const startNameEdit = () => {
                if (!nameEditable) return;
                setNameDraft(displayNode.data.name);
                setNameEditing(true);
                setError(null); // don't carry a stale rename error into a fresh edit
            };
            const commitNameEdit = () => {
                const issue = displayNode ? renameIssue(displayNode.id, nameDraft) : null;
                if (displayNode && !issue) {
                    renameElement(displayNode.id, nameDraft);
                    setError(null); // clear any stale unrelated error now that rename succeeded
                }
                // invalid draft: revert silently — the inline icon/message next to
                // the field already show why, no need for the global error banner
                setNameEditing(false);
            };

            // Port-picker popover (item 2) — portaled onto <body> since
            // ancestor `backdrop-blur` establishes a containing block for
            // `position: fixed`, which would land an in-place popover off-target.
            const portPickerPopover = portPicker
                ? <PortPickerPopover portPicker={portPicker} rootRef={portPickerRef} onPick={pickPort} />
                : null;

            // ---- Menu bar contents ------------------------------------
            // Per-session document verbs. Icons only here; Edit below is
            // check-and-shortcut shaped, so each menu stays internally
            // consistent instead of mixing four gutters.
            const fileMenuItems = [
                !IN_VSCODE && {
                    label: 'New Material', icon: 'file-plus', onSelect: guardedNewDocument,
                    title: 'New material (empty document)',
                },
                !IN_VSCODE && {
                    label: 'Open…', icon: 'file-upload',
                    onSelect: () => { if (openInputRef.current) openInputRef.current.click(); },
                    title: 'Open a .mtlx, .mxsl, or .zip, replacing the current session (drag and drop works anywhere on the page)',
                },
                IN_ELECTRON && {
                    label: 'Open Recent…', icon: 'history',
                    disabled: recentsCount === 0,
                    onSelect: () => setRecentsDialogOpen(true),
                    title: recentsCount === 0
                        ? 'No recent documents to open.'
                        : 'Browse and open a recently used document',
                },
                !IN_VSCODE && {
                    label: 'Import…', icon: 'file-import',
                    onSelect: () => { if (importInputRef.current) importInputRef.current.click(); },
                    title: 'Add textures, or more .mtlx documents or .mxsl files to the session without replacing it',
                },
                !IN_VSCODE && {
                    label: 'Presets…', icon: 'presets', onSelect: () => setPresetPickerOpen(true),
                    title: 'Load a preset from the Material Gallery',
                },
                AUTOSAVE_ON && {
                    label: 'Restore Autosaved…', icon: 'restore',
                    disabled: restorableCount === 0,
                    onSelect: () => {
                        const offers = window.MtlxAutosave.offerable(autosaveIdRef.current, prevSessionIdRef.current);
                        if (offers.length) setRestoreOffer(offers);
                        else setStatus('No autosaved sessions to restore.');
                    },
                    title: restorableCount === 0
                        ? 'No autosaved sessions to restore.'
                        : 'Browse and restore a previous editing session recovered from autosave',
                },
                !IN_VSCODE && { separator: true },
                (IN_ELECTRON || IN_VSCODE) && {
                    label: 'Save', icon: 'file-download', keys: graphMenuKeys('save'), disabled: !parsed || docReadOnly,
                    onSelect: () => {
                        if (IN_VSCODE) { if (window.__mtlxRequestGraphSave) window.__mtlxRequestGraphSave(); return; }
                        doSaveInApp(false);
                    },
                    title: docReadOnly ? 'View only: export a copy instead' : 'Save the current document to its file (or choose a location if it has none yet)',
                },
                IN_ELECTRON && {
                    label: 'Save As…', icon: 'file-download', keys: graphMenuKeys('saveAs'), disabled: !parsed || docReadOnly,
                    onSelect: () => doSaveInApp(true),
                    title: docReadOnly ? 'View only: export a copy instead' : 'Save the current document to a new file',
                },
                IN_ELECTRON && {
                    label: window.__MTLX_PLATFORM__ === 'darwin' ? 'Reveal in Finder'
                        : window.__MTLX_PLATFORM__ === 'win32' ? 'Show in Explorer' : 'Show in File Manager',
                    icon: 'folder', onSelect: doRevealDocument,
                    title: 'Reveal the saved document in the system file manager',
                },
                IN_ELECTRON && {
                    label: 'Copy Path', icon: 'clipboard', onSelect: doCopyDocumentPath,
                    title: 'Copy the saved document\'s file path to the clipboard',
                },
                {
                    label: 'Export .mtlx…', icon: 'file-download', disabled: !parsed, onSelect: openExportDialog,
                    title: 'Export the current document as .mtlx or a .zip with textures, edits, connections and layout positions included',
                },
                {
                    label: 'Export Shader Code…', icon: 'file-code', disabled: !parsed, onSelect: openShaderExport,
                    title: 'Generate shader source for a chosen target language (GLSL, OSL, MDL, ...)',
                },
                { separator: true },
                {
                    label: IN_VSCODE ? 'Open Text Editor' : 'View .mtlx XML', icon: 'code', disabled: !parsed,
                    onSelect: openXmlOrTextEditor,
                    title: IN_VSCODE ? 'Open this document\'s text editor beside the Node Graph view'
                        : 'View the raw MaterialX XML for the current document',
                },
                IN_ELECTRON && { separator: true },
                IN_ELECTRON && {
                    label: 'Close Window', icon: 'x', onSelect: () => window.close(),
                    title: 'Close this window',
                },
            ];

            // Group/ungroup mirror the sidebar buttons' own gates, so a row
            // is enabled here exactly when that button would be offered.
            const canGroupSelection = !!parsed && scope === '' && selectedIds.length > 1;
            const canUngroupSelection = !!parsed && scope === '' && selectedIds.length <= 1
                && !!displayNode && displayNode.data.kind === 'nodegraph' && !displayNode.data.functional;

            // Align and distribute icon rows (Edit menu and selection right-click menu): a button is enabled with 2 (align)
            // or 3 (distribute) movable selected cards. The backdrop rule is explained once, in keymap.js 'arrange'.
            const arrangeCount = parsed && !scopeLocked ? graphArrangeCount(flow.nodes, bdHiddenRef.current, arrangeSizeOf, 3) : 0;
            const arrangeButton = (op, icon, name, tip) => ({
                icon, ariaLabel: name, title: name + ': ' + tip,
                disabled: arrangeCount < graphArrangeMin(op), onSelect: () => arrangeSelectionRef.current(op),
            });
            const arrangeRows = [
                { label: 'Align', buttons: [
                    arrangeButton('left', 'layout-align-left', 'Align left', 'line up the left edges of the selected nodes'),
                    arrangeButton('center', 'layout-align-center', 'Align centre', 'line up the selected nodes on a vertical centre line'),
                    arrangeButton('right', 'layout-align-right', 'Align right', 'line up the right edges of the selected nodes'),
                    arrangeButton('top', 'layout-align-top', 'Align top', 'line up the top edges of the selected nodes'),
                    arrangeButton('middle', 'layout-align-middle', 'Align middle', 'line up the selected nodes on a horizontal centre line'),
                    arrangeButton('bottom', 'layout-align-bottom', 'Align bottom', 'line up the bottom edges of the selected nodes'),
                ] },
                { label: 'Distribute', buttons: [
                    arrangeButton('distribute-horizontal', 'layout-distribute-vertical', 'Distribute horizontally',
                        'space three or more selected nodes with equal gaps from left to right'),
                    arrangeButton('distribute-vertical', 'layout-distribute-horizontal', 'Distribute vertically',
                        'space three or more selected nodes with equal gaps from top to bottom'),
                ] },
            ];

            const editMenuItems = [
                { label: 'Undo', icon: 'arrow-back-up', keys: graphMenuKeys('undo'), onSelect: undoDoc, disabled: scopeLocked },
                { label: 'Redo', icon: 'arrow-forward-up', keys: graphMenuKeys('redo'), onSelect: redoDoc, disabled: scopeLocked },
                { separator: true },
                {
                    label: 'Copy', icon: 'copy', keys: graphMenuKeys('copy'), onSelect: () => copyMenuRef.current(),
                    disabled: !parsed || !selectedIds.length || scopeLocked,
                    title: 'Copy the selected nodes (also as MaterialX text on the system clipboard)',
                },
                {
                    label: 'Paste', icon: 'clipboard', keys: graphMenuKeys('paste'), onSelect: () => pasteFromMenuRef.current(),
                    disabled: !parsed || scopeLocked,
                    title: 'Paste copied nodes, or a MaterialX document from the clipboard, into the current scope',
                },
                {
                    label: 'Duplicate', icon: 'copy', keys: graphMenuKeys('duplicate'), onSelect: () => duplicateSelectionRef.current(),
                    disabled: !canDuplicate,
                    title: 'Duplicate the selected nodes next to the originals',
                },
                { separator: true },
                {
                    label: 'Auto Layout', icon: 'reorder', keys: graphMenuKeys('autoLayout'), disabled: !parsed || scopeLocked, onSelect: () => reorganize(),
                    title: 'Re-run the automatic layout once',
                },
                {
                    label: 'Show All Inputs', icon: 'code', checked: globalPorts === 'all', disabled: !parsed,
                    onSelect: () => setAllPorts(globalPorts === 'all' ? 'authored' : 'all'),
                    title: 'Show every input on every node, defaults included, instead of only the set ones',
                },
                { separator: true },
                ...arrangeRows,
                { separator: true },
                {
                    label: 'Group into Nodegraph', icon: 'cube', keys: graphMenuKeys('group'), disabled: !canGroupSelection || scopeLocked,
                    onSelect: encapsulateSelection,
                    title: 'Collapse the selected nodes into a new nodegraph',
                },
                {
                    label: 'Ungroup Nodegraph', icon: 'cube-off', keys: graphMenuKeys('ungroup'), disabled: !canUngroupSelection || scopeLocked,
                    onSelect: () => { if (canUngroupSelection) ungroupNodegraph(displayNode.data.name); },
                    title: 'Dissolve the selected nodegraph back into its nodes, keeping every connection',
                },
                {
                    label: 'Convert to Node Definition', icon: 'cube', disabled: !canUngroupSelection || scopeLocked || panelSlx,
                    onSelect: () => promoteNodegraph(displayNode.data.name, defaultDefinitionNodeName(displayNode.data.name)),
                    title: 'Turn the selected nodegraph into a nodedef plus implementation graph and replace it with an instance',
                },
                {
                    label: 'New Node Definition' + '\u2026', icon: 'plus', disabled: !parsed || scope !== '' || scopeLocked,
                    onSelect: () => { setAddInitialMode('definition'); openAddSearch(); },
                    title: 'Create a nodedef and its implementation nodegraph',
                },
                {
                    label: 'New ShadingLanguageX Node', icon: 'code',
                    disabled: !parsed || scope !== '' || scopeLocked || !slxCompilerAvailable(),
                    onSelect: addSlxNode,
                },
            ];

            const thumbMenu = thumbClientRef.current
                ? thumbClientRef.current.menuState(scope)
                : { checked: false, big: false, disabled: false, title: '' };
            const thumbSizeMenu = thumbClientRef.current
                ? thumbClientRef.current.sizeMenuState()
                : { checked: false, disabled: false };
            const shaderThumbMenu = thumbClientRef.current
                ? thumbClientRef.current.shaderMenuState(scope)
                : { checked: false, disabled: true, title: '' };
            const viewMenuItems = [
                {
                    label: 'Node List', icon: 'list-details', keys: graphMenuKeys('toggleList'), checked: leftOpen,
                    onSelect: () => setLeftOpen((o) => !o),
                },
                {
                    label: 'Search Nodes', icon: 'search', keys: graphMenuKeys('find'), disabled: !parsed,
                    onSelect: () => focusDocSearch(),
                    title: 'Search every node in the document from the node list',
                },
                ...(CODE_VIEW_ON ? [{
                    label: 'ShadingLanguageX', icon: 'code', checked: codeViewOpen,
                    onSelect: () => setCodeViewOpen((o) => !o),
                }] : []),
                {
                    label: 'Node Thumbnails', icon: 'color-swatch', checked: thumbMenu.checked,
                    disabled: !parsed || thumbMenu.disabled,
                    title: thumbMenu.title || 'Show a small preview image on each pattern and data node',
                    onSelect: toggleThumbsMenu,
                },
                {
                    label: 'Large Thumbnails', icon: 'maximize', checked: thumbSizeMenu.checked,
                    disabled: !parsed || thumbSizeMenu.disabled || !thumbMenu.checked,
                    title: thumbMenu.checked ? 'Large (full card width) or small (header corner) previews' : 'Turn on Node Thumbnails first',
                    onSelect: toggleThumbSizeMenu,
                },
                {
                    label: 'Shader Thumbnails', icon: 'sphere', checked: shaderThumbMenu.checked,
                    disabled: !parsed || shaderThumbMenu.disabled,
                    title: shaderThumbMenu.title,
                    onSelect: toggleShaderThumbsMenu,
                },
            ];

            // ---- Context-menu contents ---------------------------------
            // One builder branching on selectedIds, so the single-node and
            // multi-selection menus can never drift. Icons, keys and labels
            // are the Edit menu's own: a command reads the same everywhere.
            const ctxNode = (ctxMenu && ctxMenu.nodeId)
                ? flow.nodes.find((n) => n.id === ctxMenu.nodeId) || null : null;
            const ctxEdge = (ctxMenu && ctxMenu.kind === 'edge')
                ? flow.edges.find((e) => e.id === ctxMenu.edgeId) || null : null;
            // Mirrors the node card's own +/- badge gate (node-component.jsx)
            // so the row appears exactly when that badge does.
            const ctxHasDefaults = !!ctxNode
                && (ctxNode.data.allInputs || []).some((i) => i.authored === false);
            // A definition card (functional graph / bare nodedef) opens docs
            // too, but only when its category is a real stdlib node: a
            // custom-only definition has no docs page to show.
            const canOpenDocs = selectedIds.length <= 1 && !selBd && !!displayNode && !!displayNode.data.category
                && (['node', 'shader', 'material'].indexOf(displayNode.data.kind) !== -1
                    || ((displayNode.data.functional || displayNode.data.kind === 'nodedef')
                        && (catalog || []).some((c) => c.category === displayNode.data.category)));
            // Every edge the Disconnect row would act on: the clicked one plus
            // whatever else is selected.
            const ctxEdgeIds = ctxMenu && ctxMenu.kind === 'edge'
                ? Array.from(new Set(selectedEdgeIds
                    .concat(selectedEdgeId ? [selectedEdgeId] : [])
                    .concat([ctxMenu.edgeId])))
                : [];

            // "Show Thumbnail(s)": one node, or every eligible node of a multi-selection.
            const ctxThumbRow = (() => {
                const c = thumbClientRef.current;
                if (!c) return null;
                const multi = selectedIds.length > 1;
                const ids = multi ? selectedIds : (ctxNode ? [ctxNode.id] : []);
                const elig = ids.filter((id) => {
                    const n = flow.nodes.find((n2) => n2.id === id);
                    return !!(n && n.data && n.data.thumbElig);
                });
                const label = multi ? 'Show Thumbnails' : 'Show Thumbnail';
                if (!elig.length) {
                    return { label, icon: 'color-swatch', keys: graphMenuKeys('toggleThumbs'), disabled: true, title: 'Thumbnails are available for pattern, data, shader and material nodes' };
                }
                const kindOf = (id) => ((flow.nodes.find((n2) => n2.id === id) || {}).data || {}).thumbKind || 'pattern';
                const allOn = elig.every((id) => c.isEnabled(scope, id, true, kindOf(id)));
                return {
                    label, icon: 'color-swatch', keys: graphMenuKeys('toggleThumbs'), checked: allOn, disabled: thumbMenu.disabled,
                    onSelect: () => { toggleThumbsForIds(elig); },
                };
            })();

            // "Large Thumbnail(s)": the size of the shown previews among the selection, session only.
            const ctxSizeRow = (() => {
                const c = thumbClientRef.current;
                if (!c) return null;
                const multi = selectedIds.length > 1;
                const ids = (multi ? selectedIds : (ctxNode ? [ctxNode.id] : [])).filter((id) => {
                    const n = flow.nodes.find((n2) => n2.id === id);
                    return !!(n && n.data && n.data.thumb);
                });
                const label = multi ? 'Large Thumbnails' : 'Large Thumbnail';
                if (!ids.length) return { label, icon: 'maximize', disabled: true, title: 'Only nodes with a thumbnail have a size' };
                const allLarge = ids.every((id) => c.sizeOf(scope, id) === 'large');
                return {
                    label, icon: 'maximize', checked: allLarge,
                    onSelect: () => {
                        c.setSizeOverrides(scope, ids, allLarge ? 'small' : 'large');
                        patchThumbCards();
                    },
                };
            })();

            const ctxBackdropAddRow = { label: 'Add backdrop around selection', icon: 'layout-grid', keys: graphMenuKeys('bdAdd'), disabled: !parsed || scopeLocked,
                onSelect: () => bdAddAroundRef.current() };
            const ctxBackdropRemoveRow = { label: 'Remove backdrop, keep nodes', icon: 'layout-grid', keys: graphMenuKeys('bdRemove'),
                disabled: scopeLocked || !bdState.some((b) => b.contains.some((m) => selectedIds.indexOf('n:' + m) !== -1 || selectedIds.indexOf('g:' + m) !== -1 || selectedId === 'n:' + m || selectedId === 'g:' + m)),
                onSelect: () => bdRemoveForSelectionRef.current() };

            // Select upstream / downstream rows; a direction with no wire is disabled. Shift adds to the selection.
            const ctxChainRows = (seedId) => ['up', 'down'].map((dir) => {
                const sel = seedId ? [seedId] : selectedIds;
                return {
                    label: dir === 'up' ? 'Select upstream' : 'Select downstream', icon: dir === 'up' ? 'arrow-left' : 'arrow-right',
                    title: 'Select the whole chain in this graph. Hold Shift to add it to the current selection',
                    disabled: !sel.some((id) => graphHasChain(flow.edges, id, dir)),
                    onSelect: () => selectChain(dir, seedId, chainShiftRef.current),
                };
            });

            const ctxRowsForNode = () => (selectedIds.length > 1 ? [
                { label: 'Copy', icon: 'copy', keys: graphMenuKeys('copy'), disabled: !parsed || !selectedIds.length,
                    onSelect: () => copyMenuRef.current() },
                { label: 'Paste', icon: 'clipboard', keys: graphMenuKeys('paste'), disabled: !parsed || scopeLocked,
                    onSelect: () => pasteFromMenuRef.current() },
                { label: 'Duplicate', icon: 'copy', keys: graphMenuKeys('duplicate'), disabled: !canDuplicate,
                    onSelect: () => duplicateSelectionRef.current() },
                { label: 'Delete', icon: 'trash', keys: graphMenuKeys('delete'), disabled: !canDelete || scopeLocked,
                    onSelect: () => deleteSelectionRef.current() },
                { separator: true },
                // Disabled rather than omitted: inside a nodegraph the title
                // explains why grouping is unavailable.
                { label: 'Group into Nodegraph', icon: 'cube', keys: graphMenuKeys('group'), disabled: !canGroupSelection || scopeLocked,
                    title: canGroupSelection ? undefined : 'Grouping is only available at the document root',
                    onSelect: encapsulateSelection },
                ctxThumbRow,
                ctxSizeRow,
                { separator: true },
                ctxBackdropAddRow,
                ctxBackdropRemoveRow,
                { separator: true },
                // Only with something to line up, so a mixed selection of one card and a backdrop gets no dead rows.
                ...(arrangeCount >= 2 ? [...arrangeRows, { separator: true }] : []),
                ...ctxChainRows(null),
                { label: 'Frame Selection', icon: 'zoom-in-area', keys: graphMenuKeys('frameSel'),
                    onSelect: () => smartFitView({ nodes: selectedIds.map((id) => ({ id })), duration: 400, padding: 0.3 }) },
            ] : [
                ctxNode && ctxNode.data.kind === 'nodegraph' && {
                    label: 'Open Nodegraph', icon: 'cube',
                    onSelect: () => changeScope(ctxNode.data.name) },
                ctxNode && ctxNode.data.implGraph && {
                    label: 'Explore Node Graph (view only)', icon: 'lock',
                    onSelect: () => openImplGraph(ctxNode.data.implGraph, ctxNode.id) },
                { label: 'Rename…', icon: 'id', disabled: !ctxNode || !nameEditable,
                    onSelect: () => startInlineRename(ctxNode.id) },
                { separator: true },
                { label: 'Copy', icon: 'copy', keys: graphMenuKeys('copy'), disabled: !parsed || !selectedIds.length,
                    onSelect: () => copyMenuRef.current() },
                { label: 'Paste', icon: 'clipboard', keys: graphMenuKeys('paste'), disabled: !parsed || scopeLocked,
                    onSelect: () => pasteFromMenuRef.current() },
                { label: 'Duplicate', icon: 'copy', keys: graphMenuKeys('duplicate'), disabled: !canDuplicate,
                    onSelect: () => duplicateSelectionRef.current() },
                { label: 'Delete', icon: 'trash', keys: graphMenuKeys('delete'), disabled: !canDelete || scopeLocked,
                    onSelect: () => deleteSelectionRef.current() },
                (ctxHasDefaults || canUngroupSelection || !!ctxThumbRow) && { separator: true },
                ctxHasDefaults && {
                    label: 'Show All Inputs', icon: 'code', checked: ctxNode.data.portMode === 'all',
                    onSelect: () => togglePortsRef.current(ctxNode.id) },
                ctxThumbRow,
                ctxSizeRow,
                canUngroupSelection && {
                    label: 'Ungroup Nodegraph', icon: 'cube-off', keys: graphMenuKeys('ungroup'), disabled: scopeLocked,
                    onSelect: () => ungroupNodegraph(displayNode.data.name) },
                canUngroupSelection && {
                    label: 'Convert to Node Definition', icon: 'cube', disabled: scopeLocked || panelSlx,
                    onSelect: () => promoteNodegraph(displayNode.data.name, defaultDefinitionNodeName(displayNode.data.name)) },
                { separator: true },
                ctxBackdropAddRow,
                ctxBackdropRemoveRow,
                { separator: true },
                ...ctxChainRows(ctxNode ? ctxNode.id : null),
                ctxNode && { label: 'Frame Node', icon: 'zoom-in-area', keys: graphMenuKeys('frameSel'),
                    onSelect: () => smartFitView({ nodes: [{ id: ctxNode.id }], duration: 400, padding: 0.4, maxZoom: 1.2 }) },
                canOpenDocs && { label: 'About this Node', icon: 'help', onSelect: openNodeDocs },
            ]);

            const ctxRowsForBackdrop = () => {
                const name = ctxMenu.name;
                const b = bdState.find((q) => q.name === name);
                return [
                    { label: 'Rename', icon: 'id', keys: graphMenuKeys('bdRename'), disabled: scopeLocked, onSelect: () => bdStartRename(name) },
                    { label: 'Edit note', icon: 'file-text', disabled: scopeLocked, onSelect: () => bdFocusNote(name) },
                    { separator: true },
                    { label: 'Select contents', icon: 'focus-2', disabled: !b || !b.contains.length, onSelect: () => bdSelectContents(name) },
                    { label: 'Fit to contents', icon: 'zoom-in-area', disabled: scopeLocked || !b || !b.contains.length, onSelect: () => bdFitToContents(name) },
                    { label: b && b.minimized ? 'Expand' : 'Minimize', icon: b && b.minimized ? 'chevron-down' : 'chevron-up', disabled: scopeLocked,
                        onSelect: () => bdToggleMinimized(name) },
                    { separator: true },
                    { label: 'Delete backdrop, keep nodes', icon: 'trash', keys: graphMenuKeys('delete'), disabled: scopeLocked, onSelect: () => bdRemove([name], false) },
                    { label: 'Delete backdrop and its nodes', icon: 'trash', keys: graphMenuKeys('bdDeleteAll'), disabled: scopeLocked, onSelect: () => bdRemove([name], true) },
                ];
            };

            const ctxRowsForEdge = () => [
                { label: ctxEdgeIds.length > 1 ? 'Disconnect ' + ctxEdgeIds.length + ' Edges' : 'Disconnect',
                    icon: 'plug', keys: graphMenuKeys('delete'), disabled: !ctxEdge || scopeLocked || ctxEdgeIds.every((id) => bdReroutedRef.current.has(id)),
                    // Edge-only by construction: deleteSelectionRef would also
                    // delete selected NODES caught by the same box-select.
                    onSelect: () => {
                        const ids = new Set(ctxEdgeIds);
                        flow.edges.filter((e) => ids.has(e.id) && !bdReroutedRef.current.has(e.id)).forEach(disconnectEdge);
                    } },
                { separator: true },
                { label: 'Select Source Node', icon: 'arrow-left', disabled: !ctxEdge,
                    onSelect: () => focusNode(ctxEdge.source, true) },
                { label: 'Select Target Node', icon: 'arrow-right', disabled: !ctxEdge,
                    onSelect: () => focusNode(ctxEdge.target, true) },
            ];

            const ctxRowsForPane = () => [
                { label: 'Add Node…', icon: 'share', keys: graphMenuKeys('addNode'), disabled: !parsed || scopeLocked,
                    onSelect: () => {
                        addAtPointRef.current = { x: ctxMenu.x, y: ctxMenu.y };
                        openAddSearch();
                    } },
                scope === '' && {
                    label: 'New Node Definition…', icon: 'plus', disabled: !parsed || scopeLocked,
                    onSelect: () => {
                        addAtPointRef.current = { x: ctxMenu.x, y: ctxMenu.y };
                        setAddInitialMode('definition');
                        openAddSearch();
                    } },
                scope === '' && {
                    label: 'New ShadingLanguageX Node', icon: 'code', disabled: !parsed || scopeLocked || !slxCompilerAvailable(),
                    onSelect: () => {
                        addAtPointRef.current = { x: ctxMenu.x, y: ctxMenu.y };
                        addSlxNode();
                    } },
                { label: 'New Backdrop…', icon: 'layout-grid', disabled: !parsed || scopeLocked,
                    onSelect: () => bdAddAround({ x: ctxMenu.x, y: ctxMenu.y }) },
                { label: 'Paste', icon: 'clipboard', keys: graphMenuKeys('paste'), disabled: !parsed || scopeLocked,
                    onSelect: () => pasteFromMenuRef.current() },
                scope !== '' && {
                    label: 'Add Interface Input/Output…', icon: 'plus', disabled: !parsed || scopeLocked,
                    onSelect: () => {
                        addAtPointRef.current = { x: ctxMenu.x, y: ctxMenu.y };
                        openAddSearch();
                    } },
                { separator: true },
                { label: 'Auto Layout', icon: 'reorder', keys: graphMenuKeys('autoLayout'), disabled: !parsed || scopeLocked,
                    onSelect: () => reorganize() },
                { label: 'Show All Inputs', icon: 'code', checked: globalPorts === 'all', disabled: !parsed,
                    onSelect: () => setAllPorts(globalPorts === 'all' ? 'authored' : 'all') },
                { label: 'Fit Graph in View', icon: 'zoom-in-area', keys: graphMenuKeys('fitAll'), disabled: !parsed,
                    onSelect: () => smartFitView({ padding: 0.15, duration: 350 }) },
                scope !== '' && { separator: true },
                scope !== '' && {
                    label: 'Exit Nodegraph', icon: 'chevrons-left', keys: graphMenuKeys('goUp'),
                    onSelect: goUpScope },
                { separator: true },
                { label: 'Undo', icon: 'arrow-back-up', keys: graphMenuKeys('undo'), onSelect: undoDoc, disabled: scopeLocked },
                { label: 'Redo', icon: 'arrow-forward-up', keys: graphMenuKeys('redo'), onSelect: redoDoc, disabled: scopeLocked },
            ];

            const ctxMenuItems = !ctxMenu ? []
                : (ctxMenu.kind === 'edge' ? ctxRowsForEdge()
                    : ctxMenu.kind === 'backdrop' ? ctxRowsForBackdrop()
                    : ctxMenu.kind === 'pane' ? ctxRowsForPane() : ctxRowsForNode());

            return (
                <div
                    ref={panelRef}
                    className="absolute inset-0 bg-graph-canvas overflow-hidden flex flex-col"
                    // Locks the cursor/selection for the whole panel during a
                    // sidebar drag so a fast pointer move (leaving the thin
                    // handle strip) doesn't flicker the cursor or select text.
                    style={sidebarDragging ? { cursor: 'col-resize', userSelect: 'none' } : undefined}
                >
                    {/* Menu bar and canvas+sidebar body row below are real
                        flex children; only dialogs and full-editor overlays
                        further down stay absolutely positioned on top. */}
                    <div ref={toolbarBarRef} className="gtb-bar flex-none grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-2 px-2 py-1.5 bg-chrome border-b border-line">
                        {/* Top-left cluster: the File and Edit menus, plus
                            the undo/redo pair that stays out of them, the
                            way Word keeps those on the toolbar too. */}
                        <div ref={topLeftRowRef} className="flex items-center gap-1.5 flex-nowrap w-full min-w-0">
                            {/* File > Open / File > Import need real inputs: a
                                menu row cannot be the <label> the old toolbar
                                button was, so each row clicks one by ref. */}
                            {!IN_VSCODE && (
                                <input
                                    ref={openInputRef}
                                    type="file"
                                    multiple
                                    accept=".mtlx,.mxsl,.zip"
                                    className="hidden"
                                    onChange={onPickFiles}
                                />
                            )}
                            {!IN_VSCODE && (
                                <input
                                    ref={importInputRef}
                                    type="file"
                                    multiple
                                    accept={'.mtlx,.mxsl,.zip,' + window.textureAccept()}
                                    className="hidden"
                                    onChange={onPickImportFiles}
                                />
                            )}
                            <MtlxMenuBar className="shrink-0">
                                <MtlxMenu label="File" items={fileMenuItems} title="Document actions" />
                                <MtlxMenu label="Edit" items={editMenuItems} title="Editing actions" />
                                <MtlxMenu label="View" items={viewMenuItems} title="View options" />
                            </MtlxMenuBar>
                            <div className="w-px h-5 bg-line shrink-0" aria-hidden="true" />
                            {/* Icon-only on purpose: these two are also in
                                the Edit menu, so the bar carries the fast
                                path and the menu carries the discoverability. */}
                            <button
                                onClick={undoDoc}
                                title={'Undo (' + graphMenuKeys('undo') + ')'}
                                aria-label="Undo"
                                className={BTN_MENUBAR}
                            >
                                <MtlxIcon name="arrow-back-up" className="w-3.5 h-3.5" />
                            </button>
                            <button
                                onClick={redoDoc}
                                title={'Redo (' + graphMenuKeys('redo') + ')'}
                                aria-label="Redo"
                                className={BTN_MENUBAR}
                            >
                                <MtlxIcon name="arrow-forward-up" className="w-3.5 h-3.5" />
                            </button>
                            <div className="w-px h-5 bg-line shrink-0" aria-hidden="true" />
                            <button
                                onClick={openXmlOrTextEditor}
                                disabled={!parsed}
                                title={IN_VSCODE ? 'Open Text Editor' : 'View .mtlx XML'}
                                aria-label={IN_VSCODE ? 'Open Text Editor' : 'View .mtlx XML'}
                                className={BTN_MENUBAR + (parsed ? '' : ' opacity-50 cursor-not-allowed')}
                            >
                                <MtlxIcon name="code" className="w-3.5 h-3.5" />
                            </button>
                            {!IN_VSCODE && !IN_ELECTRON && mtlxVersionList.length > 1 && (
                                <React.Fragment>
                                    <div className="w-px h-5 bg-line shrink-0" aria-hidden="true" />
                                    <MtlxMenu
                                        label={graphVersion}
                                        title="MaterialX version used to read, check and preview this document"
                                        ariaLabel="MaterialX version"
                                        minWidth={144}
                                        items={mtlxVersionList.map((v) => ({
                                            label: v,
                                            icon: v === graphVersion ? 'check' : null,
                                            disabled: busy || (v !== mtlxDefaultVer && versionAvail[v] !== true && v !== graphVersion),
                                            title: (v !== mtlxDefaultVer && versionAvail[v] === false) ? 'MaterialX ' + v + ' is not available in this build.' : undefined,
                                            onSelect: () => { switchGraphVersion(v); },
                                        }))}
                                    />
                                </React.Fragment>
                            )}
                        </div>

                        {/* Column 2: the breadcrumb. The side columns are
                            equal-width (minmax(0,1fr)), so this stays dead
                            centre no matter what the clusters contain, and items-start keeps it on the bar's top row when a cluster wraps. */}
                        {parsed ? (
                            <div className="gtb-crumb flex items-center h-7 min-w-0">
                                <div className="text-[11px] font-sans text-fg-muted max-w-full truncate">
                                    <button className="hover:text-fg-soft underline decoration-dotted" onClick={goUpScope}>
                                        {/* A docs-page implementation handoff (scopeOriginRef.returnHash)
                                            makes this scope's "up" action a page navigation back to
                                            Node Specs, not a step up the document — label it that way. */}
                                        {(scopeOriginRef.current && scopeOriginRef.current.graph === scope && scopeOriginRef.current.returnHash)
                                            ? 'Back to Node Specs' : parsed.label}
                                    </button>
                                    {docReadOnly && (
                                        <span
                                            title={'View only: material from ' + (docReadOnlySource || 'a scene')}
                                            className="inline-flex items-center align-middle ml-1.5 px-1 rounded text-[10px] font-medium text-warning bg-warning-hue/10 border border-warning-hue/40"
                                        >
                                            View only
                                        </span>
                                    )}
                                    {scope && <span className="inline-flex items-center align-middle text-fg-subtle mx-1"><MtlxIcon name="chevron-right" className="w-3 h-3" /></span>}
                                    {scope && <span className="text-accent-fg-strong">{scope}</span>}
                                    {scope && scopeLocked && !docReadOnly && <span className="text-warning"> (library, view only)</span>}
                                </div>
                            </div>
                        ) : <div />}

                        {/* Top-right cluster: document picker, view toggles,
                            add-node, fullscreen. Width now comes from the
                            menu bar's grid column; the bar is opaque chrome, so no pointer-events guard is needed. */}
                        {/* Also moves React Flow's attribution tag left of
                            the MiniMap, bottom-aligned with it, instead of
                            underneath it (kept, not hidden: see below). */}
                        <style>{'.gtb-collapsed .gtb-label { display: none !important; } .gtb-wrap { flex-wrap: wrap !important; } '
                            + '.gtb-bar.gtb-stack { grid-template-columns: minmax(0, 1fr) !important; row-gap: 4px; } .gtb-stack .gtb-crumb { justify-content: flex-start; } '
                            + '.mtlx-graph-editor-canvas .react-flow__node-backdrop { pointer-events: none !important; } '
                            + '.mtlx-graph-editor-canvas .react-flow__node-backdrop .mtlx-bd-header, .mtlx-graph-editor-canvas .react-flow__node-backdrop .react-flow__resize-control { pointer-events: auto; } '
                            + '.mtlx-graph-editor-canvas .react-flow__node[data-hover-glow] > div:first-child { box-shadow: 0 0 0 4px rgb(var(--mtlx-graph-node-selected) / calc(89 / 255)) !important; } '
                            + '.mtlx-graph-editor-canvas .react-flow__edge.mtlx-edge-insert .react-flow__edge-path { stroke: rgb(var(--mtlx-graph-edge-draft)) !important; stroke-width: 3.5px !important; } '
                            + '.mtlx-graph-editor-canvas [data-bd-hover-slot][data-hover-peek] { display: inline-flex !important; } '
                            + '.mtlx-graph-editor-canvas [data-bd-hover-slot]::after { content: attr(data-hover-peek); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } '
                            + '.mtlx-graph-editor-canvas .react-flow__attribution { margin: 0 ' + (minimapMarginRight + 200 + 8) + 'px 8px 0 !important; }'}</style>
                        <div ref={topRightClusterRef} className="flex items-center gap-1.5 flex-nowrap justify-end min-w-0">
                            {mtlxPaths.length > 1 && (
                                <MtlxSelect
                                    value={chosenMtlx || ''}
                                    options={mtlxPaths}
                                    placeholder={'Pick a .mtlx…'}
                                    onChange={(path) => confirmReplace(true, () => { setChosenMtlx(path); loadDocument(path); })}
                                    defValue={null}
                                    title="Which .mtlx document to display"
                                    size="md"
                                    className="max-w-[10rem] md:max-w-[28rem] shrink-0"
                                />
                            )}
                            {/* What stays out of the menus: the canvas verbs
                                you reach for constantly, and the controls
                                whose visible state is itself information. */}
                            {parsed && (
                                <button
                                    onClick={openAddSearch}
                                    disabled={scopeLocked}
                                    aria-label="Add Node"
                                    title={scopeLocked ? 'View only' : 'Add a node from the standard library (shortcut: ' + graphKeysLabel('addNode') + ')'}
                                    className={BTN_MENUBAR + (scopeLocked ? ' opacity-50 cursor-not-allowed' : '')}
                                >
                                    <MtlxIcon name="share" className="w-3.5 h-3.5" />
                                    <span className="gtb-label">Add Node</span>
                                    <span className="gtb-label inline-block text-[9px] text-fg-subtle border border-line-strong rounded px-1 leading-tight">{graphMenuKeys('addNode')}</span>
                                </button>
                            )}
                            {parsed && (
                                <button
                                    onClick={() => deleteSelectionRef.current()}
                                    disabled={!canDelete || scopeLocked}
                                    aria-label="Delete Nodes"
                                    title={scopeLocked ? 'View only' : canDelete
                                        ? 'Delete the selected node(s) and disconnect the selected edge(s) (Del)'
                                        : 'Select nodes or edges to delete'}
                                    className={BTN_MENUBAR + ((canDelete && !scopeLocked) ? '' : ' opacity-50 cursor-not-allowed')}
                                >
                                    <MtlxIcon name="trash" className="w-3.5 h-3.5" />
                                    <span className="gtb-label">Delete Nodes</span>
                                    <span className="gtb-label inline-block text-[9px] text-fg-subtle border border-line-strong rounded px-1 leading-tight">{graphMenuKeys('delete')}</span>
                                </button>
                            )}
                            {parsed && (
                                <button
                                    onClick={() => setValidateOpen(true)}
                                    aria-label="Validate"
                                    title="Run the MaterialX library's document validation"
                                    /* Borderless at rest like the rest of the bar, but a
                                       validation result keeps its coloured edge: that
                                       edge is the status, not decoration. */
                                    className={'h-7 inline-flex items-center gap-1 text-[11px] px-2 rounded border bg-transparent hover:bg-hover/80 transition-colors whitespace-nowrap shrink-0 '
                                        + (validateStatus && validateStatus.kind === 'valid'
                                            ? 'border-success-hue/60 text-success-text'
                                            : validateStatus && validateStatus.kind === 'invalid'
                                                ? 'border-error-hue/60 text-error-text'
                                                : 'border-transparent text-fg-secondary hover:border-line-strong')}
                                >
                                    <MtlxIcon name={validateStatus && validateStatus.kind === 'valid' ? 'check'
                                        : validateStatus && validateStatus.kind === 'invalid' ? 'x' : 'copy-check'}
                                        className="w-3.5 h-3.5" />
                                    <span className="gtb-label">Validate</span>
                                </button>
                            )}
                            <button
                                onClick={() => setHelpOpen(true)}
                                title="Help & Keybinds"
                                aria-label="Help"
                                className={BTN_MENUBAR}
                            >
                                <MtlxIcon name="help" className="w-3.5 h-3.5" />
                                <span className="gtb-label">Help</span>
                            </button>
                            <button
                                onClick={() => toggleFullscreen(panelRef.current)}
                                title={isFullscreen ? 'Exit full screen (Esc)' : 'View full screen'}
                                aria-label={isFullscreen ? 'Exit' : 'Fullscreen'}
                                className={'h-7 inline-flex items-center gap-1.5 text-[11px] px-2 rounded border transition-colors whitespace-nowrap shrink-0 '
                                    + (isFullscreen
                                        ? 'mtlx-fill-accent-translucent border-accent-base text-on-accent mtlx-fill-accent-translucent-hover'
                                        : 'bg-transparent border-transparent text-fg-secondary hover:bg-hover/80 hover:border-line-strong')}
                            >
                                <MtlxIcon name="maximize" className="w-3.5 h-3.5" />
                                <span className="gtb-label">{isFullscreen ? 'Exit' : 'Fullscreen'}</span>
                            </button>
                        </div>
                    </div>
                    <div className="relative flex-1 min-h-0 flex">
                        {parsed && CODE_VIEW_ON && codeViewOpen && (
                            <SlxCodeView
                                node={slxNodeScope}
                                code={slxCodeShown.code}
                                modified={slxCodeShown.code != null && slxCodeShown.baseline != null && slxCodeShown.code !== slxCodeShown.baseline}
                                stale={slxCodeShown.stale}
                                busy={slxCodeShown.busy}
                                message={slxCodeShown.message}
                                library={slxLibrary}
                                onCodeChange={slxNodeScope ? onSlxNodeCodeChange : onSlxCodeChange}
                                onCompile={slxNodeScope ? compileSlxNodeFromCodeView : compileFromCodeView}
                                onDecompile={slxNodeScope ? decompileSlxNodeToCodeView : decompileToCodeView}
                                onCollapse={() => setCodeViewOpen(false)}
                                onOpenNodeDocs={openCategoryDocs}
                                canvasRef={canvasHostRef}
                                editorRef={slxEditorRef}
                            />
                        )}
                        {parsed && leftOpen && (
                        <React.Fragment>
                            <aside
                                style={{ width: leftWidth }}
                                className="flex-none flex flex-col bg-surface-raised/95 border-r border-line-strong overflow-hidden font-mono">
                                <ScopeList
                                    rows={scopeRows}
                                    scope={scope}
                                    functional={functional}
                                    selectedIds={bdPeek && bdPeek.id === selectedId && selectedIds.indexOf(selectedId) === -1 ? selectedIds.concat(selectedId) : selectedIds}
                                    query={scopeListQuery}
                                    setQuery={setScopeListQuery}
                                    typeFilter={scopeListType}
                                    setTypeFilter={setScopeListType}
                                    sortKey={scopeListSort}
                                    setSortKey={setScopeListSort}
                                    sortDir={scopeListDir}
                                    setSortDir={setScopeListDir}
                                    onSelect={(id) => {
                                        if (id.indexOf('b:') === 0) { bdSelectOnly(id.slice(2)); setParamsOpen(true); panIntoViewIfNeeded(id); return; }
                                        focusNode(id, true); notifyHostSelection(id);
                                    }}
                                    elsewhere={docSearch}
                                    onReveal={(rowScope, id) => {
                                        revealCard({ scope: rowScope, id }, 'frame');
                                        if (id.indexOf('b:') !== 0) notifyHostSelection(id, rowScope);
                                    }}
                                    onExpand={expandReveal}
                                    onHover={setHoverGlow}
                                    searchRef={docSearchInputRef}
                                    searchHint={graphMenuKeys('find')}
                                    onOpen={(name) => changeScope(name)}
                                    onOpenImpl={(implGraph, id) => openImplGraph(implGraph, id)}
                                    onCollapse={() => setLeftOpen(false)}
                                />
                                <MtlxTypeLegend
                                    embedded
                                    types={legendTypes}
                                    displayTypes={legendDisplayTypes}
                                    open={legendOpen}
                                    showAll={legendShowAll}
                                    setOpen={setLegendOpen}
                                    setShowAll={setLegendShowAll}
                                    nodeCount={flow.nodes.length}
                                    connectionCount={flow.edges.length}
                                    showCounts={!!parsed}
                                />
                            </aside>
                            <div
                                onMouseDown={onLeftHandleMouseDown}
                                title="Drag to resize"
                                className={'flex-none w-1.5 cursor-col-resize transition-colors '
                                    + (leftDragging ? 'bg-accent-base/70' : 'bg-transparent hover:bg-accent-base/50')}
                            />
                        </React.Fragment>
                        )}
                        {/* One contextmenu suppression point for the whole
                            canvas: React Flow only preventDefaults when
                            panOnDrag includes button 2, and ours is [1]. As an
                            ancestor of the pane it also covers the background
                            svg, the minimap and the attribution link, which
                            none of the four callbacks below fire on. The params
                            sidebar is a SIBLING, so its inputs keep the native
                            menu. */}
                        <div className="flex-1 min-w-0 flex flex-col">
                        <div ref={canvasHostRef} className="mtlx-graph-editor-canvas relative flex-1 min-w-0 min-h-0"
                            onPointerMove={(e) => { lastPointerRef.current = { x: e.clientX, y: e.clientY }; }}
                            onPointerDownCapture={onCanvasPointerDownCapture}
                            onMouseDownCapture={onCanvasPointerDownCapture}
                            onContextMenu={(e) => e.preventDefault()}>
                            <div className="absolute inset-0">
                                <ReactFlowComp
                                    key={graphKey}
                                    nodes={rfNodes}
                                    edges={rfEdges}
                                    nodeTypes={NODE_TYPES}
                                    onInit={(inst) => { rfInstRef.current = inst; fitViewSoon({ padding: 0.15 }); }}
                                    onNodesChange={onNodesChange}
                                    onEdgesChange={onEdgesChange}
                                    onSelectionStart={onSelectionStart}
                                    onSelectionEnd={onSelectionEnd}
                                    onMoveStart={thumbActivity}
                                    onMove={thumbActivity}
                                    onMoveEnd={thumbCanvasIdle}
                                    onNodeDragStart={onNodeDragStart}
                                    onNodeDrag={onNodeDragLive}
                                    onSelectionDrag={onSelectionDragLive}
                                    onSelectionDragStart={onSelectionDragStart}
                                    onNodeDragStop={onNodeDragStopMoved}
                                    onSelectionDragStop={onSelectionDragStopMoved}
                                    onNodeDoubleClick={onNodeDoubleClick}
                                    onNodeContextMenu={onNodeContextMenu}
                                    onSelectionContextMenu={onSelectionContextMenu}
                                    onEdgeContextMenu={onEdgeContextMenu}
                                    onPaneContextMenu={onPaneContextMenu}
                                    onNodeClick={onNodeClick}
                                    onEdgeClick={onEdgeClick}
                                    onPaneClick={onPaneClick}
                                    onConnect={onConnect}
                                    onConnectStart={onConnectStart}
                                    onConnectEnd={onConnectEnd}
                                    isValidConnection={isValidConnection}
                                    connectionRadius={24}
                                    connectionLineStyle={{ stroke: MtlxTheme.get('graph-edge-draft'), strokeWidth: 1.5 }}
                                    onEdgeUpdate={onEdgeUpdate}
                                    onEdgeUpdateStart={onEdgeUpdateStart}
                                    onEdgeUpdateEnd={onEdgeUpdateEnd}
                                    // slightly enlarged (default 10) so the updater's grab zone covers the occupied port's dot+halo area now that connected handles are click-through (see index.html's .mtlx-handle-connected rule)
                                    edgeUpdaterRadius={12}
                                    minZoom={0.05}
                                    zoomOnDoubleClick={false}
                                    nodesConnectable={!scopeLocked}
                                    nodesDraggable={!scopeLocked}
                                    elementsSelectable={true}
                                    deleteKeyCode={null}
                                    panOnDrag={[1]}
                                    selectionOnDrag={true}
                                    selectionMode={(RF.SelectionMode && RF.SelectionMode.Partial) || 'partial'}
                                    selectionKeyCode={null}
                                    // Node clicks with Shift/Ctrl are handled by the canvas capture listener; this only
                                    // keeps Ctrl+box selection additive, as before.
                                    multiSelectionKeyCode={['Meta', 'Control']}
                                    // React Flow's MIT text doesn't require on-screen credit, but
                                    // the bundle asks non-Pro users to keep it, so it stays visible
                                    // (repositioned, not hidden; see the style tag above).
                                    proOptions={{ account: '', hideAttribution: false }}
                                >
                                    <RfStoreBridge storeRef={rfStoreRef} />
                                    <GraphZoomLevel />
                                    <Background color={MtlxTheme.get('graph-grid')} gap={18} size={1.5} />
                                    {/* Zoom + fit controls: a custom cluster docked
                                        to the TOP of the Types window instead of
                                        React Flow's own bottom-left <Controls>. */}
                                    {/* Hidden below the compact-mode threshold (no
                                        room; would sit under the overlay params panel),
                                        and whenever minimapBlocked says there's no room even in wide mode. */}
                                    {!narrow && minimapOpen && !minimapBlocked && (
                                        <MiniMap
                                            pannable zoomable
                                            position="bottom-right"
                                            nodeColor={(n) => (n.type === 'backdrop' ? (n.data.color ? backdropsCssColor(n.data.color, 0.45) : MtlxTheme.rgba('accent-fg', 0.3)) : getNodeColor(n.data))}
                                            nodeStrokeColor={MtlxTheme.get('graph-minimap-stroke')}
                                            maskColor={minimapMaskColor()}
                                            // Sits LEFT of the preview panel while
                                            // open, sliding to the corner when
                                            // collapsed. Explicit width/height make this a KNOWN box for fixed-arithmetic sizing.
                                            style={{
                                                background: MtlxTheme.var('graph-minimap-bg'),
                                                width: 200,
                                                height: 150,
                                                marginRight: minimapMarginRight,
                                                marginBottom: 8, // aligns with the Types window's bottom-2 (8px)
                                                transition: 'margin-right 200ms ease',
                                            }}
                                        />
                                    )}
                                    {/* Minimize button, pinned to the MiniMap's
                                        corner via <Panel>. marginRight = minimapMarginRight+4;
                                        marginBottom = 8+150-24-4 = 130 (see below). */}
                                    {!narrow && minimapOpen && !minimapBlocked && (
                                        <Panel
                                            position="bottom-right"
                                            style={{
                                                marginRight: minimapMarginRight + 4,
                                                marginBottom: 130, // 8 + 150 - 24 - 4, see comment above
                                                transition: 'margin-right 200ms ease',
                                            }}
                                        >
                                            <button
                                                onClick={() => setMinimapOpen(false)}
                                                title="Minimize the minimap"
                                                className="w-6 h-6 flex items-center justify-center rounded bg-hud/70 text-hud-fg hover:bg-hud-hover hover:text-hud-fg-strong transition-colors"
                                            ><MtlxIcon name="minus" className="w-3.5 h-3.5" /></button>
                                        </Panel>
                                    )}
                                    {/* Collapsed pill: shown instead of the MiniMap
                                        when minimized/blocked/narrow. Never hidden
                                        outright (disabled instead, else no way back after a stale minimapOpen=false). */}
                                    {(narrow || !minimapOpen || minimapBlocked) && (
                                        <Panel
                                            position="bottom-right"
                                            style={{
                                                marginRight: pillMarginRight,
                                                marginBottom: 8,
                                                transition: 'margin-right 200ms ease',
                                            }}
                                        >
                                            <button
                                                ref={pillRef}
                                                onClick={() => { if (!narrow && !minimapBlocked) setMinimapOpen(true); }}
                                                disabled={narrow || minimapBlocked}
                                                title={(narrow || minimapBlocked) ? 'Not enough room for the minimap' : 'Restore the minimap'}
                                                className={BTN_TOOLBAR + ((narrow || minimapBlocked) ? ' opacity-50 cursor-not-allowed' : '')}
                                            >
                                                <MtlxIcon name="plus" className="w-3.5 h-3.5" />
                                                <span className="ml-0.5">Map</span>
                                            </button>
                                        </Panel>
                                    )}
                                </ReactFlowComp>
                            </div>

                            {/* View-only notice: inset strip above the HUD, which
                                sits below its measured height (hudTop); min-w-0
                                lets the text wrap instead of overflowing. */}
                            {(scopeLocked || upgradeNotice) && (
                                <div ref={lockBannerRef} className="absolute top-2 left-2 right-2 z-20 flex flex-col gap-1.5">
                            {scopeLocked && (
                                <div className="flex flex-wrap items-center justify-center gap-2 px-3 py-1.5 bg-warning-bg/30 border border-warning-border/50 rounded-md text-[11px] text-warning-text backdrop-blur">
                                    <MtlxIcon name="lock" className="w-3.5 h-3.5 shrink-0" />
                                    {docReadOnly ? (
                                        <>
                                            <span className="min-w-0">
                                                {'View only: material from ' + (docReadOnlySource || 'a scene') + '. Export .mtlx to save an editable copy.'}
                                            </span>
                                            <button
                                                onClick={openExportDialog}
                                                className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium bg-warning-bg/70 hover:bg-warning-bg text-warning-text-strong transition-colors"
                                            >
                                                Export .mtlx
                                            </button>
                                            {!IN_VSCODE && (
                                                <button
                                                    onClick={reopenAsCopy}
                                                    title="Load an editable copy (unsaved until you save it)"
                                                    className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium bg-warning-bg/70 hover:bg-warning-bg text-warning-text-strong transition-colors"
                                                >
                                                    Reopen as copy
                                                </button>
                                            )}
                                        </>
                                    ) : (
                                        <span className="min-w-0">View only: {scope} is part of the standard library and cannot be edited.</span>
                                    )}
                                </div>
                            )}
                            {upgradeNotice && (
                                <div role="status" className="flex flex-wrap items-center justify-center gap-2 px-3 py-1.5 bg-chrome/80 border border-line-strong/50 rounded-md text-[11px] text-fg-secondary backdrop-blur">
                                    <MtlxIcon name="info-circle" className="w-3.5 h-3.5 shrink-0" />
                                    <span className="min-w-0">
                                        {'Opened as MaterialX ' + upgradeNotice.from + ' and upgraded to ' + upgradeNotice.to + ' in the editor. '
                                            + (IN_VSCODE ? 'Editing or saving writes ' + upgradeNotice.to + ' to the file.' : 'Saving or exporting writes ' + upgradeNotice.to + '.')}
                                    </span>
                                    <button
                                        onClick={() => { upgradeDismissedRef.current = true; setUpgradeNotice(null); }}
                                        className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium bg-hover/70 hover:bg-hover text-fg transition-colors"
                                    >
                                        Dismiss
                                    </button>
                                </div>
                            )}
                                </div>
                            )}

                            {/* Top-left HUD, one anchored column: the scope select
                                and the Leave pill share the first row (Leave wraps
                                under the select when narrow), Explore beneath, then
                                the collapsed code view's pill; it stops short of
                                the top-right Preview Panel pill. */}
                            {parsed && (!leftOpen || scopeOptions.length > 0 || scope || (CODE_VIEW_ON && !codeViewOpen)) && (
                                <div className={'absolute left-2 z-30 flex flex-col items-start gap-1.5 ' + (paramsOpen ? 'max-w-[calc(100%_-_1rem)]' : 'max-w-[calc(100%_-_9rem)]')} style={{ top: hudTop }}>
                                    {(scopeOptions.length > 0 || scope) && (
                                    <div className="flex flex-wrap items-center gap-1.5 max-w-full min-w-0">
                                    {/* Each item shrinks from its content width down to
                                        a basis before the row wraps; names truncate. */}
                                    {scopeOptions.length > 0 && (
                                        <div className="flex flex-[1_1_10rem] max-w-max min-w-0">
                                        <MtlxSelect
                                            value={scope}
                                            options={scopeOptions}
                                            emptyOption="(document root)"
                                            onChange={changeScope}
                                            defValue={null}
                                            // Keyboard shortcuts like Backspace must go back to
                                            // the canvas, not the control, once a scope is picked.
                                            commitFocus="none"
                                            title="Scope: the document root, or step inside a nodegraph"
                                            size="md"
                                            font="mono"
                                            className="w-full max-w-[20rem] min-w-0"
                                            popWidth={320}
                                            // Full name per option, so a truncated
                                            // row (long graph names) still has a tooltip.
                                            titles={Object.fromEntries(scopeOptions.map((o) => [o.value, o.label]))}
                                        />
                                        </div>
                                    )}
                                    {/* Same go-up action as Backspace. */}
                                    {scope && (
                                        <div className="flex flex-[1_1_8rem] max-w-max min-w-0">
                                        <button
                                            onClick={goUpScope}
                                            title={'Leave ' + scope + ' (' + graphMenuKeys('goUp') + ')'}
                                            className={HUD_PILL + ' w-full min-w-0'}
                                        >
                                            <MtlxIcon name="arrow-left" className="w-3.5 h-3.5 shrink-0" />
                                            <span className="truncate max-w-[14rem]">Leave {scope}</span>
                                        </button>
                                        </div>
                                    )}
                                    </div>
                                    )}
                                    {!leftOpen && (
                                        <button
                                            onClick={() => setLeftOpen(true)}
                                            title="Show the node list (L)"
                                            className={HUD_PILL}
                                        >
                                            <span>Explore Nodegraph</span>
                                            <MtlxIcon name="chevrons-right" className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                    {CODE_VIEW_ON && !codeViewOpen && (
                                        <button
                                            onClick={() => setCodeViewOpen(true)}
                                            title="Show the ShadingLanguageX code panel"
                                            className={HUD_PILL}
                                        >
                                            <span>ShadingLanguageX</span>
                                            <MtlxIcon name="chevrons-right" className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                </div>
                            )}

                            {/* Error banner, centered along the top */}
                            {error && (
                                <div className={'absolute left-1/2 -translate-x-1/2 z-30 max-w-[min(42rem,85%)] bg-error-bg/90 border border-error-border/60 text-error-text text-sm rounded-lg px-4 py-2.5 break-words shadow-lg'} style={{ top: hudTop }}>
                                    {error}
                                </div>
                            )}

                            {/* Types window (bottom left): zoom/fit cluster docked
                                above the type-color legend card (or its chip), in
                                one flex column so it rides up/down with legendShowAll. */}
                            <div className="absolute bottom-2 left-2 z-30 flex flex-col items-start gap-1.5">
                                {thumbProgress && (
                                    <div role="status" data-mtlx-thumb-pill
                                        className="h-6 inline-flex items-center gap-1.5 text-[11px] px-2 rounded-lg border border-hud-line/50 bg-hud/70 backdrop-blur text-hud-fg whitespace-nowrap pointer-events-none">
                                        <span className="w-1.5 h-1.5 rounded-full bg-accent-fill animate-pulse" />
                                        Rendering Thumbnails {thumbProgress.done}/{thumbProgress.total}
                                    </div>
                                )}
                                <div className="flex items-center gap-0.5 bg-control/80 backdrop-blur border border-line-strong rounded-lg p-0.5">
                                    <button
                                        onClick={() => { const inst = rfInstRef.current; if (inst) inst.zoomOut({ duration: 150 }); }}
                                        title="Zoom out"
                                        className="w-6 h-6 flex items-center justify-center rounded text-fg-secondary hover:bg-hover hover:text-fg transition-colors"
                                    ><MtlxIcon name="zoom-out" className="w-3.5 h-3.5" /></button>
                                    <button
                                        onClick={() => { const inst = rfInstRef.current; if (inst) inst.zoomIn({ duration: 150 }); }}
                                        title="Zoom in"
                                        className="w-6 h-6 flex items-center justify-center rounded text-fg-secondary hover:bg-hover hover:text-fg transition-colors"
                                    ><MtlxIcon name="zoom-in" className="w-3.5 h-3.5" /></button>
                                    <button
                                        onClick={() => fitViewSoon({ padding: 0.15, duration: 350 })}
                                        title="Fit view (F)"
                                        className="w-6 h-6 flex items-center justify-center rounded text-fg-secondary hover:bg-hover hover:text-fg transition-colors"
                                    ><MtlxIcon name="zoom-in-area" className="w-3.5 h-3.5" /></button>
                                </div>
                                {/* Wrapped so the geometry effect above can
                                    measure legendBoxRef regardless of which branch
                                    (open card or chip) is currently rendered inside.
                                    Only when the sidebar is closed: open, it's
                                    embedded there instead (see the <aside> above). */}
                                {!leftOpen && (
                                <div ref={legendBoxRef}>
                                    <MtlxTypeLegend
                                        types={legendTypes}
                                        displayTypes={legendDisplayTypes}
                                        open={legendOpen}
                                        showAll={legendShowAll}
                                        setOpen={setLegendOpen}
                                        setShowAll={setLegendShowAll}
                                        nodeCount={flow.nodes.length}
                                        connectionCount={flow.edges.length}
                                        showCounts={!!parsed}
                                    />
                                </div>
                                )}
                            </div>

                            {/* Top-right corner, directly under the menu bar
                                (item 3): moved off the canvas's bottom-right,
                                so it no longer occludes the Map pill there. */}
                            {parsed && !paramsOpen && (
                            <button
                                onClick={() => setParamsOpen(true)}
                                title="Expand the preview panel"
                                className={HUD_PILL + ' absolute right-2 z-30'}
                                style={{ top: hudTop }}
                            >
                                <MtlxIcon name="chevrons-left" className="w-3.5 h-3.5" />
                                <span>Preview Panel</span>
                            </button>
                            )}
                        </div>
                        <GraphBottomPanel
                            issues={parsed && window.MtlxGraphDiagnostics ? allIssues : null}
                            tab={bottomTab}
                            onTab={setBottomTabPersist}
                            onReveal={(i) => revealCard({ scope: i.scope, id: i.id }, 'frame')}
                            versions={mtlxVersionList.filter((v) => v !== graphVersion && versionLoadable(v))}
                            versionsPending={mtlxVersionList.some((v) => v !== mtlxDefaultVer && versionAvail[v] === undefined)}
                            docVersion={graphVersion}
                            compat={parsed ? compat : null}
                            target={checkTarget}
                            onTarget={setCheckTargetPersist}
                            disclaimerHtml={DISCLAIMER_HTML}
                            bleedLeft={!!parsed && (leftOpen || (CODE_VIEW_ON && codeViewOpen))}
                            bleedRight={!!parsed && paramsOpen}
                        />
                        </div>
                        {parsed && paramsOpen && (
                        <React.Fragment>
                        {/* Sidebar resize handle: a thin strip flush against
                            the aside's left edge (hidden while collapsed,
                            since there's nothing to resize then). */}
                        <div
                            onMouseDown={onSidebarHandleMouseDown}
                            title="Drag to resize"
                            className={'flex-none w-1.5 cursor-col-resize transition-colors '
                                + (sidebarDragging ? 'bg-accent-base/70' : 'bg-transparent hover:bg-accent-base/50')}
                        />
                        <aside data-panel-node={displayNode ? displayNode.id : undefined}
                            style={{ width: sidebarWidth }}
                            className="flex-none max-w-[70%] flex flex-col bg-surface-raised/95 border-l border-line-strong overflow-hidden font-mono">
                            {/* The preview target on a shaderball — same
                                render pipeline as the docs page. Re-renders
                                on every committed param edit and target change. */}
                            <GraphNodePreview parsed={parsed} target={previewTarget} docRev={docRev} fileMap={fileMap} viewRef={previewViewRef} busyRef={previewBusyRef} active={active} onError={onPreviewError}
                                overlay={
                                    <button
                                        onClick={() => setPinnedTarget(pinnedTarget ? null : previewTarget)}
                                        title={pinnedTarget
                                            ? 'Preview is pinned to this node, click to unpin and follow the selection again'
                                            : 'Pin the preview to this node, it stays put regardless of what you select next'}
                                        className={'absolute top-1 left-1 z-10 w-6 h-6 flex items-center justify-center rounded-full border backdrop-blur transition-colors '
                                            + (pinnedTarget
                                                ? 'mtlx-fill-accent-translucent border-accent-base text-on-accent mtlx-fill-accent-translucent-hover'
                                                : 'bg-hud/70 border-hud-line text-hud-fg hover:bg-hud-hover/80')}
                                    >
                                        <MtlxIcon name={pinnedTarget ? 'pin-filled' : 'pin'} className="w-3.5 h-3.5" />
                                    </button>
                                }
                                controlSlots={(labeled) => ({
                                    docColorspace: (
                                        // size="sm" matches the geometry select just below
                                        // it in the strip (h-6 / 24px), so both dropdowns
                                        // read as one control family.
                                        <MtlxSelect
                                            key="docColorspace"
                                            value={docColorspace}
                                            options={COLORSPACES}
                                            emptyOption="(doc colorspace)"
                                            defValue={null}
                                            onChange={(v) => {
                                                setDocColorspace(v);
                                                if (v) mxSafe(() => { parsed.doc.setColorSpace(v); return true; }, false);
                                                else mxRemoveAttr(parsed.doc, 'colorspace');
                                                setDocRev((r) => r + 1);
                                                markDirty();
                                            }}
                                            commitFocus="none"
                                            title="MaterialX Document Colorspace"
                                            icon="palette"
                                            size="sm"
                                            block
                                            className="flex-1 min-w-0"
                                        />
                                    ),
                                    // Graph and viewer are always in sync in the extension
                                    // (one opened .mtlx file), so this cross-view handoff
                                    // doesn't apply under VS Code.
                                    sendToViewer: !IN_VSCODE ? (
                                        <button
                                            key="sendToViewer"
                                            onClick={sendToViewer}
                                            title="Open in Material Viewer"
                                            className="h-6 inline-flex items-center text-[11px] px-2 rounded border transition-colors bg-control/80 border-line-strong text-fg-secondary hover:bg-hover/80"
                                        >
                                            <MtlxIcon name="transfer" className="w-3.5 h-3.5" />
                                            <span className="ml-1.5 whitespace-nowrap">Send to Viewer</span>
                                        </button>
                                    ) : null,
                                    // Moved from the panel header (item F2.2): last control
                                    // in row 1, sized to match the row's other icon buttons.
                                    collapse: (
                                        <button
                                            key="collapse"
                                            onClick={() => setParamsOpen(false)}
                                            title="Collapse the preview panel"
                                            className="flex-none w-6 h-6 flex items-center justify-center rounded text-fg-secondary hover:text-fg hover:bg-hover/80 transition-colors"
                                        >
                                            <MtlxIcon name="chevrons-right" className="w-4 h-4" />
                                        </button>
                                    ),
                                })}
                            />
                            <div className="flex flex-col border-b border-line bg-chrome/70">
                                {/* Top Row: Color dot, Name, and docs button (collapse
                                    now lives in the preview strip's row 1). */}
                                {/* Same height with or without the About this Node button:
                                    28px button + 16px padding + the 1px border-b that
                                    border-box min-height counts. */}
                                <div className="flex items-center gap-2 px-3 py-2 min-h-[45px] border-b border-line-subtle">
                                    {scopeLocked && (
                                        <span className="flex-none" title="View only">
                                            <MtlxIcon name="lock" className="w-3.5 h-3.5 text-warning" />
                                        </span>
                                    )}
                                    {selectedIds.length > 1 ? (
                                        <span className="w-2 h-2 rounded-full flex-none bg-accent-fg" />
                                    ) : selBd ? (
                                        <span className="w-2 h-2 rounded-full flex-none bg-fg-faint" />
                                    ) : displayNode ? (
                                        <span className="w-2 h-2 rounded-full flex-none"
                                            style={{ background: getNodeColor(displayNode.data) }} />
                                    ) : (
                                        <span className="w-2 h-2 rounded-full flex-none bg-fg-faint" />
                                    )}
                                    {selectedIds.length <= 1 && nameEditable && nameEditing ? (
                                        <div className="relative flex-1 min-w-0">
                                            <input
                                                autoFocus
                                                spellCheck={false}
                                                onFocus={(e) => e.target.select()}
                                                className={'w-full text-[13px] font-semibold font-mono py-0.5 bg-surface-sunken border rounded text-fg focus:outline-none '
                                                    + (nameIssue ? 'pl-1 pr-6 border-error-hue' : 'px-1 border-line-strong')}
                                                title={nameIssue || ''}
                                                value={nameDraft}
                                                onChange={(e) => setNameDraft(e.target.value)}
                                                onBlur={commitNameEdit}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter') {
                                                        const issue = renameIssue(displayNode.id, nameDraft);
                                                        if (!issue) commitNameEdit();
                                                        // invalid: swallow the Enter and stay in edit mode —
                                                        // the inline icon/message below already show why
                                                    } else if (e.key === 'Escape') {
                                                        setNameDraft(displayNode.data.name);
                                                        setNameEditing(false);
                                                    }
                                                }}
                                            />
                                            {nameIssue && (
                                                <MtlxIcon name="x" className="w-3.5 h-3.5 text-error-hue pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2" />
                                            )}
                                        </div>
                                    ) : (
                                        <div
                                            className={'text-[13px] font-semibold text-fg truncate font-mono flex-1'
                                                + (selectedIds.length <= 1 && nameEditable ? ' cursor-text hover:text-fg-strong' : '')}
                                            title={selectedIds.length <= 1 && nameEditable ? 'Click to rename' : undefined}
                                            onClick={selectedIds.length <= 1 && nameEditable ? startNameEdit : undefined}
                                        >
                                            {selectedIds.length > 1
                                                ? selectedIds.length + ' nodes selected'
                                                : (selBd ? selBd.name : displayNode ? displayNode.data.name : 'Preview')}
                                        </div>
                                    )}
                                    {canOpenDocs && (
                                        <button
                                            onClick={openNodeDocs}
                                            title={'Open the documentation for "' + displayNode.data.category + '"'}
                                            className={BTN_TOOLBAR + ' ml-auto font-sans'}
                                        >
                                            <MtlxIcon name="help" className="w-3.5 h-3.5" />
                                            <span>About this Node</span>
                                        </button>
                                    )}
                                </div>

                                {nameEditing && nameIssue && (
                                    <div className="mx-3 mb-1.5 -mt-1 px-2 py-1 rounded border border-error-border/60 bg-error-bg/60 text-error-text text-[11px]">{nameIssue}</div>
                                )}

                                <div className={'overflow-hidden' + (isDefinitionCard ? '' : ' pb-1.5')}>
                                    {selBd ? (
                                        <div className="flex items-center gap-2 px-3 py-1">
                                            <div className="text-[10px] text-fg-subtle truncate font-mono flex-1">backdrop</div>
                                        </div>
                                    ) : selectedIds.length <= 1 && displayNode ? (
                                        <div className="flex items-center gap-2 px-3 py-1">
                                            <div className="text-[10px] text-fg-subtle truncate font-mono flex-1">
                                                {displayNode.data.category}{displayNode.data.type ? ' : ' + displayNode.data.type : ''}
                                            </div>

                                            {(displayNode.data.lib || displayNode.data.group) && (
                                                <div
                                                    className="flex-none px-1 py-0.5 rounded text-[8px] leading-none font-mono bg-surface-sunken/50 border border-line text-fg-muted tracking-wide"
                                                    title="Library / Group"
                                                >
                                                    {[displayNode.data.lib, displayNode.data.group].filter(Boolean).join('/')}
                                                </div>
                                            )}
                                        </div>
                                    ) : null}

                                    {/* Signature row: switch to a different
                                        TYPE signature, shown only when the
                                        category has more than one; swatch-led, with an input summary when types are ambiguous. */}
                                    {selectedIds.length <= 1 && !selBd && displayNode && showSigPicker ? (
                                        <div className="flex items-center gap-2 px-3 py-1">
                                            <span
                                                className="flex-none text-[9px] text-fg-subtle"
                                                title="This category has several signatures (distinct input/output type sets)"
                                            >sig</span>
                                            <MtlxSelect
                                                className="flex-1 min-w-0"
                                                block
                                                align="left"
                                                size="sm"
                                                variant="sidebar"
                                                font="mono"
                                                theme={{ fontSize: '10px' }}
                                                defValue={null}
                                                title="Switch this node to another signature: inputs keeping their name, type and a customized value survive (wires included); the rest, including untouched defaults, follow the new signature"
                                                value={currentSigGroup ? currentSigGroup.key : ''}
                                                onChange={(key) => {
                                                    const g = panelSigGroups.find((g2) => g2.key === key);
                                                    if (g) applySignature(displayNode.id, g);
                                                }}
                                                options={(currentSigGroup ? [] : [{ value: '', label: '(unresolved)' }]).concat(panelSigGroups.map((g) => ({
                                                    value: g.key,
                                                    label: (g.outLabel || g.type || '?')
                                                        + (g.ambiguous && g.inSummary ? ' (' + g.inSummary + ')' : ''),
                                                    title: g.full,
                                                    dot: typeColor(g.type),
                                                })))}
                                            />
                                        </div>
                                    ) : null}

                                    {/* Version row: switch to a different
                                        VERSION of the CURRENT signature (same
                                        ports, defaults may differ); shown only when more than one exists. */}
                                    {selectedIds.length <= 1 && !selBd && displayNode && showVersionPicker ? (
                                        <div className="flex items-center gap-2 px-3 py-1">
                                            <span
                                                className="flex-none text-[9px] text-fg-subtle"
                                                title="This signature has several versions"
                                            >ver</span>
                                            <MtlxSelect
                                                className="flex-1 min-w-0"
                                                block
                                                align="left"
                                                size="sm"
                                                variant="sidebar"
                                                font="mono"
                                                theme={{ fontSize: '10px' }}
                                                defValue={null}
                                                title="Switch this node to another version. Ports are identical, only defaults may differ"
                                                value={currentDefName}
                                                onChange={(name) => {
                                                    const v = currentSigGroup.versions.find((v2) => v2.name === name);
                                                    if (v) applyVersion(displayNode.id, v);
                                                }}
                                                options={currentSigGroup.versions.map((v) => ({
                                                    value: v.name,
                                                    label: (v.version || '?') + (v.isDefaultVersion ? ' (default)' : ''),
                                                }))}
                                            />
                                        </div>
                                    ) : null}
                                </div>
                            </div>
                            <div className={'flex-1 min-h-0 overflow-y-auto custom-scrollbar py-1' + (isDefinitionCard ? ' px-0 [scrollbar-gutter:auto]' : ' px-2.5')}>
                                {selBd ? (
                                    <BackdropPanel
                                        bd={selBd}
                                        locked={scopeLocked}
                                        renameIssue={bdRenameIssue}
                                        onRename={(o, n) => bdCommitRename(o, n, true)}
                                        onEdit={bdEdit}
                                        docRef={bdDocFieldRef}
                                        onSelectContents={bdSelectContents}
                                    />
                                ) : selectedIds.length > 1 ? (
                                    <div className="text-[11px] text-fg-muted py-2 space-y-1.5">
                                        <div>{selectedIds.length} nodes selected.</div>
                                        <div className="text-fg-subtle">
                                            {graphMenuKeys('copy', { both: true })} to copy {'·'} {graphMenuKeys('paste', { both: true })} to paste {'·'} {graphMenuKeys('group', { both: true })} to encapsulate {'·'} {graphMenuKeys('delete')} removes them all.
                                        </div>
                                        {scope === '' && (
                                            <button
                                                onClick={encapsulateSelection}
                                                title="Collapse the selected nodes into a new nodegraph"
                                                className="h-7 text-[11px] px-2 rounded border bg-control/80 border-line-strong text-fg-secondary hover:bg-hover/80 transition-colors"
                                            >
                                                Encapsulate into nodegraph ({graphMenuKeys('group')})
                                            </button>
                                        )}
                                    </div>
                                ) : displayNode ? [
                                    // Definition panel: replaces the plain
                                    // param-row list for a functional-graph
                                    // or bare-nodedef card (see js/graph/definition-panel.jsx).
                                    isDefinitionCard && (
                                        <div key="definition" className="-mt-1">
                                            <DefinitionPanel
                                                parsed={parsed}
                                                docRev={docRev}
                                                entry={definitionEntryFor(displayNode)}
                                                readOnly={!displayNode.data.nodedefLocal || scopeLocked}
                                                actions={definitionActions}
                                            />
                                        </div>
                                    ),
                                    // Ungroup (inverse of Ctrl+G) — only for a
                                    // single selected nodegraph at the document
                                    // root, same gate as the keybind.
                                    canUngroupSelection && (
                                        <div key="ungroup" className="py-1.5 space-y-1.5">
                                            <div className="grid grid-cols-2 gap-1.5">
                                                <button
                                                    onClick={() => ungroupNodegraph(displayNode.data.name)}
                                                    title="Dissolve this nodegraph back into its nodes, keeping every connection"
                                                    className="w-full min-w-0 h-7 text-[11px] px-1 whitespace-nowrap rounded border bg-control/80 border-line-strong text-fg-secondary hover:bg-hover/80 transition-colors"
                                                >
                                                    Ungroup ({graphMenuKeys('ungroup')})
                                                </button>
                                                {/* A code node's interior comes from its code: converting is disabled, as in the menus. */}
                                                <div className={'min-w-0' + (panelSlx ? ' cursor-not-allowed' : '')}
                                                    title={panelSlx ? SLX_PANEL_DISABLED : undefined}>
                                                <button
                                                    ref={promoteBtnRef}
                                                    aria-pressed={promoteOpen && !panelSlx}
                                                    aria-expanded={promoteOpen && !panelSlx}
                                                    onClick={() => (promoteOpen ? closePromote(false) : setPromoteOpen(true))}
                                                    disabled={panelSlx}
                                                    title={panelSlx ? undefined : 'Turn this nodegraph into a nodedef plus implementation graph and replace it with an instance'}
                                                    className={'block w-full min-w-0 h-7 text-[11px] px-1 whitespace-nowrap rounded border transition-colors disabled:opacity-50 disabled:pointer-events-none '
                                                        + (promoteOpen && !panelSlx
                                                            ? 'mtlx-fill-accent-translucent border-accent-base text-on-accent mtlx-fill-accent-translucent-hover'
                                                            : 'bg-control/80 border-line-strong text-fg-secondary hover:bg-hover/80')}
                                                >
                                                    Convert to Node Def
                                                </button>
                                                </div>
                                            </div>
                                            {promoteOpen && promoteInfo && !panelSlx && (
                                                <div data-testid="promote-panel" className="rounded border border-line-strong bg-surface-sunken/60 p-2 space-y-2">
                                                    <div className="space-y-1">
                                                        <label htmlFor="promote-name" className="block text-[10px] text-fg-subtle">Node name</label>
                                                        <input
                                                            id="promote-name"
                                                            ref={promoteNameRef}
                                                            className={'w-full min-w-0 px-1.5 py-0.5 placeholder-fg-subtle bg-surface-sunken border rounded text-[11px] font-mono text-fg-soft focus:outline-none '
                                                                + (promoteInfo.error ? 'border-error-hue/60 focus:border-error-hue' : 'border-line-strong focus:border-accent-base')}
                                                            value={promoteNameDraft}
                                                            placeholder="node name"
                                                            spellCheck={false}
                                                            aria-invalid={!!promoteInfo.error}
                                                            onChange={(e) => setPromoteNameDraft(e.target.value)}
                                                            onKeyDown={(e) => {
                                                                if (e.key === 'Enter') { e.preventDefault(); confirmPromote(); }
                                                                else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePromote(true); }
                                                            }}
                                                        />
                                                        {promoteInfo.error && (
                                                            <div data-testid="promote-error" className="text-[10px] leading-snug text-error-text">{promoteInfo.error}</div>
                                                        )}
                                                        {promoteInfo.warning && (
                                                            <div data-testid="promote-warning" className="text-[10px] leading-snug text-warning-text">{promoteInfo.warning}</div>
                                                        )}
                                                    </div>
                                                    {promoteInfo.names && (
                                                        <div data-testid="promote-preview" className="rounded border border-line bg-surface-raised px-1.5 py-1 space-y-0.5 text-[10px] font-mono">
                                                            <div className="text-[9px] text-fg-subtle font-sans">Will create</div>
                                                            <div className="flex gap-1.5"><span className="flex-none w-10 text-fg-subtle">def</span><span data-testid="promote-nd" className="min-w-0 break-all text-fg-soft">{promoteInfo.names.ndName}</span></div>
                                                            <div className="flex gap-1.5"><span className="flex-none w-10 text-fg-subtle">graph</span><span data-testid="promote-ng" className="min-w-0 break-all text-fg-soft">{promoteInfo.names.ngName}</span></div>
                                                            <div className="flex gap-1.5"><span className="flex-none w-10 text-fg-subtle">node</span><span data-testid="promote-inst" className="min-w-0 break-all text-fg-soft">{promoteInfo.names.instName}</span></div>
                                                        </div>
                                                    )}
                                                    <div className="space-y-1">
                                                        <div className="text-[10px] text-fg-subtle">Node group (optional)</div>
                                                        <MtlxSelect
                                                            block
                                                            align="left"
                                                            size="sm"
                                                            variant="sidebar"
                                                            font="mono"
                                                            theme={{ fontSize: '10px' }}
                                                            defValue=""
                                                            ariaLabel="Node group"
                                                            value={promoteGroup}
                                                            onChange={setPromoteGroup}
                                                            options={[{ value: '', label: 'None' }].concat(((promoteLib && promoteLib.groups) || []).map((gr) => ({ value: gr, label: gr })))}
                                                        />
                                                    </div>
                                                    <div className="space-y-1">
                                                        <label htmlFor="promote-doc" className="block text-[10px] text-fg-subtle">Description (optional)</label>
                                                        <textarea
                                                            id="promote-doc"
                                                            rows={2}
                                                            className="block w-full px-1.5 py-0.5 placeholder-fg-subtle bg-surface-sunken border border-line-strong rounded text-[11px] font-mono text-fg-soft focus:border-accent-base focus:outline-none resize-none custom-scrollbar"
                                                            value={promoteDocText}
                                                            placeholder="What does this node do?"
                                                            spellCheck={false}
                                                            onChange={(e) => setPromoteDocText(e.target.value)}
                                                            onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePromote(true); } }}
                                                        />
                                                    </div>
                                                    <div data-testid="promote-summary" className="text-[10px] text-fg-muted">{promoteInfo.summary}</div>
                                                    <div className="flex items-center gap-2">
                                                        <button
                                                            data-testid="promote-confirm"
                                                            onClick={confirmPromote}
                                                            disabled={!!promoteInfo.error}
                                                            className="h-7 text-[11px] px-2.5 rounded border mtlx-fill-accent-translucent border-accent-base text-on-accent mtlx-fill-accent-translucent-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                                        >Convert</button>
                                                        <button
                                                            data-testid="promote-cancel"
                                                            onClick={() => closePromote(true)}
                                                            className="h-7 text-[11px] px-2.5 rounded border bg-control/80 border-line-strong text-fg-secondary hover:bg-hover/80 transition-colors"
                                                        >Cancel</button>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    ),
                                    // Interface metadata: an order row for both 'i:' and 'o:'
                                    // pseudo-nodes, plus uiname/uifolder/uimin/uimax/uiadvanced
                                    // for 'i:' nodes only (that metadata lives on inputs).
                                    (displayNode.id.indexOf('i:') === 0 || displayNode.id.indexOf('o:') === 0) && (
                                        <div key="ifacemeta" className="-mt-1">
                                            <button
                                                type="button"
                                                onClick={() => setIfaceMetaOpen((o) => !o)}
                                                className={GROUP_HEADER_CLASS}
                                            >
                                                <MtlxIcon name={ifaceMetaOpen ? 'chevron-down' : 'chevron-right'} className="flex-none w-3.5 h-3.5 text-fg-subtle" />
                                                <span className="truncate">Interface</span>
                                            </button>
                                            {ifaceMetaOpen && (
                                                <div className="pt-1.5 space-y-1.5">
                                                    {ifacePinPos && (() => {
                                                        const isOutput = displayNode.id.indexOf('o:') === 0;
                                                        const pinReadOnly = scopeLocked || (isOutput
                                                            ? (() => { const o = ifaceOwner(); return !!o && o.local === false; })()
                                                            : !!displayNode.data.readOnly);
                                                        return (
                                                            <div className="flex items-center gap-1.5">
                                                                <span className="w-24 flex-none text-[10px] text-fg-subtle font-mono truncate">order</span>
                                                                <MoveStack
                                                                    upDisabled={pinReadOnly || ifacePinPos.pos === 0}
                                                                    downDisabled={pinReadOnly || ifacePinPos.pos === ifacePinPos.count - 1}
                                                                    onUp={() => interfaceActions.moveInterfacePin(displayNode.id, -1)}
                                                                    onDown={() => interfaceActions.moveInterfacePin(displayNode.id, 1)}
                                                                />
                                                                <span className="text-[10px] text-fg-subtle font-mono">{ifacePinPos.pos + 1} of {ifacePinPos.count}</span>
                                                            </div>
                                                        );
                                                    })()}
                                                    {displayNode.id.indexOf('i:') === 0 && (
                                                        <React.Fragment>
                                                            <div className="flex items-center gap-1.5">
                                                                <span className="w-24 flex-none text-[10px] text-fg-subtle font-mono truncate">uiname</span>
                                                                <IfaceMetaField
                                                                    value={displayNode.data.uiname}
                                                                    placeholder="(none)"
                                                                    readOnly={displayNode.data.readOnly}
                                                                    onCommit={(v) => applyInterfaceMeta(displayNode.id, { uiname: v })}
                                                                />
                                                            </div>
                                                            <div className="flex items-center gap-1.5">
                                                                <span className="w-24 flex-none text-[10px] text-fg-subtle font-mono truncate">uifolder</span>
                                                                <IfaceMetaField
                                                                    value={displayNode.data.uifolder}
                                                                    placeholder="(none)"
                                                                    readOnly={displayNode.data.readOnly}
                                                                    onCommit={(v) => applyInterfaceMeta(displayNode.id, { uifolder: v })}
                                                                />
                                                            </div>
                                                            {ifaceNumericType(displayNode.data.type) && (
                                                                <div className="flex items-center gap-1.5">
                                                                    <span className="w-24 flex-none text-[10px] text-fg-subtle font-mono truncate">uimin</span>
                                                                    <IfaceMetaField
                                                                        value={displayNode.data.uimin}
                                                                        placeholder="(none)"
                                                                        readOnly={displayNode.data.readOnly}
                                                                        onCommit={(v) => applyInterfaceMeta(displayNode.id, { uimin: v })}
                                                                    />
                                                                </div>
                                                            )}
                                                            {ifaceNumericType(displayNode.data.type) && (
                                                                <div className="flex items-center gap-1.5">
                                                                    <span className="w-24 flex-none text-[10px] text-fg-subtle font-mono truncate">uimax</span>
                                                                    <IfaceMetaField
                                                                        value={displayNode.data.uimax}
                                                                        placeholder="(none)"
                                                                        readOnly={displayNode.data.readOnly}
                                                                        onCommit={(v) => applyInterfaceMeta(displayNode.id, { uimax: v })}
                                                                    />
                                                                </div>
                                                            )}
                                                            <label className="flex items-center gap-1.5 text-[10px] text-fg-subtle font-mono">
                                                                <input
                                                                    type="checkbox"
                                                                    className="h-3.5 w-3.5 accent-accent-base"
                                                                    checked={!!displayNode.data.uiadvanced}
                                                                    disabled={!!displayNode.data.readOnly}
                                                                    onChange={(e) => applyInterfaceMeta(displayNode.id, { uiadvanced: e.target.checked })}
                                                                />
                                                                uiadvanced
                                                            </label>
                                                        </React.Fragment>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    ),
                                    !isDefinitionCard && !panelInputs.length && (
                                        <div key="none" className="text-[11px] text-fg-subtle py-2">This node has no parameters.</div>
                                    ),
                                    !isDefinitionCard && panelParamGroups.ungrouped.map(renderParamRow).concat(
                                        panelParamGroups.folders.map((f, fi) => {
                                            const open = Object.prototype.hasOwnProperty.call(panelFoldersOpen, f.name)
                                                ? panelFoldersOpen[f.name] : f.defaultOpen !== false;
                                            // The first group sits flush at the panel top: -mt-1
                                            // cancels the scroll body's py-1 so its rule reads as
                                            // the panel's own edge, not a floating band.
                                            const lead = (fi === 0 && !panelParamGroups.ungrouped.length) ? '-mt-1' : 'mt-2';
                                            return (
                                                <div key={'folder:' + f.name} className={lead}>
                                                    <button
                                                        type="button"
                                                        onClick={() => setPanelFoldersOpen((prev) => Object.assign({}, prev, { [f.name]: !open }))}
                                                        className={GROUP_HEADER_CLASS}
                                                    >
                                                        <MtlxIcon name={open ? 'chevron-down' : 'chevron-right'} className="flex-none w-3.5 h-3.5 text-fg-subtle" />
                                                        <span className="truncate">{f.name}</span>
                                                    </button>
                                                    {open && <div className="pt-1.5">{f.inputs.map(renderParamRow)}</div>}
                                                </div>
                                            );
                                        })
                                    ),
                                    // Select the whole chain feeding or fed by this element (Shift adds to the selection).
                                    (hasUpChain || downstreamEdges.length > 0) && (
                                        <div key="chain" className="mt-2 flex items-center gap-1.5">
                                            <button type="button" disabled={!hasUpChain} onClick={(e) => selectChain('up', displayNode.id, e.shiftKey)}
                                                title="Select every node feeding this one in this graph. Hold Shift to add to the current selection"
                                                className={PILL_PAGE_SM}>
                                                <MtlxIcon name="arrow-left" className="w-3 h-3" />Select upstream
                                            </button>
                                            <button type="button" disabled={downstreamEdges.length === 0} onClick={(e) => selectChain('down', displayNode.id, e.shiftKey)}
                                                title="Select every node fed by this one in this graph. Hold Shift to add to the current selection"
                                                className={PILL_PAGE_SM}>
                                                <MtlxIcon name="arrow-right" className="w-3 h-3" />Select downstream
                                            </button>
                                        </div>
                                    ),
                                    // Downstream Connections: links to the
                                    // nodes this element's outputs feed —
                                    // the directional mirror of ParamRow's
                                    // "from …" parent links. Hidden when
                                    // nothing is connected downstream.
                                    downstreamEdges.length > 0 && (
                                        <div key="downstream" className="mt-2">
                                            <button
                                                type="button"
                                                onClick={() => setDownstreamOpen((o) => !o)}
                                                className={GROUP_HEADER_CLASS}
                                            >
                                                <MtlxIcon name={downstreamOpen ? 'chevron-down' : 'chevron-right'} className="flex-none w-3.5 h-3.5 text-fg-subtle" />
                                                <span className="truncate">Downstream Connections</span>
                                                <span className="ml-auto flex-none text-[9px] text-fg-subtle normal-case tracking-normal">{downstreamEdges.length}</span>
                                            </button>
                                            {downstreamOpen && <div className="pt-1.5">{downstreamEdges.map((e) => {
                                                const outName = e.sourceHandle.slice(4);
                                                const inName = e.targetHandle.slice(3);
                                                const multiOut = ((displayNode.data.outputs) || []).length > 1;
                                                return (
                                                    <div key={e.id} className="pl-5 py-0.5 flex items-center gap-1.5">
                                                        <span className="w-2 h-2 rounded-full flex-none" style={{ background: typeColor(e.type) }} />
                                                        <button
                                                            onClick={() => focusNode(e.target, true)}
                                                            title="Select and show the node this output feeds"
                                                            className="max-w-full inline-flex items-center gap-1 text-left text-[10px] text-accent-fg-strong hover:text-accent-fg-bright font-mono underline decoration-dotted truncate"
                                                        >
                                                            <MtlxIcon name="arrow-right" className="w-3 h-3 shrink-0" />
                                                            <span className="truncate">{multiOut ? outName + ' → ' : 'to '}{e.target.slice(2)} ({inName})</span>
                                                        </button>
                                                    </div>
                                                );
                                            })}</div>}
                                        </div>
                                    ),
                                ] : (
                                    <div className="text-[11px] text-fg-subtle py-2">
                                        {docReadOnly ? 'Click a node to inspect its parameters.' : 'Click a node to inspect and edit its parameters.'}
                                    </div>
                                )}
                            </div>
                        </aside>
                        </React.Fragment>
                        )}
                    </div>

                    {/* Preset picker. The unsaved-changes dialog below now
                        outranks it via z-[56] (not DOM order), so it still
                        paints on top during a mid-select confirmReplace. */}
                    <MtlxPresetPicker
                        open={presetPickerOpen}
                        onClose={() => setPresetPickerOpen(false)}
                        onSelect={handlePresetPickerSelect}
                    />

                    {/* Shader Code export dialog ("Export Shader Code..."
                        File menu item). z-[55] beats the restore dialog's
                        z-50; onClose no-ops while confirm covers it (Esc). */}
                    {shaderExport && (
                        <ShaderExportDialog
                            open={true}
                            onClose={() => { if (!confirmCloseOpen) setShaderExport(null); }}
                            renderables={shaderExport.renderables}
                            initialIndex={0}
                            generate={({ renderable, label, targetKey }) =>
                                targetKey === "slx"
                                    ? generateSlxExportStages()
                                    : generateTargetSources({ mx: parsed.mx, renderable, label, targetKey })}
                            overlayClassName="absolute inset-0 z-[55] flex items-center justify-center bg-scrim/85"
                        />
                    )}

                    {/* Unsaved-changes dialog: gates Open / drag-drop of a new
                        .mtlx / switching documents while dirty (never the
                        additive Import). See confirmReplace; z-[56] beats z-55/z-50 peers. */}
                    {confirmCloseOpen && (
                        <div className="absolute inset-0 z-[56] flex items-center justify-center bg-scrim/85"
                            onMouseDown={closeConfirm}>
                            <div className="bg-surface-raised border border-line-strong rounded-lg shadow-2xl w-80 max-w-[90%] p-4"
                                onMouseDown={(e) => e.stopPropagation()}>
                                <div className="text-sm font-semibold text-fg mb-1">Unsaved changes</div>
                                <div className="text-[12px] text-fg-muted mb-4">
                                    This document has edits that haven't been exported. Export before
                                    continuing, discard them, or cancel.
                                </div>
                                <div className="flex flex-wrap justify-end gap-2">
                                    <button
                                        onClick={closeConfirm}
                                        className={BTN_SECONDARY}
                                    >Cancel</button>
                                    <button
                                        onClick={() => {
                                            const a = pendingActionRef.current;
                                            pendingActionRef.current = null;
                                            setConfirmCloseOpen(false);
                                            if (a) a();
                                        }}
                                        className={BTN_SECONDARY}
                                    >Discard & Continue</button>
                                    <button
                                        onClick={async () => {
                                            const ok = await exportMtlx();
                                            if (!ok) return; // canceled/failed — leave the dialog open
                                            const a = pendingActionRef.current;
                                            pendingActionRef.current = null;
                                            setConfirmCloseOpen(false);
                                            if (a) a();
                                        }}
                                        className="h-7 text-[11px] px-2.5 rounded border mtlx-fill-accent-translucent border-accent-base text-on-accent mtlx-fill-accent-translucent-hover transition-colors"
                                    >Export & Continue</button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Session recovery browser (item 14): every orphaned
                        autosave draft at once, with a graph + render
                        preview of whichever one is highlighted. */}
                    {restoreOffer && restoreOffer.length > 0 && (
                        <AutosaveRestoreDialog
                            offers={restoreOffer}
                            onRestore={onRestoreDraft}
                            onDiscard={onDiscardDraft}
                            onDiscardAll={onDiscardAllDrafts}
                            onClose={() => setRestoreOffer(null)}
                            coveredByConfirm={confirmCloseOpen || !!exportDialog || !!shaderExport}
                        />
                    )}

                    {/* File > Open Recent… (item 3b): the native submenu is
                        unreachable behind titleBarStyle 'hidden'. */}
                    {recentsDialogOpen && (
                        <OpenRecentDialog
                            onOpen={onOpenRecentPath}
                            onClose={() => setRecentsDialogOpen(false)}
                            coveredByConfirm={confirmCloseOpen || !!exportDialog || !!shaderExport}
                        />
                    )}

                    {/* Full-stage drop indicator */}
                    {dragOver && (
                        <div className="absolute inset-0 z-40 pointer-events-none p-2 sm:p-4">
                            <div className="w-full h-full rounded-xl border-4 border-dashed border-accent-base/70 bg-drop-target/40 flex items-center justify-center">
                                <div className="flex items-center gap-2 text-accent-fg-bright text-lg font-semibold bg-hud/80 rounded-lg px-5 py-3">
                                    <MtlxIcon name="file-upload" className="w-6 h-6" /> Drop to load
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Loading overlay */}
                    {busy && (
                        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-veil/70">
                            {status && <span className="text-sm text-fg-secondary animate-pulse">{status}</span>}
                            <div className="mtlx-loading-bar w-56" />
                        </div>
                    )}

                    {/* Scope-transition overlay: entering/leaving a
                        nodegraph (changeScope) rebuilds the flow
                        synchronously; reuses the shared LoadingOverlay component. */}
                    <LoadingOverlay show={scopeBusy} label={'Loading graph' + '\u2026'}
                        className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-veil/70"
                        labelClassName="text-sm text-fg-secondary animate-pulse"
                        barWidthClass="w-56" />

                    {/* Action-busy overlay (items 2 & 3): a heavy,
                        doc-mutating action (Ctrl+G, deleting a nodegraph)
                        is in flight; actionBusy already carries a trailing ellipsis as the label. */}
                    <LoadingOverlay show={!!actionBusy} label={actionBusy || ''}
                        className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-veil/70"
                        labelClassName="text-sm text-fg-secondary animate-pulse"
                        barWidthClass="w-56" />

                    {/* Empty state: nothing loaded, nothing loading */}
                    {emptyHint && (
                        <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
                            <div className="text-center bg-surface-raised/90 border border-line rounded-xl px-8 py-6">
                                <MtlxIcon name="file-upload" className="w-10 h-10 block mx-auto mb-3 text-fg-muted" />
                                <div className="text-sm text-fg-secondary font-medium">
                                    {status || (IN_VSCODE
                                        ? 'No document loaded yet.'
                                        : 'Drop a .mtlx (or a folder / .zip containing one) to begin.')}
                                </div>
                                {/* Mentions the Open button and page-wide drag-drop,
                                    neither of which exist under VS Code (single opened
                                    .mtlx file). */}
                                {!IN_VSCODE && (
                                <div className="text-xs text-fg-subtle mt-1.5">
                                    Files can be dropped anywhere on the page — or use Open or Presets in the top left.
                                </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Keybinds reference popup. */}
                    {helpOpen && <KeybindsHelp onClose={() => setHelpOpen(false)} active={active} />}

                    {/* Port-picker popover (item 2): a connection dragged
                        onto a node body opens this instead of silently
                        dropping. Portaled onto <body> — see portPickerPopover above. */}
                    {portPicker && ReactDOM.createPortal(portPickerPopover, fullscreenPortalRoot())}
                    {/* Right-click context menu. Point-anchored, controlled
                        MtlxMenu, so it inherits the bar menus' keyboard nav,
                        outside-click dismissal and flip/clamp placement. The
                        key re-mounts it when a second right-click re-targets an
                        already-open menu, which also resets the highlight. */}
                    {ctxMenu && (
                        <MtlxMenu
                            key={ctxMenu.kind + ':' + ctxMenu.x + ':' + ctxMenu.y}
                            anchorPoint={ctxMenu}
                            open
                            onClose={() => setCtxMenu(null)}
                            items={ctxMenuItems}
                            ariaLabel="Graph context menu"
                        />
                    )}

                    {/* View-only XML dialog ("Document" button, item 8). */}
                    {xmlDialogOpen && (
                        <XmlDialog xml={xmlDialogXml} open={xmlDialogOpen} onClose={() => setXmlDialogOpen(false)} />
                    )}

                    {/* Validation popup ("Validate" button, item 9). */}
                    {validateOpen && (
                        <ValidateDialog status={validateStatus} open={validateOpen} onClose={() => setValidateOpen(false)} />
                    )}

                    {/* Export dialog ("Export" button, item B1); also the
                        desktop Export menu command, which can fire while the
                        restore/confirm dialogs are already up (z-[55]). */}
                    {exportDialog && (
                        <ExportDialog
                            open={!!exportDialog}
                            defaultName={exportDialog.defaultName}
                            textures={exportDialog.textures}
                            onExport={handleExportDialogSubmit}
                            onClose={() => setExportDialog(null)}
                            overlayClassName="absolute inset-0 z-[55] flex items-center justify-center bg-scrim/85"
                            coveredByConfirm={confirmCloseOpen}
                        />
                    )}

                    {/* In-tab docs viewer (panel's "?" button). Mounted
                        once a node's docs have been requested this session;
                        docsDialogOpen just toggles visibility to stay warm. */}
                    {docsDialog && (
                        <DocsDialog
                            hash={docsDialog.hash}
                            fullUrl={docsDialog.fullUrl}
                            label={docsDialog.label}
                            open={docsDialogOpen}
                            onClose={() => setDocsDialogOpen(false)}
                            active={active}
                        />
                    )}

                    {/* Tab quick-add: search the standard library, Enter to
                        drop the node at the viewport center. */}
                    {addOpen && (
                        <AddNodeSearch
                            catalog={catalog}
                            docCatalog={docCatalog}
                            ifaceMode={scope !== '' && !portAddFilter}
                            onAddInterface={addInterfacePin}
                            defMode={scope === '' && !portAddFilter}
                            onCreateDefinition={createDefinition}
                            slxMode={scope === '' && !portAddFilter && slxCompilerAvailable()}
                            onAddSlx={addSlxNode}
                            backdropMode={!portAddFilter && !scopeLocked}
                            onAddBackdrop={() => bdAddAroundRef.current()}
                            initialMode={addInitialMode}
                            onPick={handleCatalogPick}
                            filterMode={portAddFilter && portAddFilter.mode}
                            filterType={portAddFilter && portAddFilter.type}
                            onClose={() => { setAddOpen(false); setAddInitialMode(null); pendingConnRef.current = null; addAtPointRef.current = null; setPortAddFilter(null); }}
                        />
                    )}

                </div>
            );
        }

        window.NodeGraphApp = NodeGraphApp;
