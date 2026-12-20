// specDocs.js — headless (extension-host) extractor for per-node
// DESCRIPTIONS and PORT TABLES out of the three MaterialX specification
// markdown files (MaterialX.PBRSpec.md, MaterialX.NPRSpec.md,
// MaterialX.StandardNodes.md). Vendor-first, remote-fallback — mirrors
// js/mtlx-assets.js's local-vs-remote split (see readLocalSpecFile/
// fetchRemoteSpecFile below): a file present under
// vendor/materialx/documents/Specification/ (the offline build) is read
// locally and never touches the network; otherwise it's fetched once
// from raw.githubusercontent.com at SPEC_TAG and cached in memory for
// the rest of the extension host session. Pure Node: this module must
// NOT require('vscode') anywhere, so it stays independently loadable/
// testable with plain `node` — same rule validator.js/mtlxNode.js/
// docScanner.js already follow, for the same reason (hoverProvider.js is
// the only caller, and it's fine for THAT file to depend on vscode; this
// one stays free of it).
//
// Trimmed port of scripts/lib/spec-parser.js's parseMdDocs (scripts/ is not
// packaged in the .vsix): keeps descriptions and port tables only, see
// vscode_extension/README.md; tests/unit/vscode-spec-docs.test.mjs checks parity.
'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');

// ---------------------------------------------------------------------
// Spec revision/link configuration — kept in lockstep with the constants
// of the same name in scripts/lib/spec-parser.js so a spec_url produced here
// points at exactly the same GitHub blob/anchor the website would show
// for the same node. SPEC_TAG is also the single source of truth for the
// remote raw-content fetch below (RAW_BASE) — one tag constant, two
// consumers.
const REPO = 'AcademySoftwareFoundation/MaterialX';
// Read from the generated js/gen/mtlx-version.json (extracted from the
// vendored WASM by scripts/extract-mtlx-version.mjs) instead of a hand-typed
// literal — see scripts/lib/version.mjs. That file is committed to the repo
// and the VSIX ships js/gen/ (not excluded by .vscodeignore), so this works
// both from source and from a packaged extension.
const SPEC_TAG = require(path.join(__dirname, '..', '..', 'js', 'gen', 'mtlx-version.json')).tag;
const SPEC_DIR = 'documents/Specification/';
const BLOB_BASE = 'https://github.com/' + REPO + '/blob/' + SPEC_TAG + '/' + SPEC_DIR;

// Vendor-first source locations, mirroring js/mtlx-assets.js's LOCAL_ROOT/
// repoUrl split (see readLocalSpecFile/fetchRemoteSpecFile below for the
// actual local-vs-remote decision): the offline build populates
// vendor/materialx/ with a mirror of the upstream repo's own directory
// layout, so the local path is just repoRoot + LOCAL_ROOT + SPEC_DIR +
// <file> — no separate mapping table to keep in sync.
const LOCAL_ROOT = 'vendor/materialx/';
const RAW_BASE = 'https://raw.githubusercontent.com/' + REPO + '/' + SPEC_TAG + '/' + SPEC_DIR;

// Files to parse, in the order they're merged (see mergeFileText/
// ensureSourcesLoading below) — stdlib first since it's the largest/most
// commonly-hovered library, then the two extension libraries. Order only
// matters as a tie-break for which file's anchor "wins" when the SAME
// category name is documented in more than one spec file (e.g. `mix`/
// `add` each have a generic stdlib entry AND a PBR-specific BSDF-layering
// entry) — the description itself is the concatenation of every entry
// found across every file/duplicate heading (see the merge comment
// below), so no prose is lost either way, only the spec_url's target
// file/anchor.
const SPEC_FILES = ['MaterialX.StandardNodes.md', 'MaterialX.PBRSpec.md', 'MaterialX.NPRSpec.md'];

