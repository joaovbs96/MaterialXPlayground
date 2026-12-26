// js/desktop/start-app.jsx - the desktop app's start screen: what Home
// shows inside Electron (js/shell.jsx's VIEW_DEPS.start), in place of the
// website's landing page. Never loaded on the web or in VS Code; it lives
// under js/desktop/ so the vsix (.vscodeignore's js/* rule) doesn't ship it.
//
// Left rail: open/new actions and the tools. Main column: the recent
// files (main.js's recentFiles, at most 10) five to a page, each with the
// thumbnail main captured the last time it was open (electron/main/
// recent-thumbs.js), then a few gallery samples and the drop hint.

const START_PAGE_SIZE = 5;
const START_IS_MAC = window.__MTLX_PLATFORM__ === 'darwin';
const START_MOD = START_IS_MAC ? '⌘' : 'Ctrl';

const START_TOOLS = [
    { href: '#!viewer', icon: 'camera', label: 'Material Viewer' },
    { href: '#!graph', icon: 'share', label: 'Graph Editor' },
    { href: '#!scene', icon: 'cube', label: 'Scene Viewer' },
    { href: '#!compare', icon: 'compare', label: 'Material Comparison' },
    { href: '#!docs', icon: 'file-code', label: 'Node Specs' },
    { href: '#!gallery', icon: 'layout-grid', label: 'Material Gallery' },
];

const START_SCENE_EXTS = ['.usd', '.usda', '.usdc', '.usdz', '.gltf', '.glb', '.obj', '.mtl', '.pbrt'];

