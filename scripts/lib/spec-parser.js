// spec-parser.js — build-land port of spec_parser.py.
//
// Builds the node-documentation database: fetches/reads the MaterialX
// specification markdown files (pinned tag below) through the shared
// local-first resolver, parses them with the same state machine as the
// Python script, and joins them against the nodedefs reported by the
// MaterialX WASM runtime. The result is byte-for-byte the same JSON shape
// spec_parser.py wrote to nodes.json:
//
//   { library: { nodegroup: { nodename: {
//       description, notes, section, references: [{key,text,url}],
//       port_tables: [{headers:[...], ports:{name:{...}}}], spec_url
//   } } } }
//
// Self-contained plain script (no Babel/JSX/react): everything is inside
// one IIFE and the public API is also exported onto window.MtlxSpecParser
// when window exists. This module now lives in build-land
// (scripts/lib/spec-parser.js) and is require()'d from
// scripts/build-nodelib.mjs (a Node ESM script, via createRequire) to
// build js/gen/nodelib.json at build time. The browser docs page
// (js/docs-app.jsx) no longer loads this file at all — it fetches the
// pregenerated JSON instead. The typeof window !== 'undefined' branches
// below are kept compiling for defensiveness (standalone/extension-webview
// contexts) but are dead code at runtime now that nothing loads this file
// as a <script>. parseMdDocs/cleanText/... remain usable standalone either
// way. In remote mode this requires network access to
// raw.githubusercontent.com (which sends Access-Control-Allow-Origin: *);
// BLOB_BASE (human-facing links) always points at github.com regardless
// of mode.
//
// Usage (Node, from an ESM build script):
//   import { createRequire } from 'node:module';
//   const require = createRequire(import.meta.url);
//   const MtlxSpecParser = require('./lib/spec-parser.js');
//   MtlxSpecParser.SPEC_TAG = meta.tag; // from js/gen/mtlx-version.json — REQUIRED before any use
//   const db = await MtlxSpecParser.buildNodeDatabase({ mx, stdlib });