// ---------------------------------------------------------------------
// Text cleanup: ports of spec-parser.js's cleanText and cleanCellValue,
// plus footnote markers ([^Key]) dropped since hovers show no references.
const FOOTNOTE_REF_RE = /\s*\[\^[^\]\s]+\]/g;
const MD_LINK_RE = /\[([^\]^][^\]]*)\]\(([^)]*)\)/g;
const BOLD_US_RE = /__([^_]+)__/g;
const BOLD_AST_RE = /\*\*([^*]+)\*\*/g;
const ITALIC_RE = /(?<![\w])_([^_\s][^_]*)_(?![\w])/g;
const ITALIC_AST_RE = /(?<![\w*])\*([^*\s][^*]*?[^*\s]|[^*\s])\*(?![\w*])/g;
const CODE_SPAN_RE = /`([^`\n]*)`/g;
const MATH_RE = /\$\$[^$]+\$\$|\$[^$\n]+\$/g;

// html.unescape equivalent. spec-parser.js does this via a throwaway
// <textarea> (DOM RCDATA decoding); no DOM exists in the extension host,
// so this ports its own non-DOM fallback branch and named-reference table.
function namedEntityTable() {
    const t = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: ' ' };
    const greek = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigmaf sigma tau upsilon phi chi psi omega'.split(' ');
    greek.forEach((n, i) => {
        t[n] = String.fromCharCode(0x3B1 + i);
        if (n !== 'sigmaf') t[n[0].toUpperCase() + n.slice(1)] = String.fromCharCode(0x391 + i);
    });
    const misc = { times: 0xD7, divide: 0xF7, deg: 0xB0, plusmn: 0xB1, minus: 0x2212, middot: 0xB7, sdot: 0x22C5,
        hellip: 0x2026, ndash: 0x2013, le: 0x2264, ge: 0x2265, ne: 0x2260, asymp: 0x2248, infin: 0x221E,
        sum: 0x2211, prod: 0x220F, radic: 0x221A, part: 0x2202, nabla: 0x2207, int: 0x222B, isin: 0x2208,
        larr: 0x2190, rarr: 0x2192, harr: 0x2194, uarr: 0x2191, darr: 0x2193, rArr: 0x21D2, hArr: 0x21D4,
        prime: 0x2032, Prime: 0x2033, micro: 0xB5, sup2: 0xB2, sup3: 0xB3, frac12: 0xBD, frac14: 0xBC, frac34: 0xBE,
        lsquo: 0x2018, rsquo: 0x2019, ldquo: 0x201C, rdquo: 0x201D, laquo: 0xAB, raquo: 0xBB, bull: 0x2022,
        copy: 0xA9, reg: 0xAE, trade: 0x2122, sect: 0xA7, para: 0xB6 };
    Object.keys(misc).forEach((n) => { t[n] = String.fromCharCode(misc[n]); });
    return t;
}
const ENTITY_FALLBACK = namedEntityTable();
// Out-of-range or surrogate numeric references stay literal instead of throwing.
function codePoint(n, raw) {
    return n > 0x10FFFF || (n >= 0xD800 && n <= 0xDFFF) ? raw : String.fromCodePoint(n);
}
function decodeEntities(val) {
    if (val.indexOf('&') === -1) return val;
    return val
        .replace(/&#(\d+);/g, (m, d) => codePoint(+d, m))
        .replace(/&#x([0-9a-f]+);/gi, (m, h) => codePoint(parseInt(h, 16), m))
        .replace(/&([A-Za-z][A-Za-z0-9]*);/g, (m, n) => (Object.prototype.hasOwnProperty.call(ENTITY_FALLBACK, n) ? ENTITY_FALLBACK[n] : m));
}

// Same-file '#anchor' links resolve against repoFile; relative ones against
// documents/Specification/ ('../../libraries/x' lands on libraries/x), the
// rules of scripts/lib/spec-parser.js's resolveLinkTarget.
function resolveLinkTarget(target, repoFile) {
    target = target.trim();
    if (/^(https?:\/\/|mailto:)/.test(target)) return target;
    if (target.startsWith('#')) return BLOB_BASE + repoFile + target;
    const segs = SPEC_DIR.split('/').filter(Boolean);
    for (const s of target.split('/')) {
        if (s === '.' || s === '') continue;
        if (s === '..') { if (segs.length) segs.pop(); } else segs.push(s);
    }
    return 'https://github.com/' + REPO + '/blob/' + SPEC_TAG + '/' + segs.join('/');
}

// Mirrors scripts/lib/spec-parser.js's cleanText: math and code spans are
// stashed so stripping cannot touch them, links stay markdown with an
// absolute target (valid in a MarkdownString hover), emphasis is dropped.
// keepCode keeps code-span backticks (prose, description cells).
function cleanText(val, repoFile, keepCode) {
    if (!val) return '';

    const mathSpans = [];
    val = val.replace(MATH_RE, (m) => {
        mathSpans.push(m);
        return '' + (mathSpans.length - 1) + '';
    });

    val = decodeEntities(val);
    const codeSpans = [];
    val = val.replace(CODE_SPAN_RE, (m, body) => {
        codeSpans.push(body);
        return '\u0002' + (codeSpans.length - 1) + '\u0002';
    });
    val = val.replace(MD_LINK_RE, (m, text, target) => '[' + text + '](' + resolveLinkTarget(target, repoFile) + ')');
    val = val.replace(BOLD_US_RE, '$1');
    val = val.replace(BOLD_AST_RE, '$1');
    val = val.replace(ITALIC_RE, '$1');
    val = val.replace(ITALIC_AST_RE, '$1');
    val = val.replace(/`/g, '');
    val = val.replace(FOOTNOTE_REF_RE, '');
    val = val.replace(/\u0002(\d+)\u0002/g, (m, i) => (keepCode ? '`' + codeSpans[+i] + '`' : codeSpans[+i]));

    mathSpans.forEach((span, i) => {
        val = val.replace('' + i + '', () => span);
    });

    return val.trim();
}

