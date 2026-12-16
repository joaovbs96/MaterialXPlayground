// js/graph/clipboard.js: pure checks for the graph editor's system clipboard (MaterialX XML as text).
// Plain JS (no JSX) so tests/unit can eval it in Node. Parsing itself stays in the app's open path.
(() => {
    // Same ceiling as autosave's XML_MAX; the file-open path has no cap of its own.
    const MAX_PASTE_CHARS = 2 * 1024 * 1024;
    const ROOT = /^\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<materialx[\s>]/;

    // True when `text` is a MaterialX document we may hand to the parser. Includes are never resolved.
    const looksLikeMaterialX = (text) => typeof text === 'string' && text.length <= MAX_PASTE_CHARS
        && ROOT.test(text.slice(0, 4096)) && !/<xi:include\b/i.test(text);

    // True for fields where a paste must stay a text paste (inputs, textareas, selects, contenteditable, code view).
    const isEditableTarget = (t) => {
        if (!t) return false;
        const tag = String(t.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
        if (t.isContentEditable) return true;
        return !!(t.closest && t.closest('[contenteditable=""],[contenteditable="true"],.cm-editor,.monaco-editor,pre[contenteditable]'));
    };

    // Fallback layout for pasted elements without xpos/ypos: a 4-wide grid in flow pixels.
    const gridPos = (i) => ({ x: (i % 4) * 240, y: Math.floor(i / 4) * 160 });

    const api = { MAX_PASTE_CHARS, looksLikeMaterialX, isEditableTarget, gridPos };
    (typeof window !== 'undefined' ? window : globalThis).MtlxGraphClipboard = api;
})();
