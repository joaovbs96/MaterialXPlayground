// port-tables.jsx — port-table data helpers and renderers: normalizes
// spec port data into tables and derives signature labels/preview
// types for PortTable / NodeDefPortsTable. Nodedef-walking now lives
// in scripts/lib/nodedef-extract.mjs (build-land); this file only
// renders data pre-computed into js/gen/nodelib-index.json. Requires
// MathText (js/docs/rich-text.jsx) loaded first. Loaded as text/babel
// in its own function scope, so the public API is exported onto
// window at the bottom.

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

        // Column widths (rem). The default column fits its longest tuple on one line; the
        // rest is shared by the port and valid values columns.
        const PORT_MIN_REM = 9;
        const VALUES_MIN_REM = 9;
        const defaultColRem = (cells) => cells.reduce((w, c) => Math.max(w,
            1.75 + (c.swatch === 'color4' ? 2.5 : c.swatch ? 1.65 : 0) + (c.value.kind === 'text' ? 0 : 0.45 * Math.max(...c.value.text.split('\n').map((l) => l.length)))), 7.5);

        // Long port names may wrap after an underscore.
        const PortName = ({ name }) => (String(name).match(/[^_]*_|[^_]+/g) || ['']).map((part, i) => (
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

        // Set when a value is shown with fewer digits than the source.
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
        const DefaultSwatch = ({ type, value, large = false }) => {
            const c = parseColorDefault(type, value);
            if (!c) return null;
            const title = 'Default ' + value.trim() + ' (' + type + ', linear). Swatch shown in sRGB'
                + (c.clamped ? ', display clamped to [0, 1].' : '.');
            const fill = 'rgba(' + c.rgb.join(', ') + ', ' + c.alpha + ')';
            // Port table: a square, or for color4 the opaque colour beside the colour with its alpha.
            if (large) {
                return (
                    <span title={title} aria-label={title} role="img"
                        className="relative inline-block align-[-4px] -mt-1 mr-2 h-[18px] rounded border border-line-strong overflow-hidden"
                        style={{ width: c.hasAlpha ? 32 : 18, background: 'rgb(' + c.rgb.join(', ') + ')' }}>
                        {c.alpha < 1 && (
                            <span className="absolute inset-y-0 right-0 w-1/2" style={{ backgroundColor: 'rgb(var(--mtlx-surface-raised))', ...SWATCH_CHECKER }}>
                                <span className="block w-full h-full" style={{ background: fill }} />
                            </span>
                        )}
                    </span>
                );
            }
            return (
                <span title={title} aria-label={title} role="img"
                    className="inline-block align-[-1px] mr-1.5 border border-line-strong overflow-hidden"
                    style={{ width: 16, height: 10, borderRadius: 2, ...(c.hasAlpha ? SWATCH_CHECKER : {}) }}>
                    <span className="block w-full h-full" style={{ background: fill }} />
                </span>
            );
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
        const SPEC_RANGE_TITLE = 'From the specification.';
        const LIB_RANGE_TITLE = 'From the library nodedef (uimin and uimax): the limits an editor should allow. The shader does not clamp to them.';
        const SOFT_RANGE_TITLE = 'The range of the slider in an editor (uisoftmin and uisoftmax in the library nodedef). Values beyond it are allowed.';
        const joinTitle = (...lines) => lines.filter(Boolean).join('\n') || undefined;
        // One port as the table shows it. `defaultsOverride` / `typesOverride` ({portName: value})
        // come from the signature and version pickers and win over the spec's own cells.
        const portCells = (table, name, { defaultsOverride, typesOverride, libFill }) => {
            const V = window.MtlxDocsPortValues;
            const has = (map) => !!map && Object.prototype.hasOwnProperty.call(map, name);
            const row = table.ports[name], meta = (table.portMeta || {})[name] || {};
            const output = isOutputPort(table, name);
            const type = has(typesOverride) ? typesOverride[name] : (row.type || '');
            const resolved = has(typesOverride) ? type : resolveType(table.ports, name);
            // Outputs have no meaningful default: the data only holds a placeholder.
            const rawDefault = output ? '' : has(defaultsOverride) ? defaultsOverride[name] : (row.default || '');
            const value = V.readDefault(rawDefault);
            const filled = !row.accepted_values && has(libFill) ? libFill[name].accepted_values || '' : '';
            const valid = row.accepted_values || filled;
            return {
                name, type, uiname: meta.uiname || '', description: row.description || (has(libFill) && libFill[name].description) || '',
                rawDefault, value, swatch: value && parseColorDefault(resolved, rawDefault) ? resolved : '',
                valid, validValues: V.readValidValues(valid, resolved), fromLibrary: !!filled || !!meta.range,
            };
        };

        const VALUE_CLASS = 'font-mono text-xs text-fg-soft';
        const DefaultCell = ({ cells, refs }) => {
            const { value, swatch, rawDefault } = cells;
            if (!value) return null;
            const lines = value.rows || [value.text];
            return (
                <span title={value.title} className={VALUE_CLASS + (value.kind === 'text' ? ' break-words' : ' whitespace-nowrap')}>
                    {swatch && <DefaultSwatch type={swatch} value={rawDefault} large />}
                    {value.kind === 'text' ? <MathText text={value.text} refs={refs} />
                        : lines.map((l, i) => <React.Fragment key={i}>{i > 0 && <br />}{l}</React.Fragment>)}
                </span>
            );
        };

        const ValidValuesCell = ({ cells, refs }) => {
            const { validValues: v, valid, fromLibrary, rawDefault } = cells;
            if (!v) return null;
            const source = fromLibrary ? LIB_RANGE_TITLE : SPEC_RANGE_TITLE;
            if (v.kind === 'text') return <span title={source} className="text-xs text-fg-soft break-words"><MathText text={v.text} refs={refs} /></span>;
            if (v.kind === 'list') {
                return (
                    <span role="list" className="flex flex-wrap items-baseline gap-1">
                        {v.items.map((item) => {
                            const on = window.MtlxDocsPortValues.isDefaultItem(item, rawDefault);
                            return (
                                <span role="listitem" key={item} title={on ? 'Default' : undefined}
                                    className={'inline-block font-mono text-xs leading-[18px] rounded border px-1.5 break-words min-w-0 '
                                        + (on ? 'bg-accent-wash/15 border-accent-wash/60 text-accent-fg-strong' : 'border-line text-fg-soft')}>
                                    {on && <MtlxIcon name="check" className="inline-block w-3 h-3 mr-1 align-[-2px]" />}
                                    {item}{on && <span className="sr-only"> (default)</span>}
                                </span>
                            );
                        })}
                    </span>
                );
            }
            // The source text joins the tooltip only where shortening dropped digits.
            const full = fullNum(valid) ? valid : '';
            return v.lines.map((l, i) => (
                <div key={i}>
                    {l.channel && <span className="font-mono text-xs text-fg-muted mr-1.5">{l.channel}</span>}
                    {l.hard && <span className={VALUE_CLASS + ' whitespace-nowrap'} title={joinTitle(source, full)}>{l.hard}</span>}
                    {l.hard && l.soft && ' '}
                    {l.soft && <span className="text-xs text-fg-muted whitespace-nowrap" title={joinTitle(SOFT_RANGE_TITLE, full)}>soft limit {l.soft}</span>}
                    {v.perChannel && <React.Fragment>{' '}<span className="text-xs text-fg-muted whitespace-nowrap">per channel</span></React.Fragment>}
                </div>
            ));
        };

        // hidden="until-found" keeps closed groups reachable from the browser's own search;
        // elsewhere they are plainly hidden. React 18 only writes hidden="", so it is set here.
        const FINDS_HIDDEN = typeof document !== 'undefined' && 'onbeforematch' in document.documentElement;
        const PortPanel = ({ hidden, onReveal, children }) => {
            const ref = React.useRef(null);
            const reveal = React.useRef(onReveal);
            reveal.current = onReveal;
            React.useLayoutEffect(() => {
                if (hidden) ref.current.setAttribute('hidden', FINDS_HIDDEN ? 'until-found' : '');
                else ref.current.removeAttribute('hidden');
            }, [hidden]);
            React.useEffect(() => {
                const el = ref.current, onMatch = () => reveal.current();
                el.addEventListener('beforematch', onMatch);
                return () => el.removeEventListener('beforematch', onMatch);
            }, []);
            return <div ref={ref}>{children}</div>;
        };

        // The tab strip on top of the table card: as few full-width rows as hold every label on one line.
        // A label's own width does not depend on the split, so measuring cannot loop.
        const PortTabs = ({ tabs, active, onPick, panelId, label }) => {
            const { splitRows, fitRows } = window.MtlxDocsPortGroups;
            const ref = React.useRef(null);
            const [rows, setRows] = React.useState(1);
            const id = React.useId();
            React.useLayoutEffect(() => {
                const strip = ref.current;
                const measure = () => {
                    const available = strip.clientWidth;
                    if (!available) return;
                    const widths = Array.from(strip.querySelectorAll('[data-tab-label]'), (el) => Math.ceil(el.getBoundingClientRect().width) + 21);
                    setRows(fitRows(widths, available));
                };
                measure();
                if (typeof ResizeObserver === 'undefined') return undefined;
                // flushSync: the new split shows in the same frame as the new width.
                const ro = new ResizeObserver(() => ReactDOM.flushSync(measure));
                ro.observe(strip);
                let live = true;
                if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (live) measure(); });
                return () => { live = false; ro.disconnect(); };
            }, [tabs]);
            const onKeyDown = (e) => {
                const at = tabs.findIndex((t) => t.key === active), last = tabs.length - 1;
                const to = { ArrowRight: at === last ? 0 : at + 1, ArrowLeft: at === 0 ? last : at - 1, Home: 0, End: last }[e.key];
                if (to === undefined) return;
                e.preventDefault();
                onPick(tabs[to].key);
                ref.current.querySelectorAll('[role="tab"]')[to].focus();
            };
            let at = 0;
            return (
                <div ref={ref} role="tablist" aria-label={label} onKeyDown={onKeyDown} className="bg-chip/60">
                    {splitRows(tabs.length, rows).map((size, r) => {
                        const row = tabs.slice(at, at + size);
                        at += size;
                        return (
                            <div key={r} role="presentation" className="flex border-b border-line">
                                {row.map((t, i) => (
                                    <button key={t.key} type="button" role="tab" id={id + t.key} aria-selected={t.key === active} aria-controls={panelId}
                                        tabIndex={t.key === active ? 0 : -1} onClick={() => onPick(t.key)}
                                        className={'flex-1 basis-0 min-w-0 px-2.5 py-2.5 text-sm font-medium text-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-fill '
                                            + (i ? 'border-l border-line ' : '')
                                            + (r === 0 && i === 0 ? 'rounded-tl-[11px] ' : '') + (r === 0 && i === size - 1 ? 'rounded-tr-[11px] ' : '')
                                            + (t.key === active ? 'bg-surface-raised text-accent-fg shadow-[inset_0_-2px_rgb(var(--mtlx-accent-fill))]' : 'text-fg-muted hover:bg-hover-strong/60 hover:text-fg')}>
                                        <span data-tab-label className="inline-block whitespace-nowrap">{t.label} <span className="text-xs font-normal text-fg-muted">{t.names.length}</span></span>
                                    </button>
                                ))}
                            </div>
                        );
                    })}
                </div>
            );
        };

        const PORT_CELL = 'px-3 pt-3 pb-2.5 align-baseline';
        const ALL_TAB = '(all)';

        // Ports with library folders get one tab per folder, or headings in a short table; long
        // tables without folders get "See all" (js/docs/port-groups.js). `folderOf` defaults to the table's own folders;
        // `focusPort` ({name}) opens the group holding that port.
        // React.memo: js/docs-app.jsx stabilizes these props, so this
        // skips re-rendering (and re-running per-cell MathText) on
        // unrelated renders, e.g. sidebar-search keystrokes.
        const PortTable = React.memo(function PortTable({ table, refs, defaultsOverride, typesOverride, libFill, folderOf = null, focusPort = null, label = 'Ports' }) {
            const id = React.useId();
            const codeWords = React.useContext(DocsCodeWords);
            const ports = React.useMemo(() => new Map(Object.keys(table.ports).map((name) => [name, portCells(table, name, { defaultsOverride, typesOverride, libFill })])),
                [table, defaultsOverride, typesOverride, libFill]);
            const view = React.useMemo(() => {
                const folders = folderOf || Object.fromEntries(Object.entries(table.portMeta || {}).filter(([, m]) => m.folder).map(([n, m]) => [n, m.folder]));
                return window.MtlxDocsPortGroups.portView(Object.keys(table.ports), folders, (n) => isOutputPort(table, n));
            }, [table, folderOf]);
            const names = [...ports.keys()], list = [...ports.values()];
            const grouped = view.mode === 'tabs' || view.mode === 'headings';
            const tabs = React.useMemo(() => (view.mode === 'tabs' ? [...view.groups, { key: ALL_TAB, label: 'All', names }] : null), [view]);
            // The open group is kept by name, so it survives a signature change that still has it.
            const [picked, setPicked] = React.useState(null);
            const active = tabs && (tabs.some((t) => t.key === picked) ? picked : tabs[0].key);
            const [expanded, setExpanded] = React.useState(false);
            const isOpen = (g) => (tabs ? active === ALL_TAB || g.key === active : g.key !== 'hidden' || expanded);
            const open = (g) => { if (tabs) setPicked(g.key); else setExpanded(true); };
            React.useEffect(() => {
                const g = focusPort && view.groups.find((x) => x.names.includes(focusPort.name));
                if (g && !isOpen(g)) open(g);
            }, [focusPort]);
            // Collapsing keeps the button where the reader clicked it.
            const moreRef = React.useRef(null);
            const moreTop = React.useRef(null);
            const toggleMore = () => {
                moreTop.current = expanded ? moreRef.current.getBoundingClientRect().top : null;
                setExpanded(!expanded);
            };
            React.useLayoutEffect(() => {
                if (moreTop.current === null) return;
                (docsScrollParent(moreRef.current) || window).scrollBy({ top: moreRef.current.getBoundingClientRect().top - moreTop.current, behavior: 'instant' });
                moreTop.current = null;
            }, [expanded]);
            // Spec terms are marked once per table (glossaryCellOwners in rich-text.jsx).
            const glossOwners = React.useMemo(() => glossaryCellOwners(list.filter((p) => p.description).map((p) => [p.name, p.description])), [ports]);
            // Columns and widths come from the whole table, so they hold still across tabs;
            // one no port uses is left out.
            const defaults = list.filter((p) => p.value), hasValid = list.some((p) => p.validValues);
            const columns = 1 + (defaults.length ? 1 : 0) + (hasValid ? 1 : 0);
            const defaultRem = defaults.length ? defaultColRem(defaults) : 0;
            const minRem = PORT_MIN_REM + defaultRem + (hasValid ? VALUES_MIN_REM : 0);
            const head = 'px-3 py-3 text-xs font-semibold text-fg';
            // The bare "Output" note says nothing under an Outputs heading or tab.
            const outputsOnly = names.every((n) => isOutputPort(table, n));
            const aboutOf = (p) => (p.description === 'Output' && (grouped || outputsOnly) ? '' : p.description);
            const rowsOf = (p, first) => (
                <React.Fragment key={p.name}>
                    <tr className={first ? '' : 'border-t border-line'}>
                        <th scope="row" id={id + p.name} aria-describedby={aboutOf(p) ? id + p.name + '-about' : undefined} className={PORT_CELL + ' font-normal'}>
                            <span className="font-mono text-[13px] font-medium text-fg break-words"><PortName name={p.name} /></span>
                            <span className="block mt-1 font-mono text-xs text-fg-muted break-words">
                                <TypeCell text={p.type} />
                                {p.uiname && <span className="font-sans ml-2">{p.uiname}</span>}
                            </span>
                        </th>
                        {defaults.length > 0 && <td className={PORT_CELL}><DefaultCell cells={p} refs={refs} /></td>}
                        {hasValid && <td className={PORT_CELL}><ValidValuesCell cells={p} refs={refs} /></td>}
                    </tr>
                    {aboutOf(p) && (
                        <tr>
                            <td colSpan={columns} headers={id + p.name} id={id + p.name + '-about'} className="px-3 py-2 bg-accent-wash/[0.06] text-fg-muted">
                                <div className="port-about">
                                <DocsGlossary.Provider value={glossOwners[p.name] ? { only: glossOwners[p.name] } : false}>
                                <DocsCodeWords.Provider value={codeWords}>
                                    <MathText text={p.description} refs={refs} />
                                </DocsCodeWords.Provider>
                                </DocsGlossary.Provider>
                                </div>
                            </td>
                        </tr>
                    )}
                </React.Fragment>
            );
            // One table per group, with the same columns; only the first open one shows its header.
            const firstOpen = view.groups.findIndex(isOpen);
            const groupTable = (g, i) => {
                const labelled = active === ALL_TAB || view.mode === 'headings';
                return (
                    <PortPanel key={g.key} hidden={!isOpen(g)} onReveal={() => open(g)}>
                        <table style={{ '--tbl-min': minRem + 'rem' }} aria-label={grouped ? g.label : label}
                            className={'port-table w-full table-fixed text-sm text-left text-fg-secondary' + (isOpen(g) && i !== firstOpen ? ' border-t border-line' : '')}>
                            <colgroup>
                                <col />
                                {defaults.length > 0 && <col style={{ width: defaultRem + 'rem' }} />}
                                {hasValid && <col style={{ width: '35%' }} />}
                            </colgroup>
                            <thead className={isOpen(g) && i !== firstOpen ? 'sr-only' : 'border-b border-line'}>
                                <tr>
                                    <th scope="col" className={head}>Port</th>
                                    {defaults.length > 0 && <th scope="col" className={head}>Default</th>}
                                    {hasValid && <th scope="col" className={head}>Valid values</th>}
                                </tr>
                            </thead>
                            <tbody>
                                {labelled && (
                                    <tr className="border-b border-line">
                                        <th scope="colgroup" colSpan={columns} className="px-3 pt-5 pb-2 text-sm font-semibold text-fg">{g.label}</th>
                                    </tr>
                                )}
                                {g.names.map((n, k) => rowsOf(ports.get(n), k === 0))}
                            </tbody>
                        </table>
                    </PortPanel>
                );
            };
            // relative: clips the absolutely positioned screen-reader text inside the cells too.
            const scroller = <div className="port-scroller relative overflow-x-auto">{view.groups.map(groupTable)}</div>;
            return (
                <div className="rounded-xl border border-line overflow-hidden">
                    {tabs ? (
                        <React.Fragment>
                            <PortTabs tabs={tabs} active={active} onPick={setPicked} panelId={id + 'panel'} label={label + ' by group'} />
                            <div role="tabpanel" id={id + 'panel'} aria-label={tabs.find((t) => t.key === active).label}>{scroller}</div>
                        </React.Fragment>
                    ) : scroller}
                    {view.mode === 'list' && (
                        <button ref={moreRef} type="button" onClick={toggleMore} aria-expanded={expanded}
                            className="block w-full border-t border-line px-3 py-3 text-center rounded-b-[11px] hover:bg-hover/60 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-fill">
                            <span className="text-sm font-semibold text-accent-fg">{expanded ? 'Collapse' : 'See all ' + names.length + ' ports'}</span>
                            {!expanded && <span className="block mt-1 font-mono text-xs leading-5 text-fg-muted break-words">{view.groups[1].names.join(', ')}</span>}
                        </button>
                    )}
                </div>
            );
        });

        // Translation nodes: an Inputs and an Outputs table, each grouped like the model it belongs to.
        const MODEL_LABELS = { open_pbr_surface: 'OpenPBR', standard_surface: 'Standard Surface', gltf_pbr: 'glTF PBR', UsdPreviewSurface: 'USD Preview Surface' };
        const TranslationPortTables = ({ table, models, nodes, ...rest }) => {
            const sides = React.useMemo(() => window.MtlxDocsPortGroups.translationTables(table, models, nodes, (n) => isOutputPort(table, n)), [table, models, nodes]);
            return sides.map((s) => (
                <div key={s.title}>
                    <h3 className="mb-2 text-base font-semibold text-fg">{s.title} <span className="ml-1 text-sm font-normal text-fg-muted">{MODEL_LABELS[s.model] || s.model}</span></h3>
                    <PortTable {...rest} table={s.table} folderOf={s.folderOf} label={s.title} />
                </div>
            ));
        };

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
            // The same table as documented nodes, from the union of the nodedefs' ports.
            const table = { ports: {}, outputs: rows.filter((r) => r.kind === 'output').map((r) => r.name) };
            rows.forEach((r) => { table.ports[r.name] = { type: r.types.join(', '), default: r.value || '', accepted_values: r.enums || '' }; });
            return (
                <div>
                    {showNotice && <AutoDocNotice />}
                    <PortTable table={table} />
                </div>
            );
        };

        // ---- public API ----
        // Only helpers with consumers outside this file are exported;
        // internal-only helpers (signature/column-layout math) stay local.
        Object.assign(window, {
            getPortTables, isUndocumented, withOutputPorts, withSpecFolders,
            signaturePreviewType, pickTableForType,
            pickTableForVersion, pickTableForInputs, PortTable,
            TranslationPortTables, NodeDefPortsTable, AutoDocNotice, DocsDefaultSwatch: DefaultSwatch,
            DocsTypeCell: TypeCell, DocsPortName: PortName, DocsModelLabels: MODEL_LABELS,
        });
