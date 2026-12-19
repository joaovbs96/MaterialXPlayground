// preload.js: context-isolated bridge between the main process and the
// site. Sets the host flag, buffers open-file/save-request payloads, and
// exposes mtlxDesktop plus installs glue.js into the page's main world.
'use strict';

const { contextBridge, ipcRenderer, webFrame, webUtils } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

contextBridge.exposeInMainWorld('__MTLX_ELECTRON__', true);
// Platform, exposed the same synchronous way: js/site-header.js builds its
// markup at load time, so it cannot wait on the async mtlxDesktop bridge,
// and contextIsolation hides process.platform from the page. Only the
// macOS title bar needs it (traffic lights sit where the header's brand
// goes), so this is the value that decides that layout.
contextBridge.exposeInMainWorld('__MTLX_PLATFORM__', process.platform);

// Initial theme preference, passed by main.js as --mtlx-theme=<pref> so
// js/shared/theme.js can read it before any page script runs.
const themeArg = process.argv.find((a) => a.startsWith('--mtlx-theme='));
const themePref = themeArg ? themeArg.slice('--mtlx-theme='.length) : 'system';
contextBridge.exposeInMainWorld('__MTLX_THEME_PREF__', /^[a-z0-9-]{1,32}$/.test(themePref) ? themePref : 'system');
// base is the resolved base of a custom preference; main cannot decode theme codes.
// native holds the applied theme's frame colors; any invalid value drops the whole object.
const HEX6 = /^#[0-9a-f]{6}$/i;
function sendTheme(pref, base, native) {
    if (typeof pref !== 'string') return;
    const ok = native && typeof native === 'object' && HEX6.test(native.windowBg) && HEX6.test(native.titlebar) && HEX6.test(native.titlebarSymbol);
    ipcRenderer.send('mtlx-set-theme', {
        preference: pref,
        base: base === 'light' || base === 'dark' ? base : null,
        ...(ok ? { native: { windowBg: native.windowBg, titlebar: native.titlebar, titlebarSymbol: native.titlebarSymbol } } : {}),
    });
}
contextBridge.exposeInMainWorld('__mtlxThemePersist', sendTheme);
contextBridge.exposeInMainWorld('__mtlxThemeReport', sendTheme);

// Custom theme codes, read synchronously (too big for a command-line argument) so theme.js sees them at load.
let customThemeCodes = [];
try {
    const got = ipcRenderer.sendSync('mtlx-get-custom-themes');
    if (Array.isArray(got)) customThemeCodes = got.filter((c) => typeof c === 'string');
} catch (e) { customThemeCodes = []; }
contextBridge.exposeInMainWorld('__MTLX_CUSTOM_THEMES__', customThemeCodes);
contextBridge.exposeInMainWorld('__mtlxCustomThemesPersist', (codes) => {
    if (Array.isArray(codes)) ipcRenderer.send('mtlx-set-custom-themes', codes.filter((c) => typeof c === 'string'));
});

// Buffered like the site's own window.__mtlxPendingImport pattern: main
// may send 'mtlx-open-file' before the page registers onOpenFile, so the
// payload is held until a callback shows up.
let openFileCallback = null;
let pendingOpenFilePayload = null;
ipcRenderer.on('mtlx-open-file', (event, payload) => {
    if (openFileCallback) openFileCallback(payload);
    else pendingOpenFilePayload = payload;
});

// Renderer answering a future main-initiated save request (phase 5's
// native Save menu); 'graph view is not open' mirrors bootstrap.js's own
// silent no-op reasoning when no callback has been registered yet.
let requestSaveCallback = null;
ipcRenderer.on('mtlx-request-save', async () => {
    if (!requestSaveCallback) {
        ipcRenderer.send('mtlx-request-save-reply', { error: 'graph view is not open' });
        return;
    }
    try {
        const xml = await requestSaveCallback();
        ipcRenderer.send('mtlx-request-save-reply', { xml });
    } catch (e) {
        ipcRenderer.send('mtlx-request-save-reply', { error: e && e.message ? e.message : String(e) });
    }
});
let saveCommittedCallback = null;
ipcRenderer.on('mtlx-save-committed', () => { if (saveCommittedCallback) saveCommittedCallback(); });

