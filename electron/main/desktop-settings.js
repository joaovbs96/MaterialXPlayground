// desktop-settings.js: defaults and validation of the desktop Settings dialog's
// main-side preferences (mtlx-settings.json). Pure, no electron import, so
// tests/unit/electron-desktop-settings.test.mjs runs it in plain Node.
'use strict';

const path = require('node:path');

const DOCUMENT_VIEWS = ['graph', 'viewer'];
const RECENT_LIMIT_MIN = 1;
const RECENT_LIMIT_MAX = 30;
const ZOOM_MIN = 90;
const ZOOM_MAX = 150;
const ZOOM_STEP = 10;
const SESSION_MAX_WINDOWS = 8;
const SESSION_ROUTES = ['docs', 'viewer', 'compare', 'graph', 'home', 'scene'];
const UPDATE_FREQUENCIES = ['launch', 'daily', 'weekly', 'never'];
// Platforms where Chromium's force_high_performance_gpu switch does anything.
const GPU_PREFERENCE_PLATFORMS = ['win32', 'darwin'];
// The only folders the renderer may ask main to open, by name.
const APP_FOLDERS = { logs: 'logs', settings: 'userData' };

const DEFAULTS = Object.freeze({
    documentOpenView: 'graph',
    openInNewWindow: true,
    showStartScreen: true,
    restoreSession: false,
    recentLimit: 10,
    showRecentInSystem: true,
    interfaceZoom: 100,
    safeMode: false,
    highPerformanceGpu: false,
    updateFrequency: 'daily',
});

function clampInt(value, min, max) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    return Math.min(max, Math.max(min, Math.round(value)));
}

// Interface zoom in percent, snapped to the slider's step.
function normalizeZoom(value) {
    const n = clampInt(value, ZOOM_MIN, ZOOM_MAX);
    return n === null ? DEFAULTS.interfaceZoom : Math.round(n / ZOOM_STEP) * ZOOM_STEP;
}

function normalizeRecentLimit(value) {
    const n = clampInt(value, RECENT_LIMIT_MIN, RECENT_LIMIT_MAX);
    return n === null ? DEFAULTS.recentLimit : n;
}

// One validator per key: returns the clean value, or undefined to drop it.
const VALIDATORS = {
    documentOpenView: (v) => (DOCUMENT_VIEWS.includes(v) ? v : undefined),
    openInNewWindow: (v) => (typeof v === 'boolean' ? v : undefined),
    showStartScreen: (v) => (typeof v === 'boolean' ? v : undefined),
    restoreSession: (v) => (typeof v === 'boolean' ? v : undefined),
    recentLimit: (v) => (typeof v === 'number' && Number.isFinite(v) ? normalizeRecentLimit(v) : undefined),
    showRecentInSystem: (v) => (typeof v === 'boolean' ? v : undefined),
    interfaceZoom: (v) => (typeof v === 'number' && Number.isFinite(v) ? normalizeZoom(v) : undefined),
    safeMode: (v) => (typeof v === 'boolean' ? v : undefined),
    highPerformanceGpu: (v) => (typeof v === 'boolean' ? v : undefined),
    updateFrequency: (v) => (UPDATE_FREQUENCIES.includes(v) ? v : undefined),
};

// A renderer patch to the keys and values main accepts: unknown keys, wrong
// types and non-plain objects are dropped; numbers are clamped and snapped.
function sanitizePatch(patch) {
    const out = {};
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return out;
    for (const key of Object.keys(VALIDATORS)) {
        if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
        const clean = VALIDATORS[key](patch[key]);
        if (clean !== undefined) out[key] = clean;
    }
    return out;
}

// Stored settings to a full, valid set; anything missing or malformed reads as its default.
function sanitizeStored(stored) {
    const s = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
    return Object.assign({}, DEFAULTS, sanitizePatch(s));
}

function supportsGpuPreference(platform) {
    return GPU_PREFERENCE_PLATFORMS.includes(platform);
}

// Whether this launch should pass force_high_performance_gpu: never in safe
// mode (no GPU at all) and never on a platform where the switch is ignored.
function highPerformanceGpuActive(stored, platform, safeModeActive) {
    return !safeModeActive && supportsGpuPreference(platform) && !!(stored && stored.highPerformanceGpu === true);
}

// Last session's windows as stored: at most SESSION_MAX_WINDOWS entries of
// { route, path, kind }, path absolute or null. Existence is checked at restore.
function sanitizeSession(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const e of list) {
        if (out.length >= SESSION_MAX_WINDOWS) break;
        if (!e || typeof e !== 'object') continue;
        const route = SESSION_ROUTES.includes(e.route) ? e.route : null;
        let filePath = null;
        if (typeof e.path === 'string' && e.path.length > 0 && e.path.length <= 4096 && !e.path.includes('\0') && path.isAbsolute(e.path)) {
            filePath = e.path;
        }
        const kind = filePath ? (e.kind === 'scene' ? 'scene' : 'mtlx') : null;
        if (!route && !filePath) continue;
        out.push({ route, path: filePath, kind });
    }
    return out;
}

// Route of a window from its app:// URL hash ('#!graph' -> 'graph'), or null.
function routeFromUrl(url) {
    if (typeof url !== 'string') return null;
    const i = url.indexOf('#!');
    if (i === -1) return null;
    const m = /^#!([a-z]+)/.exec(url.slice(i));
    return m && SESSION_ROUTES.includes(m[1]) ? m[1] : null;
}

// Name of an app folder to the app.getPath key; anything else is refused (null).
function appFolderKey(name) {
    return typeof name === 'string' && Object.prototype.hasOwnProperty.call(APP_FOLDERS, name) ? APP_FOLDERS[name] : null;
}

module.exports = {
    DEFAULTS, DOCUMENT_VIEWS, RECENT_LIMIT_MIN, RECENT_LIMIT_MAX, ZOOM_MIN, ZOOM_MAX, ZOOM_STEP, SESSION_MAX_WINDOWS, SESSION_ROUTES,
    normalizeZoom, normalizeRecentLimit, sanitizePatch, sanitizeStored, supportsGpuPreference, highPerformanceGpuActive,
    sanitizeSession, routeFromUrl, appFolderKey,
};
