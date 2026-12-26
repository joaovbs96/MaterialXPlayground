// js/shared/fetch-limits.js: size, time and image-dimension limits for
// fetched inputs (documents, textures, models, environment maps). Off by
// default (a plain fetch); embed/embed-boot.js turns it on for the embed.
(function (root) {
    'use strict';

    var MB = 1024 * 1024;
    // Generous defaults: real materials stay far below these.
    var DEFAULTS = {
        maxFileBytes: 256 * MB,  // per fetched file
        timeoutMs: 60000,        // per fetch, headers and body together
        maxTextureRefs: 256,     // distinct texture refs fetched per document crawl
        maxCrawlBytes: 1024 * MB, // all files of one document crawl together
        maxImageDim: 16384,      // width or height of a fetched image, in pixels
    };

    var active = null; // null: limits off, fetch passes straight through.

    function positive(v) { return typeof v === 'number' && isFinite(v) && v > 0; }

    function enable(overrides) {
        var next = Object.assign({}, DEFAULTS);
        Object.keys(overrides || {}).forEach(function (k) {
            if (k in DEFAULTS && positive(overrides[k])) next[k] = overrides[k];
        });
        active = next;
        return Object.assign({}, active);
    }

    function current() { return active ? Object.assign({}, active) : null; }

    function limitError(message) {
        var e = new Error(message);
        e.mtlxLimit = true;
        return e;
    }

    function fmtMB(bytes) { return Math.round(bytes / MB) + ' MB'; }

    // fetch() with a byte cap (Content-Length, then a streamed counter) and
    // an AbortController timeout. Resolves with a Response, so callers keep
    // using r.ok / r.status / r.text() / r.blob() / r.arrayBuffer().
    function limitedFetch(url, opts) {
        opts = opts || {};
        if (!active) return fetch(url, opts.init);
        var maxBytes = positive(opts.maxBytes) ? Math.min(opts.maxBytes, active.maxFileBytes) : active.maxFileBytes;
        var timeoutMs = active.timeoutMs;
        var ac = typeof AbortController === 'function' ? new AbortController() : null;
        var timedOut = false;
        var timer = null;
        var label = String(url);
        function timeoutError() {
            return limitError('Timed out after ' + Math.round(timeoutMs / 1000) + ' s fetching "' + label + '".');
        }
        if (ac) timer = setTimeout(function () { timedOut = true; ac.abort(); }, timeoutMs);
        function done() { if (timer) { clearTimeout(timer); timer = null; } }
        var init = Object.assign({}, opts.init || {}, ac ? { signal: ac.signal } : {});
        return fetch(url, init).then(function (r) {
            var len = Number(r.headers && r.headers.get('content-length'));
            if (len > maxBytes) {
                done();
                if (ac) ac.abort();
                throw limitError('"' + label + '" is ' + fmtMB(len) + ', over the ' + fmtMB(maxBytes) + ' file size limit.');
            }
            if (!r.body || typeof ReadableStream !== 'function' || [101, 204, 205, 304].indexOf(r.status) !== -1) {
                done();
                return r;
            }
            var reader = r.body.getReader();
            var total = 0;
            var stream = new ReadableStream({
                pull: function (ctrl) {
                    return reader.read().then(function (chunk) {
                        if (chunk.done) { done(); ctrl.close(); return; }
                        total += chunk.value.byteLength;
                        if (opts.onBytes) {
                            try { opts.onBytes(chunk.value.byteLength); } catch (e) {
                                done();
                                reader.cancel().catch(function () {});
                                ctrl.error(e);
                                return;
                            }
                        }
                        if (total > maxBytes) {
                            done();
                            reader.cancel().catch(function () {});
                            ctrl.error(limitError('"' + label + '" is over the ' + fmtMB(maxBytes) + ' file size limit.'));
                            return;
                        }
                        ctrl.enqueue(chunk.value);
                    }, function (err) {
                        done();
                        ctrl.error(timedOut ? timeoutError() : err);
                    });
                },
                cancel: function (reason) { done(); return reader.cancel(reason); },
            });
            return new Response(stream, { status: r.status, statusText: r.statusText, headers: r.headers });
        }, function (err) {
            done();
            throw timedOut ? timeoutError() : err;
        });
    }

    // TGA is not covered by MtlxThreeMaterial.readImageDimensions: its
    // width and height are little-endian uint16s at bytes 12 and 14.
    function tgaDims(bytes) {
        if (bytes.length < 18) return null;
        return { width: bytes[12] | (bytes[13] << 8), height: bytes[14] | (bytes[15] << 8) };
    }

    // Rejects an image whose header claims a width or height over
    // maxImageDim, before anything decodes it. Unknown formats pass.
    function checkImageDims(blob, label) {
        if (!active || !blob) return Promise.resolve();
        var max = active.maxImageDim;
        var tm = root.MtlxThreeMaterial;
        var isTga = /\.tga$/i.test(String(label || '').split('?')[0]);
        var read = isTga
            ? blob.slice(0, 18).arrayBuffer().then(function (b) { return tgaDims(new Uint8Array(b)); })
            : (tm && tm.readImageDimensions ? tm.readImageDimensions(blob) : Promise.resolve(null));
        return Promise.resolve(read).catch(function () { return null; }).then(function (d) {
            if (d && (d.width > max || d.height > max)) {
                throw limitError('"' + label + '" is ' + d.width + 'x' + d.height + ' pixels, over the ' + max + ' pixel image size limit.');
            }
        });
    }

    var api = { DEFAULTS: Object.freeze(Object.assign({}, DEFAULTS)), enable: enable, current: current, fetch: limitedFetch, checkImageDims: checkImageDims };
    root.MtlxFetchLimits = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
