// shell.jsx — single-page shell for index.html.
//
// Lazy-loading, keep-alive multi-view shell hosting the three former
// standalone pages (docs / material viewer / node graph editor) via a
// hash router (#!viewer, #!graph; anything else means docs). Each
// view's deps load once on first activation, then stay mounted (hidden
// via CSS) so switching back is instant. Embed mode (?embed=1) renders
// a focused docs-only view for the graph editor's DocsDialog iframe.

// Load-timeline mark: first executed statement of this file (see the
// matching mark in js/mtlx-engine.js for why localStorage is read directly).
try { if (localStorage.getItem('mtlxPerfLog')) performance.mark('shell-exec-start'); } catch (e) { /* ignore */ }

// EMBED is set by index.html's <head> bootstrap script when this page is
// loaded as ?embed=1 inside the graph editor's docs dialog iframe.
const EMBED = !!window.__MTLX_EMBED;

// IN_VSCODE is set by the extension's bootstrap script before any site
// script runs, when this page is hosted inside the VS Code webview. Used
// only to tighten the viewer view's layout into a full-bleed viewport.
const IN_VSCODE = !!window.__MTLX_VSCODE__;

// IN_ELECTRON is set by the desktop shell's preload script before any site
// script runs, when this page is hosted inside the Electron app.
const IN_ELECTRON = !!window.__MTLX_ELECTRON__;

// ------------------------------------------------------------------
// WebGL2 capability probe, cached — a page's WebGL2 support is static.
// ------------------------------------------------------------------
let __hasWebGL2 = null;
function hasWebGL2() {
    if (__hasWebGL2 !== null) return __hasWebGL2;
    try {
        const canvas = document.createElement('canvas');
        const gl = window.WebGL2RenderingContext && canvas.getContext('webgl2');
        __hasWebGL2 = !!gl;
    } catch (e) {
        __hasWebGL2 = false;
    }
    return __hasWebGL2;
}

// ------------------------------------------------------------------
// Script/CSS loaders, cached by URL; vendor files are version-pinned.
// ------------------------------------------------------------------
const __scriptCache = new Map();
function loadScript(src) {
    if (__scriptCache.has(src)) return __scriptCache.get(src);
    const p = new Promise((resolve, reject) => {
        const el = document.createElement('script');
        el.src = src;
        el.onload = () => resolve();
        el.onerror = () => reject(new Error('Failed to load script: ' + src));
        document.head.appendChild(el);
    });
    __scriptCache.set(src, p);
    p.catch(() => __scriptCache.delete(src));
    return p;
}
const __cssCache = new Map();
function loadCss(href) {
    if (__cssCache.has(href)) return __cssCache.get(href);
    const p = new Promise((resolve, reject) => {
        const el = document.createElement('link');
        el.rel = 'stylesheet';
        el.href = href;
        el.onload = () => resolve();
        el.onerror = () => reject(new Error('Failed to load stylesheet: ' + href));
        document.head.appendChild(el);
    });
    __cssCache.set(href, p);
    p.catch(() => __cssCache.delete(href));
    return p;
}

// Lazy JSX loading via fetch + Babel.transform, injected in an IIFE —
// REQUIRED, not accidental: babel-standalone gives each script its own
// function scope too, so lazy files can redeclare top-level consts.
async function loadJsxApp(src) {
    if (__scriptCache.has(src)) return __scriptCache.get(src);
    const p = (async () => {
        // Fetched lazily, after page load, so hard-refresh never
        // revalidates these against heuristic caching. `cache:
        // 'no-cache'` forces a conditional request each time instead.
        const res = await fetch(src, { cache: 'no-cache' });
        if (!res.ok) throw new Error('Failed to fetch ' + src + ': ' + res.status);
        const source = await res.text();
        const { code } = Babel.transform(source, {
            presets: [['react', { runtime: 'classic' }]],
            sourceType: 'script',
            filename: src,
            // Precomputes exactly what compact: "auto" (the default) would
            // itself compute — true once source.length exceeds 500K chars,
            // e.g. js/graph-app.jsx — and passes it explicitly. Output is
            // identical either way for every file; "auto" additionally
            // prints a "[BABEL] Note: ... deoptimised the styling of
            // <file>" console.error the moment it flips to true, which
            // this skips. Small files (most of babelScripts) stay
            // non-compact and readable in devtools, same as before.
            compact: source.length > 500000,
        });
        // A module-flavored output cannot run as a classic script; fail loudly
        // with the filename instead of letting the browser throw an opaque
        // parse error that bypasses this promise chain entirely.
        if (/^\s*(import|export)\s/m.test(code)) {
            throw new Error(src + ' transformed to module code (unexpected import/export) — cannot inject as a classic script');
        }
        const el = document.createElement('script');
        // Runs in a private function scope (mirrors babel-standalone's
        // per-script scoping — see the IIFE note above), so top-level
        // const/let here stay file-local, e.g. EMBED redeclared safely.
        el.textContent = ';(function () {\n' + code + '\n})();';
        document.head.appendChild(el);
    })();
    __scriptCache.set(src, p);
    p.catch(() => __scriptCache.delete(src));
    return p;
}
// The engine is eagerly loaded by index.html's own <script type="text/babel">
// tag; pre-seed the cache so a manifest entry for it (if ever re-added)
// becomes a no-op instead of a fatal duplicate-declaration injection.
__scriptCache.set('js/mtlx-engine.js', Promise.resolve());

// Per-view manifests (scripts: plain JS; babelScripts: JSX/ESNext, via
// Babel). js/mtlx-engine.js is NOT listed: index.html loads it eagerly
// once — re-listing it here would inject a duplicate const/let and crash.
const VIEW_DEPS = {
    home: {
        css: [],
        // Same dependency-free custom element as builder (docs/EMBEDDING.md);
        // loadScript memoizes by URL, so the two views share one load.
        scripts: ['embed/mtlx-viewer.js'],
        babelScripts: ['js/shared/hero-grid.jsx'],
        app: 'js/home-app.jsx',
        globalName: 'HomeApp',
    },
    docs: {
        css: ['vendor/katex/katex.min.css'],
        scripts: [
            'vendor/katex/katex.min.js',
        ],
        babelScripts: [
            'js/shared/mtlx-ui.jsx',
            'js/shared/hero-grid.jsx',
            'js/shared/compare-ui.jsx',
            'js/docs/doc-links.jsx',
            'js/docs/rich-text.jsx',
            'js/docs/port-tables.jsx',
            'js/docs/impl-matrix.jsx',
            'js/docs/impl-preview.jsx',
            'js/docs/sidebar.jsx',
            'js/node-preview.jsx',
        ],
        app: 'js/docs-app.jsx',
        globalName: 'App',
    },
    viewer: {
        css: [],
        scripts: [
           
            // RecordGifDialog (mtlx-ui.jsx) calls window.recordTurntableGif; the
            // embed skips these and lets the dialog load them on first open.
            'js/shared/gif-encoder.js',
            'js/shared/mtlx-turntable.js',
            // Decodes .ktx2 compressed textures (loadKtx2Texture, js/mtlx-engine.js).
            'vendor/three/KTX2Loader.js',
        ],
        babelScripts: [
            'js/shared/mtlx-ui.jsx',
            'js/shared/render-hud.jsx',
            'js/shared/preset-picker.jsx',
        ],
        app: 'js/viewer-app.jsx',
        globalName: 'MaterialViewerApp',
    },
    graph: {
        css: [
            'vendor/reactflow/style.css',
            'js/graph/graph-preview.css',
        ],
        scripts: [
           
            'vendor/reactflow/index.js',
            'vendor/dagre/dagre.min.js',
            // Only for XmlDialog's XML syntax highlighting. Core bundle
            // + the xml language pack explicitly, so highlighting works
            // even if the vendored build's "common languages" drops xml.
            'vendor/highlightjs/highlight.min.js',
            'vendor/highlightjs/xml.min.js',
            'embed/mtlx-viewer.js',
            // Decodes .ktx2 compressed textures (loadKtx2Texture, js/mtlx-engine.js).
            'vendor/three/KTX2Loader.js',
            // Record dialog (RecordGifDialog in mtlx-ui.jsx) encoder and recorder.
            'js/shared/gif-encoder.js',
            'js/shared/mtlx-turntable.js',
            // Plain JS (no JSX), shared with tests/unit via a direct Node eval.
            'js/graph/zip-export-paths.js',
            // Convert to Node Def naming and validation rules, also unit-tested in Node.
            'js/graph/promote-names.js',
            // Keeps backdrop contains/geometry in step with node edits, also unit-tested in Node.
            'js/graph/backdrops.js',
            // The one keymap table (stage shortcuts, help rows, menu hints), also unit-tested in Node.
            'js/graph/keymap.js',
            // Test-only work counters (graphCount), off unless a spec enables them.
            'js/graph/graph-counters.js',
            // Edge box-select bounds and sample cache, also unit-tested in Node.
            'js/graph/box-select.js',
            // Select upstream / downstream chain walking, also unit-tested in Node.
            'js/graph/graph-select.js',
            // The node list's document-wide search index, also unit-tested in Node.
            'js/graph/doc-index.js',
            // Align and distribute geometry, also unit-tested in Node.
            'js/graph/align.js',
            // Document model + preview builder, shared with the thumbnail worker.
            'js/graph/mtlx-preview-build.js',
            // Node thumbnail controller and its queue logic (the worker loads on demand).
            'js/graph/thumb-scheduler.js',
            'js/graph/thumb-client.js',
        ],
        babelScripts: [
            'js/shared/mtlx-ui.jsx',
            'js/graph/model.jsx',
            'js/graph/style.jsx',
            'js/graph/legend.jsx',
            'js/graph/node-component.jsx',
            'js/graph/graph-preview.jsx',
            'js/shared/preset-picker.jsx',
            'js/graph/preview.jsx',
            'js/graph/catalog.jsx',
            'js/graph/dialogs.jsx',
            'js/graph/panels.jsx',
            'js/graph/reorder-list.jsx',
            'js/graph/scope-list.jsx',
            'js/graph/slx-syntax.jsx',
            'js/graph/slx-language.jsx',
            'js/graph/slx-assist.jsx',
            'js/graph/code-view.jsx',
            'js/graph/slx-node.jsx',
            'js/graph/definition-panel.jsx',
            'js/graph/texture-convert.jsx',
        ],
        app: 'js/graph-app.jsx',
        globalName: 'NodeGraphApp',
        // embed/mtlx-viewer.js drives the session preview column, unused
        // in the webview (no Presets/autosave there, IN_VSCODE-gated) and
        // not packaged in the vsix; skipped so it isn't requested there.
        webviewSkip: ['embed/mtlx-viewer.js'],
    },
    whatIsMaterialx: {
        css: [
            'vendor/reactflow/style.css',
            'js/graph/graph-preview.css',
        ],
        scripts: [
            'vendor/reactflow/index.js',
            'vendor/dagre/dagre.min.js',
            'embed/mtlx-viewer.js',
            'js/graph/mtlx-preview-build.js',
            'js/graph/backdrops.js',
        ],
        babelScripts: [
            'js/shared/mtlx-ui.jsx',
            'js/shared/hero-grid.jsx',
            'js/graph/model.jsx',
            'js/graph/style.jsx',
            'js/graph/legend.jsx',
            'js/graph/node-component.jsx',
            'js/graph/graph-preview.jsx',
        ],
        app: 'js/what-is-materialx.jsx',
        globalName: 'WhatIsMaterialXApp',
    },
    // Eager deps only: mtlx-ui (MtlxSelect for the page-size control) and
    // hero-grid. The overlay's graph/3D-viewer stack is deferred to
    // 'galleryDetail' below, loaded only once a card is opened.
    gallery: {
        css: [],
        scripts: [],
        babelScripts: [
            'js/shared/mtlx-ui.jsx',
            'js/shared/hero-grid.jsx',
        ],
        app: 'js/gallery-app.jsx',
        globalName: 'MtlxGalleryApp',
    },
    // Fetches and renders ROADMAP.md at view time. No engine, no graph
    // dependencies: mtlx-ui only, for SectionCard/MtlxIcon/pills.
    roadmap: {
        css: [],
        scripts: [],
        babelScripts: ['js/shared/mtlx-ui.jsx', 'js/shared/hero-grid.jsx'],
        app: 'js/roadmap-app.jsx',
        globalName: 'MtlxRoadmapApp',
    },
    // Dependency-only bundle (no app/globalName): loaded on demand via
    // mtlxLoadViewDeps('galleryDetail') on first overlay open. Never
    // routed to directly, so it's absent from Shell's viewState/render tree.
    galleryDetail: {
        css: [
            'vendor/reactflow/style.css',
            'js/graph/graph-preview.css',
        ],
        scripts: [
            'vendor/reactflow/index.js',
            'vendor/dagre/dagre.min.js',
            'embed/mtlx-viewer.js',
            'js/graph/mtlx-preview-build.js',
            'js/graph/backdrops.js',
        ],
        // The docs implementation panel and the Scene Viewer's material panel
        // load this in the webview, where embed/ is not packaged (see
        // graph.webviewSkip); their 3D preview shows the fallback there.
        webviewSkip: ['embed/mtlx-viewer.js'],
        babelScripts: [
            'js/graph/model.jsx',
            'js/graph/style.jsx',
            'js/graph/legend.jsx',
            'js/graph/node-component.jsx',
            'js/graph/graph-preview.jsx',
        ],
    },
    // Dependency-only bundle: highlight.js and its XML pack, for read-only
    // .mtlx source panes loaded on demand (the About page's Look inside).
    xmlHighlight: {
        css: [],
        scripts: ['vendor/highlightjs/highlight.min.js', 'vendor/highlightjs/xml.min.js'],
        babelScripts: [],
    },
    // Dependency-only bundle for the Theme editor side panel (ThemeEditorHost
    // below), loaded on the first 'mtlx-open-theme-editor' event.
    themeEditor: {
        css: [],
        scripts: [],
        babelScripts: ['js/shared/mtlx-ui.jsx'],
        app: 'js/shared/theme-editor.jsx',
        globalName: 'MtlxThemeEditor',
    },
    scene: {
        css: [],
        // vendor/utif/UTIF.js: loadTifTexture (js/mtlx-engine.js) needs it for
        // scene TIF/UDIM tiles, same dependency the viewer route already has.
        // Decodes .ktx2 compressed textures (loadKtx2Texture, js/mtlx-engine.js).
        scripts: ['vendor/utif/UTIF.js', 'vendor/three/KTX2Loader.js', 'vendor/three/PLYLoader.js', 'js/usd-scene-runtime.js', 'js/usd-scene-sources.js', 'js/usd-scene-lights.js', 'js/usd-scene-skyvis.js', 'js/usd-scene-localenv.js', 'js/shared/render-stage-environment.js', 'js/shared/fx-post.js', 'js/shared/fx-ssao.js', 'js/shared/fx-thickness.js', 'js/shared/fx-shadow-atlas.js', 'js/usd-scene-renderer.js', 'js/shared/gif-encoder.js', 'js/shared/mtlx-turntable.js'],
        babelScripts: ['js/shared/mtlx-ui.jsx', 'js/shared/render-hud.jsx'],
        app: 'js/usd-scene-app.jsx',
        globalName: 'SceneViewerApp',
    },
    compare: {
        css: [],
        scripts: ['vendor/jszip/jszip.min.js', 'js/shared/image-metrics.js'],
        babelScripts: ['js/shared/mtlx-ui.jsx', 'js/shared/render-hud.jsx', 'js/shared/compare-ui.jsx', 'js/shared/preset-picker.jsx'],
        app: 'js/compare-app.jsx',
        globalName: 'MaterialCompareApp',
    },
    builder: {
        css: [],
        // Dependency-free, self-registering custom element (docs/EMBEDDING.md)
        // that drives the live preview - a plain script, not a babelScript.
        scripts: ['embed/mtlx-viewer.js', 'js/gen/theme-swatches.js'],
        babelScripts: ['js/shared/mtlx-ui.jsx', 'js/shared/hero-grid.jsx', 'js/shared/preset-picker.jsx'],
        app: 'js/builder-app.jsx',
        globalName: 'BuilderApp',
    },
    vscode: {
        css: [],
        scripts: [],
        babelScripts: ['js/shared/hero-grid.jsx', 'js/shared/product-page.jsx'],
        app: 'js/vscode-app.jsx',
        globalName: 'VscodeApp',
    },
    desktop: {
        css: [],
        scripts: [],
        babelScripts: ['js/shared/hero-grid.jsx', 'js/shared/product-page.jsx'],
        app: 'js/desktop-app.jsx',
        globalName: 'DesktopApp',
    },
    // The desktop app's start screen: what Home shows inside Electron
    // (parseShellHash below), in place of the website's landing page.
    // Never reached on the web or in VS Code; its file lives under
    // js/desktop/ so the vsix (.vscodeignore's js/* rule) doesn't ship it.
    start: {
        css: [],
        scripts: [],
        babelScripts: [],
        app: 'js/desktop/start-app.jsx',
        globalName: 'DesktopStartApp',
    },
    // "The MaterialX Playground" page (#!about): product-page blocks plus a
    // live stage on the eagerly loaded engine (createMtlxRenderView).
    about: {
        css: [],
        scripts: [],
        babelScripts: ['js/shared/hero-grid.jsx', 'js/shared/product-page.jsx'],
        app: 'js/about-app.jsx',
        globalName: 'AboutApp',
    },
};