// Native menu items with no main-process logic of their own (New/Export/
// Undo/Redo) forward a command string here for glue.js to route in-page.
let menuCommandCallback = null;
ipcRenderer.on('mtlx-menu-command', (event, cmd) => { if (menuCommandCallback) menuCommandCallback(cmd); });

// Same buffering idea as onOpenFile above, but an ARRAY: several notices
// (e.g. a safe-mode startup notice plus a GPU restart) can arrive before
// the shell's DesktopNoticeBar registers its callback.
let noticeCallback = null;
let pendingNotices = [];
ipcRenderer.on('mtlx-notice', (event, notice) => {
    if (noticeCallback) noticeCallback(notice);
    else pendingNotices.push(notice);
});

// Main asking this window to show the styled close-confirm dialog
// (main.js's requestCloseConfirmation); glue.js echoes the token back
// so a stale reply after the native fallback wins is dropped there.
let closeConfirmCallback = null;
ipcRenderer.on('mtlx-close-confirm-request', (event, payload) => {
    if (closeConfirmCallback) closeConfirmCallback(payload);
});

// Scene Viewer file sets (main.js "Scene Viewer disk access"): the latest
// set and the latest collect progress are held until glue.js registers.
let openSceneCallback = null;
let pendingOpenScene = null;
let sceneProgressCallback = null;
let pendingSceneProgress = null;
ipcRenderer.on('mtlx-open-scene', (event, payload) => {
    if (openSceneCallback) openSceneCallback(payload);
    else pendingOpenScene = payload;
});
ipcRenderer.on('mtlx-scene-progress', (event, payload) => {
    if (sceneProgressCallback) sceneProgressCallback(payload);
    else pendingSceneProgress = payload;
});
const sceneApi = {
    onOpenScene: (callback) => {
        openSceneCallback = callback;
        if (pendingOpenScene) {
            const payload = pendingOpenScene;
            pendingOpenScene = null;
            callback(payload);
        }
    },
    onSceneProgress: (callback) => {
        sceneProgressCallback = callback;
        if (pendingSceneProgress) {
            const payload = pendingSceneProgress;
            pendingSceneProgress = null;
            callback(payload);
        }
    },
    // Main resolves the entries against the open scene only; there is no path argument.
    sceneResolveMissing: (payload) => ipcRenderer.invoke('mtlx-scene-missing', {
        seq: payload && payload.seq,
        missing: Array.isArray(payload && payload.missing) ? payload.missing.slice(0, 512).map((m) => ({
            asset: String(m && m.asset || ''), introducedBy: String(m && m.introducedBy || ''),
        })) : [],
    }),
    sceneCancel: (seq) => ipcRenderer.send('mtlx-scene-cancel', { seq }),
    sceneReload: () => ipcRenderer.send('mtlx-scene-reload'),
};