(function () {
    'use strict';

    // ------------------------------------------------------------------
    // Configuration: which spec revision to parse. Single source of truth
    // for BOTH the raw-file fetches and every resolved link / spec_url,
    // so docs, deep links, and anchors always agree with each other.
    // ------------------------------------------------------------------
    // No literal version fallback anywhere in this file (moved to
    // build-land): the caller (scripts/build-nodelib.mjs, the only
    // remaining caller) MUST set MtlxSpecParser.SPEC_TAG = meta.tag (from
    // js/gen/mtlx-version.json, see scripts/lib/version.mjs) before any
    // URL is built or spec file is read. `let`, not `const`: the module's
    // own object-literal export below captures this value once at export
    // time; every internal use reads MtlxSpecParser.SPEC_TAG (the exported
    // object's property, reassignable after export — see the API section
    // at the bottom), not this local binding.
    let SPEC_TAG = null;
    const REPO = 'AcademySoftwareFoundation/MaterialX';
    const SPEC_DIR = 'documents/Specification/';
    const requireSpecTag = () => {
        if (!MtlxSpecParser.SPEC_TAG) {
            throw new Error('SPEC_TAG not set — assign from js/gen/mtlx-version.json before use');
        }
        return MtlxSpecParser.SPEC_TAG;
    };
    // Raw file content — BROWSER ONLY (unused at runtime now that the docs
    // page consumes pregenerated js/gen/ JSON instead, but kept compiling
    // for standalone/extension-webview contexts). Resolved through
    // window.MtlxAssets (js/mtlx-assets.js, loaded before this script)
    // instead of hardcoding raw.githubusercontent.com directly, so a
    // future offline/packaged build (vendor/materialx/ populated)
    // transparently serves these spec .md files from the local vendor
    // mirror instead — see mtlx-assets.js's header comment for the
    // local/remote contract. The NODE-side equivalent is readSpecDoc()
    // below, which prefers a local vendor/materialx/ read over any
    // network fetch.
    const RAW_BASE = () => window.MtlxAssets.repoUrl(SPEC_DIR, requireSpecTag());
    // Human-facing pages (spec_url, resolved relative links).
    const BLOB_BASE = () => `https://github.com/${REPO}/blob/${requireSpecTag()}/${SPEC_DIR}`;

    // Library -> spec markdown file. Sub-libraries ('bxdf/lama') fall back
    // to their base library's file (see docsForLibrary).
    const MD_MAPPING = {
        bxdf: 'MaterialX.PBRSpec.md',
        pbrlib: 'MaterialX.PBRSpec.md',
        nprlib: 'MaterialX.NPRSpec.md',
        stdlib: 'MaterialX.StandardNodes.md',
    };
    const SPEC_FILES = Array.from(new Set(Object.values(MD_MAPPING)));

    // ------------------------------------------------------------------
    // Text cleanup (port of clean_text / clean_cell_value)
    // ------------------------------------------------------------------

    // Sentinel placeholders used by the spec markdown, mapped to
    // display-friendly values. Matched against the *raw* cell content
    // before any markdown stripping, so the bold/italic regexes can't
    // mangle them.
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

    // [link text](target) -> kept as markdown with an ABSOLUTE target.
    // Footnote refs [^Key] are NOT matched: they lack the trailing
    // parenthesis group, and the first character class excludes '^'.
    const MD_LINK_RE = /\[([^\]^][^\]]*)\]\(([^)]*)\)/g;
    // __bold__ / **bold** -> bold
    const BOLD_US_RE = /__([^_]+)__/g;
    const BOLD_AST_RE = /\*\*([^*]+)\*\*/g;
    // _italic_ -> italic, only on word boundaries so snake_case survives.
    const ITALIC_RE = /(?<![\w])_([^_\s][^_]*)_(?![\w])/g;
    // *italic* -> italic; "a * b" style operators are left alone.
    const ITALIC_AST_RE = /(?<![\w*])\*([^*\s][^*]*?[^*\s]|[^*\s])\*(?![\w*])/g;
    // `code` spans (single backticks; contents are kept verbatim)
    const CODE_SPAN_RE = /`([^`\n]*)`/g;
    // LaTeX math spans: $$display$$ or $inline$ (inline must not span lines)
    const MATH_RE = /\$\$[^$]+\$\$|\$[^$\n]+\$/g;
    // Footnote machinery: [^Key] references and "[^Key]: citation" defs
    const FOOTNOTE_REF_RE = /\[\^([^\]\s]+)\]/g;
    const FOOTNOTE_DEF_RE = /^\[\^([^\]\s]+)\]:\s*(.*)$/;
    const ANGLE_URL_RE = /<(https?:\/\/[^>\s]+)>/g;

    // Same-file '#anchor' links resolve against the repo file currently
    // being parsed (set by parseMdDocs, like the Python global).
    let currentRepoFile = 'MaterialX.Specification.md';

    // Named references the non-DOM decode knows (the build runs in Node):
    // markup escapes, Greek letters, common math and typography. Unknown
    // names stay literal. Mirrored in vscode_extension/src/specDocs.js.
    const namedEntityTable = () => {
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
    };

    // Out-of-range or surrogate numeric references stay literal instead of throwing.
    const codePoint = (n, raw) => (n > 0x10FFFF || (n >= 0xD800 && n <= 0xDFFF) ? raw : String.fromCodePoint(n));

    // html.unescape equivalent. A textarea's content model is RCDATA, so
    // assigning innerHTML decodes character references but keeps tags like
    // <image> as literal text — exactly what the spec cells need.
    const decodeEntities = (() => {
        let ta = null;
        const FALLBACK = namedEntityTable();
        return (val) => {
            if (val.indexOf('&') === -1) return val;
            if (typeof document !== 'undefined') {
                if (!ta) ta = document.createElement('textarea');
                ta.innerHTML = val;
                const out = ta.value;
                ta.innerHTML = '';
                return out;
            }
            // Non-DOM context (worker): minimal named/numeric decode.
            return val
                .replace(/&#(\d+);/g, (m, d) => codePoint(+d, m))
                .replace(/&#x([0-9a-f]+);/gi, (m, h) => codePoint(parseInt(h, 16), m))
                .replace(/&([A-Za-z][A-Za-z0-9]*);/g, (m, n) => (Object.prototype.hasOwnProperty.call(FALLBACK, n) ? FALLBACK[n] : m));
        };
    })();

    // Relative targets resolve against documents/Specification/, so
    // '../../libraries/x.mtlx' lands on the repo's libraries/ folder.
    const resolveLinkTarget = (target) => {
        target = target.trim();
        if (/^(https?:\/\/|mailto:)/.test(target)) return target;
        if (target.startsWith('#')) return BLOB_BASE() + currentRepoFile + target;
        const segs = SPEC_DIR.split('/').filter(Boolean);
        for (const s of target.split('/')) {
            if (s === '.' || s === '') continue;
            if (s === '..') { if (segs.length) segs.pop(); } else segs.push(s);
        }
        return `https://github.com/${REPO}/blob/${requireSpecTag()}/` + segs.join('/');
    };

    /**
     * Cleanup shared by table cells and description prose.
     *
     * Math spans ($...$ / $$...$$) are stashed away first so that none of
     * the markdown stripping (underscores, asterisks, backticks, links,
     * entity unescaping) can corrupt LaTeX source; they are restored
     * verbatim at the end and rendered by the viewer. Footnote references
     * like [^Oren1994] pass through untouched.
     */
    // keepCode: code spans keep their backticks (prose and description
    // cells), so the docs can style them as code; elsewhere they are bare.
    const cleanText = (val, keepCode) => {
        if (!val) return '';

        const mathSpans = [];
        val = val.replace(MATH_RE, (m) => {
            mathSpans.push(m);
            return '' + (mathSpans.length - 1) + '';
        });

        val = decodeEntities(val);                       // &lt;image> -> <image>
        // Code spans are stashed too, so `*.mtlx` keeps its asterisks.
        const codeSpans = [];
        val = val.replace(CODE_SPAN_RE, (m, body) => {
            codeSpans.push(body);
            return '\u0002' + (codeSpans.length - 1) + '\u0002';
        });
        val = val.replace(MD_LINK_RE,                    // keep links, absolute
            (m, text, target) => '[' + text + '](' + resolveLinkTarget(target) + ')');
        val = val.replace(BOLD_US_RE, '$1');
        val = val.replace(BOLD_AST_RE, '$1');
        val = val.replace(ITALIC_RE, '$1');
        val = val.replace(ITALIC_AST_RE, '$1');
        val = val.replace(/`/g, '');
        val = val.replace(/\u0002(\d+)\u0002/g, (m, i) => (keepCode ? '`' + codeSpans[+i] + '`' : codeSpans[+i]));

        mathSpans.forEach((span, i) => {
            val = val.replace('' + i + '', () => span);
        });

        return val.trim();
    };

    const cleanCellValue = (val, keepCode) => {
        if (!val) return '';
        val = val.trim();

        // Map spec sentinels first, on the raw value.
        if (Object.prototype.hasOwnProperty.call(SENTINEL_MAP, val)) {
            return SENTINEL_MAP[val];
        }

        val = cleanText(val, keepCode);

        // Strip only *surrounding* symmetric quotes; never touch apostrophes
        // or quotes inside the text ("renderer's", "minframe-maxframe").
        if (val.length >= 2 && val[0] === val[val.length - 1] && (val[0] === '"' || val[0] === "'")) {
            val = val.slice(1, -1).trim();
        }
        return val;
    };

    // ------------------------------------------------------------------
    // Footnotes (port of parse_footnotes)
    // ------------------------------------------------------------------

    /**
     * First pass: collect footnote definitions ("[^Key]: citation text")
     * into a map keyed by footnote key. Handles definitions wrapped over
     * multiple lines (continuation ends at a blank line or heading).
     * Returns { key: { text, url|null } }.
     */
    const parseFootnotes = (lines) => {
        const raw = {};
        let currentKey = null;
        for (const rawLine of lines) {
            const line = rawLine.trim();
            const m = FOOTNOTE_DEF_RE.exec(line);
            if (m) {
                currentKey = m[1];
                raw[currentKey] = m[2].trim();
            } else if (currentKey && line && !line.startsWith('#')) {
                raw[currentKey] += ' ' + line;   // wrapped definition line
            } else {
                currentKey = null;
            }
        }

        const footnotes = {};
        for (const [key, rawText] of Object.entries(raw)) {
            ANGLE_URL_RE.lastIndex = 0;
            const urlMatch = ANGLE_URL_RE.exec(rawText);
            const url = urlMatch ? urlMatch[1] : null;
            let text = rawText.replace(ANGLE_URL_RE, '');
            text = cleanText(text);
            // Tidy punctuation left behind by URL removal (", , 1994" etc.)
            text = text.replace(/\s*,\s*,/g, ',');
            text = text.replace(/\s+,/g, ',');
            text = text.replace(/^[ ,]+|[ ,]+$/g, '');
            footnotes[key] = { text, url };
        }
        return footnotes;
    };

    // ------------------------------------------------------------------
    // Markdown spec parser (port of parse_md_docs)
    // ------------------------------------------------------------------

    const NODE_HEADING_RE = /^###\s+`([^`]+)`\s*$/;
    const ANY_HEADING_RE = /^(#{1,6})\s+(.*)$/;
    const TABLE_SEP_RE = /^[-:\s]+$/;
    const HTML_FILLER_RE = /^(<p>\s*<\/p>|<p\s*\/>|<\/?p>|<br\s*\/?>)$/i;

    // Shading models are documented under "# Shading Models" as plain
    // "## Title" sections; the node name comes from the first code
    // signature ("surfaceshader standard_surface(").
    const SHADING_CHAPTER_RE = /^shading models$/i;
    const CODE_SIGNATURE_RE = /^(?:surfaceshader|volumeshader|displacementshader|lightshader|material)\s+([A-Za-z_]\w*)\s*\(/;
    // Only used when a section carries no code signature.
    const SHADING_MODEL_FALLBACK = {
        'Autodesk Standard Surface': 'standard_surface',
        'UsdPreviewSurface': 'UsdPreviewSurface',
        'Khronos glTF PBR': 'gltf_pbr',
        'OpenPBR Surface': 'open_pbr_surface',
    };
    // GitHub's heading slug: lowercase, punctuation dropped, spaces to '-'.
    const githubSlug = (title) => title.trim().toLowerCase()
        .replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
    // Code fence kept verbatim (common indent removed) for the viewer.
    const codeBlock = (rawLines) => {
        const lines = rawLines.map((l) => l.replace(/\s+$/, ''));
        while (lines.length && !lines[0]) lines.shift();
        while (lines.length && !lines[lines.length - 1]) lines.pop();
        const indents = lines.filter(Boolean).map((l) => l.match(/^ */)[0].length);
        const cut = indents.length ? Math.min(...indents) : 0;
        return '```\n' + lines.map((l) => l.slice(cut)).join('\n') + '\n```';
    };

    /**
     * Parses a MaterialX specification markdown TEXT (already fetched).
     * `repoFile` is the filename in the repo (e.g. 'MaterialX.PBRSpec.md');
     * same-file '#anchor' links resolve against it.
     *
     * Returns a map: node name -> LIST of entries (a node name can appear
     * more than once in a spec file, e.g. the color `mix` and the shader
     * `mix`). Entry shape matches the Python parser exactly:
     *   { description, notes, section, anchor, references, port_tables }
     */
    const parseMdDocs = (text, repoFile) => {
        currentRepoFile = (repoFile && repoFile.startsWith('MaterialX.'))
            ? repoFile : 'MaterialX.Specification.md';

        const docs = {};
        if (!text) return docs;
        const lines = text.split('\n');

        // First pass: footnote definitions for the whole file.
        const footnotes = parseFootnotes(lines);

        let currentSection = '';
        let currentChapter = '';  // most recent '#' heading
        let lastAnchor = null;   // most recent <a id="..."> (spec deep-link)
        let node = null;         // entry currently being filled
        let currentTable = null; // table currently being filled
        let paraBuffer = [];     // lines of the paragraph being accumulated
        let inFence = false;     // inside a ``` fenced block
        let fenceInfo = '';
        let fenceLines = [];

        // Prose before the first table -> description; after -> notes.
        const targetParagraphs = () =>
            node.port_tables.length ? node._note_paras : node._desc_paras;

        const flushParagraph = () => {
            if (node !== null && paraBuffer.length) {
                const paragraph = cleanText(paraBuffer.join(' '), true);
                if (paragraph) targetParagraphs().push(paragraph);
            }
            paraBuffer = [];
        };

        // Ordered, de-duplicated footnote refs from all node text.
        const collectReferences = (entry) => {
            const texts = [entry.description, entry.notes];
            for (const table of entry.port_tables) {
                for (const row of Object.values(table.ports)) {
                    texts.push(...Object.values(row));
                }
            }
            const seen = new Set();
            const refs = [];
            for (const t of texts) {
                if (!t) continue;
                FOOTNOTE_REF_RE.lastIndex = 0;
                let m;
                while ((m = FOOTNOTE_REF_RE.exec(t)) !== null) {
                    const key = m[1];
                    if (!seen.has(key)) {
                        seen.add(key);
                        const info = footnotes[key] || {};
                        refs.push({ key, text: info.text || '', url: info.url != null ? info.url : null });
                    }
                }
            }
            return refs;
        };

        const closeNode = () => {
            flushParagraph();
            if (node !== null) {
                node.description = node._desc_paras.join('\n\n');
                node.notes = node._note_paras.join('\n\n');
                delete node._desc_paras;
                delete node._note_paras;
                node.references = collectReferences(node);
                const name = node._name || (node._shadingModel ? SHADING_MODEL_FALLBACK[node._heading] : null);
                const keep = !!name && (!node._shadingModel || node.port_tables.length > 0);
                delete node._name;
                delete node._shadingModel;
                delete node._heading;
                // A shading-model section needs a name and a port table.
                if (keep) (docs[name] = docs[name] || []).push(node);
            }
            node = null;
            currentTable = null;
        };

        for (const rawLine of lines) {
            const line = rawLine.trim();

            // --- fenced blocks (```math ... ```) take priority over all else ---
            if (line.startsWith('```')) {
                if (!inFence) {
                    inFence = true;
                    fenceInfo = line.slice(3).trim().toLowerCase();
                    fenceLines = [];
                } else {
                    inFence = false;
                    if (node !== null && node._shadingModel && fenceInfo !== 'math') {
                        flushParagraph();
                        const first = fenceLines.map((l) => l.trim()).find(Boolean) || '';
                        const sig = CODE_SIGNATURE_RE.exec(first);
                        if (!node._name && sig) node._name = sig[1];
                        if (first) targetParagraphs().push(codeBlock(fenceLines));
                    } else if (node !== null) {
                        flushParagraph();
                        const content = fenceLines.map((l) => l.trim()).filter(Boolean).join(' ');
                        if (content) {
                            if (fenceInfo === 'math') {
                                // Display math: viewer renders $$...$$ blocks.
                                targetParagraphs().push('$$ ' + content + ' $$');
                            } else {
                                targetParagraphs().push(content);
                            }
                        }
                    }
                }
                continue;
            }
            if (inFence) { fenceLines.push(rawLine); continue; }

            if (!line) {
                // Blank line: paragraph and table boundaries.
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
                    // New node definition begins.
                    closeNode();
                    node = {
                        _name: nodeMatch[1].trim(),
                        _desc_paras: [],
                        _note_paras: [],
                        section: currentSection,
                        anchor: lastAnchor,  // GitHub deep-link id, may be null
                        port_tables: [],
                    };
                    lastAnchor = null;
                } else if (level === 2 && SHADING_CHAPTER_RE.test(currentChapter)) {
                    // Shading model section: named later from its signature.
                    closeNode();
                    currentSection = title.trim();
                    node = {
                        _name: null,
                        _shadingModel: true,
                        _heading: title.trim(),
                        _desc_paras: [],
                        _note_paras: [],
                        section: currentChapter,
                        anchor: lastAnchor || githubSlug(title),
                        port_tables: [],
                    };
                    lastAnchor = null;
                } else if (node !== null && (level >= 4 || (level === 3 && node._shadingModel))) {
                    // "#### Reflectance Equations" etc.: a sub-heading INSIDE
                    // the current node's documentation. Keep it as content;
                    // the viewer styles paragraphs starting with '#'.
                    flushParagraph();
                    targetParagraphs().push('#'.repeat(level) + ' ' + cleanText(title));
                } else {
                    // #/##/### section headings end the current node.
                    closeNode();
                    if (level <= 2) currentSection = title.trim();
                    if (level === 1) currentChapter = title.trim();
                }
                continue;
            }

            // HTML anchors carry the GitHub deep-link id for the heading
            // that follows (e.g. <a id="node-mix"> </a>). This MUST run
            // before the `node === null` early-continue below: a node's
            // anchor line always arrives BETWEEN nodes.
            if (line.startsWith('<a id=')) {
                const anchorMatch = /<a\s+id="([^"]+)"/.exec(line);
                if (anchorMatch) lastAnchor = anchorMatch[1];
                continue;
            }

            if (node === null) continue; // prose between sections

            if (HTML_FILLER_RE.test(line)) continue;

            if (line.startsWith('|')) {
                flushParagraph();
                const parts = line.split('|').map((p) => p.trim()).slice(1, -1);

                // Markdown table separator row (|---|---|...)
                const nonEmpty = parts.filter((p) => p);
                if (parts.length && nonEmpty.length &&
                    nonEmpty.every((p) => TABLE_SEP_RE.test(p))) {
                    continue;
                }

                if (currentTable === null) {
                    // First pipe row of a new table -> header row.
                    const headers = parts.map((h) => h.toLowerCase().split(' ').join('_'));
                    currentTable = { headers, ports: {} };
                    if (headers.indexOf('port') !== -1) {
                        node.port_tables.push(currentTable);
                    } else {
                        // Table without a Port column: consume but ignore.
                        currentTable.ignore = true;
                    }
                } else {
                    if (currentTable.ignore) continue;
                    const headers = currentTable.headers;
                    const rowData = {};
                    headers.forEach((h, i) => {
                        rowData[h] = cleanCellValue(i < parts.length ? parts[i] : '', h === 'description');
                    });
                    const portName = (rowData.port || '').trim();
                    delete rowData.port;
                    // Guard against a stray header row being read as data
                    // (e.g. two tables not separated by a blank line).
                    if (portName && portName.toLowerCase() !== 'port') {
                        currentTable.ports[portName] = rowData;
                    }
                }
            } else {
                // Plain prose: node description (before the first table) or
                // notes (after/between tables).
                paraBuffer.push(line);
            }
        }

        closeNode();

        // Drop internal 'ignore' flags on any kept tables (defensive;
        // ignored tables were never appended, but keep in case that changes).
        for (const entries of Object.values(docs)) {
            for (const entry of entries) {
                for (const table of entry.port_tables) delete table.ignore;
            }
        }

        return docs;
    };

    // ------------------------------------------------------------------
    // Doc resolution (port of resolve_doc)
    // ------------------------------------------------------------------

    /**
     * Pick the right doc entry for a nodedef when a node name appears more
     * than once in a spec file (e.g. color `mix` vs. shader `mix`).
     * Strategy: match the nodedef's nodegroup against the enclosing spec
     * section title; if no match, merge all entries so nothing is lost.
     */
    const resolveDoc = (entries, nodeGroup) => {
        if (!entries || !entries.length) return null;
        if (entries.length === 1) return Object.assign({}, entries[0]);

        const ng = (nodeGroup || '').toLowerCase();
        if (ng) {
            for (const entry of entries) {
                if ((entry.section || '').toLowerCase().indexOf(ng) !== -1) {
                    return Object.assign({}, entry);
                }
            }
        }

        // No confident match: merge everything so nothing is lost.
        const mergedRefs = [];
        const seenKeys = new Set();
        for (const entry of entries) {
            for (const ref of entry.references || []) {
                if (!seenKeys.has(ref.key)) {
                    seenKeys.add(ref.key);
                    mergedRefs.push(ref);
                }
            }
        }
        const firstAnchor = entries.find((e) => e.anchor);
        return {
            description: entries.filter((e) => e.description).map((e) => e.description).join('\n\n'),
            notes: entries.filter((e) => e.notes).map((e) => e.notes).join('\n\n'),
            section: entries.filter((e) => e.section).map((e) => e.section).join(' / '),
            references: mergedRefs,
            port_tables: entries.reduce((acc, e) => acc.concat(e.port_tables || []), []),
            anchor: firstAnchor ? firstAnchor.anchor : null,
        };
    };

    // ------------------------------------------------------------------
    // Spec file fetching (replaces reading local .md files)
    // ------------------------------------------------------------------

    // Parse each distinct file exactly once, keyed BY FILE so same-named
    // nodes in different specs never collide. Cached per tag.
    // Fetch/read ONE spec markdown file's raw text. Browser: unchanged
    // fetch() through RAW_BASE(). Node (typeof window === 'undefined'):
    // prefers a local read from vendor/materialx/documents/Specification/
    // <filename> when vendor/materialx/manifest.json exists at the repo
    // root (the offline vendor mirror scripts/vendor.mjs populates) — no
    // network touched at all in that case. Falls back to a direct
    // raw.githubusercontent.com fetch (Node >=18 has a global fetch) only
    // when the vendor mirror isn't populated; this is the ONLY place in
    // this file allowed to build that URL directly, since window.MtlxAssets
    // doesn't exist outside a browser.
    const readSpecDoc = (filename) => {
        if (typeof window !== 'undefined') {
            return fetch(RAW_BASE() + filename).then((r) => {
                if (!r.ok) throw new Error('HTTP ' + r.status);
                return r.text();
            });
        }
        const fs = require('fs');
        const path = require('path');
        const REPO_ROOT = path.resolve(__dirname, '..', '..');
        const manifestPath = path.join(REPO_ROOT, 'vendor', 'materialx', 'manifest.json');
        if (fs.existsSync(manifestPath)) {
            const localPath = path.join(REPO_ROOT, 'vendor', 'materialx', 'documents', 'Specification', filename);
            console.log(`spec docs: local vendor/materialx (${filename})`);
            return fs.promises.readFile(localPath, 'utf8');
        }
        const tag = requireSpecTag();
        const url = `https://raw.githubusercontent.com/${REPO}/${tag}/${SPEC_DIR}${filename}`;
        console.log(`spec docs: remote fetch (${filename}@${tag})`);
        return fetch(url).then((r) => {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.text();
        });
    };

    let specDocsPromise = null;
    let specDocsTag = null;

    const fetchSpecDocs = () => {
        const tag = requireSpecTag();
        if (!specDocsPromise || specDocsTag !== tag) {
            specDocsTag = tag;
            specDocsPromise = Promise.all(SPEC_FILES.map((file) =>
                readSpecDoc(file)
                    .then((text) => [file, parseMdDocs(text, file)])
                    .catch((err) => {
                        // Mirror the Python behavior for a missing file:
                        // warn and carry on with no docs from that spec.
                        console.warn(`spec-parser: could not fetch ${file}@${tag}:`, err);
                        return [file, {}];
                    })
            )).then((pairs) => {
                const byFile = {};
                for (const [file, docs] of pairs) byFile[file] = docs;
                // All fetches failed -> building the DB would silently mark
                // every node undocumented; better to fail loudly so callers
                // can fall back (e.g. to a pre-baked nodes.json).
                if (pairs.every(([, docs]) => !Object.keys(docs).length)) {
                    specDocsPromise = null; // allow retry
                    throw new Error('spec-parser: no spec files could be fetched/parsed');
                }
                return byFile;
            });
        }
        return specDocsPromise;
    };

    // ------------------------------------------------------------------
    // Node database (port of main): join spec docs with WASM nodedefs
    // ------------------------------------------------------------------

    const specFileForLibrary = (libraryName) => {
        const base = (libraryName || '').split('/')[0];
        if (base === 'pbrlib' || base === 'bxdf') return 'MaterialX.PBRSpec.md';
        if (base === 'nprlib') return 'MaterialX.NPRSpec.md';
        if (base === 'stdlib') return 'MaterialX.StandardNodes.md';
        return 'MaterialX.Specification.md';
    };

    // 'bxdf/lama' -> PBRSpec via base 'bxdf'; unmapped -> no docs.
    const docsForLibrary = (parsedByFile, libraryName) => {
        let file = MD_MAPPING[libraryName];
        if (file === undefined) file = MD_MAPPING[(libraryName || '').split('/')[0]];
        return (file && parsedByFile[file]) || {};
    };

    // Library name from a nodedef's source URI, exactly like the Python:
    // '<...>/libraries/<lib>[/<sub>]/file.mtlx' -> 'lib' or 'lib/sub';
    // no 'libraries' segment -> the parent directory's basename.
    const libraryFromSourceUri = (sourceUri) => {
        if (!sourceUri) return 'unknown';
        const parts = sourceUri.replace(/\\/g, '/').split('/');
        const libIndex = parts.indexOf('libraries');
        if (libIndex !== -1) {
            if (libIndex + 1 < parts.length) {
                let lib = parts[libIndex + 1].toLowerCase();
                if (libIndex + 2 < parts.length && !parts[libIndex + 2].endsWith('.mtlx')) {
                    lib = lib + '/' + parts[libIndex + 2].toLowerCase();
                }
                return lib;
            }
            return 'unknown';
        }
        // basename(dirname(uri))
        const dir = parts.slice(0, -1);
        const base = dir.length ? dir[dir.length - 1] : '';
        return base ? base.toLowerCase() : 'unknown';
    };

    // Local emscripten-vector helper so this file stays self-contained
    // (window.vecToArray from mtlx-engine.js is used when available).
    const toArray = (v) => {
        if (!v) return [];
        if (Array.isArray(v)) return v;
        if (typeof window !== 'undefined' && typeof window.vecToArray === 'function') {
            return window.vecToArray(v);
        }
        if (typeof v.size === 'function' && typeof v.get === 'function') {
            const out = [];
            for (let i = 0; i < v.size(); i++) out.push(v.get(i));
            return out;
        }
        return [];
    };

    /**
     * Build the full node database. Equivalent of spec_parser.py main(),
     * minus writing a file: resolves to the nodes.json object.
     *
     * Node-only entry point now (the browser docs page consumes the
     * pregenerated js/gen/ JSON instead — see js/docs-app.jsx): the caller
     * (scripts/build-nodelib.mjs) instantiates the WASM env itself and
     * passes it in as { mx, stdlib } — this function no longer reaches
     * for window.getMxEnv() itself. Not cached: build-nodelib.mjs calls it
     * exactly once per run.
     */
    const buildNodeDatabase = ({ mx, stdlib } = {}) => {
        if (!stdlib || typeof stdlib.getNodeDefs !== 'function') {
            return Promise.reject(new Error('spec-parser: stdlib.getNodeDefs is not bound in this MaterialX build'));
        }
        const exclusive = (typeof window !== 'undefined' && window.mxExclusive) || ((fn) => fn());
        return fetchSpecDocs()
            .then((parsedByFile) => {

                // The nodedef walk below both ALLOCATES (vector marshaling —
                // stdlib.getNodeDefs() and friends — can grow the wasm heap)
                // and READS the shared stdlib, so it must be serialized
                // against concurrent shader generation/other wasm work (see
                // mxExclusive in js/mtlx-engine.js) — otherwise this
                // docs-page load races the first node preview's
                // generatePreviewSources call, one of the sources of the
                // irregular "memory access out of bounds" wasm errors. The
                // spec markdown fetch/parse above (parsedByFile) never
                // touches wasm, so it stays OUTSIDE the lock — only the walk
                // itself (fully synchronous: no awaits in the callback
                // below) goes through mxExclusive.
                return exclusive(() => {
                    const nodeDatabase = {};
                    let unknownLibs = 0, total = 0;

                    for (const nodeDef of toArray(stdlib.getNodeDefs())) {
                        const category = nodeDef.getNodeString();
                        if (!category) continue;
                        total++;

                        const nodeGroup = nodeDef.getNodeGroup() || 'uncategorized';
                        const sourceUri = (typeof nodeDef.getSourceUri === 'function')
                            ? nodeDef.getSourceUri() : '';
                        const libraryName = libraryFromSourceUri(sourceUri);
                        if (libraryName === 'unknown') unknownLibs++;

                        if (!nodeDatabase[libraryName]) nodeDatabase[libraryName] = {};
                        if (!nodeDatabase[libraryName][nodeGroup]) nodeDatabase[libraryName][nodeGroup] = {};

                        // Look up documentation in THIS library's spec file only.
                        const libDocs = docsForLibrary(parsedByFile, libraryName);
                        let nodeInfo = resolveDoc(libDocs[category], nodeGroup);
                        if (nodeInfo === null) {
                            nodeInfo = {
                                description: 'No documentation available.',
                                notes: '',
                                section: '',
                                references: [],
                                port_tables: [],
                            };
                        }

                        // Direct link into the official spec on GitHub. Prefer the
                        // anchor parsed from the MD (exact); fall back to the
                        // observed hyphenated convention (oren_nayar_diffuse_bsdf
                        // -> #node-oren-nayar-diffuse-bsdf).
                        const anchor = nodeInfo.anchor || ('node-' + category.split('_').join('-'));
                        delete nodeInfo.anchor;
                        nodeInfo.spec_url = BLOB_BASE() + specFileForLibrary(libraryName) + '#' + anchor;

                        nodeDatabase[libraryName][nodeGroup][category] = nodeInfo;
                    }

                    // The JS build should report source URIs from its virtual
                    // filesystem; if it didn't, every node collapsed into
                    // 'unknown' and no docs matched — worth a loud warning.
                    if (total && unknownLibs === total) {
                        console.warn('spec-parser: no nodedef reported a source URI — library classification (and therefore all documentation matching) failed.');
                    }

                    return nodeDatabase;
                });
            });
    };

    // ------------------------------------------------------------------
    // Public API
    // ------------------------------------------------------------------
    const MtlxSpecParser = {
        // Reassignable: MtlxSpecParser.SPEC_TAG = 'v1.40.0' before the
        // first buildNodeDatabase() call retargets everything (fetches,
        // resolved links, spec_url) to another tag/branch.
        SPEC_TAG,
        SPEC_FILES,
        cleanText,
        cleanCellValue,
        parseFootnotes,
        parseMdDocs,
        resolveDoc,
        specFileForLibrary,
        libraryFromSourceUri,
        fetchSpecDocs,
        buildNodeDatabase,
    };

    if (typeof window !== 'undefined') window.MtlxSpecParser = MtlxSpecParser;
    if (typeof module !== 'undefined' && module.exports) module.exports = MtlxSpecParser; // node (tests)
})();