// One-shot staleness self-heal, run before the first view's files are
// injected. A session-restore load can serve a cached index.html while
// loadJsxApp's `cache: 'no-cache'` fetches bring back current view
// files; that mismatched pair is exactly what crashes. index.html's
// probe (see its <head>) decides; this only reacts.
let __selfHealDone = false;
async function maybeSelfHeal() {
    if (__selfHealDone) return;
    __selfHealDone = true;
    // The desktop shell never serves a stale cached index.html alongside
    // fresh view files, so there is nothing to self-heal from.
    if (IN_ELECTRON) return;
    if (!window.__MTLX_BUILD_CHECK) return;
    let result = null;
    try {
        result = await window.__MTLX_BUILD_CHECK;
    } catch (e) {
        return; // the probe never rejects, but never gate loading on it
    }
    if (!result || !result.stale || !result.serverId) return;
    // Keyed on the SERVER id, not the page's: a stale intermediary that
    // keeps serving the old document would otherwise reload forever.
    let already = null;
    try { already = sessionStorage.getItem('mtlx_build_reload'); } catch (e) { /* unavailable */ }
    if (already === result.serverId) return;
    try { sessionStorage.setItem('mtlx_build_reload', result.serverId); } catch (e) { /* best-effort */ }
    window.location.reload();
    // Never resolves: reload() is asynchronous, and letting the caller
    // continue would inject the very files this is avoiding.
    await new Promise(() => {});
}

// Loads a view's CSS/scripts/babelScripts + app bundle, in VIEW_DEPS
// order. Memoized per view so the mount effect and the graph editor's
// docs dialog share one in-flight load; failures clear the memo to retry.
const __viewDepsPromises = new Map();
async function loadViewDeps(viewName) {
    if (__viewDepsPromises.has(viewName)) return __viewDepsPromises.get(viewName);
    const dep = VIEW_DEPS[viewName];
    const p = (async () => {
        // MtlxAssets starts its local-vs-remote probe at parse time but
        // resolves async; awaiting it once here lets every lazy view
        // treat isLocal()/repoUrl()/resourcesRoot() as synchronous below.
        await window.MtlxAssets.ready;
        await maybeSelfHeal();
        // webviewSkip: dep scripts not shipped in the vsix and unused in
        // the webview (see the 'graph' entry's comment); requesting them
        // there would 404 and fail the whole view's load.
        const skip = IN_VSCODE && dep.webviewSkip ? dep.webviewSkip : [];
        for (const href of dep.css) await loadCss(href);
        for (const src of dep.scripts) { if (!skip.includes(src)) await loadScript(src); }
        for (const src of dep.babelScripts) await loadJsxApp(src);
        // Dependency-only bundles (e.g. 'galleryDetail') carry no app or
        // globalName: they exist to be awaited for their scripts, not to
        // be mounted as a view themselves.
        if (!dep.app) return;
        await loadJsxApp(dep.app);
        if (!window[dep.globalName]) {
            throw new Error('View "' + viewName + '" loaded but window.' + dep.globalName + ' is missing — a script in its manifest likely failed to parse (see console).');
        }
    })();
    __viewDepsPromises.set(viewName, p);
    p.catch(() => { __viewDepsPromises.delete(viewName); });
    return p;
}

// Decides what a crashed view does about a possibly stale page. `result`
// is the build probe's {stale, serverId}; `guardId` is the server id a
// reload was already tried for. Returns 'none' | 'reload' | 'prompt'.
function staleCrashAction(result, guardId) {
    if (!result || !result.stale || !result.serverId) return 'none';
    return guardId === result.serverId ? 'prompt' : 'reload';
}

// Re-runs the shared build probe (no-store fetch, already skipped for
// dev, file:, offline and embed builds) when a view crashes.
async function probeStaleCrash() {
    if (IN_ELECTRON || IN_VSCODE || EMBED || typeof window.__mtlxCheckBuild !== 'function') return { action: 'none' };
    let result = null;
    try { result = await window.__mtlxCheckBuild(true); } catch (e) { return { action: 'none' }; }
    let guard = null;
    try { guard = sessionStorage.getItem('mtlx_build_reload'); } catch (e) { /* unavailable */ }
    const action = staleCrashAction(result, guard);
    if (action === 'reload') {
        try { sessionStorage.setItem('mtlx_build_reload', result.serverId); } catch (e) { /* best-effort */ }
    }
    return { action };
}

