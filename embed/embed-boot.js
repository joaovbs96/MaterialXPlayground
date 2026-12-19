// embed/embed-boot.js, postMessage adapter between embed/viewer.html and
// whatever page iframes it. Hand-written, no build step (unlike
// embed/gen/*.js). Mounts MaterialViewerApp with the controlled props
// (js/viewer-app.jsx) driven by the query string and by inbound
// postMessage commands, and forwards the app's onView/onRenderables/
// onReady/onError callbacks back to the host as outbound messages.
//
// Protocol (see the Embeddable MaterialX Viewer plan, "postMessage
// protocol"): every message this file sends or accepts is
// { type: 'mtlx-embed:<name>', ... }. The prefix lets this listener ignore
// any OTHER postMessage traffic the host page's own scripts generate
// (bootstrap.js:510-513 does the same thing for its own message types),
// instead of accidentally reacting to a foreign message shaped like ours.
//
// Inbound (host -> iframe): load, setGeometry, setGeometryUrl,
// setEnvRotation, setEnvExposure, setEnvBackground, setBackdrop, setEnvMap,
// setTransparent, setForceTransparency, setDisplacement, setPreviewSubdivision,
// setTheme, resetCamera, snapshot, setMaterial, setCamera, getCamera.
// Outbound (iframe -> host): ready, renderables, error, snapshot, camera, displacement.
(function () {
    'use strict';
    // Marks this page for MtlxRenderSettings.canPersist(): the embed
    // viewer iframe never persists the shared per-origin preferences,
    // same guard shape as window.__MTLX_EMBED for the docs iframe.
    window.__MTLX_EMBED_PAGE__ = true;

    var qs = new URLSearchParams(window.location.search);

    // ------------------------------------------------------------------
    // Origin handling (docs/EMBEDDING.md, Security): inbound messages must come from
    // window.parent (and from `origin` when given); replies never use '*', they wait
    // in a queue until the parent origin is known. `origin=null` counts as absent.
    // scheme://host[:port] prefix of an origin or URL. A regex, not URL().origin,
    // which reports 'null' for custom schemes such as Electron's app://.
    function cleanOrigin(v) {
        var m = v && v !== 'null' ? /^([a-z][a-z0-9+.-]*:\/\/[^\/?#\s]+)/i.exec(String(v)) : null;
        return m ? m[1] : null;
    }
    function parentOriginFromBrowser() {
        try {
            var ao = window.location.ancestorOrigins;
            if (ao && ao.length) return cleanOrigin(ao[0]);
        } catch (e) { /* not supported: fall through to the referrer */ }
        return cleanOrigin(document.referrer);
    }
    var EXPECTED_ORIGIN = cleanOrigin(qs.get('origin'));
    var MSG_PREFIX = 'mtlx-embed:';

    // No-op when not actually embedded (viewer.html opened directly),
    // avoids posting to (and looping messages back from) ourselves.
    var embedded = window.parent && window.parent !== window;

    var parentOrigin = EXPECTED_ORIGIN || (embedded ? parentOriginFromBrowser() : null);
    var OUTBOX_MAX = 64;
    var outbox = [];

    function send(msg) {
        try {
            window.parent.postMessage(msg, parentOrigin);
        } catch (e) {
            // Structured-clone failure or a torn-down parent frame: never
            // let a bad outbound payload break the viewer itself.
            console.error('[embed] postMessage failed:', e);
        }
    }

    function post(name, payload) {
        if (!embedded) return;
        var msg = Object.assign({ type: MSG_PREFIX + name }, payload || {});
        if (parentOrigin) send(msg);
        else if (outbox.length < OUTBOX_MAX) outbox.push(msg);
    }

    // Called for every accepted inbound message: learns the parent's origin
    // when nothing else named it, then flushes the queued replies.
    function noteParentOrigin(origin) {
        if (parentOrigin || EXPECTED_ORIGIN) return;
        var o = cleanOrigin(origin);
        if (!o) return;
        parentOrigin = o;
        var queued = outbox;
        outbox = [];
        queued.forEach(send);
    }

    // Echoes the inbound message's `id` (if any) onto an outbound payload,
    // the request/response correlation scheme 'snapshot' needs when a host
    // fires several requests in flight. Mirrors the `id` field on
    // vscode_extension/media/bootstrap.js's pendingFetches entries.
    function withId(payload, inboundMsg) {
        if (inboundMsg && inboundMsg.id !== undefined) {
            return Object.assign({ id: inboundMsg.id }, payload);
        }
        return payload;
    }

    // ------------------------------------------------------------------
    // Query-string -> initial controlled props (js/viewer-app.jsx). Every
    // one is optional; an absent/unparseable param leaves the
    // corresponding prop undefined, which is that prop's documented
    // uncontrolled default.
    function parseNumber(v) {
        if (v == null || v === '') return undefined;
        var n = Number(v);
        return isNaN(n) ? undefined : n;
    }
    // Accepts the common boolean spellings, case-insensitive, not just a
    // literal '1': background=true/autorotate=on/transparent=yes all mean
    // the same as =1. Anything unrecognized keeps the default untouched.
    var TRUE_WORDS = ['1', 'true', 'yes', 'on'];
    var FALSE_WORDS = ['0', 'false', 'no', 'off'];
    function parseBool(v, def) {
        if (v == null) return def;
        var s = String(v).trim().toLowerCase();
        if (TRUE_WORDS.indexOf(s) !== -1) return true;
        if (FALSE_WORDS.indexOf(s) !== -1) return false;
        return def;
    }
    var KNOWN_CONTROLS = ['geometry', 'material', 'rotate', 'reset', 'env', 'screenshot', 'record', 'settings', 'fullscreen'];
    // `none`/`all` are case-insensitive shorthands (TRUE_WORDS/FALSE_WORDS
    // spirit). `all` is derived from KNOWN_CONTROLS, not a second list, so
    // it can't drift if a control is added/removed later.
    function parseControls(v) {
        if (!v) return [];
        var known = [];
        var unknown = [];
        var hasNone = false;
        var hasAll = false;
        v.split(',').map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (name) {
            var lower = name.toLowerCase();
            if (lower === 'none') { hasNone = true; }
            else if (lower === 'all') { hasAll = true; }
            else if (KNOWN_CONTROLS.indexOf(name) !== -1) { known.push(name); }
            else { unknown.push(name); }
        });
        if (unknown.length) {
            post('error', { message: 'Unknown control name(s) ignored: ' + unknown.join(', ') + '. Valid values: ' + KNOWN_CONTROLS.join(', ') + ', all, none.' });
        }
        // `none` + `all` together is a direct contradiction: assume `all`,
        // the more permissive reading, and say so rather than guessing
        // silently either way.
        if (hasNone && hasAll) {
            post('error', { message: '`controls` had both `all` and `none`; showing all controls.' });
            return KNOWN_CONTROLS.slice();
        }
        // `all` plus explicit names: the names are redundant, not
        // contradictory, so just note it and use `all`.
        if (hasAll) {
            if (known.length) {
                post('error', { message: '`all` already includes every control; ignoring redundant name(s): ' + known.join(', ') + '.' });
            }
            return KNOWN_CONTROLS.slice();
        }
        // `none` plus explicit names is contradictory. Listing a name is a
        // clear positive intent, so the explicit names win over `none`.
        if (hasNone) {
            if (known.length) {
                post('error', { message: '`none` conflicts with explicit control name(s) (' + known.join(', ') + '); showing those and ignoring `none`.' });
            }
            return known;
        }
        return known;
    }

    // Theming (docs/EMBEDDING.md "Theming"): accent/surface/text/radius map
    // to the CSS custom properties embed/embed-controls.css consumes,
    // applied straight onto <html> so a cross-origin host can reach them.
    var THEME_VARS = { accent: '--mtlx-accent', surface: '--mtlx-surface', text: '--mtlx-text', radius: '--mtlx-radius' };
    // Rejects a supported-but-hostile value even if CSS.supports() below
    // would accept it, e.g. a url() that would let an embed phone home.
    var UNSAFE_THEME_PATTERN = /url\(|;|\}|\/\*|expression/i;
    function themeValueOk(name, value) {
        if (UNSAFE_THEME_PATTERN.test(value)) return false;
        return name === 'radius' ? CSS.supports('border-radius', value) : CSS.supports('color', value);
    }
    // Applies one theme param, or reports+skips it (leaving whatever was
    // there before, default or previously-applied) if it fails validation.
    function applyTheme(name, value) {
        if (name === 'theme') {
            // Unknown or cleared values behave as dark, the default; auto follows the OS. Any registry id is accepted
            // except 'vscode' (webview-only); a theme code (mtlx2.) passes through and theme.js decodes it strictly.
            var raw = String(value == null ? '' : value).trim();
            var t = raw.toLowerCase();
            var known = window.MtlxTheme && window.MtlxTheme.list ? window.MtlxTheme.list() : [{ id: 'dark' }, { id: 'light' }];
            var pref = /^mtlx\d+\./.test(raw) ? raw : t === 'auto' ? 'system' : (t !== 'vscode' && known.some(function (x) { return x.id === t; }) ? t : 'dark');
            if (window.MtlxTheme && window.MtlxTheme.setPreference) window.MtlxTheme.setPreference(pref, { persist: false });
            return;
        }
        if (value == null || value === '') {
            document.documentElement.style.removeProperty(THEME_VARS[name]);
            return;
        }
        if (!themeValueOk(name, value)) {
            post('error', { message: 'Invalid `' + name + '` value "' + value + '" rejected (failed CSS validation).' });
            return;
        }
        document.documentElement.style.setProperty(THEME_VARS[name], value);
    }
    Object.keys(THEME_VARS).forEach(function (name) { applyTheme(name, qs.get(name)); });

    // `wheel` -> props.wheelMode (js/mtlx-engine.js's view factory option).
    // Defaults to 'scroll': an embed inside a scrollable host page should
    // not hijack the page's wheel scroll; `zoom` opts in, `none` disables zoom.
    var WHEEL_MODES = ['scroll', 'zoom', 'none'];
    function parseWheelMode(v) {
        if (v == null || v === '') return 'scroll';
        var lower = String(v).trim().toLowerCase();
        if (WHEEL_MODES.indexOf(lower) !== -1) return lower;
        post('error', { message: 'Unknown `wheel` value "' + v + '". Valid values: ' + WHEEL_MODES.join(', ') + '.' });
        return 'scroll';
    }

    // `version` -> props.mtlxVersion, validated against the known-version
    // list (window.MtlxAssets is guaranteed populated: viewer.html awaits
    // MtlxAssets.ready first). Invalid: prop stays unset, engine default applies.
    function parseVersion(v) {
        if (!v) return undefined;
        var known = window.MtlxAssets.MTLX_VERSIONS || [window.MtlxAssets.MTLX_DEFAULT_VERSION];
        if (known.indexOf(v) === -1) {
            post('error', { message: 'Unknown `version` value "' + v + '". Valid values: ' + known.join(', ') + '.' });
            return undefined;
        }
        return v;
    }

    // `backdrop` -> props.backdrop, replacing the old boolean `background`
    // toggle. Undefined when absent (the legacy alias below decides then);
    // otherwise the parsed mode, or `'studio'` (reported) if unrecognized.
    // Sourced from js/shared/render-settings.js (loaded eagerly, before
    // this file, see embed/viewer.html) instead of a second hardcoded list.
    var BACKDROP_ROW = window.MtlxRenderSettings.ROWS.find(function (r) { return r.key === 'backdrop'; });
    var BACKDROP_MODES = BACKDROP_ROW.options;
    function parseBackdrop(v) {
        if (v == null || v === '') return undefined;
        var lower = String(v).trim().toLowerCase();
        if (BACKDROP_MODES.indexOf(lower) !== -1) return lower;
        post('error', { message: 'Unknown `backdrop` value "' + v + '". Valid values: ' + BACKDROP_MODES.join(', ') + '.' });
        return 'studio';
    }

    // Legacy alias: `backdrop` wins whenever present (valid or not, see
    // parseBackdrop above); only when absent does `background` still
    // decide anything, and with neither present the default is `studio`.
    function resolveBackdrop() {
        var explicit = parseBackdrop(qs.get('backdrop'));
        if (explicit !== undefined) return explicit;
        var legacy = qs.get('background');
        if (legacy == null || legacy === '') return 'studio';
        return parseBool(legacy, false) ? 'environment' : 'none';
    }
    // `transparent` makes the whole frame see-through, so no backdrop can
    // show behind the geometry. js/viewer-app.jsx applies the same rule, and
    // resolving it here keeps onView()'s reapply from putting the room back.
    // Resolved unconditionally so an unrecognized value is still reported.
    var transparentOn = parseBool(qs.get('transparent'), false);
    var requestedBackdrop = resolveBackdrop();
    var backdropMode = transparentOn ? 'none' : requestedBackdrop;

    // `camera` -> an initial pose, "px,py,pz,tx,ty,tz" (six comma-separated
    // finite numbers). Not a prop: applied to the view handle directly in
    // onView(), once, since js/viewer-app.jsx has no controlled prop for it.
    function parseCameraParam(v) {
        if (!v) return undefined;
        var parts = v.split(',').map(function (s) { return Number(s.trim()); });
        var allFinite = parts.every(function (n) { return !isNaN(n) && isFinite(n); });
        if (parts.length !== 6 || !allFinite) {
            post('error', { message: 'Invalid `camera` value "' + v + '"; expected 6 comma-separated finite numbers: px,py,pz,tx,ty,tz.' });
            return undefined;
        }
        return { position: parts.slice(0, 3), target: parts.slice(3, 6) };
    }
    var initialCameraPose = parseCameraParam(qs.get('camera'));
    var initialCameraApplied = false; // applied once, to the first view build only, see onView().

    // Input limits for everything this page fetches (js/shared/fetch-limits.js):
    // `maxfilesize` in MB per file and `fetchtimeout` in seconds per fetch; an
    // absent or non-positive value keeps the default.
    if (window.MtlxFetchLimits) {
        var maxFileMb = parseNumber(qs.get('maxfilesize'));
        var fetchTimeoutS = parseNumber(qs.get('fetchtimeout'));
        window.MtlxFetchLimits.enable({
            maxFileBytes: maxFileMb > 0 ? maxFileMb * 1024 * 1024 : undefined,
            timeoutMs: fetchTimeoutS > 0 ? fetchTimeoutS * 1000 : undefined,
        });
    }

    // Not folded into props.geometry yet - the registry has nothing named
    // 'custom' until applyGeometryUrl's fetch resolves.
    var geometryUrlParam = qs.get('geometryUrl') || undefined;

    var props = {
        embed: true,
        documentUrl: qs.get('src') || undefined,
        geometry: qs.get('geometry') || undefined,
        material: qs.get('material') || undefined,
        envRotation: parseNumber(qs.get('env')),
        envExposure: parseNumber(qs.get('exposure')),
        backdrop: backdropMode,
        // Kept alongside `backdrop` for the env-map-as-backdrop toggle's own
        // imperative handle API (envState/onView below) - true only for the
        // `environment` mode, i.e. exactly the old `background=1` meaning.
        envBackground: backdropMode === 'environment',
        autoRotate: parseBool(qs.get('autorotate'), false),
        controls: parseControls(qs.get('controls')),
        transparent: transparentOn,
        wheelMode: parseWheelMode(qs.get('wheel')),
        mtlxVersion: parseVersion(qs.get('version')),
    };

    // Respects the OS-level motion preference: an embed that starts
    // spinning unprompted is what this query exists to prevent. The HUD
    // rotate button, if shown, still lets a visitor start it deliberately.
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        props.autoRotate = false;
    }

    // Layer 1 of 4 (docs/EMBEDDING.md's transparent param note): an inline
    // style wins over embed/viewer.html's stylesheet rule. Layers 2-3 are
    // viewer-app.jsx's own class; layer 4 is mtlx-viewer.js's :host rule.
    function applyPageBackground(isTransparent) {
        var bg = isTransparent ? 'transparent' : '';
        document.documentElement.style.background = bg;
        document.body.style.background = bg;
    }
    applyPageBackground(props.transparent);

    // `forcetransparency` drives the shared engine "Force Transparency" flag
    // (js/mtlx-engine.js) for this tab only, not a viewer-app.jsx prop. Absent
    // leaves, and present never touches, the visitor's own persisted default.
    function parseForceTransparency(v) {
        if (v == null || v === '') return undefined;
        var s = String(v).trim().toLowerCase();
        if (TRUE_WORDS.indexOf(s) !== -1) return true;
        if (FALSE_WORDS.indexOf(s) !== -1) return false;
        post('error', { message: 'Unknown `forcetransparency` value "' + v + '". Valid values: 1, true, yes, on, 0, false, no, off.' });
        return undefined;
    }
    // window.setForceTransparency is guaranteed defined here: viewer.html
    // fetches-and-runs embed/gen/mtlx-engine.js inline (unwrapped, shares
    // globals via window) before this script loads.
    var initialForceTransparency = parseForceTransparency(qs.get('forcetransparency'));
    if (initialForceTransparency !== undefined && typeof window.setForceTransparency === 'function') {
        window.setForceTransparency(initialForceTransparency, { persist: false });
    }

    // `displacement` drives the shared engine Displacement toggle (default
    // on), same tab-only/non-persisting contract as `forcetransparency`.
    function parseDisplacement(v) {
        if (v == null || v === '') return undefined;
        var s = String(v).trim().toLowerCase();
        if (TRUE_WORDS.indexOf(s) !== -1) return true;
        if (FALSE_WORDS.indexOf(s) !== -1) return false;
        post('error', { message: 'Unknown `displacement` value "' + v + '". Valid values: 1, true, yes, on, 0, false, no, off.' });
        return undefined;
    }
    var initialDisplacement = parseDisplacement(qs.get('displacement'));
    if (initialDisplacement !== undefined && typeof window.setDisplacementEnabled === 'function') {
        window.setDisplacementEnabled(initialDisplacement, { persist: false });
    }

    // `previewsubdivision` drives the shared engine preview subdivision
    // level (0..3, default 2), same tab-only/non-persisting contract.
    function parsePreviewSubdivision(v) {
        if (v == null || v === '') return undefined;
        var n = Number(v);
        if (!isNaN(n) && Number.isInteger(n) && n >= 0 && n <= 3) return n;
        post('error', { message: 'Unknown `previewsubdivision` value "' + v + '". Valid values: 0, 1, 2, 3.' });
        return undefined;
    }
    var initialPreviewSubdivision = parsePreviewSubdivision(qs.get('previewsubdivision'));
    if (initialPreviewSubdivision !== undefined && typeof window.setPreviewSubdivisionLevel === 'function') {
        window.setPreviewSubdivisionLevel(initialPreviewSubdivision, { persist: false });
    }

    // Live env state, tracked here (not just handed to the engine once) so
    // it survives a view REBUILD (a geometry/material change disposes the
    // old handle and creates a new one, see js/viewer-app.jsx's render
    // effect). This mirrors ViewportControls' own viewEpoch-driven
    // reapply effect (js/shared/mtlx-ui.jsx), which solves the identical
    // problem for the in-app HUD; embed-boot.js needs its own copy because
    // a fully chromeless embed (no `controls` at all) never mounts
    // ViewportControls, so that effect never runs.
    var envState = {
        rotationDeg: props.envRotation,
        exposure: props.envExposure,
        background: props.envBackground,
        backdrop: props.backdrop,
        envMapUrl: qs.get('envmap') || undefined,
    };

    var currentHandle = null;
    var readyPosted = false;
    var geomUrlSeq = 0;
    var geometryTouched = false; // true once a host explicitly sets geometry, see handleSetGeometry.

    // ------------------------------------------------------------------
    // MaterialViewerApp callback props -> outbound messages.

    function onView(handle) {
        currentHandle = handle;
        if (!handle) return;
        // Reapply tracked env state to the freshly (re)built view, see
        // the envState comment above.
        if (typeof envState.rotationDeg === 'number' && handle.setEnvRotation) {
            handle.setEnvRotation(envState.rotationDeg * Math.PI / 180);
        }
        if (typeof envState.exposure === 'number' && handle.setEnvExposure) {
            handle.setEnvExposure(envState.exposure);
        }
        if (typeof envState.background === 'boolean' && handle.setEnvBackground) {
            handle.setEnvBackground(envState.background);
        }
        // Reapplies AFTER the legacy call above, so it's the one that
        // actually wins when both are available (the engine handle exposes
        // `setBackdrop` as the three-way superset of `setEnvBackground`).
        if (typeof envState.backdrop === 'string' && handle.setBackdrop) {
            handle.setBackdrop(envState.backdrop);
        }
        // `envmap` reapplication, same rebuild story as above; per-handle
        // state, so a geometry/material switch loses it otherwise.
        if (envState.envMapUrl && handle.setEnvMap) {
            handle.setEnvMap(envState.envMapUrl).catch(function (e) {
                post('error', { message: 'Environment map failed to load: ' + (e && e.message || e) });
            });
        }
        // Applies the `camera` query param's pose to the FIRST view build
        // only, unlike envState above: later rebuilds keep whatever pose
        // the visitor orbited to. makeDefault=true rebases resetCamera().
        if (initialCameraPose && !initialCameraApplied) {
            initialCameraApplied = true;
            if (handle.setCamera) handle.setCamera(initialCameraPose, true);
        }
        // Displacement settled signal, see postDisplacementSettled below:
        // fires once for every load/rebuild, not just settings changes.
        postDisplacementSettled(handle);
    }

    // Non-fatal `displacement` status, forwarded for the CURRENT view only
    // (a rebuild's stale event from the torn-down previous handle is
    // dropped, matching how currentHandle already tracks the live one).
    window.addEventListener('mtlx-displacement-status', function (e) {
        if (!e.detail || e.detail.view !== currentHandle) return;
        post('displacement', { state: e.detail.state, notices: e.detail.notices || [] });
    });

    // Settled signal for hosts: resolves once the view's displacement
    // evaluation (if any) is no longer in flight, then posts a `displacement`
    // event with `settled: true`, so a host can await it instead of guessing.
    function postDisplacementSettled(handle) {
        if (!handle || typeof handle.whenDisplacementSettled !== 'function') return;
        handle.whenDisplacementSettled().then(function () {
            if (currentHandle !== handle) return; // superseded by a later rebuild
            var state = typeof handle.getDisplacementState === 'function' ? handle.getDisplacementState() : null;
            post('displacement', { state: state ? state.state : null, notices: state ? state.notices : [], settled: true });
        });
    }

    // Correlates a 'load' call with the renderables/error it eventually
    // produces (handleLoad/onRenderables/onError). Pragmatic: the app only
    // ever processes one load at a time, so the NEXT one answers it.
    var pendingLoadId = null;

    function onRenderables(list) {
        var payload = {
            renderables: (list || []).map(function (r) {
                return { name: r.name, type: r.type };
            }),
        };
        if (pendingLoadId != null) {
            payload.id = pendingLoadId;
            pendingLoadId = null;
        }
        post('renderables', payload);
    }

    function onReady(version) {
        // Posted once, later reloads/renders don't repeat it. A host
        // waiting on the FIRST 'ready' (before ever sending 'load') is the
        // documented contract; a subsequent 'load' is followed by its own
        // 'renderables' (and 'error' on failure), which is what a host
        // actually needs to know a new document settled.
        if (readyPosted) return;
        readyPosted = true;
        // `search` lets the host detect a stripped query string (e.g. a
        // clean-URL rewrite), see mtlx-viewer.js's 'ready' handling.
        post('ready', { version: version || null, search: window.location.search });
    }

    function onError(message) {
        var payload = { message: String(message) };
        if (pendingLoadId != null) {
            payload.id = pendingLoadId;
            pendingLoadId = null;
        }
        post('error', payload);
    }

    // ------------------------------------------------------------------
    // Mount. window.MaterialViewerApp is set by embed/gen/viewer-app.js,
    // guaranteed loaded before this script (embed/viewer.html's sequenced
    // script loader).
    var reactRoot = ReactDOM.createRoot(document.getElementById('root'));
    function render() {
        reactRoot.render(React.createElement(window.MaterialViewerApp, Object.assign({}, props, {
            onView: onView,
            onRenderables: onRenderables,
            onReady: onReady,
            onError: onError,
        })));
    }
    render();
    if (geometryUrlParam) applyGeometryUrl(geometryUrlParam);

    // ------------------------------------------------------------------
    // Inbound commands.

    // Decodes the 'load' message's optional texture map into the
    // { relPath: Blob } shape js/viewer-app.jsx's ingest()/handleImport
    // expect (the same shape drag-and-drop and the VS Code bridge already
    // produce). Each entry may be a real Blob/File (postMessage structured-
    // clones those natively between same-page realms, no base64 hop
    // needed here, unlike bootstrap.js's extension-host boundary), a raw
    // ArrayBuffer, or a base64 string (for hosts whose own postMessage
    // wrapper only carries JSON-safe values).
    function decodeTextures(textures) {
        if (!textures) return null;
        var out = {};
        Object.keys(textures).forEach(function (relPath) {
            var v = textures[relPath];
            if (v instanceof Blob) {
                out[relPath] = v;
            } else if (v instanceof ArrayBuffer) {
                out[relPath] = new Blob([v]);
            } else if (typeof v === 'string') {
                var binary = atob(v);
                var bytes = new Uint8Array(binary.length);
                for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
                out[relPath] = new Blob([bytes]);
            }
        });
        return out;
    }

    function handleLoad(msg) {
        if (typeof msg.xml !== 'string' || !msg.xml) {
            post('error', withId({ message: '"load" requires a string `xml` field.' }, msg));
            return;
        }
        // See the pendingLoadId comment above onRenderables(): only set once
        // the load actually proceeds, so a rejected load above never leaves
        // a dangling id for some unrelated later renderables/error to catch.
        if (msg.id !== undefined) pendingLoadId = msg.id;
        // Routes through the SAME contract the VS Code webview and the
        // site's own "Send to Viewer" button use (js/shared/mtlx-ui.jsx's
        // openInViewer(), consumed by js/viewer-app.jsx:326-354), not a
        // parallel loading path. See vscode_extension/media/bootstrap.js's
        // 'mtlx-open'/mode:'viewer' handling for the precedent this mirrors.
        var payload = { xml: msg.xml, name: msg.name || 'material', files: decodeTextures(msg.textures) };
        window.__mtlxPendingViewerImport = payload;
        window.dispatchEvent(new CustomEvent('mtlx-view-document', { detail: payload }));
    }

    function handleSetGeometry(msg) {
        if (typeof msg.geometry !== 'string') return;
        geometryTouched = true; // wins over a still-pending boot geometryUrl fetch.
        props.geometry = msg.geometry;
        render();
    }

    // Custom model fetch, independent of handleLoad's document fetch/WASM
    // warmup - a brief built-in flash before the swap is accepted, same as
    // envmap. geomUrlSeq discards a stale resolution/rejection.
    function applyGeometryUrl(url) {
        if (typeof window.loadCustomPreviewGeomFromUrl !== 'function') {
            post('error', { message: 'Custom model loading is not available in this build.' });
            return;
        }
        var id = ++geomUrlSeq;
        window.loadCustomPreviewGeomFromUrl(url).then(function () {
            if (id !== geomUrlSeq || geometryTouched) return;
            props.geometry = 'custom';
            render();
        }).catch(function (e) {
            if (id !== geomUrlSeq) return;
            post('error', { message: 'Custom model failed to load: ' + (e && e.message || e) });
        });
    }

    // Live `geometryUrl` update: falsy `url` clears back to the boot
    // geometry, but only if the host never explicitly set one - a clear
    // must not undo a host-set geometry. A real URL re-fetches.
    function handleSetGeometryUrl(msg) {
        var url = msg && msg.url;
        if (!url) {
            geomUrlSeq++;
            if (typeof window.clearCustomPreviewGeom === 'function') window.clearCustomPreviewGeom();
            if (!geometryTouched) props.geometry = qs.get('geometry') || undefined;
            render();
            return;
        }
        geometryTouched = false;
        applyGeometryUrl(url);
    }

    function handleSetEnvRotation(msg) {
        var deg = Number(msg.degrees);
        if (isNaN(deg)) return;
        envState.rotationDeg = deg;
        if (currentHandle && currentHandle.setEnvRotation) {
            currentHandle.setEnvRotation(deg * Math.PI / 180);
        }
    }

    function handleSetEnvExposure(msg) {
        var v = Number(msg.value);
        if (isNaN(v)) return;
        envState.exposure = v;
        if (currentHandle && currentHandle.setEnvExposure) {
            currentHandle.setEnvExposure(v);
        }
    }

    function handleSetEnvBackground(msg) {
        var on = !!msg.on;
        envState.background = on;
        if (currentHandle && currentHandle.setEnvBackground) {
            currentHandle.setEnvBackground(on);
        }
    }

    // Live `backdrop` update (LIVE_ATTRS): re-validates against the same
    // three names parseBackdrop accepts at load time, updates envState (so
    // it survives a later rebuild, see onView()), then drives the handle.
    function handleSetBackdrop(msg) {
        var mode = String(msg.mode || '').trim().toLowerCase();
        if (BACKDROP_MODES.indexOf(mode) === -1) {
            post('error', withId({ message: 'Unknown `backdrop` value "' + msg.mode + '". Valid values: ' + BACKDROP_MODES.join(', ') + '.' }, msg));
            return;
        }
        // Transparency outranks any backdrop, matching the load-time rule
        // above and js/viewer-app.jsx's own guard.
        if (props.transparent) mode = 'none';
        props.backdrop = mode;
        props.envBackground = mode === 'environment';
        envState.backdrop = mode;
        envState.background = props.envBackground;
        if (currentHandle && currentHandle.setBackdrop) {
            currentHandle.setBackdrop(mode);
        } else if (currentHandle && currentHandle.setEnvBackground) {
            currentHandle.setEnvBackground(props.envBackground);
        }
        render();
    }

    // Live `envmap` update: a falsy `url` clears envState (restoring the
    // default environment); rejection is reported, never thrown, and
    // never replied to on success (see the header's outbound list).
    function handleSetEnvMap(msg) {
        envState.envMapUrl = msg.url || undefined;
        if (currentHandle && currentHandle.setEnvMap) {
            currentHandle.setEnvMap(msg.url || '').catch(function (e) {
                post('error', withId({ message: 'Environment map failed to load: ' + (e && e.message || e) }, msg));
            });
        }
    }

    // Live `transparent` update (LIVE_ATTRS): flips layer 1 directly, then
    // re-renders so viewer-app.jsx's own class and geometry guard (layers
    // 2-3) follow.
    function handleSetTransparent(msg) {
        var on = !!msg.on;
        props.transparent = on;
        // Keep the tracked backdrop in step, or a later view rebuild's
        // onView() reapply would restore an opaque room behind a frame
        // the host asked to see through.
        if (on) {
            props.backdrop = 'none';
            props.envBackground = false;
            envState.backdrop = 'none';
            envState.background = false;
        }
        applyPageBackground(on);
        render();
    }

    // Live `forceTransparency` update (LIVE_ATTRS): drives the shared engine
    // flag for this tab only (same persist:false as the query-param above),
    // which refreshes every live view itself, so no render() call is needed.
    function handleSetForceTransparency(msg) {
        if (typeof window.setForceTransparency === 'function') window.setForceTransparency(!!msg.on, { persist: false });
    }

    // Live `setDisplacement`/`setPreviewSubdivision` (tab-only, non-
    // persisting): the shared setters refresh every live view themselves,
    // so postDisplacementSettled just needs to wait on the current one.
    function handleSetDisplacement(msg) {
        if (typeof window.setDisplacementEnabled === 'function') window.setDisplacementEnabled(!!msg.on, { persist: false });
        postDisplacementSettled(currentHandle);
    }

    function handleSetPreviewSubdivision(msg) {
        var n = Number(msg.level);
        if (isNaN(n) || !Number.isInteger(n) || n < 0 || n > 3) {
            post('error', withId({ message: 'Invalid `level` for setPreviewSubdivision; expected an integer 0-3.' }, msg));
            return;
        }
        if (typeof window.setPreviewSubdivisionLevel === 'function') window.setPreviewSubdivisionLevel(n, { persist: false });
        postDisplacementSettled(currentHandle);
    }

    // Live theme update (LIVE_ATTRS): re-validates before applying, same
    // as the initial query-param pass, so a bad live value still can't
    // reach the stylesheet.
    function handleSetTheme(msg) {
        if (msg.name !== 'theme' && !THEME_VARS.hasOwnProperty(msg.name)) return;
        applyTheme(msg.name, msg.value);
    }

    function handleResetCamera() {
        if (currentHandle && currentHandle.resetCamera) {
            try { currentHandle.resetCamera(); } catch (e) { /* no-op view, e.g. flat2d */ }
        }
    }

    // Live `material` update: js/viewer-app.jsx re-resolves the `material`
    // controlled prop against the current renderables list on every render.
    function handleSetMaterial(msg) {
        if (typeof msg.material !== 'string') return;
        props.material = msg.material;
        render();
    }

    // Live camera positioning, host-driven (distinct from the `camera`
    // query param's one-time initial pose applied in onView()).
    // makeDefault=true rebases what resetCamera() returns to.
    function handleSetCamera(msg) {
        if (!currentHandle || !currentHandle.setCamera) {
            post('error', withId({ message: 'No live view to position.' }, msg));
            return;
        }
        var ok = currentHandle.setCamera({ position: msg.position, target: msg.target }, true);
        if (!ok) {
            post('error', withId({ message: 'Invalid camera pose: `position`/`target` must each be a 3-number finite array.' }, msg));
        }
    }

    function handleGetCamera(msg) {
        var pose = currentHandle && currentHandle.getCamera ? currentHandle.getCamera() : null;
        if (!pose) {
            post('error', withId({ message: 'No live view to read the camera from.' }, msg));
            return;
        }
        post('camera', withId(pose, msg));
    }

    // Snapshot: handle.snapshot() (js/mtlx-engine.js) returns a synchronous
    // data: URL (renderer.domElement.toDataURL). Converted to a Blob before
    // posting, a Blob structured-clones over postMessage without the ~33%
    // base64 size penalty a data: URL string would carry in the message.
    function handleSnapshot(msg) {
        if (!currentHandle || !currentHandle.snapshot) {
            post('error', withId({ message: 'No live view to snapshot.' }, msg));
            return;
        }
        var dataUrl;
        try {
            dataUrl = currentHandle.snapshot();
        } catch (e) {
            post('error', withId({ message: 'Snapshot failed: ' + (e && e.message || e) }, msg));
            return;
        }
        fetch(dataUrl)
            .then(function (r) { return r.blob(); })
            .then(function (blob) { post('snapshot', withId({ blob: blob }, msg)); })
            .catch(function (e) {
                post('error', withId({ message: 'Snapshot failed: ' + (e && e.message || e) }, msg));
            });
    }

    var HANDLERS = {
        load: handleLoad,
        setGeometry: handleSetGeometry,
        setGeometryUrl: handleSetGeometryUrl,
        setEnvRotation: handleSetEnvRotation,
        setEnvExposure: handleSetEnvExposure,
        setEnvBackground: handleSetEnvBackground,
        setBackdrop: handleSetBackdrop,
        setEnvMap: handleSetEnvMap,
        setTransparent: handleSetTransparent,
        setForceTransparency: handleSetForceTransparency,
        setDisplacement: handleSetDisplacement,
        setPreviewSubdivision: handleSetPreviewSubdivision,
        setTheme: handleSetTheme,
        resetCamera: handleResetCamera,
        snapshot: handleSnapshot,
        setMaterial: handleSetMaterial,
        setCamera: handleSetCamera,
        getCamera: handleGetCamera,
    };

    window.addEventListener('message', function (event) {
        if (!embedded || event.source !== window.parent) return;
        if (EXPECTED_ORIGIN && event.origin !== EXPECTED_ORIGIN) return;
        var msg = event.data;
        if (!msg || typeof msg.type !== 'string' || msg.type.indexOf(MSG_PREFIX) !== 0) return;
        noteParentOrigin(event.origin);
        var name = msg.type.slice(MSG_PREFIX.length);
        var handler = HANDLERS[name];
        if (handler) handler(msg);
    }, false);
})();