// "12 min ago", "Yesterday", "Mon", "3 Dec": short enough for one column.
function startWhen(ms) {
    if (typeof ms !== 'number') return '';
    const now = Date.now();
    const diff = Math.max(0, now - ms);
    const min = Math.round(diff / 60000);
    if (min < 1) return 'Just now';
    if (min < 60) return min + ' min ago';
    const hours = Math.round(min / 60);
    const then = new Date(ms);
    const today = new Date(now);
    const dayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    if (ms >= dayStart) return hours + ' h ago';
    if (ms >= dayStart - 86400000) return 'Yesterday';
    if (ms >= dayStart - 6 * 86400000) return then.toLocaleDateString(undefined, { weekday: 'short' });
    return then.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

// The home folder shortened to ~ on macOS/Linux, like the mockup's paths.
function startDisplayPath(p) {
    const m = /^(\/Users\/[^/]+|\/home\/[^/]+)(\/.*)?$/.exec(p);
    return m ? '~' + (m[2] || '') : p;
}

function StartActionButton({ icon, label, shortcut, primary, onClick }) {
    const cls = primary
        ? 'bg-accent-fill hover:bg-accent-fill-hover text-on-accent'
        : 'border border-line-strong bg-control hover:bg-hover text-fg';
    // Labels wrap, never truncate; the shortcut lives in the tooltip like "Open material".
    return (
        <button
            type="button"
            onClick={onClick}
            title={shortcut ? label + ' (' + shortcut + ')' : undefined}
            className={'min-h-[2.5rem] py-2 w-full flex items-center gap-2.5 px-3 rounded-lg text-sm font-medium transition-colors ' + cls}
        >
            <MtlxIcon name={icon} className="w-[18px] h-[18px] shrink-0" />
            <span className="flex-1 text-left">{label}</span>
        </button>
    );
}

// Where "Open material…" can send a document; the main part of the button
// uses the Settings choice (documentOpenView), the arrow picks one.
const START_OPEN_TARGETS = [
    { route: 'viewer', icon: 'camera', label: 'Material Viewer' },
    { route: 'graph', icon: 'share', label: 'Graph Editor' },
    { route: 'compare', icon: 'compare', label: 'Material Comparison' },
];

function StartOpenMaterialButton({ shortcut, defaultLabel, onOpen }) {
    const [open, setOpen] = React.useState(false);
    const wrapRef = React.useRef(null);
    React.useEffect(() => {
        if (!open) return undefined;
        const onDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
        const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('mousedown', onDown);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onDown);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);
    const pick = (route) => { setOpen(false); onOpen(route); };
    return (
        <div ref={wrapRef} className="relative">
            <div className="flex h-10 rounded-lg bg-accent-fill text-on-accent text-sm font-medium overflow-hidden">
                <button
                    type="button"
                    onClick={() => onOpen(undefined)}
                    title={(defaultLabel ? 'Opens in the ' + defaultLabel : 'Open material') + (shortcut ? ' (' + shortcut + ')' : '')}
                    className="flex-1 min-w-0 flex items-center gap-2.5 pl-3 pr-2 hover:bg-accent-fill-hover transition-colors"
                >
                    <MtlxIcon name="folder" className="w-[18px] h-[18px] shrink-0" />
                    {/* The keycap would squeeze the label in the 260px rail; the
                        shortcut lives in the tooltip and the File menu instead. */}
                    <span className="flex-1 text-left">Open material…</span>
                </button>
                <button
                    type="button"
                    aria-label="Choose where to open the material"
                    aria-haspopup="menu"
                    aria-expanded={open}
                    onClick={() => setOpen((v) => !v)}
                    className="w-9 shrink-0 flex items-center justify-center border-l border-on-accent/25 hover:bg-accent-fill-hover transition-colors"
                >
                    <MtlxIcon name="chevron-down" className="w-4 h-4" />
                </button>
            </div>
            {open && (
                <div role="menu" className="absolute z-20 left-0 right-0 mt-1 py-1 rounded-lg border border-line-strong bg-surface-raised shadow-lg">
                    <div className="px-3 pt-1 pb-1.5 text-xs text-fg-muted">Open in</div>
                    {START_OPEN_TARGETS.map((t) => (
                        <button
                            key={t.route}
                            type="button"
                            role="menuitem"
                            onClick={() => pick(t.route)}
                            className="w-full h-9 flex items-center gap-2.5 px-3 text-left text-sm text-fg hover:bg-hover-subtle transition-colors"
                        >
                            <MtlxIcon name={t.icon} className="w-4 h-4 text-fg-muted shrink-0" />
                            <span className="truncate">{t.label}</span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

function StartRecentRow({ item, opensIn, first, onOpen }) {
    const [imgFailed, setImgFailed] = React.useState(false);
    const isScene = START_SCENE_EXTS.indexOf(item.ext) >= 0;
    return (
        <button
            type="button"
            onClick={() => onOpen(item)}
            title={item.exists ? item.path : item.path + ' (not found)'}
            className={'w-full h-16 flex items-center gap-3.5 px-4 text-left hover:bg-hover-subtle transition-colors '
                + (first ? '' : 'border-t border-line-subtle ') + (item.exists ? '' : 'opacity-60')}
        >
            <span className="w-12 h-12 shrink-0 rounded-lg overflow-hidden bg-surface-sunken border border-line-subtle flex items-center justify-center text-fg-faint">
                {item.thumb && !imgFailed
                    ? <img src={item.thumb} alt="" className="w-full h-full object-cover" onError={() => setImgFailed(true)} />
                    : <MtlxIcon name={isScene ? 'cube' : 'sphere'} className="w-6 h-6" />}
            </span>
            <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                <span className="text-sm font-medium text-fg truncate">{item.name}</span>
                <span className="font-mono text-[11px] text-fg-subtle truncate">
                    {item.exists ? startDisplayPath(item.path) : 'Not found: ' + startDisplayPath(item.path)}
                </span>
            </span>
            {item.ext && <span className="shrink-0 font-mono text-[11px] text-fg-secondary border border-line-strong rounded px-1.5 py-0.5">{item.ext}</span>}
            <span className="hidden md:block w-28 shrink-0 text-xs text-fg-muted truncate">{isScene ? 'Scene Viewer' : opensIn}</span>
            <span className="w-20 shrink-0 text-right text-xs text-fg-subtle tabular-nums">{startWhen(item.openedAt)}</span>
        </button>
    );
}

function StartSample({ m }) {
    const [imgFailed, setImgFailed] = React.useState(false);
    return (
        <a
            href={'#!gallery?m=' + encodeURIComponent(m.id)}
            className="flex flex-col gap-2.5 p-3 rounded-xl border border-line-subtle bg-surface-raised hover:border-line-strong transition-colors min-w-0"
        >
            <span className="aspect-square rounded-lg overflow-hidden bg-surface-sunken flex items-center justify-center text-fg-faint">
                {m.thumb && !imgFailed
                    ? <img src={'gallery/' + m.thumb} alt="" loading="lazy" className="w-full h-full object-cover" onError={() => setImgFailed(true)} />
                    : <MtlxIcon name="sphere" className="w-8 h-8" />}
            </span>
            <span className="text-[13px] font-medium text-fg truncate">{m.name}</span>
            {m.shader && <span className="font-mono text-[11px] text-fg-subtle truncate">{m.shader}</span>}
        </a>
    );
}

// window.mtlxDesktop (electron/preload/preload.js), or null. call()
// tolerates a missing method (an older or simulated bridge) by resolving
// to undefined instead of throwing.
function startApi() {
    return window.mtlxDesktop || null;
}
function startCall(name, ...args) {
    const api = startApi();
    if (!api || typeof api[name] !== 'function') return Promise.resolve(undefined);
    try {
        return Promise.resolve(api[name](...args));
    } catch (e) {
        return Promise.reject(e);
    }
}

function DesktopStartApp({ active }) {
    const api = startApi();
    const [recents, setRecents] = React.useState(null); // null while loading
    const [settings, setSettings] = React.useState(null);
    const [about, setAbout] = React.useState(null);
    const [samples, setSamples] = React.useState([]);
    const [filter, setFilter] = React.useState('');
    const [page, setPage] = React.useState(0);

    const refresh = React.useCallback(() => {
        startCall('getRecentDetails').then((list) => setRecents(Array.isArray(list) ? list : []), () => setRecents([]));
        startCall('getSettings').then((st) => { if (st) setSettings(st); }, () => {});
    }, []);

    // Re-read on every visit and whenever the window regains focus: a file
    // opened in another window, or a new thumbnail, should show up here.
    React.useEffect(() => {
        if (!active) return undefined;
        refresh();
        window.addEventListener('focus', refresh);
        return () => window.removeEventListener('focus', refresh);
    }, [active, refresh]);

    // The Settings dialog applied changes (its start screen switch among them).
    React.useEffect(() => {
        window.addEventListener('mtlx-desktop-settings-changed', refresh);
        return () => window.removeEventListener('mtlx-desktop-settings-changed', refresh);
    }, [refresh]);

    React.useEffect(() => {
        startCall('getAbout').then((a) => { if (a) setAbout(a); }, () => {});
    }, []);

    // A handful of gallery materials, showcase pieces first. The manifest
    // is optional in local builds; without it the section is left out.
    React.useEffect(() => {
        let cancelled = false;
        fetch('gallery/manifest.json', { cache: 'no-cache' })
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
                if (cancelled || !data || !Array.isArray(data.materials)) return;
                const all = data.materials.filter((m) => m && m.id && m.name);
                const picked = all.filter((m) => m.origin === 'playground').concat(all.filter((m) => m.origin !== 'playground'));
                setSamples(picked.slice(0, 5));
            })
            .catch(() => {});
        return () => { cancelled = true; };
    }, []);

    // File > New from the native menu while this screen is showing: the
    // graph editor isn't mounted yet to hear it, so go there (a mounted
    // graph editor handles the same event itself).
    React.useEffect(() => {
        if (!active) return undefined;
        const onCommand = (e) => {
            if (e.detail && e.detail.cmd === 'new') window.location.hash = '#!graph';
        };
        window.addEventListener('mtlx-desktop-command', onCommand);
        return () => window.removeEventListener('mtlx-desktop-command', onCommand);
    }, [active]);

    const openMaterial = (route) => { startCall('openDialog', 'material', route).catch(() => {}); };
    const openScene = () => { startCall('openDialog', 'scene').catch(() => {}); };
    const newGraph = () => {
        // A mounted graph editor starts a new document (asking first if
        // the current one has unsaved changes); an unmounted one opens on
        // a fresh document anyway.
        if (typeof window.__mtlxGetGraphXml === 'function') {
            window.dispatchEvent(new CustomEvent('mtlx-desktop-command', { detail: { cmd: 'new' } }));
        }
        window.location.hash = '#!graph';
    };
    const openSettings = () => window.dispatchEvent(new CustomEvent('mtlx-desktop-settings'));

    // Opens from here reuse this window and switch it to the document's
    // tool (main.js's openDocumentIn fromStart), whatever Open Files in
    // New Window says, since this window has no document of its own yet.
    const openRecent = (item) => {
        startCall('startOpen', item.path, true).then((res) => { if (res && res.missing) refresh(); }, () => {});
    };

    // A file dropped on this screen opens the same way. The shell's own
    // drop-to-open (js/shell.jsx) defers to a view that handled the drop.
    React.useEffect(() => {
        if (!active || !api) return undefined;
        const onDrop = (e) => {
            if (typeof window.__mtlxDesktopPathDrop !== 'function') return;
            const p = window.__mtlxDesktopPathDrop(e.dataTransfer);
            if (!p) return;
            e.preventDefault();
            e.__mtlxHandled = true;
            startCall('startOpen', p, false).catch(() => {});
        };
        window.addEventListener('drop', onDrop);
        return () => window.removeEventListener('drop', onDrop);
    }, [active, api]);

    const toggleStartup = (e) => {
        const value = e.target.checked;
        setSettings((s) => ({ ...(s || {}), showStartScreen: value }));
        startCall('setShowStartScreen', value).catch(() => {});
    };

    const q = filter.trim().toLowerCase();
    const filtered = (recents || []).filter((r) => !q || r.name.toLowerCase().indexOf(q) >= 0 || r.path.toLowerCase().indexOf(q) >= 0);
    const pageCount = Math.max(1, Math.ceil(filtered.length / START_PAGE_SIZE));
    const safePage = Math.min(page, pageCount - 1);
    const shown = filtered.slice(safePage * START_PAGE_SIZE, safePage * START_PAGE_SIZE + START_PAGE_SIZE);
    React.useEffect(() => { setPage(0); }, [q]);

    const opensIn = settings && settings.documentOpenView === 'viewer' ? 'Material Viewer' : 'Graph Editor';
    const mtlxVersion = typeof MTLX_DEFAULT_VERSION !== 'undefined' ? MTLX_DEFAULT_VERSION : null;
    const showOnStartup = !settings || settings.showStartScreen !== false;

    return (
        <div className="flex-1 min-h-0 flex flex-col bg-surface-base text-fg">
            <div className="flex-1 min-h-0 flex">
                {/* Left rail */}
                <nav aria-label="Start" className="hidden sm:flex w-[260px] shrink-0 flex-col gap-6 px-4 py-6 border-r border-line-subtle bg-chrome overflow-y-auto custom-scrollbar">
                    <div className="flex flex-col gap-2">
                        <StartOpenMaterialButton shortcut={START_MOD + ' O'} defaultLabel={opensIn} onOpen={openMaterial} />
                        <StartActionButton icon="cube" label="Open scene…" onClick={openScene} />
                        <StartActionButton icon="file-plus" label="New material graph" shortcut={START_MOD + ' N'} onClick={newGraph} />
                    </div>

                    <div className="flex flex-col gap-0.5">
                        <div className="text-xs text-fg-muted px-2 pb-2">Tools</div>
                        {START_TOOLS.map((t) => (
                            <a key={t.href} href={t.href} className="h-9 flex items-center gap-2.5 px-2 rounded-md text-sm text-fg-secondary hover:bg-hover-subtle hover:text-fg transition-colors">
                                <MtlxIcon name={t.icon} className="w-4 h-4 text-fg-muted shrink-0" />
                                <span className="truncate">{t.label}</span>
                            </a>
                        ))}
                    </div>

                    <div className="mt-auto flex flex-col gap-0.5 text-sm">
                        <a href="#!what-is-materialx" className="h-8 flex items-center px-2 rounded-md text-fg-muted hover:bg-hover-subtle hover:text-fg transition-colors">What is MaterialX?</a>
                        <a href="https://github.com/joaovbs96/MaterialXPlayground/releases" target="_blank" rel="noopener noreferrer" className="h-8 flex items-center gap-1.5 px-2 rounded-md text-fg-muted hover:bg-hover-subtle hover:text-fg transition-colors">
                            Release notes<MtlxIcon name="external-link" className="w-3.5 h-3.5" />
                        </a>
                        <button type="button" onClick={openSettings} className="h-8 flex items-center px-2 rounded-md text-left text-fg-muted hover:bg-hover-subtle hover:text-fg transition-colors">Settings</button>
                        <div className="mt-3 pt-4 px-2 border-t border-line-subtle flex flex-col gap-3">
                            <label className="flex items-center gap-2 text-xs text-fg-secondary cursor-pointer">
                                <input type="checkbox" checked={showOnStartup} onChange={toggleStartup} className="h-3.5 w-3.5 m-0 accent-accent-base" />
                                Show this screen on startup
                            </label>
                            <div className="flex flex-col gap-0.5 font-mono text-[11px] text-fg-subtle">
                                {about && about.appVersion && <span className="truncate">{'Version ' + about.appVersion}</span>}
                                {mtlxVersion && <span className="truncate">{'MaterialX ' + mtlxVersion}</span>}
                                {about && about.safeModeActive && <span className="text-warning-text">Safe mode</span>}
                            </div>
                        </div>
                    </div>
                </nav>

                {/* Main column, on the site's background grid */}
                <main
                    className="flex-1 min-w-0 overflow-y-auto custom-scrollbar"
                    style={{
                        backgroundImage: 'linear-gradient(rgb(var(--mtlx-line-subtle) / 0.6) 1px, transparent 1px), linear-gradient(90deg, rgb(var(--mtlx-line-subtle) / 0.6) 1px, transparent 1px)',
                        backgroundSize: '32px 32px',
                    }}
                >
                    <div className="max-w-[1100px] mx-auto px-6 sm:px-10 py-8 flex flex-col gap-8">
                        {/* Narrow windows hide the rail: keep its actions reachable. */}
                        <div className="sm:hidden grid grid-cols-1 gap-2">
                            <StartOpenMaterialButton defaultLabel={opensIn} onOpen={openMaterial} />
                            <StartActionButton icon="cube" label="Open scene…" onClick={openScene} />
                            <StartActionButton icon="file-plus" label="New material graph" onClick={newGraph} />
                        </div>

                        <section className="flex flex-col gap-3" aria-labelledby="mtlx-start-recent">
                            <div className="flex flex-wrap items-center gap-3">
                                <h1 id="mtlx-start-recent" className="text-xl font-semibold">Recent</h1>
                                <span className="text-xs text-fg-muted">Files you opened, most recent first</span>
                                <label className="ml-auto h-8 w-56 flex items-center gap-2 px-2.5 rounded-lg border border-line-strong bg-surface-sunken text-fg-muted focus-within:border-accent-base">
                                    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="M21 21l-6-6" /></svg>
                                    <input
                                        type="search"
                                        value={filter}
                                        onChange={(e) => setFilter(e.target.value)}
                                        placeholder="Filter recent"
                                        aria-label="Filter recent files"
                                        className="flex-1 min-w-0 bg-transparent text-[13px] text-fg placeholder:text-fg-subtle outline-none"
                                    />
                                </label>
                            </div>

                            <div className="rounded-xl border border-line-subtle bg-surface-raised overflow-hidden">
                                {recents === null ? (
                                    <div className="h-16 flex items-center px-4 text-sm text-fg-muted">Loading recent files…</div>
                                ) : shown.length === 0 ? (
                                    <div className="px-4 py-6 text-sm text-fg-muted">
                                        {recents.length === 0
                                            ? 'No recent files yet. Open a .mtlx or .mxsl document or a scene and it shows up here.'
                                            : 'No recent files match “' + filter.trim() + '”.'}
                                    </div>
                                ) : shown.map((item, i) => (
                                    <StartRecentRow key={item.path} item={item} first={i === 0} opensIn={opensIn} onOpen={openRecent} />
                                ))}
                            </div>

                            {filtered.length > START_PAGE_SIZE && (
                                <div className="flex items-center gap-2 text-xs text-fg-muted">
                                    <span className="mr-auto text-fg-subtle tabular-nums">
                                        {'Showing ' + (safePage * START_PAGE_SIZE + 1) + '–' + Math.min(filtered.length, (safePage + 1) * START_PAGE_SIZE) + ' of ' + filtered.length}
                                    </span>
                                    <button
                                        type="button"
                                        aria-label="Previous page"
                                        disabled={safePage === 0}
                                        onClick={() => setPage(safePage - 1)}
                                        className="w-7 h-7 flex items-center justify-center rounded-md border border-line-strong bg-control text-fg-secondary hover:bg-hover disabled:opacity-40 disabled:hover:bg-control"
                                    >
                                        <MtlxIcon name="chevron-left" className="w-3.5 h-3.5" />
                                    </button>
                                    <span className="tabular-nums">{(safePage + 1) + ' / ' + pageCount}</span>
                                    <button
                                        type="button"
                                        aria-label="Next page"
                                        disabled={safePage >= pageCount - 1}
                                        onClick={() => setPage(safePage + 1)}
                                        className="w-7 h-7 flex items-center justify-center rounded-md border border-line-strong bg-control text-fg-secondary hover:bg-hover disabled:opacity-40 disabled:hover:bg-control"
                                    >
                                        <MtlxIcon name="chevron-right" className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            )}
                        </section>

                        {samples.length > 0 && (
                            <section className="flex flex-col gap-3" aria-labelledby="mtlx-start-samples">
                                <div className="flex items-baseline gap-3">
                                    <h2 id="mtlx-start-samples" className="text-base font-semibold">Start from a sample</h2>
                                    <a href="#!gallery" className="ml-auto text-[13px] text-accent-fg hover:text-accent-fg-strong">Open Material Gallery</a>
                                </div>
                                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                                    {samples.map((m) => <StartSample key={m.id} m={m} />)}
                                </div>
                            </section>
                        )}

                        <div className="flex items-center gap-4 px-4 py-3.5 rounded-xl border border-dashed border-line-strong bg-surface-base/70 text-[13px] text-fg-muted">
                            <MtlxIcon name="file-upload" className="w-[18px] h-[18px] shrink-0" />
                            <span>
                                Drop a <code className="font-mono text-fg-secondary">.mtlx</code> or <code className="font-mono text-fg-secondary">.mxsl</code> document or a USD, glTF, OBJ or pbrt scene anywhere in this window to open it
                            </span>
                        </div>
                    </div>
                </main>
            </div>

        </div>
    );
}

window.DesktopStartApp = DesktopStartApp;