const api = {
    ...sceneApi,
    saveMtlx: (opts) => ipcRenderer.invoke('mtlx-save', opts),
    notifyEdit: (dirty) => ipcRenderer.send('mtlx-notify-edit', !!dirty),
    detachDocument: () => ipcRenderer.send('mtlx-detach-document'),
    onOpenFile: (callback) => {
        openFileCallback = callback;
        if (pendingOpenFilePayload) {
            const payload = pendingOpenFilePayload;
            pendingOpenFilePayload = null;
            callback(payload);
        }
    },
    onRequestSave: (callback) => { requestSaveCallback = callback; },
    onSaveCommitted: (callback) => { saveCommittedCallback = callback; },
    onMenuCommand: (callback) => { menuCommandCallback = callback; },
    onCloseConfirmRequest: (callback) => { closeConfirmCallback = callback; },
    respondCloseConfirm: (payload) => ipcRenderer.send('mtlx-close-confirm-response', payload),
    onNotice: (callback) => {
        noticeCallback = callback;
        if (pendingNotices.length) {
            const queued = pendingNotices;
            pendingNotices = [];
            queued.forEach((notice) => callback(notice));
        }
    },
    getSettings: () => ipcRenderer.invoke('mtlx-get-settings'),
    getAbout: () => ipcRenderer.invoke('mtlx-get-about'),
    // Settings dialog: main validates the patch key by key (desktop-settings.js).
    applySettings: (patch) => ipcRenderer.invoke('mtlx-apply-settings', patch && typeof patch === 'object' ? { ...patch } : {}),
    clearRecents: () => ipcRenderer.send('mtlx-clear-recents'),
    openAppFolder: (name) => ipcRenderer.invoke('mtlx-open-app-folder', name === 'logs' ? 'logs' : 'settings'),
    relaunch: () => ipcRenderer.send('mtlx-relaunch'),
    // Update check: main does the request; the renderer only names a version.
    getUpdateState: () => ipcRenderer.invoke('mtlx-update-get-state'),
    checkForUpdates: () => ipcRenderer.invoke('mtlx-update-check-now'),
    setUpdateFrequency: (value) => ipcRenderer.send('mtlx-update-set-frequency', String(value)),
    openReleasePage: (version) => ipcRenderer.send('mtlx-update-open-release', String(version)),
    dismissUpdate: () => ipcRenderer.send('mtlx-update-dismiss'),
    skipUpdate: (version) => ipcRenderer.send('mtlx-update-skip', String(version)),
    getRecents: () => ipcRenderer.invoke('mtlx-get-recents'),
    openRecent: (filePath) => ipcRenderer.invoke('mtlx-open-recent', filePath),
    // Desktop start screen (js/desktop/start-app.jsx) and its thumbnails.
    getRecentDetails: () => ipcRenderer.invoke('mtlx-get-recent-details'),
    setShowStartScreen: (value) => ipcRenderer.send('mtlx-set-show-start-screen', !!value),
    openDialog: (kind, route) => ipcRenderer.invoke('mtlx-open-dialog', kind === 'scene' ? 'scene' : 'material', typeof route === 'string' ? route : ''),
    startOpen: (filePath, recent) => ipcRenderer.invoke('mtlx-start-open', { path: String(filePath || ''), recent: !!recent }),
    captureThumbnail: (rect) => ipcRenderer.invoke('mtlx-capture-thumbnail', {
        x: Number(rect && rect.x), y: Number(rect && rect.y),
        width: Number(rect && rect.width), height: Number(rect && rect.height),
    }),
    // Resolves a dropped File to its real filesystem path (glue.js's
    // __mtlxDesktopPathDrop); '' when it throws or the File is not
    // backed by a real file (e.g. one constructed in JS).
    getPathForFile: (file) => {
        try {
            const p = webUtils.getPathForFile(file);
            return typeof p === 'string' ? p : '';
        } catch (e) {
            return '';
        }
    },
    openPath: (filePath, route) => ipcRenderer.invoke('mtlx-open-path', filePath, route),
    // Textures of a compiled .mxsl, read by main from beside the bound file.
    scanDocument: (xml) => ipcRenderer.invoke('mtlx-scan-document', xml),
    revealDocument: () => ipcRenderer.invoke('mtlx-reveal-document'),
    copyDocumentPath: () => ipcRenderer.invoke('mtlx-copy-document-path'),
};
contextBridge.exposeInMainWorld('mtlxDesktop', api);

// Install glue.js into the page's main world (preload runs before the
// page's own scripts, so webFrame's main-world context already exists).
// The DOMContentLoaded call is belt-and-suspenders; glue.js is idempotent.
const glueSource = fs.readFileSync(path.join(__dirname, 'glue.js'), 'utf8');
function installGlue() {
    webFrame.executeJavaScript(glueSource).catch((e) => console.error('[preload] glue install failed:', e));
}
installGlue();
document.addEventListener('DOMContentLoaded', installGlue);
