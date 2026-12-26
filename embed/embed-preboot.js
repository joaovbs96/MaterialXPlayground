// embed/embed-preboot.js: query params embed/viewer.html needs before first paint.
// A file, not an inline <script>, so the page CSP can forbid inline scripts.
// Runs after js/shared/theme-tokens.js and before js/shared/theme.js.
(function () {
    var qs = new URLSearchParams(window.location.search);

    // `transparent`: html/body never flash opaque while the engine loads.
    // embed-boot.js re-applies this once mounted, and handles the live toggle.
    var v = (qs.get('transparent') || '').trim().toLowerCase();
    if (['1', 'true', 'yes', 'on'].indexOf(v) !== -1) {
        document.documentElement.style.setProperty('--mtlx-page-bg', 'transparent');
    }

    // `theme` (auto, a registry id or a theme code), never persisted. Absent, unknown,
    // host-limited (vscode) or an invalid code means dark. A code (mtlx2.) passes
    // through untouched: theme.js decodes it strictly and loads the engine on demand.
    var raw = (qs.get('theme') || '').trim();
    var t = raw.toLowerCase();
    var reg = (window.MTLX_THEME_TOKENS && window.MTLX_THEME_TOKENS.registry) || [];
    window.__MTLX_THEME_PREF__ = /^mtlx\d+\./.test(raw) ? raw : t === 'auto' ? 'system' : (reg.some(function (e) { return e.id === t && (!e.hosts || e.hosts.indexOf('web') >= 0); }) ? t : 'dark');
    window.__MTLX_THEME_NO_PERSIST__ = true;
})();