// ------------------------------------------------------------------
// Per-view error boundary. PreviewErrorBoundary (js/shared/mtlx-ui.jsx)
// already documents the problem: "The site ships production React with
// no error boundaries — one render throw anywhere unmounts the ENTIRE
// app." That one only wraps the docs page's 3D preview. This is the
// shell-level counterpart, one per view, so a throw anywhere inside a
// view's own tree degrades to a recoverable card in that view's slot
// instead of taking down #root (and with it every other view, and the
// hash router that lives inside the same tree — see shell.jsx's module
// comment). Defined HERE rather than in mtlx-ui.jsx, deliberately: that
// file is a lazy per-view dependency loaded only after a view first
// activates, so a boundary living there wouldn't exist yet for the very
// first throw.
//
// Catches render-phase and commit-phase throws (including layout/passive
// effects) — the class of bug that caused the production crash this is
// mitigating. It does NOT catch throws from DOM event handlers; React 18
// never routes those through boundaries at all, which is what
// ui-commons.js's window 'error'/'unhandledrejection' listener is for.
// Both funnel into the same mtlxRecordError() ring buffer, so "Copy
// diagnostics" here can surface either kind.
class ViewErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { error: null, info: null, copied: false, stale: null };
        this.handleReload = () => window.location.reload();
        this.handleCopy = () => {
            const text = this.diagnosticsText();
            const copy = window.copyTextToClipboard
                || ((s) => (navigator.clipboard ? navigator.clipboard.writeText(s) : Promise.reject(new Error('Clipboard unavailable'))));
            Promise.resolve(copy(text)).then(() => {
                this.setState({ copied: true });
                clearTimeout(this._copiedTimer);
                this._copiedTimer = setTimeout(() => this.setState({ copied: false }), 1500);
            }, (err) => console.error('[mtlx] Copy diagnostics failed:', err));
        };
    }
    static getDerivedStateFromError(error) { return { error }; }
    componentDidCatch(error, info) {
        this.setState({ info });
        // Also feed the global ring buffer (ui-commons.js) — the same
        // trail "Copy diagnostics" reads from a live window.onerror catch,
        // so a render-phase crash and a later event-handler crash both
        // show up together.
        if (window.mtlxRecordError) {
            window.mtlxRecordError('View "' + (this.props.view || '?') + '" render crash: '
                + String((error && (error.stack || error.message)) || error)
                + (info && info.componentStack ? '\nComponent stack:' + info.componentStack : ''));
        }
        console.error('[mtlx] ViewErrorBoundary caught an error in view "' + (this.props.view || '?') + '":', error, info);
        probeStaleCrash().then(({ action }) => {
            if (action === 'none') return;
            this.setState({ stale: action });
            if (action === 'reload') window.location.reload();
        });
    }
    componentWillUnmount() { clearTimeout(this._copiedTimer); }
    diagnosticsText() {
        const { error, info } = this.state;
        const detail = 'Crashed view: ' + (this.props.view || '?')
            + '\nError: ' + String((error && (error.stack || error.message)) || error)
            + (info && info.componentStack ? '\nComponent stack:' + info.componentStack : '');
        return window.mtlxDiagnosticsText ? window.mtlxDiagnosticsText(detail) : detail;
    }
    render() {
        if (this.state.error && this.state.stale) {
            return (
                <div className="flex flex-col items-center justify-center h-40 gap-3 text-sm text-center px-4 text-fg-soft" data-testid="stale-crash">
                    <span>A new version of the Playground was just published. {this.state.stale === 'reload' ? 'Reloading...' : 'Please reload the page.'}</span>
                    {this.state.stale === 'prompt' && (
                        <button
                            type="button"
                            onClick={this.handleReload}
                            className="text-xs px-3 py-1.5 rounded-lg border bg-control/80 border-line-strong text-fg-soft hover:bg-hover transition-colors"
                        >
                            Reload page
                        </button>
                    )}
                </div>
            );
        }
        if (this.state.error) {
            const { error, info } = this.state;
            return (
                <div className="flex flex-col items-center justify-center h-40 gap-3 text-error text-sm text-center px-4">
                    <span>This view crashed: {String((error && error.message) || error)}</span>
                    {info && info.componentStack && (
                        <pre className="max-w-full max-h-24 overflow-auto text-left text-[10px] leading-snug text-fg-subtle bg-surface-sunken/50 border border-line-subtle rounded p-2 whitespace-pre-wrap">
                            {info.componentStack.trim()}
                        </pre>
                    )}
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={this.handleReload}
                            className="text-xs px-3 py-1.5 rounded-lg border bg-control/80 border-line-strong text-fg-soft hover:bg-hover transition-colors"
                        >
                            Reload page
                        </button>
                        <button
                            type="button"
                            onClick={this.handleCopy}
                            className="text-xs px-3 py-1.5 rounded-lg border bg-control/80 border-line-strong text-fg-soft hover:bg-hover transition-colors"
                        >
                            {this.state.copied ? 'Copied!' : 'Copy diagnostics'}
                        </button>
                    </div>
                </div>
            );
        }
        return this.props.children;
    }
}

// Hash -> view routing, shared between Shell's synchronous initial read
// (so a direct #!gallery load never first mounts the hidden home view)
// and its hashchange/popstate listeners below.
function parseShellHash() {
    if (EMBED) return 'docs';
    // js/site-header.js is the source of truth for hash->view routing;
    // this inline fallback is defensive-only and should never actually run.
    const route = window.shellRouteFor ? window.shellRouteFor(window.location.hash || '') : 'home';
    // The desktop app's Home is its start screen (VIEW_DEPS.start); the
    // hash stays '#!home', so links, the header and main.js are unchanged.
    return IN_ELECTRON && route === 'home' ? 'start' : route;
}

// Styled stand-in for the native close-confirm dialog (main.js's
// requestCloseConfirmation), shown here so it stays visible even if
// the dirty view is hidden behind Home. Inert on web (event never fires).
function DesktopCloseConfirmDialog() {
    const [open, setOpen] = React.useState(false);

    React.useEffect(() => {
        if (!window.__MTLX_ELECTRON__) return undefined;
        const onRequest = (e) => {
            if (e.detail && e.detail.withdraw) {
                setOpen(false);
                return;
            }
            setOpen(true);
            // Tell main the dialog is showing: cancels its native-dialog
            // fallback timer so a slow decision here doesn't stack a
            // native dialog on top.
            if (typeof window.__mtlxRespondCloseConfirm === 'function') {
                window.__mtlxRespondCloseConfirm('shown');
            }
        };
        window.addEventListener('mtlx-desktop-close-confirm', onRequest);
        return () => window.removeEventListener('mtlx-desktop-close-confirm', onRequest);
    }, []);

    const respond = (choice) => {
        setOpen(false);
        if (typeof window.__mtlxRespondCloseConfirm === 'function') {
            window.__mtlxRespondCloseConfirm(choice);
        }
    };

    // Esc = Cancel, matching the graph editor's own dialogs.
    React.useEffect(() => {
        if (!open) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') respond('cancel'); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    if (!open) return null;
    return (
        // fixed + z-[70], above the header's own z-60: the window itself
        // is closing here, so the usual below-header scrim convention
        // does not apply.
        <div
            className="fixed inset-0 z-[70] flex items-center justify-center bg-scrim/85"
            onMouseDown={() => respond('cancel')}
        >
            <div
                className="bg-surface-raised border border-line-strong rounded-lg shadow-2xl w-80 max-w-[90%] p-4"
                onMouseDown={(e) => e.stopPropagation()}
            >
                <div className="text-sm font-semibold text-fg mb-1">This document has unsaved changes.</div>
                <div className="text-[12px] text-fg-muted mb-4">
                    Do you want to save the changes before closing?
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                    <button
                        onClick={() => respond('cancel')}
                        className="h-7 inline-flex items-center justify-center text-[11px] px-2.5 rounded-md border bg-control/80 border-line-strong text-fg-secondary hover:bg-hover/80 transition-colors"
                    >Cancel</button>
                    <button
                        onClick={() => respond('discard')}
                        className="h-7 inline-flex items-center justify-center text-[11px] px-2.5 rounded-md border bg-control/80 border-line-strong text-fg-secondary hover:bg-hover/80 transition-colors"
                    >Discard</button>
                    <button
                        autoFocus
                        onClick={() => respond('save')}
                        className="h-7 inline-flex items-center justify-center text-[11px] px-2.5 rounded-md border mtlx-fill-accent-translucent border-accent-base text-on-accent mtlx-fill-accent-translucent-hover transition-colors"
                    >Save and Close</button>
                </div>
            </div>
        </div>
    );
}

// Main-to-renderer notice channel (main.js's sendNotice/broadcastNotice
// over 'mtlx-notice'): safe-mode startup, GPU-process restarts, etc.
// Inert on web (event never fires); dedupes by kind, caps at 3.
function DesktopNoticeBar() {
    const [notices, setNotices] = React.useState([]);

    React.useEffect(() => {
        if (!window.__MTLX_ELECTRON__) return undefined;
        const onNotice = (e) => {
            const notice = e.detail;
            if (!notice || !notice.kind) return;
            // { kind, clear: true } retracts a notice whose cause went away.
            if (notice.clear) {
                setNotices((prev) => prev.filter((n) => n.kind !== notice.kind));
                return;
            }
            setNotices((prev) => [notice, ...prev.filter((n) => n.kind !== notice.kind)].slice(0, 3));
        };
        window.addEventListener('mtlx-desktop-notice', onNotice);
        return () => window.removeEventListener('mtlx-desktop-notice', onNotice);
    }, []);

    if (!window.__MTLX_ELECTRON__ || notices.length === 0) return null;

    const dismiss = (kind) => {
        setNotices((prev) => prev.filter((n) => n.kind !== kind));
        // Main clears the update notice in every window.
        if (kind === 'update-available' && window.__mtlxUpdates) window.__mtlxUpdates.dismiss();
    };

    return (
        <div
            id="mtlx-desktop-notice-bar"
            className="fixed left-1/2 -translate-x-1/2 z-40 flex flex-col items-stretch gap-2 w-[28rem] max-w-[92%] pointer-events-none"
            style={{ top: 'calc(var(--mtlx-header-h, 0px) + 10px)' }}
        >
            {notices.map((n) => (
                <div
                    key={n.kind}
                    id={'mtlx-desktop-notice-' + n.kind}
                    className={'pointer-events-auto flex items-start gap-2 rounded-lg border backdrop-blur px-3 py-2 text-[12px] shadow-lg '
                        + (n.level === 'warn'
                            ? 'border-warning-border/50 bg-warning-bg/30 text-warning-text'
                            : 'border-line-strong/50 bg-surface-raised/30 text-fg-soft')}
                >
                    {n.update && typeof n.update.version === 'string' ? (
                        <DesktopUpdateNoticeBody text={n.text} version={n.update.version} />
                    ) : (
                        <span className="flex-1">{n.text}</span>
                    )}
                    <button
                        type="button"
                        title="Dismiss"
                        onClick={() => dismiss(n.kind)}
                        className={(n.level === 'warn' ? 'text-warning-text hover:text-warning-text-strong' : 'text-fg-soft hover:text-fg')
                            + ' leading-none'}
                        aria-label="Dismiss"
                    >
                        ×
                    </button>
                </div>
            ))}
        </div>
    );
}

// Update notice body: the release page opens in the system browser through
// main, which builds the URL from the version itself (main.js openReleasePage).
function DesktopUpdateNoticeBody({ text, version }) {
    const U = window.__mtlxUpdates;
    if (!U) return <span className="flex-1">{text}</span>;
    const btn = 'h-6 inline-flex items-center justify-center text-[11px] px-2 rounded-md border transition-colors';
    return (
        <span className="flex-1 flex flex-col gap-1.5">
            <span>{text}</span>
            <span className="flex items-center gap-2 flex-wrap">
                <button
                    type="button"
                    onClick={() => U.openRelease(version)}
                    className={btn + ' mtlx-fill-accent-translucent border-accent-base text-on-accent mtlx-fill-accent-translucent-hover'}
                >Download</button>
                <button
                    type="button"
                    onClick={() => U.openRelease(version)}
                    className="text-[11px] text-accent-fg hover:text-accent-fg-strong underline"
                >Release notes</button>
                <button
                    type="button"
                    onClick={() => U.skip(version)}
                    className={btn + ' bg-control/80 border-line-strong text-fg-secondary hover:bg-hover/80'}
                >Skip this version</button>
            </span>
        </span>
    );
}

const UPDATE_FREQUENCY_LABELS = { launch: 'Every launch', daily: 'Once a day', weekly: 'Once a week', never: 'Never' };

function describeUpdateResult(state) {
    const r = state && state.lastResult;
    if (!r) return null;
    if (r.status === 'up-to-date') return 'Up to date';
    if (r.status === 'available') {
        return 'Version ' + r.latest + ' is available' + (state.skippedVersion === r.latest ? ' (skipped)' : '');
    }
    return 'Could not check: ' + (r.reason || 'unknown error');
}

const DESKTOP_RELAUNCH_NOTE = 'Takes effect after relaunch';
const DESKTOP_RELOAD_NOTE = 'Takes effect after reload';

// One row of the desktop Settings dialog, in the render settings panel's row idiom:
// label, hint and an optional restart note on the left, the control on the right.
function DesktopSettingRow({ label, hint, note, children, testId, stacked }) {
    return (
        <div data-testid={testId} className="py-2.5 border-b border-line/60 last:border-b-0">
            <div className={stacked ? '' : 'flex items-center justify-between gap-3'}>
                <div className="min-w-0">
                    <div className="text-xs font-medium text-fg-secondary">{label}</div>
                    {hint ? <div className="mt-0.5 text-[11px] text-fg-muted">{hint}</div> : null}
                    {note ? (
                        <div className="mt-0.5 flex items-center gap-1 text-[11px] text-fg-subtle">
                            <MtlxIcon name="refresh" className="w-3 h-3 shrink-0" />{note}
                        </div>
                    ) : null}
                </div>
                {children ? <div className={stacked ? 'mt-2' : 'shrink-0'}>{children}</div> : null}
            </div>
        </div>
    );
}

// A ranged number as the viewer's slider plus number field (SliderField), in a settings row.
function DesktopSliderRow({ label, hint, note, unit, value, min, max, step, defaultValue, onChange, testId, children }) {
    const commit = (v) => {
        const n = v === '' ? defaultValue : Number(v);
        if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, Math.round(n / step) * step)));
    };
    return (
        <div data-testid={testId} className="py-2.5 border-b border-line/60 last:border-b-0">
            <SliderField label={label} unit={unit} value={value} min={min} max={max} step={step}
                defaultValue={defaultValue} onSlider={commit} onNumber={commit} />
            {hint ? <div className="mt-1 text-[11px] text-fg-muted">{hint}</div> : null}
            {note ? <div className="mt-0.5 text-[11px] text-fg-subtle">{note}</div> : null}
            {children}
        </div>
    );
}