// Sentinel placeholders used by the spec markdown's table cells, mapped
// to display-friendly values. Matched against the *raw* cell content
// before any markdown stripping, so the bold/italic regexes can't mangle
// them. Verbatim from scripts/lib/spec-parser.js's SENTINEL_MAP.
const SENTINEL_MAP = {
    '__empty__': '',
    '__zero__': '0',
    '__one__': '1',
    '__half__': '0.5',
    '__matrix33__': 'identity (matrix33)',
    '__matrix44__': 'identity (matrix44)',
    '_UV0_': 'UV0',
    '_NA_': 'N/A',
};

// Cleanup for one table cell: verbatim port of scripts/lib/spec-parser.js's
// cleanCellValue, with repoFile threaded through to cleanText (this
// module's cleanText takes repoFile as an explicit arg rather than
// reading a module-level currentRepoFile, per its own comment above).
function cleanCellValue(val, repoFile, keepCode) {
    if (!val) return '';
    val = val.trim();

    // Map spec sentinels first, on the raw value.
    if (Object.prototype.hasOwnProperty.call(SENTINEL_MAP, val)) {
        return SENTINEL_MAP[val];
    }

    val = cleanText(val, repoFile, keepCode);

    // Strip only *surrounding* symmetric quotes; never touch apostrophes
    // or quotes inside the text ("renderer's", "minframe-maxframe").
    if (val.length >= 2 && val[0] === val[val.length - 1] && (val[0] === '"' || val[0] === "'")) {
        val = val.slice(1, -1).trim();
    }
    return val;
}

// ---------------------------------------------------------------------
// Per-file parse: { name: [{ description, anchor, port_tables }] }, an array
// since a name can repeat in one file (color and shader `mix`). Only prose
// before a node's first port table is kept.
const NODE_HEADING_RE = /^###\s+`([^`]+)`\s*$/;
const ANY_HEADING_RE = /^(#{1,6})\s+(.*)$/;
const TABLE_SEP_RE = /^[-:\s]+$/;
const ANCHOR_RE = /^<a\s+id="([^"]+)"/;
const HTML_FILLER_RE = /^(<p>\s*<\/p>|<p\s*\/>|<\/?p>|<br\s*\/?>)$/i;

