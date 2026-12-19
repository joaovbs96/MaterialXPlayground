// embed/embed-loader.js: loads embed/gen/mtlx-engine.js, then waits for
// MtlxAssets.ready (mtlx-ui.js and viewer-app.js resolve asset URLs at their top
// level), then runs the remaining scripts one at a time, in order.
//
// Plain <script src> loads: the engine builds an absolute import() URL for the
// MaterialX WASM, so it no longer needs the old fetch-and-inline trick, which a
// CSP without 'unsafe-inline' would block.
(function () {
    function loadOne(src) {
        return new Promise(function (resolve, reject) {
            var el = document.createElement('script');
            el.src = src;
            el.onload = resolve;
            el.onerror = function () { reject(new Error('Failed to load ' + src)); };
            document.body.appendChild(el);
        });
    }
    loadOne('embed/gen/mtlx-engine.js')
        .then(function () { return window.MtlxAssets.ready; })
        .then(function () {
            var REMAINING = ['embed/gen/mtlx-ui.js', 'embed/gen/embed-controls.js', 'embed/gen/viewer-app.js', 'embed/embed-boot.js'];
            return REMAINING.reduce(function (chain, src) {
                return chain.then(function () { return loadOne(src); });
            }, Promise.resolve());
        })
        .catch(function (e) {
            console.error('[embed] failed to load viewer scripts:', e);
            var root = document.getElementById('root');
            if (root) {
                root.innerHTML = '<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:rgb(var(--mtlx-error-text));font:13px ui-sans-serif,system-ui,sans-serif;text-align:center;padding:16px;">Failed to load the MaterialX viewer, see the browser console for details.</div>';
            }
        });
})();