// Updates tab: the staged frequency plus the live state and Check now. A manual
// check always asks once, "Never" included: the click is the user's consent.
function DesktopUpdateCheckRow({ frequency, defaultFrequency, onFrequency }) {
    const [state, setState] = React.useState(null);
    const [checking, setChecking] = React.useState(false);
    const U = window.__mtlxUpdates;

    React.useEffect(() => {
        if (!U) return undefined;
        let cancelled = false;
        U.getState().then((s) => { if (!cancelled && s) setState(s); });
        return () => { cancelled = true; };
    }, []);

    if (!U || !state) return null;
    const value = UPDATE_FREQUENCY_LABELS[frequency] ? frequency : 'daily';
    const checkNow = () => {
        setChecking(true);
        U.checkNow().then((s) => { if (s) setState(s); }).finally(() => setChecking(false));
    };
    const result = checking ? 'Checking…' : describeUpdateResult(state);
    const last = state.lastCheckedAt ? new Date(state.lastCheckedAt).toLocaleString() : 'never';
    return (
        <div id="mtlx-desktop-update-row">
            <DesktopSettingRow
                label="Check for updates automatically"
                hint={'Asks GitHub (api.github.com) for the latest release. Nothing is downloaded or installed. "Never" sends no request on its own.'}
            >
                <MtlxSelect
                    value={value}
                    options={['launch', 'daily', 'weekly', 'never']}
                    labels={UPDATE_FREQUENCY_LABELS}
                    defValue={defaultFrequency || 'daily'}
                    onChange={onFrequency}
                    ariaLabel="Check for updates automatically"
                    size="sm"
                    variant="field"
                />
            </DesktopSettingRow>
            <DesktopSettingRow
                label={'Version ' + state.currentVersion}
                hint={<React.Fragment>
                    <span className="block">Last checked: {last}</span>
                    {result ? <span className="block text-fg-soft">{result}</span> : null}
                    <span className="block">Check now sends one request, whatever the frequency.</span>
                </React.Fragment>}
            >
                <button type="button" disabled={checking} onClick={checkNow} className={BTN_SECONDARY}>Check now</button>
            </DesktopSettingRow>
        </div>
    );
}

// Renderer-side settings (no main involvement): load, default and save per key.
// Theme and quality go through their own runtimes, so the header picker and the
// viewers' presets stay in sync with what is stored here.
const DESKTOP_QUALITY_SURFACES = ['viewer', 'compare'];
const readFlag = (key) => { try { return !!localStorage.getItem(key); } catch (e) { return false; } };
const writeFlag = (key, on) => {
    try {
        if (on) localStorage.setItem(key, '1');
        else localStorage.removeItem(key);
    } catch (e) { /* storage blocked */ }
};
const DESKTOP_LOCAL_FIELDS = {
    theme: {
        load: () => (window.MtlxTheme && window.MtlxTheme.getPreference()) || 'system',
        def: () => 'system',
        save: (v) => { if (window.MtlxTheme) window.MtlxTheme.setPreference(v); },
    },
    reduceMotion: {
        load: () => (window.MtlxMotion ? window.MtlxMotion.preference() : 'system'),
        def: () => 'system',
        save: (v) => { if (window.MtlxMotion) window.MtlxMotion.setPreference(v); },
    },
    defaultQuality: {
        load: () => window.MtlxRenderSettings.getLevel(DESKTOP_QUALITY_SURFACES[0]),
        def: () => window.MtlxRenderSettings.getDefaultLevel(DESKTOP_QUALITY_SURFACES[0]),
        save: (v) => DESKTOP_QUALITY_SURFACES.forEach((s) => window.MtlxRenderSettings.setLevel(s, v)),
    },
    autosave: {
        load: () => !window.MtlxAutosave || window.MtlxAutosave.storedEnabled(),
        def: () => true,
        save: (v) => { if (window.MtlxAutosave) window.MtlxAutosave.setEnabled(v); },
    },
    debugShaders: { load: () => readFlag('mtlxDebugShaders'), def: () => false, save: (v) => writeFlag('mtlxDebugShaders', v) },
    perfLog: { load: () => readFlag('mtlxPerfLog'), def: () => false, save: (v) => writeFlag('mtlxPerfLog', v) },
};

const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// A built-in tab from its keys: main keys go to main in one validated patch
// (desktop-settings.js), local keys through DESKTOP_LOCAL_FIELDS.
function builtinDesktopTab(id, label, keys, render) {
    const local = (k) => DESKTOP_LOCAL_FIELDS[k];
    return {
        id, label, render,
        load: (ctx) => {
            const out = {};
            keys.forEach((k) => { out[k] = local(k) ? local(k).load() : ctx.main[k]; });
            return out;
        },
        defaults: (ctx) => {
            const out = {};
            keys.forEach((k) => { out[k] = local(k) ? local(k).def() : (ctx.main.defaults || {})[k]; });
            return out;
        },
        apply: async (values, prev, ctx) => {
            const patch = {};
            keys.forEach((k) => {
                if (sameValue(values[k], prev[k])) return;
                if (local(k)) local(k).save(values[k]);
                else patch[k] = values[k];
            });
            if (!Object.keys(patch).length || typeof window.__mtlxApplyDesktopSettings !== 'function') return {};
            const result = await window.__mtlxApplyDesktopSettings(patch);
            if (result) ctx.updateMain(result);
            return {};
        },
    };
}

function DesktopRecentLimitRow({ values, set, defaults }) {
    const [cleared, setCleared] = React.useState(false);
    const clear = () => {
        if (typeof window.__mtlxClearRecents === 'function') window.__mtlxClearRecents();
        setCleared(true);
    };
    return (
        <DesktopSliderRow
            label="Recent files" unit="files" value={values.recentLimit} min={1} max={30} step={1}
            defaultValue={defaults.recentLimit} onChange={(n) => set({ recentLimit: n })}
            hint="How many recently opened files the start screen, Open Recent and the jump list keep."
        >
            <div className="mt-2 flex items-center gap-2">
                <button type="button" onClick={clear} className={BTN_SECONDARY} data-testid="desktop-settings-clear-recents">Clear recent files</button>
                {cleared ? <span className="text-[11px] text-fg-muted">Cleared.</span> : null}
            </div>
        </DesktopSliderRow>
    );
}

const DESKTOP_TABS = [
    builtinDesktopTab('general', 'General',
        ['documentOpenView', 'openInNewWindow', 'showStartScreen', 'restoreSession', 'recentLimit', 'showRecentInSystem'],
        ({ values, set, defaults, ctx }) => {
            const platform = ctx.main.platform;
            return (
                <React.Fragment>
                    <DesktopSettingRow label="Open documents into" hint="The view a document lands in when it is opened without a specific view.">
                        <MtlxSelect value={values.documentOpenView} options={['graph', 'viewer']}
                            labels={{ graph: 'Graph Editor', viewer: 'Material Viewer' }} defValue={defaults.documentOpenView}
                            onChange={(v) => set({ documentOpenView: v })} ariaLabel="Open documents into" size="sm" variant="field" />
                    </DesktopSettingRow>
                    <DesktopSettingRow label="Open files in a new window" hint="Documents opened from the OS get their own window instead of the current one.">
                        <Toggle checked={!!values.openInNewWindow} onChange={(v) => set({ openInNewWindow: v })} />
                    </DesktopSettingRow>
                    <DesktopSettingRow label="Show the start screen on launch" hint="Same setting as the start screen's own checkbox.">
                        <Toggle checked={!!values.showStartScreen} onChange={(v) => set({ showStartScreen: v })} />
                    </DesktopSettingRow>
                    <DesktopSettingRow label="Reopen last session on launch"
                        hint="Reopens last session's windows with their documents and tools. Unsaved changes are not part of it; autosave keeps those.">
                        <Toggle checked={!!values.restoreSession} onChange={(v) => set({ restoreSession: v })} />
                    </DesktopSettingRow>
                    <DesktopRecentLimitRow values={values} set={set} defaults={defaults} />
                    {(platform === 'win32' || platform === 'darwin') ? (
                        <DesktopSettingRow label={platform === 'darwin' ? 'Show recent files in the Dock' : 'Show recent files in the taskbar'}
                            hint={'Publishes recently opened files to the ' + (platform === 'darwin' ? 'Dock menu.' : 'taskbar jump list.')}>
                            <Toggle checked={!!values.showRecentInSystem} onChange={(v) => set({ showRecentInSystem: v })} />
                        </DesktopSettingRow>
                    ) : null}
                    {values.showRecentInSystem && platform === 'win32' && ctx.main.jumpListStatus === 'blocked' ? (
                        <div className="flex items-start gap-1.5 rounded border border-warning-hue/40 bg-warning-hue/10 px-2 py-1.5 text-[11px] text-warning-text mt-2">
                            Windows is blocking recent files from appearing in the jump list. Turn on
                            "Show recommended files in Start, recent files in File Explorer, and items in Jump Lists"
                            in Settings &gt; Personalization &gt; Start to fix this.
                        </div>
                    ) : null}
                </React.Fragment>
            );
        }),
    builtinDesktopTab('appearance', 'Appearance', ['theme', 'interfaceZoom', 'reduceMotion'],
        ({ values, set, defaults }) => {
            const list = (window.MtlxTheme && window.MtlxTheme.list()) || [];
            const themes = [{ value: 'system', label: 'System' }].concat(list.filter((t) => t.id !== 'vscode').map((t) => ({ value: t.id, label: String(t.label || t.id) })));
            if (!themes.some((t) => t.value === values.theme)) themes.push({ value: values.theme, label: values.theme });
            const os = window.MtlxMotion && window.MtlxMotion.osReduced() ? 'on' : 'off';
            return (
                <React.Fragment>
                    <DesktopSettingRow label="Theme" hint="Same choice as the header's theme menu.">
                        <MtlxSelect value={values.theme} options={themes} defValue={defaults.theme}
                            onChange={(v) => set({ theme: v })} ariaLabel="Theme" size="sm" variant="field" />
                    </DesktopSettingRow>
                    <DesktopSliderRow label="Interface zoom" unit="%" value={values.interfaceZoom} min={90} max={150} step={10}
                        defaultValue={defaults.interfaceZoom} onChange={(n) => set({ interfaceZoom: n })}
                        hint="Scales the whole interface in every window." />
                    <DesktopSettingRow label="Reduce motion" hint={'Turns off animated transitions. Follow system uses the OS setting, currently ' + os + '.'}>
                        <MtlxSelect value={values.reduceMotion} options={['system', 'on', 'off']}
                            labels={{ system: 'Follow system', on: 'On', off: 'Off' }} defValue={defaults.reduceMotion}
                            onChange={(v) => set({ reduceMotion: v })} ariaLabel="Reduce motion" size="sm" variant="field" />
                    </DesktopSettingRow>
                </React.Fragment>
            );
        }),
    builtinDesktopTab('rendering', 'Rendering', ['safeMode', 'highPerformanceGpu', 'defaultQuality'],
        ({ values, set, ctx }) => {
            const H = window.MtlxRenderHud;
            const platform = ctx.main.platform;
            const levels = [{ id: 'performance', label: 'Performance', icon: 'bolt', title: 'Fastest to build and draw' }].concat(H.PREVIEW_QUALITY_LEVELS);
            return (
                <React.Fragment>
                    <DesktopSettingRow label="Safe mode (software rendering)" note={DESKTOP_RELAUNCH_NOTE}
                        hint="Turns off hardware acceleration. Use it if views stay blank or the app crashes on this machine.">
                        <Toggle checked={!!values.safeMode} onChange={(v) => set({ safeMode: v })} />
                    </DesktopSettingRow>
                    {(platform === 'win32' || platform === 'darwin') ? (
                        <DesktopSettingRow label="Prefer the high-performance GPU" note={DESKTOP_RELAUNCH_NOTE}
                            hint="On machines with two GPUs, asks for the discrete one. Ignored in safe mode.">
                            <Toggle checked={!!values.highPerformanceGpu} onChange={(v) => set({ highPerformanceGpu: v })} />
                        </DesktopSettingRow>
                    ) : null}
                    <DesktopSettingRow stacked label="Default render quality"
                        hint="The Material Viewer and Material Compare preset. Applied to open views too; the Scene Viewer keeps its own preset.">
                        <div className="flex">
                            <H.QualitySegments tone="panel" levels={levels} value={values.defaultQuality}
                                testIdPrefix="desktop-settings-quality" onChange={(id) => set({ defaultQuality: id })} />
                        </div>
                    </DesktopSettingRow>
                </React.Fragment>
            );
        }),
    builtinDesktopTab('updates', 'Updates', ['updateFrequency'],
        ({ values, set, defaults }) => (
            <DesktopUpdateCheckRow frequency={values.updateFrequency} defaultFrequency={defaults.updateFrequency}
                onFrequency={(v) => set({ updateFrequency: v })} />
        )),
    builtinDesktopTab('files', 'Files', ['autosave'],
        ({ values, set }) => (
            <DesktopSettingRow label="Autosave" note={DESKTOP_RELOAD_NOTE}
                hint="Keeps a recovery copy of unsaved Graph Editor changes, offered after a crash or a forced quit. It saves on every edit, so there is no interval to set.">
                <Toggle checked={!!values.autosave} onChange={(v) => set({ autosave: v })} />
            </DesktopSettingRow>
        )),
];

