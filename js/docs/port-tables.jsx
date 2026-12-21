// port-tables.jsx — port-table data helpers and renderers: normalizes
// spec port data into tables and derives signature labels/preview
// types for PortTable / NodeDefPortsTable. Nodedef-walking now lives
// in scripts/lib/nodedef-extract.mjs (build-land); this file only
// renders data pre-computed into js/gen/nodelib-index.json. Requires
// MathText (js/docs/rich-text.jsx) loaded first. Loaded as text/babel
// in its own function scope, so the public API is exported onto
// window at the bottom.

        // Turn a normalized header key back into a display label,
        // e.g. "accepted_values" -> "Accepted values".
        const headerLabel = (key) =>
            (key.charAt(0).toUpperCase() + key.slice(1)).split('_').join(' ');

        // Normalize a node entry so the viewer supports both the new
        // schema ({ port_tables: [{headers, ports}, ...] }) and the old
        // one ({ ports: {...} }).
        const getPortTables = (nodeInfo) => {
            if (Array.isArray(nodeInfo.port_tables)) return nodeInfo.port_tables;
            if (nodeInfo.ports && Object.keys(nodeInfo.ports).length > 0) {
                const firstRow = Object.values(nodeInfo.ports)[0] || {};
                return [{ headers: ['port', ...Object.keys(firstRow)], ports: nodeInfo.ports }];
            }
            return [];
        };

        // A node counts as undocumented when it has no port tables, no
        // notes, and no real description (the parser emits the fallback
        // string "No documentation available." for spec-less nodedefs).
        const isUndocumented = (info) => {
            if (getPortTables(info).length > 0) return false;
            if (info.notes) return false;
            const desc = (info.description || '').trim();
            return desc === '' || desc === 'No documentation available.';
        };

        // Column order and widths (rem). The port column fits its longest name up to a
        // cap; description takes all remaining space.
        const CANONICAL_ORDER = ['port', 'description', 'type', 'default', 'accepted_values'];
        const COL_REM = { type: 7, default: 6.5, accepted_values: 8.5 };
        const portColRem = (names) => Math.min(12, Math.max(5, 1.75 + 0.53 * Math.max(0, ...names.map((n) => n.length))));
        const DESCRIPTION_MIN_REM = 14;
        const EXTRA_COL_REM = 8;
        const CELL_STYLES = {
            description: 'min-w-[12rem]',
            port: 'font-medium text-fg font-mono',
            type: 'font-mono text-xs text-fg-soft break-words',
            default: 'font-mono text-xs text-fg-muted break-words',
            accepted_values: 'font-mono text-xs text-fg-muted break-words',
        };

        // Long port names may wrap after an underscore.
        const PortName = ({ name }) => String(name).split(/(?<=_)/).map((part, i) => (
            <React.Fragment key={i}>{i > 0 && <wbr />}{part}</React.Fragment>
        ));

        // Type column dot: an exact TYPE_COLORS key gets the legend's own
        // dot + neutral label; family tokens (colorN) or prose ("Same as
        // ...") fall back to an italic neutral label with no dot.
        const TypeCell = ({ text }) => {
            if (!text) return null;
            const tokens = String(text).split(',').map(t => t.trim()).filter(Boolean);
            return tokens.map((tok, i) => (
                <React.Fragment key={tok + i}>
                    {i > 0 ? ', ' : ''}
                    {Object.prototype.hasOwnProperty.call(TYPE_COLORS, tok)
                        ? (
                            <span className="whitespace-nowrap">
                                <span
                                    className="inline-block w-2 h-2 rounded-full mr-1.5 align-middle"
                                    style={{ background: typeColor(tok) }}
                                />
                                {tok}
                            </span>
                        )
                        : <span className="italic text-fg-muted">{tok}</span>}
                </React.Fragment>
            ));
        };

        // Default values: the numeric range chips' font and colour (no box).
        const DEFAULT_VALUE_CLASS = 'text-[0.9em] text-code-inline-fg';
        // Display-only: at most 3 decimals, the full value on hover (swatches and Copy XML keep it).
        const shortNum = (text) => (window.MtlxDocsNumbers ? window.MtlxDocsNumbers.formatNumbersInText(text) : text);
        const fullNum = (text) => (window.MtlxDocsNumbers ? window.MtlxDocsNumbers.fullTitle(text) : undefined);

        // color3/color4 default swatch. Values are linear (lin_rec709 unless the
        // document says otherwise), shown through the sRGB transfer, clamped.
        const linearToSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
        const parseColorDefault = (type, value) => {
            const n = type === 'color3' ? 3 : (type === 'color4' ? 4 : 0);
            if (!n || typeof value !== 'string' || !value.trim()) return null;
            let parts = value.split(/[\s,]+/).filter(Boolean).map(Number);
            if (parts.some((v) => !Number.isFinite(v))) return null;
            // A single number (e.g. a spec __zero__ / __one__ sentinel) fills every channel.
            if (parts.length === 1) parts = new Array(n).fill(parts[0]);
            if (parts.length !== n) return null;
            const clamp = (v) => Math.min(1, Math.max(0, v));
            const rgb = parts.slice(0, 3).map((v) => Math.round(linearToSrgb(clamp(v)) * 255));
            return { rgb, alpha: n === 4 ? clamp(parts[3]) : 1, hasAlpha: n === 4, clamped: parts.some((v) => v < 0 || v > 1) };
        };
        const SWATCH_CHECKER = {
            backgroundImage: 'conic-gradient(rgb(var(--mtlx-line-strong)) 25%, rgb(var(--mtlx-surface-raised)) 0 50%, rgb(var(--mtlx-line-strong)) 0 75%, rgb(var(--mtlx-surface-raised)) 0)',
            backgroundSize: '6px 6px',
        };
        const DefaultSwatch = ({ type, value }) => {
            const c = parseColorDefault(type, value);
            if (!c) return null;
            const title = 'Default ' + value.trim() + ' (' + type + ', linear). Swatch shown in sRGB'
                + (c.clamped ? ', display clamped to [0, 1].' : '.');
            const fill = 'rgba(' + c.rgb.join(', ') + ', ' + c.alpha + ')';
            return (
                <span title={title} aria-label={title} role="img"
                    className="inline-block align-[-1px] mr-1.5 border border-line-strong overflow-hidden"
                    style={{ width: 16, height: 10, borderRadius: 2, ...(c.hasAlpha ? SWATCH_CHECKER : {}) }}>
                    <span className="block w-full h-full" style={{ background: fill }} />
                </span>
            );
        };

        const unionColumns = (tables) => {
            const seen = new Set();
            tables.forEach(t => (t.headers || []).forEach(h => seen.add(h)));
            tables.forEach(t => Object.values(t.ports || {}).forEach(row =>
                Object.keys(row).forEach(k => seen.add(k))
            ));
            seen.add('port');
            const ordered = CANONICAL_ORDER.filter(c => seen.has(c));
            [...seen].sort().forEach(c => { if (!CANONICAL_ORDER.includes(c)) ordered.push(c); });
            return ordered;
        };

        // Drops the Accepted values column when no row of any table (or its library fill) has one.
        const withoutEmptyColumns = (columns, tables, libFill) => {
            if (!columns.includes('accepted_values')) return columns;
            const any = tables.some((t) => Object.entries(t.ports || {}).some(([name, row]) => (row.accepted_values || '').trim()
                || (libFill && libFill[name] && (libFill[name].accepted_values || '').trim())));
            return any ? columns : columns.filter((c) => c !== 'accepted_values');
        };

        // Signature labels: derive "inputs → output" type summaries
        // from each table, resolving "Same as <port>" references, so
        // headings read e.g. "boolean → float, integer".
        const SAME_AS_RE = /^same as\s+(\S+?)(?:\s+or\s+(.+))?$/i;

        const resolveType = (ports, portName, seen) => {
            seen = seen || new Set();
            const row = ports[portName];
            if (!row || seen.has(portName)) return '';
            seen.add(portName);
            const t = (row.type || '').trim();
            const m = t.match(SAME_AS_RE);
            if (!m) return t;
            const resolved = resolveType(ports, m[1], seen);
            if (!resolved) return t; // unresolvable reference: keep raw text
            return m[2] ? `${resolved}, ${m[2]}` : resolved;
        };

        // Outputs come from table.outputs (the nodedefs' output names, see
        // withOutputPorts); the "Output..." description prefix is only the
        // fallback for nodes without a nodedef.
        const isOutputPort = (table, name) => (Array.isArray(table.outputs)
            ? table.outputs.includes(name)
            : name === 'out' || /^output\b/i.test(((table.ports || {})[name] || {}).description || ''));
        const withOutputPorts = (tables, outputPorts) => (Array.isArray(outputPorts)
            ? tables.map((t) => (Array.isArray(t.outputs) ? t : { ...t, outputs: outputPorts }))
            : tables);

        // Splits resolved type strings into tokens and dedupes at the
        // token level, so e.g. "Same as in1 or float" on a matrixNN
        // input yields "matrixNN, float", not a duplicated token.
        const uniqTypeTokens = (typeStrings) => {
            const seen = new Set();
            const out = [];
            typeStrings.filter(Boolean).forEach(s =>
                s.split(',').map(t => t.trim()).filter(Boolean).forEach(t => {
                    if (!seen.has(t)) { seen.add(t); out.push(t); }
                })
            );
            return out;
        };

        const signatureLabel = (table) => {
            const ports = table.ports || {};
            const names = Object.keys(ports);
            const inTypes = uniqTypeTokens(names
                .filter(n => !isOutputPort(table, n))
                .map(n => resolveType(ports, n)));
            const outTypes = uniqTypeTokens(names
                .filter(n => isOutputPort(table, n))
                .map(n => resolveType(ports, n)));
            if (!inTypes.length && !outTypes.length) return null;
            const inStr = inTypes.join(', ');
            const outStr = outTypes.join(', ');
            if (!outStr || inStr === outStr) return inStr || outStr;
            if (!inStr) return `→ ${outStr}`;
            return `${inStr} → ${outStr}`;
        };

        // Concrete type to preview for a signature table: resolve
        // output tokens (falling back to input), expand family
        // placeholders, and prefer a renderable type; null means auto-pick.
        const SIG_CONCRETE_TOKEN = {
            colorn: 'color3', vectorn: 'vector3', matrixnn: 'matrix33',
        };
        const SIG_PREVIEW_PREFERENCE = [
            'surfaceshader', 'BSDF', 'color3', 'float', 'vector3', 'color4',
            'vector2', 'vector4', 'integer', 'boolean',
        ];
        const signaturePreviewType = (table) => {
            const ports = (table && table.ports) || {};
            const names = Object.keys(ports);
            let tokens = uniqTypeTokens(names
                .filter(n => isOutputPort(table, n))
                .map(n => resolveType(ports, n)));
            if (!tokens.length) {
                tokens = uniqTypeTokens(names.map(n => resolveType(ports, n)));
            }
            const concrete = tokens.map(t => SIG_CONCRETE_TOKEN[t.toLowerCase()] || t);
            for (const pref of SIG_PREVIEW_PREFERENCE) {
                const hit = concrete.find(c => c.toLowerCase() === pref.toLowerCase());
                if (hit) return pref;
            }
            return concrete[0] || null;
        };

        // Picks the table whose output types cover `type`, expanding
        // family tokens (e.g. 'matrixNN') the way signaturePreviewType
        // does, since spec write-ups group several signatures per table.
        const SIG_FAMILY_EXPANSIONS = {
            colorn: ['color2', 'color3', 'color4'],
            vectorn: ['vector2', 'vector3', 'vector4'],
            matrixnn: ['matrix33', 'matrix44'],
        };
        const expandSigToken = (tok) => {
            const key = (tok || '').trim().toLowerCase();
            return SIG_FAMILY_EXPANSIONS[key] || [key];
        };
        const pickTableForType = (tables, type) => {
            if (!type || !tables || !tables.length) return null;
            const want = type.trim().toLowerCase();
            for (const table of tables) {
                const ports = table.ports || {};
                const names = Object.keys(ports);
                let outNames = names.filter(n => isOutputPort(table, n));
                if (!outNames.length) outNames = names;
                const tokens = uniqTypeTokens(outNames.map(n => resolveType(ports, n)));
                const expanded = tokens.reduce((acc, t) => acc.concat(expandSigToken(t)), []);
                if (expanded.some(t => t === want)) return table;
            }
            return null;
        };

        // Picks the table matching a nodedef-index VERSION entry (its
        // inputTypes/outputTypes port-name maps); disambiguates tables
        // whose group type is the same generic label, e.g. "multioutput".
        const pickTableForVersion = (tables, version) => {
            if (!version || !tables || !tables.length) return null;
            const outKeys = Object.keys(version.outputTypes || {});
            const inTypes = version.inputTypes || {};
            let best = null;
            let bestScore = 0;
            for (const table of tables) {
                const ports = table.ports || {};
                const names = Object.keys(ports);
                let score = 0;
                let outHits = 0;
                names.filter(n => isOutputPort(table, n)).forEach((n) => {
                    if (outKeys.includes(n)) { score += 2; outHits += 1; }
                });
                Object.keys(inTypes).forEach((n) => {
                    if (!Object.prototype.hasOwnProperty.call(ports, n)) return;
                    const resolved = (resolveType(ports, n) || '').trim().toLowerCase();
                    const want = String(inTypes[n] || '').trim().toLowerCase();
                    if (expandSigToken(resolved).includes(want)) score += 1;
                });
                if (outHits > 0 && score > bestScore) { bestScore = score; best = table; }
            }
            return best;
        };

        // Fallback for callers with no nodedef-index version (the VS Code
        // hover): scores tables by how many authored `inputs` ({name, type})
        // match a table's port name and resolved, expanded type.
        const pickTableForInputs = (tables, inputs) => {
            if (!inputs || !inputs.length || !tables || !tables.length) return null;
            let best = null;
            let bestScore = 0;
            for (const table of tables) {
                const ports = table.ports || {};
                let score = 0;
                inputs.forEach(({ name, type }) => {
                    if (!name || !Object.prototype.hasOwnProperty.call(ports, name)) return;
                    const resolved = (resolveType(ports, name) || '').trim().toLowerCase();
                    const want = String(type || '').trim().toLowerCase();
                    if (expandSigToken(resolved).includes(want)) score += 1;
                });
                if (score > bestScore) { bestScore = score; best = table; }
            }
            return bestScore >= 1 ? best : null;
        };

        // Spec tables get the library uifolder dividers (entry.specFolders); a
        // split folder regroups in first-appearance order, like the auto tables.
        const withSpecFolders = (tables, folders) => {
            if (!folders) return tables;
            return tables.map((t) => {
                const names = Object.keys(t.ports || {});
                if (!names.some((n) => folders[n])) return t;
                const portMeta = { ...(t.portMeta || {}) };
                names.forEach((n) => { if (folders[n]) portMeta[n] = { ...(portMeta[n] || {}), folder: folders[n] }; });
                const rank = new Map();
                const keyed = names.map((n, i) => {
                    if (isOutputPort(t, n)) return { n, i, r: Infinity };
                    const f = folders[n] || '';
                    if (!rank.has(f)) rank.set(f, rank.size);
                    return { n, i, r: rank.get(f) };
                });
                const ports = {};
                keyed.sort((a, b) => a.r - b.r || a.i - b.i).forEach(({ n }) => { ports[n] = t.ports[n]; });
                return { ...t, ports, portMeta };
            });
        };

        // Library extras (scripts/lib/nodedef-extract.mjs): table.portMeta
        // gives uiname/uifolder/range per port, `libFill` fills empty spec cells.
        const LIB_RANGE_NOTE = 'UI range [a, b] is the range an editor should allow (uimin/uimax); the shader does not clamp to it. soft [a, b] is only the suggested slider range (uisoftmin/uisoftmax).';
        const LIB_FILL_TITLE = 'Not in the specification, read from the library nodedef. ' + LIB_RANGE_NOTE;
        const LIB_RANGE_TITLE = 'Read from the library nodedef. ' + LIB_RANGE_NOTE;
        // Group label rows from uifolder; unfoldered rows after a group get "Outputs" or "Other".
        const groupLabels = (table) => {
            const meta = table.portMeta || {};
            if (!Object.values(meta).some((m) => m.folder)) return {};
            const labels = {};
            let prev = null;
            Object.keys(table.ports).forEach((name) => {
                const folder = (meta[name] && meta[name].folder) || (prev === null ? null : (isOutputPort(table, name) ? 'Outputs' : 'Other'));
                if (folder && folder !== prev) labels[name] = folder;
                if (folder) prev = folder;
            });
            return labels;
        };

        // `defaultsOverride`: optional {portName: value} map from the
        // Version picker; overrides just the "default" cell with the
        // selected version's live value, leaving spec prose untouched.
        //
        // React.memo: js/docs-app.jsx stabilizes these props, so this
        // skips re-rendering (and re-running per-cell MathText) on
        // unrelated renders, e.g. sidebar-search keystrokes.
        const PortTable = React.memo(function PortTable({ table, columns, refs, defaultsOverride, typesOverride, libFill }) {
            // Fixed column widths plus a readable description minimum; the .port-table media
            // rule uses the sum so small screens scroll instead of crushing columns.
            const portRem = portColRem(Object.keys(table.ports));
            const colRem = (c) => (c === 'port' ? portRem : (COL_REM[c] || EXTRA_COL_REM));
            const minRem = columns.reduce((sum, c) => sum + (c === 'description' ? DESCRIPTION_MIN_REM : c === 'accepted_values' ? 0 : colRem(c)), 0);
            // Below xl the accepted values move under the description.
            const colClass = (c) => (c === 'accepted_values' && columns.includes('description') ? 'hidden xl:table-cell ' : '');
            const meta = table.portMeta || {};
            const labels = groupLabels(table);
            const codeWords = React.useContext(DocsCodeWords);
            // Spec terms are marked once per table (glossaryCellOwners in rich-text.jsx).
            const glossOwners = React.useMemo(() => {
                const cells = [];
                Object.entries(table.ports).forEach(([portName, portData]) => ['description', 'accepted_values'].forEach((col) => {
                    const text = portData[col] || (libFill && libFill[portName] ? libFill[portName][col] : '');
                    if (text) cells.push([portName + '|' + col, text]);
                }));
                return glossaryCellOwners(cells);
            }, [table, libFill]);
            const hasAccepted = (portName, portData) => !!(portData.accepted_values || (libFill && libFill[portName] && libFill[portName].accepted_values));
            const renderCell = (portName, portData, col) => {
                const overridden = col === 'default' && defaultsOverride
                    && Object.prototype.hasOwnProperty.call(defaultsOverride, portName);
                const typeOverridden = col === 'type' && typesOverride
                    && Object.prototype.hasOwnProperty.call(typesOverride, portName);
                // Outputs have no meaningful default, so that cell stays empty.
                const outputDefault = col === 'default' && isOutputPort(table, portName);
                const cellText = outputDefault ? ''
                    : overridden ? defaultsOverride[portName]
                    : typeOverridden ? typesOverride[portName]
                    : (portData[col] || '');
                const fillText = !cellText && !outputDefault && libFill && libFill[portName] ? (libFill[portName][col] || '') : '';
                const uiname = col === 'port' && meta[portName] ? meta[portName].uiname : '';
                const rangeTitle = col === 'accepted_values' && meta[portName] && meta[portName].range ? LIB_RANGE_TITLE : undefined;
                // No swatch on outputs: their "default" is a placeholder, not a colour.
                const swatchType = col === 'default' && cellText && !isOutputPort(table, portName)
                    ? ((typesOverride && typesOverride[portName]) || resolveType(table.ports, portName)) : '';
                return (
                    <DocsGlossary.Provider value={glossOwners[portName + '|' + col] ? { only: glossOwners[portName + '|' + col] } : false}>
                    <DocsCodeWords.Provider value={col === 'description' ? codeWords : null}>
                    {col === 'default' && cellText
                        ? <span className={DEFAULT_VALUE_CLASS} title={fullNum(cellText)}><DefaultSwatch type={swatchType} value={cellText} /><MathText text={shortNum(cellText)} refs={refs} /></span>
                        : col === 'port'
                        ? (uiname
                            ? <React.Fragment><PortName name={portName} /><div className="font-sans font-normal text-xs text-fg-muted mt-0.5">{uiname}</div></React.Fragment>
                            : <PortName name={portName} />)
                        : col === 'type'
                        ? <TypeCell text={cellText} />
                        : fillText
                        ? <span title={fullNum(fillText) ? fillText + '\n' + LIB_FILL_TITLE : LIB_FILL_TITLE}><MathText text={shortNum(fillText)} refs={refs} /><span className="ml-1.5 font-sans text-[10px] text-fg-subtle">library</span></span>
                        : rangeTitle
                        ? <span title={fullNum(cellText) ? cellText + '\n' + rangeTitle : rangeTitle}><MathText text={shortNum(cellText)} refs={refs} /></span>
                        : col === 'accepted_values' && fullNum(cellText)
                        ? <span title={cellText}><MathText text={shortNum(cellText)} refs={refs} /></span>
                        : <MathText text={cellText} refs={refs} />}
                    </DocsCodeWords.Provider>
                    </DocsGlossary.Provider>
                );
            };
            return (
                <div className="overflow-x-auto rounded-xl border border-line">
                    <table
                        style={{ '--tbl-min': `${minRem}rem` }}
                        className="port-table w-full table-auto text-sm text-left text-fg-secondary"
                    >
                        <colgroup>
                            {columns.map(col => (
                                <col key={col} className={col === 'accepted_values' && columns.includes('description') ? 'hidden xl:table-column' : ''}
                                    style={col === 'description' ? undefined : { width: colRem(col) + 'rem' }} />
                            ))}
                        </colgroup>
                        <thead className="text-[11px] font-medium text-fg-subtle bg-surface-sunken border-b border-line">
                            <tr>
                                {columns.map(col => (
                                    <th key={col} scope="col" className={colClass(col) + 'px-3 py-3 border-r border-line/50 last:border-r-0'}>{headerLabel(col)}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {Object.entries(table.ports).map(([portName, portData]) => (
                                <React.Fragment key={portName}>
                                {labels[portName] && (
                                    <tr className="border-b border-line/50 bg-surface-sunken/60">
                                        <td colSpan={columns.length} className="px-4 py-2 text-[11px] font-medium text-fg-subtle">{labels[portName]}</td>
                                    </tr>
                                )}
                                <tr className="border-b border-line/50 last:border-b-0 hover:bg-hover/60">
                                    {columns.map(col => {
                                        const content = renderCell(portName, portData, col);
                                        const accepted = col === 'description' && columns.includes('accepted_values') && hasAccepted(portName, portData)
                                            ? renderCell(portName, portData, 'accepted_values') : null;
                                        return (
                                            <td key={col} className={`${colClass(col)}px-3 py-3 align-top border-r border-line/50 last:border-r-0 ${CELL_STYLES[col] || ''}`}>
                                                {content}
                                                {accepted && <div className="xl:hidden mt-1.5 text-xs text-fg-muted">Accepted values: <span className="font-mono">{accepted}</span></div>}
                                            </td>
                                        );
                                    })}
                                </tr>
                                </React.Fragment>
                            ))}
                        </tbody>
                    </table>
                </div>
            );
        });

        // Shared banner for auto-generated port data (spec-less nodes):
        // used both here and by js/docs-app.jsx's isAutoTable case, so
        // the two read as one consistent notice, not two similar ones.
        function AutoDocNotice() {
            return (
                <div className="bg-info-bg/40 border border-info-border/60 text-info-text/90 text-sm rounded-xl px-4 py-3 flex items-start gap-2 mb-3">
                    <MtlxIcon name="info-circle" className="w-4 h-4 shrink-0 mt-0.5" />
                    <span><span className="font-semibold text-info-text">Generated from the nodedef.</span> This node's ports, types, defaults, doc strings and UI hints were read directly from the MaterialX node definition, not from the specification documents.</span>
                </div>
            );
        }

        // Rows: [{name, kind, types[], value, enums}], pregenerated
        // by scripts/lib/nodedef-extract.mjs from the union of every
        // matching nodedef's ports, no live WASM read here.
        const NodeDefPortsTable = ({ rows, showNotice = true }) => {
            rows = rows || [];
            if (!rows.length) {
                return (
                    <div className="bg-surface-sunken border border-line-subtle rounded-xl p-4 text-sm text-fg-subtle italic">
                        No specific ports defined or extracted for this node.
                    </div>
                );
            }
            const hasEnums = rows.some((r) => r.enums);
            return (
                <div>
                    {showNotice && <AutoDocNotice />}
                    <div className="overflow-x-auto bg-surface-sunken border border-line rounded-xl">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="text-[11px] font-medium text-fg-subtle bg-surface-sunken border-b border-line">
                                    <th className="px-3 py-2 border-r border-line/50 last:border-r-0">Port</th>
                                    <th className="px-3 py-2 border-r border-line/50 last:border-r-0">Kind</th>
                                    <th className="px-3 py-2 border-r border-line/50 last:border-r-0">Type(s)</th>
                                    <th className="px-3 py-2 border-r border-line/50 last:border-r-0">Default</th>
                                    {hasEnums && <th className="px-3 py-2 border-r border-line/50 last:border-r-0">Accepted values</th>}
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((r) => (
                                    <tr key={r.kind + ':' + r.name} className="border-b border-line/50 last:border-0 align-top">
                                        <td className="px-3 py-2 font-mono text-fg border-r border-line/50 last:border-r-0">{r.name}</td>
                                        <td className="px-3 py-2 text-fg-muted border-r border-line/50 last:border-r-0">{r.kind}</td>
                                        <td className="px-3 py-2 font-mono text-xs border-r border-line/50 last:border-r-0"><TypeCell text={r.types.join(', ')} /></td>
                                        <td className="px-3 py-2 font-mono text-xs text-fg-muted break-all border-r border-line/50 last:border-r-0">
                                            {r.value && r.kind !== 'output' && <span className={DEFAULT_VALUE_CLASS} title={fullNum(r.value)}>{r.types.length === 1 && <DefaultSwatch type={r.types[0]} value={r.value} />}{shortNum(r.value)}</span>}
                                        </td>
                                        {hasEnums && <td className="px-3 py-2 font-mono text-fg-muted break-words border-r border-line/50 last:border-r-0" title={fullNum(r.enums)}>{shortNum(r.enums)}</td>}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            );
        };

        // ---- public API ----
        // Only helpers with consumers outside this file are exported;
        // internal-only helpers (signature/column-layout math) stay local.
        Object.assign(window, {
            getPortTables, isUndocumented, withOutputPorts, withSpecFolders,
            unionColumns, withoutEmptyColumns, signaturePreviewType, pickTableForType,
            pickTableForVersion, pickTableForInputs, PortTable,
            NodeDefPortsTable, AutoDocNotice, DocsDefaultSwatch: DefaultSwatch,
        });