// "# Shading Models" sections are plain "## Title" headings; the node name
// comes from the first code signature ("surfaceshader standard_surface("),
// else from SHADING_MODEL_FALLBACK. Verbatim from spec-parser.js.
const SHADING_CHAPTER_RE = /^shading models$/i;
const CODE_SIGNATURE_RE = /^(?:surfaceshader|volumeshader|displacementshader|lightshader|material)\s+([A-Za-z_]\w*)\s*\(/;
const SHADING_MODEL_FALLBACK = {
    'Autodesk Standard Surface': 'standard_surface',
    'UsdPreviewSurface': 'UsdPreviewSurface',
    'Khronos glTF PBR': 'gltf_pbr',
    'OpenPBR Surface': 'open_pbr_surface',
};
// GitHub's heading slug: lowercase, punctuation dropped, spaces to '-'.
const githubSlug = (title) => title.trim().toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
// Code fence kept verbatim (common indent removed).
const codeBlock = (rawLines) => {
    const lines = rawLines.map((l) => l.replace(/\s+$/, ''));
    while (lines.length && !lines[0]) lines.shift();
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    const indents = lines.filter(Boolean).map((l) => l.match(/^ */)[0].length);
    const cut = indents.length ? Math.min(...indents) : 0;
    return '```\n' + lines.map((l) => l.slice(cut)).join('\n') + '\n```';
};

function parseSpecFile(text, repoFile) {
    const docs = {};
    if (!text) return docs;
    const lines = text.split(/\r\n|\n|\r/);

    let currentChapter = '';  // most recent '#' heading
    let lastAnchor = null;    // most recent <a id="...">, consumed by the next node heading
    let node = null;          // { name, shadingModel, heading, descParas, anchor, port_tables }
    let paraBuffer = [];
    let currentTable = null;  // table currently open, or null between tables
    let inFence = false;
    let fenceInfo = '';
    let fenceLines = [];

    // Prose before the first port table is the description; later prose
    // (parseMdDocs' "notes") is dropped, since hovers show no notes.
    const pushDesc = (paragraph) => {
        if (node && paragraph && !node.port_tables.length) node.descParas.push(paragraph);
    };
    const flushParagraph = () => {
        if (node && paraBuffer.length) pushDesc(cleanText(paraBuffer.join(' '), repoFile, true));
        paraBuffer = [];
    };

    const closeNode = () => {
        flushParagraph();
        if (node) {
            const name = node.name || (node.shadingModel ? SHADING_MODEL_FALLBACK[node.heading] : null);
            const description = node.descParas.join('\n\n');
            // A shading-model section needs a name and a port table; any
            // other node needs a description or a port table.
            const keep = !!name && (node.shadingModel ? node.port_tables.length > 0
                : !!(description || node.port_tables.length));
            if (keep) {
                (docs[name] = docs[name] || []).push({
                    description,
                    anchor: node.anchor,
                    port_tables: node.port_tables,
                });
            }
        }
        node = null;
        currentTable = null;
    };

    for (const rawLine of lines) {
        const line = rawLine.trim();

        // Fenced blocks: ```math becomes a $$...$$ paragraph, a shading
        // model's code names it; other fences stay code blocks (parseMdDocs
        // folds them into one line, unreadable in a hover).
        if (line.startsWith('```')) {
            if (!inFence) {
                inFence = true;
                fenceInfo = line.slice(3).trim().toLowerCase();
                fenceLines = [];
            } else {
                inFence = false;
                if (node && node.shadingModel && fenceInfo !== 'math') {
                    flushParagraph();
                    const first = fenceLines.map((l) => l.trim()).find(Boolean) || '';
                    const sig = CODE_SIGNATURE_RE.exec(first);
                    if (!node.name && sig) node.name = sig[1];
                    if (first) pushDesc(codeBlock(fenceLines));
                } else if (node) {
                    flushParagraph();
                    const content = fenceLines.map((l) => l.trim()).filter(Boolean).join(' ');
                    if (content) pushDesc(fenceInfo === 'math' ? '$$ ' + content + ' $$' : codeBlock(fenceLines));
                }
            }
            continue;
        }
        if (inFence) { fenceLines.push(rawLine); continue; }

        if (!line) {
            // Blank line: paragraph and table boundaries, same as parseMdDocs.
            flushParagraph();
            currentTable = null;
            continue;
        }

        const heading = ANY_HEADING_RE.exec(line);
        if (heading) {
            const level = heading[1].length;
            const title = heading[2];
            const nodeMatch = NODE_HEADING_RE.exec(line);
            if (nodeMatch) {
                closeNode();
                node = { name: nodeMatch[1].trim(), descParas: [], anchor: lastAnchor, port_tables: [] };
                lastAnchor = null;
            } else if (level === 2 && SHADING_CHAPTER_RE.test(currentChapter)) {
                // Shading model section: named later from its signature.
                closeNode();
                node = {
                    name: null, shadingModel: true, heading: title.trim(), descParas: [],
                    anchor: lastAnchor || githubSlug(title), port_tables: [],
                };
                lastAnchor = null;
            } else if (node && (level >= 4 || (level === 3 && node.shadingModel))) {
                // Sub-heading inside the current node: kept as content.
                flushParagraph();
                pushDesc('#'.repeat(level) + ' ' + cleanText(title, repoFile));
            } else {
                closeNode();
                if (level === 1) currentChapter = title.trim();
            }
            continue;
        }

        const anchorMatch = ANCHOR_RE.exec(line);
        if (anchorMatch) {
            lastAnchor = anchorMatch[1];
            continue;
        }

        if (node === null) continue; // prose between sections
        if (HTML_FILLER_RE.test(line)) continue;

        if (line.startsWith('|')) {
            flushParagraph();
            const parts = line.split('|').map((p) => p.trim()).slice(1, -1);
            const nonEmpty = parts.filter((p) => p);
            if (parts.length && nonEmpty.length && nonEmpty.every((p) => TABLE_SEP_RE.test(p))) {
                continue; // separator row (|---|---|...)
            }
            if (currentTable === null) {
                // Header row, normalized like spec-parser.js ("Accepted
                // Values" -> "accepted_values"). Only a table with a "port"
                // column is a port table; others are consumed and ignored.
                const headers = parts.map((h) => h.toLowerCase().split(' ').join('_'));
                currentTable = { headers, ports: {} };
                if (headers.indexOf('port') !== -1) {
                    node.port_tables.push(currentTable);
                } else {
                    currentTable.ignore = true;
                }
            } else if (!currentTable.ignore) {
                const headers = currentTable.headers;
                const rowData = {};
                headers.forEach((h, i) => {
                    rowData[h] = cleanCellValue(i < parts.length ? parts[i] : '', repoFile, h === 'description');
                });
                const portName = (rowData.port || '').trim();
                delete rowData.port;
                // Guard against a stray header row being read as data.
                if (portName && portName.toLowerCase() !== 'port') {
                    currentTable.ports[portName] = rowData;
                }
            }
            continue;
        }

        paraBuffer.push(line);
    }
    closeNode();
    return docs;
}

// ---------------------------------------------------------------------
// Source loading — vendor-first (synchronous), remote-fallback (async).
//
// readLocalSpecFile: the offline-build path, mirroring js/mtlx-assets.js's
// LOCAL mode — a file present under vendor/materialx/documents/
// Specification/ is read synchronously and NEVER touches the network for
// that file, same "hard mode isolation" guarantee mtlx-assets.js documents
// for the browser build. Missing/unreadable -> null (fail soft, same as
// the single try/catch this replaces), not an exception: the offline
// build not having vendored these three files yet is an expected,
// non-fatal state.
function readLocalSpecFile(repoRoot, file) {
    try {
        return fs.readFileSync(path.join(repoRoot, LOCAL_ROOT, SPEC_DIR, file), 'utf8');
    } catch (e) {
        return null;
    }
}

// fetchRemoteSpecFile: the online-build fallback for a file NOT found
// locally. Plain `https`, no fetch()/dependency — this module stays as
// dependency-light as validator.js/mtlxNode.js/docScanner.js, and `https`
// needs no Node-version feature-detection (unlike global fetch, whose
// availability tracks the Node version bundled with whatever VS Code
// version this extension's package.json `engines.vscode` ends up running
// under). Resolves to the response body on a 200, or null on ANY failure
// (network error, non-200 status, timeout) — NEVER rejects, so callers
// don't need a `.catch()` of their own, and a null return threads through
// mergeFileText below exactly like a local miss does.
const FETCH_TIMEOUT_MS = 10000;
function fetchRemoteSpecFile(file) {
    return new Promise((resolve) => {
        const req = https.get(RAW_BASE + file, (res) => {
            if (res.statusCode !== 200) {
                res.resume(); // drain so the socket can be released
                resolve(null);
                return;
            }
            res.setEncoding('utf8');
            let body = '';
            res.on('data', (chunk) => { body += chunk; });
            res.on('end', () => resolve(body));
            res.on('error', () => resolve(null));
        });
        req.on('error', () => resolve(null));
        req.setTimeout(FETCH_TIMEOUT_MS, () => {
            req.destroy();
            resolve(null);
        });
    });
}

// ---------------------------------------------------------------------
// Combine all three files into one category -> { description, port_tables,
// specUrl? } map, plus a squashed-lowercase index for the fallback lookup.
// Split into an incremental merge step (mergeFileText) and a derive step
// (deriveByNameMaps) so a file's contribution can land whenever its text
// becomes available — synchronously for a vendored file, or asynchronously
// whenever its remote fetch settles (see ensureSourcesLoading below) —
// instead of requiring every file to be in hand up front the way a single
// synchronous buildCombinedMap(repoRoot) used to.
//
// A category found in more than one file/heading (see SPEC_FILES' order
// comment above) has its descriptions CONCATENATED and its port_tables
// CONCATENATED (in file order, then heading order within a file — the
// same order parseSpecFile discovered them in), mirroring
// scripts/lib/spec-parser.js's resolveDoc() "no confident nodegroup match: merge
// everything so nothing is lost" fallback (including its
// `entries.reduce((acc, e) => acc.concat(e.port_tables || []), [])` for
// port_tables specifically) — this module has no nodedef/nodegroup
// context to disambiguate with (getNodeDoc takes only a category
// string), so that fallback is the only behavior available, applied
// unconditionally rather than as one branch of resolveDoc.
const squash = (s) => String(s).replace(/[-_]/g, '').toLowerCase();

const merged = new Map(); // name -> { descParas: [], portTables: [], anchor: null, file: null }
let dirty = false;        // true once `merged` changed since the last deriveByNameMaps() call
let derivedMap = null;    // { byName, bySquashed } derived from `merged`, recomputed lazily below

// Folds ONE file's parsed entries into the shared `merged` map (mutates
// in place, marks `dirty`). `text` may be null (missing locally AND
// remote fetch failed/still pending) — a no-op fail-soft skip, same as
// the old per-file try/catch's `continue`.
function mergeFileText(file, text) {
    if (!text) return;
    const perFile = parseSpecFile(text, file);
    for (const name of Object.keys(perFile)) {
        let combined = merged.get(name);
        if (!combined) {
            combined = { descParas: [], portTables: [], anchor: null, file: null };
            merged.set(name, combined);
        }
        for (const entry of perFile[name]) {
            if (entry.description) combined.descParas.push(entry.description);
            if (entry.port_tables && entry.port_tables.length) {
                combined.portTables = combined.portTables.concat(entry.port_tables);
            }
            // First anchor found (in SPEC_FILES order, then file
            // order) wins the spec_url's target file — every node
            // heading in these files is immediately preceded by its
            // own <a id="node-..."> line, so this is the anchor for
            // the exact entry the description text came from, not a
            // guess.
            if (!combined.anchor && entry.anchor) {
                combined.anchor = entry.anchor;
                combined.file = file;
            }
        }
    }
    dirty = true;
}

// Derives the byName/bySquashed lookup getNodeDoc actually queries from
// whatever `merged` currently holds. Recomputed lazily (guarded by
// `dirty` in getNodeDoc below) rather than incrementally — cheap relative
// to a network round trip, and correctness (picking up a file that just
// finished a remote fetch) matters more than micro-perf here.
function deriveByNameMaps() {
    const byName = new Map();
    const bySquashed = new Map(); // squashed key -> canonical category name, first match wins
    for (const [name, combined] of merged) {
        const description = combined.descParas.join('\n\n');
        const entry = { description, port_tables: combined.portTables };
        // Only set spec_url when a REAL anchor was parsed — no synthetic
        // 'node-' + name.split('_').join('-') guess here (unlike
        // scripts/lib/spec-parser.js, which can afford to guess because it always
        // knows the node's library/file from the live nodedef; this
        // module, given just a category string, would risk pointing at a
        // file that doesn't even contain the node). "when derivable, else
        // omitted" per the spec.
        if (combined.anchor) {
            entry.specUrl = BLOB_BASE + combined.file + '#' + combined.anchor;
        }
        byName.set(name, entry);
        const key = squash(name);
        if (!bySquashed.has(key)) bySquashed.set(key, name);
    }
    return { byName, bySquashed };
}

// Kicked off once per extension host session (see `initStarted` below).
// For each of the three files, IN SPEC_FILES ORDER: read it locally if
// vendored (synchronous, merged immediately); otherwise fetch it from
// GitHub (async) and merge it in once that settles, THEN move on to the
// next file — deliberately sequential (`await`ed inside the loop, not
// fired off in parallel) rather than a bare fire-and-forget per file, so
// that when two+ files fall back to remote (e.g. a plain dev checkout
// with no vendor/materialx/ at all — `npm run vendor` alone doesn't
// populate it, only `vendor:offline` does) they still land in
// mergeFileText in the SAME order raw network completion order would
// otherwise scramble; mergeFileText's/deriveByNameMaps' "first anchor in
// SPEC_FILES order wins" and "descriptions concatenated in SPEC_FILES
// order" guarantees (see their own comments above) depend on that order,
// not on which request happens to come back first. The IIFE itself is
// NOT awaited by ensureSourcesLoading's caller (getNodeDoc stays fully
// synchronous) — it just runs to completion in the background. A
// getNodeDoc call made before a later file's fetch resolves simply sees
// that file's categories as undocumented yet — the same graceful "no
// doc" path a genuinely-undocumented category already takes (see
// getNodeDoc's own doc comment) — and self-heals on a later hover once
// the fetch lands, since `merged`/`dirty` are module-level and mutated
// in place rather than rebuilt from scratch.
let initStarted = false;
function ensureSourcesLoading(repoRoot) {
    if (initStarted) return;
    initStarted = true;
    (async () => {
        for (const file of SPEC_FILES) {
            const localText = readLocalSpecFile(repoRoot, file);
            if (localText !== null) {
                mergeFileText(file, localText);
                continue;
            }
            const remoteText = await fetchRemoteSpecFile(file);
            mergeFileText(file, remoteText);
        }
    })();
}

// ---------------------------------------------------------------------
// Public API.

/**
 * getNodeDoc(repoRoot, category) -> { description, port_tables, specUrl? } | null
 *
 * (a) exact category-name match against the parsed spec files;
 * (b) else a squashed-lowercase fallback (strip [_-], lowercase — same
 *     idea as hashToSel's name-only branch in js/docs/doc-links.jsx);
 * (c) port_tables is the {headers, ports} array parsed for this category
 *     (see parseSpecFile above), possibly empty — same shape
 *     js/docs/port-tables.jsx's getPortTables()/pickTableForType() and
 *     this extension's nodeSignature.js consume;
 * (d) specUrl included only when an anchor was actually found for that
 *     category in one of the three files, omitted otherwise.
 * Returns null when the category isn't documented in any of the three
 * spec files under either lookup — including, transiently, one whose
 * file is still an in-flight remote fetch (see ensureSourcesLoading
 * above). This stays a plain, synchronous lookup — no promise/callback
 * surfaced to the caller (hoverProvider.js's buildHoverMarkdown), which
 * already treats a null doc as "no description/table available".
 *
 * repoRoot is fixed for the whole session (there is exactly one
 * extension host process and exactly one repo root, same assumption
 * mtlxNode.js documents for its own singleton) — a later call with a
 * different repoRoot does NOT restart source loading; this mirrors
 * mtlxNode.js's "first caller's repoRoot wins forever" precedent for the
 * same reason.
 */
function getNodeDoc(repoRoot, category) {
    if (!category) return null;
    ensureSourcesLoading(repoRoot);
    if (dirty) {
        derivedMap = deriveByNameMaps();
        dirty = false;
    }
    if (!derivedMap) return null; // nothing merged yet — every source still in flight

    let entry = derivedMap.byName.get(category);
    if (!entry) {
        const canonical = derivedMap.bySquashed.get(squash(category));
        if (canonical) entry = derivedMap.byName.get(canonical);
    }
    if (!entry) return null;

    const out = { description: entry.description, port_tables: entry.port_tables || [] };
    if (entry.specUrl) out.specUrl = entry.specUrl;
    return out;
}

module.exports = { getNodeDoc, parseSpecFile, cleanText };