function DesktopAdvancedFolders() {
    const open = (name) => { if (typeof window.__mtlxOpenAppFolder === 'function') window.__mtlxOpenAppFolder(name); };
    return (
        <DesktopSettingRow label="App folders" hint="The settings folder holds this app's settings, recent files and start screen thumbnails.">
            <div className="flex items-center gap-2">
                <button type="button" onClick={() => open('logs')} className={BTN_SECONDARY}>Open logs folder</button>
                <button type="button" onClick={() => open('settings')} className={BTN_SECONDARY}>Open settings folder</button>
            </div>
        </DesktopSettingRow>
    );
}

function DesktopResetAllRow({ onResetAll, busy }) {
    const [confirming, setConfirming] = React.useState(false);
    return (
        <DesktopSettingRow label="Reset all settings" hint={confirming
            ? 'Every setting in every tab goes back to its default and is applied now. Recent files and custom themes are kept.'
            : 'Back to the defaults in every tab, applied at once.'}>
            {confirming ? (
                <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setConfirming(false)} className={BTN_SECONDARY}>Cancel</button>
                    <button type="button" disabled={busy} data-testid="desktop-settings-reset-all-confirm"
                        onClick={() => { setConfirming(false); onResetAll(); }}
                        className={BTN_SECONDARY + ' hover:text-error hover:border-error-border/60'}>Reset all settings</button>
                </div>
            ) : (
                <button type="button" onClick={() => setConfirming(true)} className={BTN_SECONDARY}>Reset all settings&hellip;</button>
            )}
        </DesktopSettingRow>
    );
}

const DESKTOP_ADVANCED_TAB = builtinDesktopTab('advanced', 'Advanced', ['debugShaders', 'perfLog'],
    ({ values, set, onResetAll, busy }) => (
        <React.Fragment>
            <DesktopSettingRow label="Shader debug output" note={DESKTOP_RELOAD_NOTE}
                hint="Logs generated GLSL, uniforms and preview documents to the developer console (View > Toggle Developer Tools).">
                <Toggle checked={!!values.debugShaders} onChange={(v) => set({ debugShaders: v })} />
            </DesktopSettingRow>
            <DesktopSettingRow label="Graph timing log" note={DESKTOP_RELOAD_NOTE} hint="Logs Graph Editor and engine timings to the developer console.">
                <Toggle checked={!!values.perfLog} onChange={(v) => set({ perfLog: v })} />
            </DesktopSettingRow>
            <DesktopAdvancedFolders />
            <DesktopResetAllRow onResetAll={onResetAll} busy={busy} />
        </React.Fragment>
    ));

// Extra tabs registered by other scripts: (window.MtlxDesktopSettingsTabs ||= []).push({ id, label, load?,
// defaults, apply, render }). load/defaults return the values; render({ values, set, defaults, ui }) stages with set(patch);
// apply(values, previous) runs on Apply/OK when changed, may resolve { relaunch: true }; a failure stays inside its tab.
window.MtlxDesktopSettingsTabs = window.MtlxDesktopSettingsTabs || [];
const DESKTOP_TAB_ID_RE = /^[a-z0-9-]{1,32}$/;

function extensionDesktopTabs() {
    const reserved = DESKTOP_TABS.map((t) => t.id).concat(DESKTOP_ADVANCED_TAB.id);
    const out = [];
    (Array.isArray(window.MtlxDesktopSettingsTabs) ? window.MtlxDesktopSettingsTabs : []).forEach((t) => {
        const ok = t && typeof t === 'object' && typeof t.id === 'string' && DESKTOP_TAB_ID_RE.test(t.id)
            && typeof t.label === 'string' && typeof t.render === 'function' && typeof t.defaults === 'function' && typeof t.apply === 'function'
            && (t.load === undefined || typeof t.load === 'function') && reserved.indexOf(t.id) === -1 && !out.some((o) => o.id === t.id);
        if (!ok) {
            console.warn('[settings] ignored a desktop settings tab with a missing or reserved id, label or function', t && t.id);
            return;
        }
        out.push({
            id: t.id, label: t.label, extension: true,
            load: () => (t.load ? t.load() : t.defaults()),
            defaults: () => t.defaults(),
            apply: (values, prev) => t.apply(values, prev),
            render: (props) => t.render({ values: props.values, set: props.set, defaults: props.defaults, ui: props.ui }),
        });
    });
    return out;
}

// Contains a throwing tab render to that tab's body.
class DesktopSettingsTabBoundary extends React.Component {
    constructor(props) { super(props); this.state = { error: null }; }
    static getDerivedStateFromError(error) { return { error }; }
    render() {
        if (this.state.error) {
            return <div className="py-3 text-[11px] text-error">{'This tab failed to draw: ' + String((this.state.error && this.state.error.message) || this.state.error)}</div>;
        }
        return this.props.children;
    }
}

const DESKTOP_SETTINGS_UI = { Row: DesktopSettingRow, SliderRow: DesktopSliderRow, RELAUNCH_NOTE: DESKTOP_RELAUNCH_NOTE, RELOAD_NOTE: DESKTOP_RELOAD_NOTE };

// Settings dialog opened from the header cog (js/site-header.js), a normal
// below-header popup. Every tab's values are staged: Apply or OK writes the
// tabs that changed, Cancel, Escape and an outside click drop the changes.
function DesktopSettingsDialog() {
    const [open, setOpen] = React.useState(false);
    // MtlxSelect, Toggle and SliderField (mtlx-ui.jsx) and the tab strip
    // (render-hud.jsx) are not loaded by Home, this dialog's usual host.
    const [uiReady, setUiReady] = React.useState(() => typeof MtlxSelect !== 'undefined' && !!window.MtlxRenderHud);
    const [main, setMain] = React.useState(null);
    const [tabs, setTabs] = React.useState(null);
    const [saved, setSaved] = React.useState({});
    const [draft, setDraft] = React.useState({});
    const [defaults, setDefaults] = React.useState({});
    const [errors, setErrors] = React.useState({});
    const [active, setActive] = React.useState('general');
    const [busy, setBusy] = React.useState(false);
    const [extRelaunch, setExtRelaunch] = React.useState(false);
    const panelRef = React.useRef(null);
    const mainRef = React.useRef(null);
    mainRef.current = main;

    React.useEffect(() => {
        if (!open || uiReady) return undefined;
        let cancelled = false;
        loadJsxApp('js/shared/mtlx-ui.jsx')
            .then(() => loadJsxApp('js/shared/render-hud.jsx'))
            .then(() => { if (!cancelled) setUiReady(true); });
        return () => { cancelled = true; };
    }, [open, uiReady]);

    const ctxFor = (m) => ({
        main: m,
        updateMain: (patch) => setMain((prev) => {
            const next = Object.assign({}, prev || {}, patch);
            mainRef.current = next;
            return next;
        }),
    });

    // Loads every tab's values: main's fresh on each open (another window may
    // have changed them), extension tabs from window.MtlxDesktopSettingsTabs.
    const loadAll = async (m, list) => {
        const ctx = ctxFor(m);
        const nextSaved = {}, nextDefaults = {};
        const usable = [];
        for (const tab of list) {
            try {
                nextSaved[tab.id] = await tab.load(ctx);
                nextDefaults[tab.id] = await tab.defaults(ctx);
                usable.push(tab);
            } catch (e) {
                console.warn('[settings] tab "' + tab.id + '" could not load', e);
            }
        }
        setTabs(usable);
        setSaved(nextSaved);
        setDraft(JSON.parse(JSON.stringify(nextSaved)));
        setDefaults(nextDefaults);
        setErrors({});
    };

    React.useEffect(() => {
        if (!window.__MTLX_ELECTRON__) return undefined;
        const onOpen = () => {
            setOpen(true);
            setTabs(null);
            setExtRelaunch(false);
        };
        window.addEventListener('mtlx-desktop-settings', onOpen);
        return () => window.removeEventListener('mtlx-desktop-settings', onOpen);
    }, []);

    React.useEffect(() => {
        if (!open || !uiReady || tabs) return undefined;
        let cancelled = false;
        const get = typeof window.__mtlxGetDesktopSettings === 'function' ? window.__mtlxGetDesktopSettings() : Promise.resolve(null);
        get.then((m) => {
            if (cancelled || !m) return;
            setMain(m);
            mainRef.current = m;
            const ext = extensionDesktopTabs();
            loadAll(m, DESKTOP_TABS.concat(ext, [DESKTOP_ADVANCED_TAB]));
        });
        return () => { cancelled = true; };
    }, [open, uiReady, tabs]);

    React.useEffect(() => {
        if (!open) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    // Outside-pointerdown close (SettingsDialog pattern from mtlx-ui.jsx):
    // this effect only attaches once React has committed the render that
    // follows the click that opened the dialog, so it can never see that
    // same click's own pointerdown. Portaled dropdowns stop their own.
    React.useEffect(() => {
        if (!open) return undefined;
        const onDown = (e) => {
            if (panelRef.current && panelRef.current.contains(e.target)) return;
            setOpen(false);
        };
        window.addEventListener('pointerdown', onDown);
        return () => window.removeEventListener('pointerdown', onDown);
    }, [open]);

    const dirtyTabs = (tabs || []).filter((t) => !sameValue(draft[t.id], saved[t.id]));

    // Applies every changed tab in order; a failing tab keeps its staged values and shows why.
    const applyDrafts = async (drafts) => {
        setBusy(true);
        const nextSaved = Object.assign({}, saved);
        const nextErrors = {};
        let relaunch = false;
        for (const tab of tabs || []) {
            const d = drafts[tab.id];
            if (sameValue(d, saved[tab.id])) continue;
            try {
                const r = await tab.apply(d, saved[tab.id], ctxFor(mainRef.current));
                if (r && r.relaunch) relaunch = true;
                nextSaved[tab.id] = JSON.parse(JSON.stringify(d));
            } catch (e) {
                nextErrors[tab.id] = String((e && e.message) || e);
            }
        }
        setSaved(nextSaved);
        setErrors(nextErrors);
        if (relaunch) setExtRelaunch(true);
        setBusy(false);
        try { window.dispatchEvent(new CustomEvent('mtlx-desktop-settings-changed', { detail: mainRef.current })); } catch (e) { /* best-effort */ }
        return Object.keys(nextErrors).length === 0;
    };

    if (!open) return null;

    const activeTab = (tabs || []).find((t) => t.id === active) || (tabs || [])[0];
    const set = (id) => (patch) => setDraft((prev) => Object.assign({}, prev, { [id]: Object.assign({}, prev[id], patch) }));
    const resetTab = () => { if (activeTab) setDraft((prev) => Object.assign({}, prev, { [activeTab.id]: defaults[activeTab.id] })); };
    const resetAllDrafts = () => {
        const next = {};
        (tabs || []).forEach((t) => { next[t.id] = defaults[t.id]; });
        return next;
    };
    const resetAllNow = () => {
        const next = resetAllDrafts();
        setDraft(next);
        applyDrafts(next);
    };
    const onApply = () => applyDrafts(draft);
    const onOk = () => applyDrafts(draft).then((ok) => { if (ok) setOpen(false); });
    const m = main || {};
    const mainRelaunch = m.safeMode !== m.safeModeActive || (!m.safeModeActive && !!m.highPerformanceGpu !== !!m.highPerformanceGpuActive);
    const relaunchPending = mainRelaunch || extRelaunch;
    const H = window.MtlxRenderHud;
    const stripId = (id) => 'settings-' + id;
    const labels = {};
    (tabs || []).forEach((t) => { labels[stripId(t.id)] = t.label; });

    return (
        // top: header height (not inset-0/z-[70]): a normal popup, not the
        // window-closing dialog above, so it stops below the header.
        <div
            className="fixed left-0 right-0 bottom-0 z-50 flex items-center justify-center bg-scrim/85"
            style={{ top: 'var(--mtlx-header-h, 0px)' }}
        >
            <div
                ref={panelRef}
                id="mtlx-desktop-settings"
                className="bg-surface-raised border border-line-strong rounded-lg shadow-2xl w-[36rem] max-w-[92%] h-[32rem] max-h-[85%] flex flex-col overflow-hidden"
            >
                <div className="flex-none flex items-center justify-between px-4 py-2.5 border-b border-line">
                    <div className="text-sm font-semibold text-fg">Settings</div>
                    <button type="button" onClick={() => setOpen(false)} className="mtlx-icon-btn" title="Close" aria-label="Close">
                        <MtlxIcon name="x" />
                    </button>
                </div>
                {!uiReady || !tabs || !activeTab ? (
                    <div className="flex-1 p-4 text-[11px] text-fg-subtle">Loading settings&hellip;</div>
                ) : (
                    <React.Fragment>
                        <H.TabStrip tabs={tabs.map((t) => stripId(t.id))} labels={labels} value={stripId(activeTab.id)}
                            onChange={(id) => setActive(id.slice('settings-'.length))} />
                        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-4 py-1" data-testid={'desktop-settings-tab-' + activeTab.id}>
                            {errors[activeTab.id] ? (
                                <div className="mt-2 text-[11px] text-error">{'Could not apply: ' + errors[activeTab.id]}</div>
                            ) : null}
                            <DesktopSettingsTabBoundary key={activeTab.id}>
                                {activeTab.render({
                                    values: draft[activeTab.id] || {}, set: set(activeTab.id), defaults: defaults[activeTab.id] || {},
                                    ctx: ctxFor(m), ui: DESKTOP_SETTINGS_UI, onResetAll: resetAllNow, busy,
                                })}
                            </DesktopSettingsTabBoundary>
                        </div>
                        {relaunchPending ? (
                            <div className="flex-none flex items-center justify-between gap-2 px-4 py-2 border-t border-line text-[11px] text-fg-muted">
                                <span>Some applied changes take effect after a relaunch.</span>
                                <button type="button" onClick={() => { if (typeof window.__mtlxRelaunch === 'function') window.__mtlxRelaunch(); }}
                                    className={BTN_PRIMARY}>Relaunch now</button>
                            </div>
                        ) : null}
                        <div className="flex-none flex flex-wrap items-center gap-2 px-4 py-2.5 border-t border-line">
                            <button type="button" onClick={resetTab} className={BTN_SECONDARY} title={'Back to the defaults of the ' + activeTab.label + ' tab'}>Reset</button>
                            <button type="button" onClick={() => setDraft(resetAllDrafts())} className={BTN_SECONDARY} title="Back to the defaults in every tab">Reset all</button>
                            <span className="flex-1" />
                            <button type="button" onClick={() => setOpen(false)} className={BTN_SECONDARY}>Cancel</button>
                            <button type="button" onClick={onApply} disabled={busy || !dirtyTabs.length} className={BTN_SECONDARY}>Apply</button>
                            <button type="button" onClick={onOk} disabled={busy} className={BTN_PRIMARY}>OK</button>
                        </div>
                    </React.Fragment>
                )}
            </div>
        </div>
    );
}

// Hand-vendored assets not in window.MTLX_VENDOR_DEPS (js/gen/vendor-deps.js,
// generated from scripts/vendor-deps.mjs), listed here by hand.
const MATERIALX_LIBRARY = { name: 'MaterialX', licenseUrl: 'https://github.com/AcademySoftwareFoundation/MaterialX/blob/HEAD/LICENSE' };
const STATIC_LIBRARIES = [
    MATERIALX_LIBRARY,
    // Inlined as SVG paths in js/shared/ui-commons.js and js/site-header.js,
    // not fetched at runtime, so it never appears in vendor-deps.js.
    { name: 'Tabler Icons', licenseUrl: 'https://github.com/tabler/tabler-icons/blob/HEAD/LICENSE' },
    // js/vendor/EXRLoader.js: a patched copy of three.js's EXRLoader, see
    // js/vendor/VENDORED-CHANGES.md for the exact diff and provenance.
    { name: 'three.js EXRLoader (patched)', licenseUrl: 'https://github.com/mrdoob/three.js/blob/HEAD/LICENSE' },
    // images/materialx-logo.svg, used only to identify the MaterialX
    // project (README.md "Trademarks"), not fetched from vendor-deps.js.
    { name: 'MaterialX logo (Academy Software Foundation)', licenseUrl: 'https://github.com/AcademySoftwareFoundation/artwork' },
];

// Credits list built synchronously from window.MTLX_VENDOR_DEPS plus the
// hand-vendored STATIC_LIBRARIES above, deduped by name and sorted by name.
function buildVendorEntries() {
    const deps = window.MTLX_VENDOR_DEPS || {};
    // The .vsix leaves out `vscode: false` deps, so the extension does not credit them.
    const libs = Object.keys(deps).filter((id) => !(window.__MTLX_VSCODE__ && deps[id].vscode === false))
        .map((id) => ({ name: deps[id].name, licenseUrl: deps[id].licenseUrl }));
    libs.push(...STATIC_LIBRARIES);
    const seen = new Set();
    return libs.filter((lib) => {
        if (seen.has(lib.name)) return false;
        seen.add(lib.name);
        return true;
    }).sort((a, b) => a.name.localeCompare(b.name));
}

// Build Info & Licenses dialog opened from the header (i) button, available in
// every host; it repeats the two disclaimer paragraphs of the web footer strip.
// Taller than DesktopSettingsDialog, to fit the license text.
let __licenseCache = null;
function AboutDialog() {
    const [open, setOpen] = React.useState(false);
    const [about, setAbout] = React.useState(null);
    const [license, setLicense] = React.useState(__licenseCache);
    const [licenseError, setLicenseError] = React.useState(false);
    const vendorEntries = React.useMemo(buildVendorEntries, []);
    const libVersions = React.useMemo(() => {
        const deps = window.MTLX_VENDOR_DEPS || {};
        return {
            three: deps.three ? deps.three.version : null,
            react: deps.react ? deps.react.version : null,
        };
    }, []);
    const [webRelease, setWebRelease] = React.useState(undefined); // undefined = loading, null = none yet
    const panelRef = React.useRef(null);

    const isElectron = !!window.__MTLX_ELECTRON__;
    const isVSCode = !!window.__MTLX_VSCODE__;
    const isWeb = !isElectron && !isVSCode;

    React.useEffect(() => {
        const onOpen = () => {
            setOpen(true);
            if (isElectron && typeof window.__mtlxGetAbout === 'function') {
                window.__mtlxGetAbout().then((info) => { if (info) setAbout(info); });
            }
            if (isWeb && window.mtlxSourceFacts) {
                window.mtlxSourceFacts.then((facts) => setWebRelease((facts && facts.version) || null));
            }
            if (__licenseCache === null) {
                // vsce renames the repo's root LICENSE to LICENSE.txt inside
                // the packaged .vsix (LicenseProcessor). Inside VS Code the
                // webview is always serving that packaged/staged tree, so
                // try LICENSE.txt FIRST there to avoid VS Code logging a
                // resource 404 on every About open; everywhere else
                // (web, Electron) the file is still named LICENSE. Both
                // fetch('LICENSE')/fetch('LICENSE.txt') calls stay as
                // literal strings so scripts/check-vsix-files.mjs's
                // checkRenamedRootFileFallbacks can still find them.
                const fetchOk = (name) => fetch(name).then((res) => { if (!res.ok) throw new Error('bad response'); return res.text(); });
                const fetchLicense = () => (isVSCode
                    ? fetchOk('LICENSE.txt').catch(() => fetchOk('LICENSE'))
                    : fetchOk('LICENSE').catch(() => fetchOk('LICENSE.txt')));
                fetchLicense()
                    .then((text) => { __licenseCache = text; setLicense(text); })
                    .catch(() => setLicenseError(true));
            }
        };
        window.addEventListener('mtlx-about', onOpen);
        return () => window.removeEventListener('mtlx-about', onOpen);
    }, []);

    React.useEffect(() => {
        if (!open) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    // Outside-pointerdown close (SettingsDialog pattern from mtlx-ui.jsx):
    // this effect only attaches once React has committed the render that
    // follows the click that opened the dialog, so it can never see that
    // same click's own pointerdown.
    React.useEffect(() => {
        if (!open) return undefined;
        const onDown = (e) => {
            if (panelRef.current && panelRef.current.contains(e.target)) return;
            setOpen(false);
        };
        window.addEventListener('pointerdown', onDown);
        return () => window.removeEventListener('pointerdown', onDown);
    }, [open]);

    // VS Code test seam: bootstrap.js defines __mtlxAboutReport only for
    // the extension's test transport (mirrors __mtlxSceneReport in
    // usd-scene-app.jsx). Fires once the license fetch settles, reporting
    // the same license text and version string the dialog renders.
    React.useEffect(() => {
        if (!isVSCode || typeof window.__mtlxAboutReport !== 'function') return;
        if (license === null && !licenseError) return;
        const extensionVersion = (window.__MTLX_VSCODE_VERSIONS__ || {}).extension;
        window.__mtlxAboutReport({
            license: license || '',
            licenseError,
            extensionVersionText: extensionVersion ? 'v' + extensionVersion : 'n/a',
        });
    }, [isVSCode, license, licenseError]);

    if (!open) return null;

    // window.MTLX_HEADER_VERSION (js/site-header.js's setVer) holds the
    // 'v1.39.5'-style tag, no visible header pill left to read it from.
    const mtlxVersion = window.MTLX_HEADER_VERSION || null;
    const mtlxReleaseUrl = mtlxVersion
        ? 'https://github.com/AcademySoftwareFoundation/MaterialX/releases/tag/' + mtlxVersion
        : null;
    const buildId = window.__MTLX_BUILD;
    const links = window.SITE_LINKS || {};
    const disclaimerParts = window.SITE_DISCLAIMER_PARTS || {};
    const logoPaths = window.SITE_LOGO_PATHS || '';
    const title = window.SITE_TITLE || 'MaterialX Playground';
    const vscodeVersions = window.__MTLX_VSCODE_VERSIONS__ || {};

    return (
        <div
            className="fixed left-0 right-0 bottom-0 z-50 flex items-center justify-center bg-scrim/85"
            style={{ top: 'var(--mtlx-header-h, 0px)' }}
        >
            <div
                ref={panelRef}
                className="bg-surface-raised border border-line-strong rounded-lg shadow-2xl w-[32rem] max-w-[92%] max-h-[85%] p-4 flex flex-col"
            >
                <div className="flex items-center justify-between gap-3 mb-3">
                    <div className="flex items-center gap-3 mtlx-dialog-brand">
                        <svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24"
                            fill="currentColor" className="mtlx-brand-icon" dangerouslySetInnerHTML={{ __html: logoPaths }} />
                        <div className="min-w-0">
                            <div className="text-base font-semibold">Build Info &amp; Licenses</div>
                            <div className="text-[12px] text-fg-muted">{title}</div>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => setOpen(false)}
                        className="mtlx-icon-btn"
                        title="Close"
                        aria-label="Close"
                    >
                        <MtlxIcon name="x" />
                    </button>
                </div>

                <div className="text-[12px] text-fg-secondary leading-relaxed mb-3">
                    {isElectron ? (
                        about ? (
                            <div>
                                <div>Version {about.appVersion ? 'v' + about.appVersion : 'n/a'}</div>
                                <div>Electron {about.electron} &middot; Chromium {about.chrome} &middot; Node {about.node}</div>
                            </div>
                        ) : (
                            <div className="text-fg-subtle">Loading version info&hellip;</div>
                        )
                    ) : isVSCode ? (
                        <div>
                            <div>Extension {vscodeVersions.extension ? 'v' + vscodeVersions.extension : 'n/a'}</div>
                            <div>VS Code {vscodeVersions.vscode || 'n/a'}</div>
                        </div>
                    ) : (
                        <div>Release {webRelease === undefined ? '…' : (webRelease || 'development build')}</div>
                    )}
                    {mtlxVersion ? (
                        <div>
                            MaterialX{' '}
                            <a href={mtlxReleaseUrl} target="_blank" rel="noopener noreferrer"
                                className="hover:text-accent-fg-strong hover:underline">{mtlxVersion}</a>
                        </div>
                    ) : null}
                    {libVersions && libVersions.three ? <div>three.js {libVersions.three}</div> : null}
                    {libVersions && libVersions.react ? <div>React {libVersions.react}</div> : null}
                    {buildId ? <div>Build {buildId}</div> : null}
                </div>

                <div className="flex flex-wrap gap-3 text-[12px] mb-3">
                    {links.site && !isWeb ? (
                        <a href={links.site} target="_blank" rel="noopener noreferrer"
                            className="text-accent-fg hover:text-accent-fg-strong underline">Website</a>
                    ) : null}
                    {links.repo ? (
                        <a href={links.repo} target="_blank" rel="noopener noreferrer"
                            className="text-accent-fg hover:text-accent-fg-strong underline">GitHub Repository</a>
                    ) : null}
                    {links.issues ? (
                        <a href={links.issues} target="_blank" rel="noopener noreferrer"
                            className="text-accent-fg hover:text-accent-fg-strong underline">Issues</a>
                    ) : null}
                </div>

                {/* Same two paragraphs as the web footer strip (the only place
                    they show in VS Code and Electron). .mtlx-about-disclaimer
                    neutralizes .mtlx-about-experimental's own amber styling. */}
                {disclaimerParts.experimental ? (
                    <div
                        className="mtlx-about-disclaimer flex items-start gap-1.5 rounded border border-experimental-hue/40 bg-experimental-hue/10 px-2 py-1.5 text-[11px] text-warning-text mt-1 mb-3"
                        dangerouslySetInnerHTML={{ __html: disclaimerParts.experimental }}
                    />
                ) : null}
                {disclaimerParts.affiliation ? (
                    <div
                        className="mtlx-about-inner mb-4"
                        style={{ margin: 0, marginBottom: '1rem' }}
                        dangerouslySetInnerHTML={{ __html: disclaimerParts.affiliation }}
                    />
                ) : null}

                {vendorEntries && vendorEntries.length ? (
                    <div className="text-[11px] text-fg-muted mb-1">
                        <span className="text-fg-secondary">Third-party libraries: </span>
                        {vendorEntries.map((lib, i) => (
                            <React.Fragment key={lib.name}>
                                {i > 0 ? ', ' : ''}
                                {lib.licenseUrl ? (
                                    <a href={lib.licenseUrl} target="_blank" rel="noopener noreferrer"
                                        className="text-accent-fg hover:text-accent-fg-strong underline">{lib.name}</a>
                                ) : lib.name}
                            </React.Fragment>
                        ))}
                    </div>
                ) : null}
                <div className="text-[11px] text-fg-muted mb-1">
                    <span className="text-fg-secondary">Assets: </span>
                    Shader Ball and Cloth mesh (CC BY 4.0), MaterialX Shader Ball (Apache-2.0), Dragon (Stanford scan via the Khronos glTF Sample Assets, non-commercial), HDRIs (CC BY 4.0 / CC0), UV checker texture and Motley Patchwork Rug (MIT). See the{' '}
                    {links.repo ? (
                        <a href={links.repo + '#asset-credits'} target="_blank" rel="noopener noreferrer"
                            className="text-accent-fg hover:text-accent-fg-strong underline">README</a>
                    ) : 'README'}{' '}for full attribution.
                </div>
                {vendorEntries && vendorEntries.length ? (
                    <div className="text-[11px] text-fg-subtle mb-3">
                        We believe this list to be complete. If we are missing anything,{' '}
                        {links.issues ? (
                            <a href={links.issues} target="_blank" rel="noopener noreferrer"
                                className="text-fg-muted hover:text-fg-secondary underline">let us know</a>
                        ) : 'let us know'}.
                    </div>
                ) : null}

                <div className="text-[11px] text-fg-muted mb-1">License</div>
                <div className="custom-scrollbar flex-1 min-h-0 overflow-y-auto bg-surface-sunken/60 border border-line rounded-md p-2">
                    {license ? (
                        <pre className="text-[10.5px] text-fg-secondary whitespace-pre-wrap font-mono">{license}</pre>
                    ) : licenseError ? (
                        <div className="text-[11px] text-fg-subtle">License text could not be loaded.</div>
                    ) : (
                        <div className="text-[11px] text-fg-subtle">Loading license&hellip;</div>
                    )}
                </div>
            </div>
        </div>
    );
}

// Theme editor side panel: 'mtlx-open-theme-editor' (header Customize item, or a
// host such as the VS Code sidebar) lazy-loads VIEW_DEPS.themeEditor once, then the
// panel stays mounted (keep-alive). Closing returns focus to whatever opened it.
function ThemeEditorHost() {
    const [state, setState] = React.useState({ status: 'idle', open: false, seq: 0 });
    const openRef = React.useRef(false);
    const openerRef = React.useRef(null);

    React.useEffect(() => {
        if (EMBED) return undefined;
        const onOpen = (e) => {
            if (!openRef.current) {
                const opener = e && e.detail && e.detail.opener;
                openerRef.current = opener && opener.nodeType === 1 ? opener : document.activeElement;
            }
            openRef.current = true;
            setState((s) => ({
                status: s.status === 'idle' || s.status === 'error' ? 'loading' : s.status,
                open: true,
                seq: s.open ? s.seq : s.seq + 1,
            }));
        };
        window.addEventListener('mtlx-open-theme-editor', onOpen);
        return () => window.removeEventListener('mtlx-open-theme-editor', onOpen);
    }, []);

    React.useEffect(() => {
        if (state.status !== 'loading') return;
        loadViewDeps('themeEditor').then(
            () => setState((s) => ({ ...s, status: 'ready' })),
            (err) => {
                console.error('[mtlx] Failed to load the theme editor', err);
                if (window.mtlxRecordError) window.mtlxRecordError('Theme editor load failed: ' + String((err && err.message) || err));
                openRef.current = false;
                setState((s) => ({ ...s, status: 'error', open: false }));
            },
        );
    }, [state.status]);

    const onClose = React.useCallback(() => {
        openRef.current = false;
        setState((s) => ({ ...s, open: false }));
        const el = openerRef.current;
        openerRef.current = null;
        if (el && el.isConnected && typeof el.focus === 'function') {
            try { el.focus(); } catch (e) { /* not focusable */ }
        }
    }, []);

    if (state.status !== 'ready' || !window.MtlxThemeEditor) return null;
    return (
        <ViewErrorBoundary view="theme-editor">
            {React.createElement(window.MtlxThemeEditor, { open: state.open, openSeq: state.seq, onClose })}
        </ViewErrorBoundary>
    );
}

// ------------------------------------------------------------------
// Shell component
// ------------------------------------------------------------------
function Shell() {
    // Initialized from the CURRENT hash, not a hardcoded 'home': site-header.js
    // (which defines window.shellRouteFor) loads before this script runs, so
    // a direct #!gallery load mounts gallery first render, never home.
    const [activeView, setActiveView] = React.useState(parseShellHash);
    const [viewState, setViewState] = React.useState({
        home: { mounted: false, status: 'idle' },
        docs: { mounted: false, status: 'idle' },
        viewer: { mounted: false, status: 'idle' },
        graph: { mounted: false, status: 'idle' },
        compare: { mounted: false, status: 'idle' },
        scene: { mounted: false, status: 'idle' },
        builder: { mounted: false, status: 'idle' },
        vscode: { mounted: false, status: 'idle' },
        desktop: { mounted: false, status: 'idle' },
        whatIsMaterialx: { mounted: false, status: 'idle' },
        gallery: { mounted: false, status: 'idle' },
        roadmap: { mounted: false, status: 'idle' },
        about: { mounted: false, status: 'idle' },
        start: { mounted: false, status: 'idle' },
    });
    // Dismissible amber WebGL2 warning banner shown above docs content
    // (docs itself works fine without WebGL2 — only its embedded 3D node
    // previews don't render). Not per-view state since it's docs-only.
    const [docsWebglBannerDismissed, setDocsWebglBannerDismissed] = React.useState(false);

    // Hash router: '#!viewer'/'#!graph' select those views; '#!docs' or
    // any '#/...' (legacy permalink) means docs, left untouched for
    // docs-app.jsx's own hash logic; anything else means the home view.
    // The initial value comes from the useState initializer above, so this
    // effect only needs to react to LATER navigation.
    React.useEffect(() => {
        const onNav = () => setActiveView(parseShellHash());
        window.addEventListener('hashchange', onNav);
        window.addEventListener('popstate', onNav);
        return () => {
            window.removeEventListener('hashchange', onNav);
            window.removeEventListener('popstate', onNav);
        };
    }, []);

    // A bare desktop launch (no document, no explicit view) lands on Home
    // (main.js). If a crash-recovery draft is waiting in autosave, hop to
    // the graph editor instead so the offer isn't silently missed. Mount-
    // once only: '#!home' is exactly what a bare launch loads, and a later
    // deliberate Home visit must never get rerouted from under the user.
    React.useEffect(() => {
        if (!IN_ELECTRON) return;
        if (window.location.hash !== '#!home') return;
        if (!window.MtlxAutosave || !window.MtlxAutosave.available() || !window.MtlxAutosave.enabled()) return;
        if (window.MtlxAutosave.offerable(null, null).length > 0) {
            window.location.hash = '#!graph';
        }
    }, []);

    // Electron-only drop-to-open: a single dropped .mtlx opens as a real
    // document (main's mtlx-open-path) instead of the in-memory import.
    // Deferred to a microtask so an active view's own drop hook wins first.
    React.useEffect(() => {
        if (!IN_ELECTRON) return undefined;
        const hasFiles = (e) => {
            const t = e.dataTransfer && e.dataTransfer.types;
            return !!t && Array.from(t).indexOf('Files') >= 0;
        };
        const onDragOver = (e) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
        };
        const onDrop = (e) => {
            if (!hasFiles(e)) return;
            // The deferred half of glue.js's __mtlxDesktopOpenFiles: resolve
            // now, while the DataTransfer still has its files, open only if
            // no view hook claimed the drop.
            if (typeof window.__mtlxDesktopPathDrop !== 'function' || typeof window.__mtlxOpenPath !== 'function') return;
            const path = window.__mtlxDesktopPathDrop(e.dataTransfer);
            if (!path) return;
            e.preventDefault();
            queueMicrotask(() => {
                if (!e.__mtlxHandled) window.__mtlxOpenPath(path);
            });
        };
        window.addEventListener('dragover', onDragOver);
        window.addEventListener('drop', onDrop);
        return () => {
            window.removeEventListener('dragover', onDragOver);
            window.removeEventListener('drop', onDrop);
        };
    }, []);

    // Mark a view as mounted the first time it becomes active; once
    // mounted a view stays mounted (kept alive, just hidden) for the
    // lifetime of the page.
    React.useEffect(() => {
        setViewState((prev) => {
            if (prev[activeView].mounted) return prev;
            // viewer/graph/compare hard-require WebGL2 — skip fetching
            // their dependency bundles and go straight to the blocking
            // message below instead. Docs works fine without it.
            if ((activeView === 'viewer' || activeView === 'graph' || activeView === 'compare' || activeView === 'scene') && !hasWebGL2()) {
                return { ...prev, [activeView]: { mounted: true, status: 'no-webgl2' } };
            }
            return { ...prev, [activeView]: { mounted: true, status: 'loading' } };
        });
    }, [activeView]);

    // Load dependencies for any view that just became mounted.
    React.useEffect(() => {
        Object.keys(viewState).forEach((view) => {
            const st = viewState[view];
            if (st.mounted && st.status === 'loading') {
                (async () => {
                    try {
                        await loadViewDeps(view);
                        setViewState((prev) => ({ ...prev, [view]: { mounted: true, status: 'ready' } }));
                    } catch (err) {
                        console.error('Failed to load view', view, err);
                        setViewState((prev) => ({ ...prev, [view]: { mounted: true, status: 'error', error: err } }));
                    }
                })();
            }
        });
    }, [viewState]);

    // document.title per active view.
    React.useEffect(() => {
        if (EMBED) return;
        const titles = {
            home: 'MaterialX Playground — Node Library, Material Viewer & Graph Editor',
            docs: 'MaterialX Playground — Node Library & Documentation',
            viewer: 'MaterialX Playground — Material Viewer',
            graph: 'MaterialX Playground — Node Graph Editor',
            scene: 'MaterialX Playground — USD Scene Viewer',
            compare: 'MaterialX Playground — Material Compare',
            builder: 'MaterialX Playground - Embed Builder',
            vscode: 'MaterialX Playground - VS Code extension',
            desktop: 'MaterialX Playground - Desktop app',
            whatIsMaterialx: 'MaterialX Playground - What is MaterialX?',
            gallery: 'MaterialX Playground - Material Gallery',
            roadmap: 'MaterialX Playground - Roadmap',
            about: 'MaterialX Playground - The MaterialX Playground',
            start: 'MaterialX Playground',
        };
        document.title = titles[activeView] || 'MaterialX Playground — Node Library, Material Viewer & Graph Editor';
    }, [activeView]);

    const renderView = (view) => {
        const st = viewState[view];
        if (!st.mounted) return null;
        const dep = VIEW_DEPS[view];
        const isActive = activeView === view;
        // Wrapper classes mirror each view's own root element: absolute
        // roots (viewer/graph) need #root as `relative` ancestor; flex
        // roots (home/docs) need min-h-0 to shrink instead of overflowing.
        const wrapClass = {
            home: 'p-2 sm:p-6 flex-1 md:min-h-0 md:overflow-y-auto custom-scrollbar',
            docs: EMBED ? 'p-2 flex-1 md:min-h-0' : 'p-2 sm:p-6 flex-1 md:min-h-0',
            // VS Code: full-bleed viewport, no page padding; min-h-0 lets
            // this flex item shrink to #root's height instead of growing
            // past it (see the comment block above).
            viewer: IN_VSCODE ? 'flex-1 min-h-0' : '',
            graph: '',
            compare: '',
            scene: '',
            // The builder means to fill the viewport and let only its
            // sidebar scroll, but min-h-0 alone never enforced that: any
            // overflow reached the document, and since the preview stage
            // derives its height from its own width, the page scrollbar
            // could appear, narrow the stage, stop being needed, and loop.
            // md:pb-3: this view fills the viewport, so p-6's bottom 24px is
            // mostly dead space. Trimming it to the grid's own gap-3 hands
            // the difference to the 1fr row (the canvas) and leaves the
            // sidebar and snippets the same breathing room they have between cards.
            builder: 'p-2 sm:p-6 md:pb-3 flex-1 md:min-h-0 md:overflow-y-auto custom-scrollbar',
            vscode: 'p-2 sm:p-6 flex-1 md:min-h-0 md:overflow-y-auto custom-scrollbar',
            desktop: 'p-2 sm:p-6 flex-1 md:min-h-0 md:overflow-y-auto custom-scrollbar',
            whatIsMaterialx: 'p-2 sm:p-6 flex-1 md:min-h-0 md:overflow-y-auto custom-scrollbar',
            gallery: 'p-2 sm:p-6 flex-1 md:min-h-0 md:overflow-y-auto custom-scrollbar',
            roadmap: 'p-2 sm:p-6 flex-1 md:min-h-0 md:overflow-y-auto custom-scrollbar',
            // A full-viewport slide deck: no page padding, no page scroll.
            about: 'flex-1 min-h-0 relative overflow-hidden',
            // The desktop start screen fills the window and scrolls itself.
            start: 'flex-1 min-h-0 flex flex-col',
        }[view] + (isActive ? '' : ' hidden');

        let content = null;
        if (st.status === 'loading') {
            content = (
                <div className="flex items-center justify-center h-40 text-fg-muted text-sm animate-pulse">
                    Loading…
                </div>
            );
        } else if (st.status === 'error') {
            content = (
                <div className="flex flex-col items-center justify-center h-40 gap-3 text-error text-sm text-center px-4">
                    <span>Failed to load this view: {String((st.error && st.error.message) || st.error)}</span>
                    <button
                        type="button"
                        onClick={() => setViewState((prev) => ({ ...prev, [view]: { mounted: true, status: 'loading' } }))}
                        className="text-xs px-3 py-1.5 rounded-lg border bg-control/80 border-line-strong text-fg-soft hover:bg-hover transition-colors"
                    >
                        Retry
                    </button>
                </div>
            );
        } else if (st.status === 'no-webgl2') {
            // Hard block — viewer/graph's render loops cannot run at all
            // without WebGL2, so there's no degraded mode to fall back to
            // (unlike docs, see the banner below).
            content = (
                <div className="flex items-center justify-center h-40 text-center text-fg-secondary text-sm px-4">
                    {'WebGL2 is not available. The '
                        + (view === 'viewer' ? 'Material Viewer' : view === 'compare' ? 'Material Compare' : view === 'scene' ? 'USD Scene Viewer' : 'Node Graph Editor')
                        + ' needs a WebGL2-capable browser. Try a current Chrome, Firefox, Edge, or Safari, and make sure hardware acceleration is enabled.'}
                </div>
            );
        } else if (st.status === 'ready' && window[dep.globalName]) {
            // Wrapped so a render/effect-phase throw anywhere inside this
            // view degrades to a card in this slot instead of unmounting
            // #root (see ViewErrorBoundary's comment above).
            const rendered = (
                <ViewErrorBoundary view={view}>
                    {React.createElement(window[dep.globalName], { active: isActive })}
                </ViewErrorBoundary>
            );
            if (view === 'home') {
                // No width cap: HomeApp centers itself and scales up past
                // Full HD, which a 1600px cap here would squeeze.
                content = <div>{rendered}</div>;
            } else if (view === 'docs') {
                // Gives App the wrapper its root markup expects so its
                // own `md:h-full` resolves. Docs works without WebGL2
                // (only 3D previews are affected) — warn, don't block.
                const webglBanner = !hasWebGL2() && !docsWebglBannerDismissed ? (
                    <div className="mb-2 flex-shrink-0 flex items-center justify-between gap-3 rounded-lg border border-warning-border/50 bg-warning-bg/30 text-warning-text text-xs px-3 py-2">
                        <span>WebGL2 is unavailable in this browser — node documentation works, but 3D previews won't render.</span>
                        <button
                            type="button"
                            onClick={() => setDocsWebglBannerDismissed(true)}
                            className="text-warning-text hover:text-warning-text-strong leading-none"
                            aria-label="Dismiss"
                        >
                            ×
                        </button>
                    </div>
                ) : null;
                content = webglBanner ? (
                    // Percentage-height flex column: banner takes its
                    // natural height, App gets the rest via md:flex-1/
                    // md:min-h-0, instead of md:h-full stealing space.
                    <div className="max-w-[1600px] mx-auto md:h-full md:flex md:flex-col md:min-h-0">
                        {webglBanner}
                        <div className="md:flex-1 md:min-h-0">{rendered}</div>
                    </div>
                ) : (
                    <div className="max-w-[1600px] mx-auto md:h-full">{rendered}</div>
                );
            } else if (view === 'viewer') {
                // Browser: no wrapper — MaterialViewerApp's `absolute
                // inset-0` root positions directly against #root. VS
                // Code: a height pass-through so its % chain resolves.
                content = IN_VSCODE ? <div className="w-full h-full min-h-0">{rendered}</div> : rendered;
            } else if (view === 'builder') {
                // md:h-full (not scrollable, unlike home/vscode below):
                // BuilderApp fills this and owns its own internal height
                // chain so only its settings sidebar scrolls, not the page.
                content = <div className="max-w-[1600px] mx-auto md:h-full">{rendered}</div>;
            } else if (view === 'vscode' || view === 'desktop') {
                // Same wrapper contract as home: a static, scrollable
                // content page, not a full-bleed canvas.
                content = <div className="max-w-[1600px] mx-auto">{rendered}</div>;
            } else if (view === 'whatIsMaterialx') {
                // Same wrapper contract as vscode/home: a static,
                // scrollable content page, not a full-bleed canvas.
                content = <div className="max-w-[1600px] mx-auto">{rendered}</div>;
            } else if (view === 'gallery') {
                // Same wrapper contract as vscode/whatIsMaterialx/home: a
                // static, scrollable content page, not a full-bleed canvas.
                content = <div className="max-w-[1600px] mx-auto">{rendered}</div>;
            } else if (view === 'roadmap') {
                // Same wrapper contract as gallery: a static, scrollable
                // content page, not a full-bleed canvas.
                content = <div className="max-w-[1600px] mx-auto">{rendered}</div>;
            } else {
                // graph/compare: no extra container — both fill #root
                // directly via their own `absolute inset-0` root.
                content = rendered;
            }
        }

        return (
            // data-mtlx-view-wrap: HeroGrid resolves its full-bleed extent
            // against this element (js/shared/hero-grid.jsx).
            <div key={view} data-mtlx-view-wrap="" className={wrapClass}>
                {content}
            </div>
        );
    };

    return (
        // Plays the role each view's real <body> (flex flex-col) played,
        // so flex-1/md:min-h-0 above behave as they did standalone; fills
        // #root via h-full/w-full. Deliberately NOT position: relative.
        <div className="h-full w-full flex flex-col">
            {renderView('home')}
            {renderView('docs')}
            {renderView('viewer')}
            {renderView('graph')}
            {renderView('compare')}
            {renderView('scene')}
            {renderView('builder')}
            {renderView('vscode')}
            {renderView('desktop')}
            {renderView('whatIsMaterialx')}
            {renderView('gallery')}
            {renderView('roadmap')}
            {renderView('about')}
            {renderView('start')}
            <DesktopCloseConfirmDialog />
            <DesktopNoticeBar />
            <DesktopSettingsDialog />
            <AboutDialog />
            <ThemeEditorHost />
        </div>
    );
}

window.Shell = Shell;
// Lets the graph editor's docs dialog preload a view's deps directly
// (bypassing the shell). Shares the mount effect's memo map, so
// whichever caller asks first does the loading; the other just awaits.
window.mtlxLoadViewDeps = loadViewDeps;
// Exposed so home-app.jsx's hero can fall back to a static image when
// WebGL2 is unavailable, without duplicating this probe.
window.mtlxHasWebGL2 = hasWebGL2;
