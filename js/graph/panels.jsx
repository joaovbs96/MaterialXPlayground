// js/graph/panels.jsx — Tab quick-add search palette and the parameter-
// panel input row (typed controls: color/vector spinners, enums, sliders,
// filename picker, text). Pure move out of js/graph-app.jsx as part of
// the graph view's file split. No top-level import/export — self-exports
// via Object.assign(window, {}) at the bottom. Load after js/graph/style.jsx
// (consumes its typeColor global) per js/shell.jsx's VIEW_DEPS.graph.

        // The Tab search palette: type-to-filter over the catalog,
        // arrows + Enter to add, Esc (or Tab again, or clicking away)
        // to close.
        // Value types offered for a new interface input/output — every
        // scalar/aggregate MaterialX data type plus the shader-ish ones a
        // nodegraph's boundary can carry.
        const IFACE_VALUE_TYPES = ['boolean', 'color3', 'color4', 'filename', 'float', 'integer',
            'matrix33', 'matrix44', 'string', 'vector2', 'vector3', 'vector4',
            'surfaceshader', 'displacementshader', 'volumeshader', 'BSDF', 'EDF', 'VDF', 'lightshader', 'material'];
        const DEF_VALUE_TYPES = IFACE_VALUE_TYPES.filter((t) => t !== 'material');

        // filterMode/filterType drive the port-dot double-click flow:
        // 'in' matches nodes whose OUTPUT feeds the port, 'out' matches
        // an INPUT that can consume it; null/'' is the normal flow.
        // slxMode/onAddSlx offer a synthetic "ShadingLanguageX node" row
        // (document root only, where a nodegraph can live).
        function AddNodeSearch({ catalog, docCatalog = [], ifaceMode, onAddInterface, defMode, onCreateDefinition, slxMode = false, onAddSlx, backdropMode = false, onAddBackdrop, initialMode = null, onPick, onClose, filterMode = null, filterType = '' }) {
            const [q, setQ] = React.useState('');
            const [typeFilter, setTypeFilter] = React.useState(filterType || '');
            const [hi, setHi] = React.useState(0);
            const inputRef = React.useRef(null);
            const listRef = React.useRef(null);
            // Second step for the two synthetic "interface input"/"output"
            // rows below — picking one doesn't add anything yet, it swaps
            // the palette body to this small name+type form.
            const [ifaceDraft, setIfaceDraft] = React.useState(null); // { kind, name, type, value, colorspace, uiname, uifolder, uimin, uimax, uiadvanced }
            // Same idea for the synthetic "node definition" row: name,
            // output type, nodegroup and the implementation-graph toggle.
            // initialMode lets a caller (the Edit menu / pane context menu)
            // open the palette straight into this form.
            const [defDraft, setDefDraft] = React.useState(initialMode === 'definition'
                ? { node: '', type: 'color3', nodegroup: '', withGraph: true } : null);
            // "More options" disclosure (interface inputs only): collapsed
            // by default so the quick name+type add flow stays unchanged.
            const [ifaceMoreOpen, setIfaceMoreOpen] = React.useState(false);
            const nameRef = React.useRef(null);
            const defNameRef = React.useRef(null);
            React.useEffect(() => {
                const t = setTimeout(() => { if (inputRef.current) inputRef.current.focus(); }, 0);
                return () => clearTimeout(t);
            }, []);
            React.useEffect(() => {
                if (!ifaceDraft) return;
                const t = setTimeout(() => { if (nameRef.current) nameRef.current.focus(); }, 0);
                return () => clearTimeout(t);
            }, [!!ifaceDraft]);
            React.useEffect(() => {
                if (!defDraft) return;
                const t = setTimeout(() => { if (defNameRef.current) defNameRef.current.focus(); }, 0);
                return () => clearTimeout(t);
            }, [!!defDraft]);
            // Distinct output types present across the whole catalog, for
            // the type-filter dropdown next to the search box.
            const typeOptions = React.useMemo(() => {
                const s = new Set();
                (catalog || []).forEach((c) => (c.signatures || []).forEach((sig) => { if (sig.type) s.add(sig.type); }));
                (docCatalog || []).forEach((c) => (c.signatures || []).forEach((sig) => { if (sig.type) s.add(sig.type); }));
                return Array.from(s).sort();
            }, [catalog, docCatalog]);
            const items = React.useMemo(() => {
                const s = q.trim().toLowerCase();
                const synth = [];
                if (ifaceMode) {
                    if (!s || 'interface input'.indexOf(s) !== -1 || 'input'.indexOf(s) !== -1) {
                        synth.push({ synthetic: 'iface-input', category: 'interface input' });
                    }
                    if (!s || 'output'.indexOf(s) !== -1) {
                        synth.push({ synthetic: 'iface-output', category: 'output' });
                    }
                }
                if (defMode) {
                    if (!s || 'definition'.indexOf(s) !== -1 || 'nodedef'.indexOf(s) !== -1 || 'new'.indexOf(s) !== -1) {
                        synth.push({ synthetic: 'definition', category: 'node definition' });
                    }
                }
                if (slxMode) {
                    if (!s || ['shadinglanguagex', 'slx', 'mxsl', 'code', 'shading language'].some((k) => k.indexOf(s) !== -1)) {
                        synth.push({ synthetic: 'slx', category: 'ShadingLanguageX node' });
                    }
                }
                if (backdropMode && (!s || ['backdrop', 'group', 'comment', 'frame', 'note'].some((k) => k.indexOf(s) !== -1))) {
                    synth.push({ synthetic: 'backdrop', category: 'backdrop' });
                }
                if (!catalog) return synth;
                // Rank on category first, group second (see catalog.jsx's
                // searchFilter comment): a group-only match still shows,
                // just demoted below every category match.
                const keysOf = (c) => [c.category, c.group || ''];
                // Same typeFilter + text match applied to both pools, so
                // document-local definitions rank identically to stdlib
                // ones; only their placement (first) differs, below.
                const filterPool = (pool) => {
                    let p = pool;
                    if (typeFilter) {
                        p = filterMode === 'out'
                            // The double-clicked port is an OUTPUT: the new node
                            // must be able to consume it, i.e. have some INPUT
                            // of that type.
                            ? p.filter((c) => (c.signatures || []).some((sig) => (sig.inputs || []).some((i) => i.type === typeFilter)))
                            // Default (including filterMode 'in'): the new node
                            // must produce that type as its OUTPUT.
                            : p.filter((c) => (c.signatures || []).some((sig) => sigHasOutputType(sig, typeFilter)));
                    }
                    return searchFilter(p, s, keysOf);
                };
                const docItems = (docCatalog && docCatalog.length) ? filterPool(docCatalog) : [];
                const stdlibItems = filterPool(catalog);
                return synth.concat(docItems, stdlibItems).slice(0, 60);
            }, [catalog, docCatalog, q, ifaceMode, defMode, typeFilter, filterMode]);
            React.useEffect(() => { setHi(0); }, [q]);
            React.useEffect(() => { // keep the highlighted row in view
                const el = listRef.current && listRef.current.children[hi];
                if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
            }, [hi, items]);
            const pick = (c) => {
                if (c.synthetic === 'backdrop') {
                    onAddBackdrop();
                    onClose();
                }
                else if (c.synthetic === 'slx') {
                    onAddSlx();
                    onClose();
                }
                else if (c.synthetic === 'definition') {
                    setDefDraft({ node: '', type: 'color3', nodegroup: '', withGraph: true });
                }
                else if (c.synthetic) {
                    setIfaceDraft({
                        kind: c.synthetic, name: '', type: 'color3',
                        value: '', colorspace: '', uiname: '', uifolder: '',
                        uimin: '', uimax: '', uiadvanced: false,
                    });
                    setIfaceMoreOpen(false);
                }
                else onPick(c, typeFilter);
            };
            const confirmIface = () => {
                if (!ifaceDraft) return;
                const meta = ifaceDraft.kind === 'iface-input' ? {
                    value: ifaceDraft.value, colorspace: ifaceDraft.colorspace,
                    uiname: ifaceDraft.uiname, uifolder: ifaceDraft.uifolder,
                    uimin: ifaceDraft.uimin, uimax: ifaceDraft.uimax,
                    uiadvanced: ifaceDraft.uiadvanced,
                } : undefined;
                onAddInterface(ifaceDraft.kind, ifaceDraft.name, ifaceDraft.type, meta);
                onClose();
            };
            const confirmDef = () => {
                if (!defDraft || !defDraft.node.trim()) return;
                onCreateDefinition(defDraft);
                onClose();
            };
            const onKeyDown = (e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, Math.max(items.length - 1, 0))); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
                else if (e.key === 'Enter') { e.preventDefault(); if (items[hi]) pick(items[hi]); }
                else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); onClose(); }
            };
            const onDraftKeyDown = (e) => {
                if (e.key === 'Enter') { e.preventDefault(); confirmIface(); }
                else if (e.key === 'Escape') { e.preventDefault(); setIfaceDraft(null); }
            };
            const onDefDraftKeyDown = (e) => {
                if (e.key === 'Enter') { e.preventDefault(); confirmDef(); }
                else if (e.key === 'Escape') { e.preventDefault(); setDefDraft(null); }
            };
            return (
                <div className="absolute inset-0 z-40" onMouseDown={onClose}>
                    <div
                        className="absolute left-1/2 -translate-x-1/2 top-16 w-[22rem] max-w-[90%] bg-surface-raised/95 backdrop-blur border border-line-strong rounded-lg shadow-2xl overflow-hidden"
                        onMouseDown={(e) => e.stopPropagation()}
                    >
                        {ifaceDraft ? (
                            <div onKeyDown={onDraftKeyDown}>
                                <div className="px-3 py-2 border-b border-line text-[11px] text-fg-muted italic">
                                    New {ifaceDraft.kind === 'iface-input' ? 'interface input' : 'output'}
                                </div>
                                <div className="px-3 py-2.5 space-y-2">
                                    <input
                                        ref={nameRef}
                                        className="w-full bg-surface-sunken border border-line-strong rounded px-2 py-1 text-[12px] font-mono text-fg placeholder-fg-subtle focus:border-focus focus:outline-none"
                                        placeholder={'name (optional — auto)'}
                                        value={ifaceDraft.name}
                                        spellCheck={false}
                                        onChange={(e) => setIfaceDraft(Object.assign({}, ifaceDraft, { name: e.target.value }))}
                                    />
                                    <TypeSelect
                                        className="w-full"
                                        size="md"
                                        value={ifaceDraft.type}
                                        onChange={(type) => {
                                            const patch = { type };
                                            if (!ifaceNumericType(type)) { patch.uimin = ''; patch.uimax = ''; }
                                            if (!ifaceLiteralType(type)) patch.value = '';
                                            setIfaceDraft(Object.assign({}, ifaceDraft, patch));
                                        }}
                                    />
                                    {ifaceDraft.kind === 'iface-input' && (
                                        <div>
                                            <button
                                                type="button"
                                                onClick={() => setIfaceMoreOpen((o) => !o)}
                                                className="flex items-center gap-1 text-[10px] text-fg-subtle hover:text-fg-secondary transition-colors"
                                            >
                                                <MtlxIcon name={ifaceMoreOpen ? 'chevron-down' : 'chevron-right'} className="w-3 h-3 flex-none" />
                                                More options
                                            </button>
                                            {ifaceMoreOpen && (
                                                <div className="pt-1.5 space-y-1.5">
                                                    <input
                                                        className="w-full bg-surface-sunken border border-line-strong rounded px-2 py-1 text-[12px] font-mono text-fg placeholder-fg-subtle focus:border-focus focus:outline-none"
                                                        placeholder="uiname (optional)"
                                                        value={ifaceDraft.uiname}
                                                        spellCheck={false}
                                                        onChange={(e) => setIfaceDraft(Object.assign({}, ifaceDraft, { uiname: e.target.value }))}
                                                    />
                                                    <input
                                                        className="w-full bg-surface-sunken border border-line-strong rounded px-2 py-1 text-[12px] font-mono text-fg placeholder-fg-subtle focus:border-focus focus:outline-none"
                                                        placeholder="uifolder (optional)"
                                                        value={ifaceDraft.uifolder}
                                                        spellCheck={false}
                                                        onChange={(e) => setIfaceDraft(Object.assign({}, ifaceDraft, { uifolder: e.target.value }))}
                                                    />
                                                    {ifaceLiteralType(ifaceDraft.type) && (
                                                        <input
                                                            className="w-full bg-surface-sunken border border-line-strong rounded px-2 py-1 text-[12px] font-mono text-fg placeholder-fg-subtle focus:border-focus focus:outline-none"
                                                            placeholder="default value (optional)"
                                                            value={ifaceDraft.value}
                                                            spellCheck={false}
                                                            onChange={(e) => setIfaceDraft(Object.assign({}, ifaceDraft, { value: e.target.value }))}
                                                        />
                                                    )}
                                                    {ifaceNumericType(ifaceDraft.type) && (
                                                        <div className="flex items-center gap-1.5">
                                                            <input
                                                                className="w-1/2 bg-surface-sunken border border-line-strong rounded px-2 py-1 text-[12px] font-mono text-fg placeholder-fg-subtle focus:border-focus focus:outline-none"
                                                                placeholder="uimin"
                                                                value={ifaceDraft.uimin}
                                                                spellCheck={false}
                                                                onChange={(e) => setIfaceDraft(Object.assign({}, ifaceDraft, { uimin: e.target.value }))}
                                                            />
                                                            <input
                                                                className="w-1/2 bg-surface-sunken border border-line-strong rounded px-2 py-1 text-[12px] font-mono text-fg placeholder-fg-subtle focus:border-focus focus:outline-none"
                                                                placeholder="uimax"
                                                                value={ifaceDraft.uimax}
                                                                spellCheck={false}
                                                                onChange={(e) => setIfaceDraft(Object.assign({}, ifaceDraft, { uimax: e.target.value }))}
                                                            />
                                                        </div>
                                                    )}
                                                    <label className="flex items-center gap-1.5 text-[11px] text-fg-muted font-mono">
                                                        <input
                                                            type="checkbox"
                                                            className="h-3.5 w-3.5 accent-accent-base"
                                                            checked={ifaceDraft.uiadvanced}
                                                            onChange={(e) => setIfaceDraft(Object.assign({}, ifaceDraft, { uiadvanced: e.target.checked }))}
                                                        />
                                                        uiadvanced
                                                    </label>
                                                    {ifaceColorManaged(ifaceDraft.type) && (
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-[10px] text-fg-subtle flex-none font-mono">colorspace</span>
                                                            <MtlxSelect
                                                                value={ifaceDraft.colorspace || ''}
                                                                options={COLORSPACES}
                                                                emptyOption={'(none)'}
                                                                onChange={(v) => setIfaceDraft(Object.assign({}, ifaceDraft, { colorspace: v }))}
                                                                defValue={null}
                                                                size="sm"
                                                                variant="field"
                                                                icon="palette"
                                                                font="mono"
                                                                align="left"
                                                                block
                                                                className="flex-1 min-w-0"
                                                            />
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                    <div className="flex items-center gap-2 pt-0.5">
                                        <button
                                            onClick={confirmIface}
                                            className="h-7 text-[11px] px-2.5 rounded border mtlx-fill-accent-translucent border-accent-base text-on-accent mtlx-fill-accent-translucent-hover transition-colors"
                                        >Add</button>
                                        <button
                                            onClick={() => setIfaceDraft(null)}
                                            className="h-7 text-[11px] px-2.5 rounded border bg-control/80 border-line-strong text-fg-secondary hover:bg-hover/80 transition-colors"
                                        >Back</button>
                                    </div>
                                </div>
                                <div className="px-3 py-1.5 border-t border-line text-[10px] text-fg-subtle">
                                    Enter add {'·'} Esc back
                                </div>
                            </div>
                        ) : defDraft ? (
                            <div onKeyDown={onDefDraftKeyDown}>
                                <div className="px-3 py-2 border-b border-line text-[11px] text-fg-muted italic">
                                    New node definition
                                </div>
                                <div className="px-3 py-2.5 space-y-2">
                                    <input
                                        ref={defNameRef}
                                        className="w-full bg-surface-sunken border border-line-strong rounded px-2 py-1 text-[12px] font-mono text-fg placeholder-fg-subtle focus:border-focus focus:outline-none"
                                        placeholder="node name, e.g. my_shader"
                                        value={defDraft.node}
                                        spellCheck={false}
                                        onChange={(e) => setDefDraft(Object.assign({}, defDraft, { node: e.target.value }))}
                                    />
                                    <TypeSelect
                                        className="w-full"
                                        size="md"
                                        types={DEF_VALUE_TYPES}
                                        value={defDraft.type}
                                        onChange={(type) => setDefDraft(Object.assign({}, defDraft, { type }))}
                                    />
                                    <input
                                        className="w-full bg-surface-sunken border border-line-strong rounded px-2 py-1 text-[12px] font-mono text-fg placeholder-fg-subtle focus:border-focus focus:outline-none"
                                        placeholder="nodegroup (optional)"
                                        value={defDraft.nodegroup}
                                        spellCheck={false}
                                        onChange={(e) => setDefDraft(Object.assign({}, defDraft, { nodegroup: e.target.value }))}
                                    />
                                    <label className="flex items-center gap-1.5 text-[11px] text-fg-muted font-mono">
                                        <input
                                            type="checkbox"
                                            className="h-3.5 w-3.5 accent-accent-base"
                                            checked={defDraft.withGraph}
                                            onChange={(e) => setDefDraft(Object.assign({}, defDraft, { withGraph: e.target.checked }))}
                                        />
                                        Create implementation graph
                                    </label>
                                    <div className="flex items-center gap-2 pt-0.5">
                                        <button
                                            onClick={confirmDef}
                                            disabled={!defDraft.node.trim()}
                                            className="h-7 text-[11px] px-2.5 rounded border mtlx-fill-accent-translucent border-accent-base text-on-accent mtlx-fill-accent-translucent-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                        >Create</button>
                                        <button
                                            onClick={() => setDefDraft(null)}
                                            className="h-7 text-[11px] px-2.5 rounded border bg-control/80 border-line-strong text-fg-secondary hover:bg-hover/80 transition-colors"
                                        >Back</button>
                                    </div>
                                </div>
                                <div className="px-3 py-1.5 border-t border-line text-[10px] text-fg-subtle">
                                    Enter create {'·'} Esc back
                                </div>
                            </div>
                        ) : (<React.Fragment>
                        <div className="flex items-stretch border-b border-line">
                            <input
                                ref={inputRef}
                                className="flex-1 min-w-0 bg-surface-sunken px-3 py-2 text-sm font-mono text-fg placeholder-fg-subtle focus:outline-none"
                                placeholder={filterMode ? 'Add a connected node…' : 'Add a node — type to search…'}
                                value={q}
                                spellCheck={false}
                                onChange={(e) => setQ(e.target.value)}
                                onKeyDown={onKeyDown}
                            />
                            <TypeSelect
                                className="flex-none w-24"
                                size="fill"
                                variant="fused"
                                maxWidth={96}
                                types={typeOptions}
                                emptyOption="Any type"
                                value={typeFilter}
                                title={filterMode
                                    ? ('Locked to the port you double-clicked (' + typeFilter + ')')
                                    : 'Filter by output type'}
                                disabled={!!filterMode}
                                onChange={(v) => { setTypeFilter(v); if (inputRef.current) inputRef.current.focus(); }}
                            />
                        </div>
                        <div ref={listRef} className="max-h-72 overflow-y-auto custom-scrollbar">
                            {!catalog && !items.length && (
                                <div className="px-3 py-3 text-[11px] text-fg-subtle animate-pulse">Loading the node library {'…'}</div>
                            )}
                            {catalog && !items.length && (
                                <div className="px-3 py-3 text-[11px] text-fg-subtle">No node matches {'“'}{q}{'”'}.</div>
                            )}
                            {items.map((c, i) => (
                                <button
                                    key={(c.synthetic || 'n') + ':' + c.category}
                                    onMouseEnter={() => setHi(i)}
                                    onClick={() => pick(c)}
                                    className={'w-full flex items-center gap-2 px-3 py-1.5 text-left text-[12px] font-mono transition-colors '
                                        + (i === hi ? 'bg-selection/20 text-fg' : 'text-fg-secondary hover:bg-hover/60')}
                                >
                                    {c.synthetic ? (
                                        <React.Fragment>
                                            <span className="w-2 h-2 rotate-45 flex-none border" style={{ background: 'transparent', borderColor: MtlxTheme.get('type-untyped') }} />
                                            <span className="truncate italic">{c.category}</span>
                                            <span className="ml-auto flex-none text-[9px] text-fg-subtle border border-line-strong border-dashed rounded px-1">{c.synthetic === 'definition' ? 'new' : (c.synthetic === 'slx' ? 'code' : (c.synthetic === 'backdrop' ? 'group' : 'interface'))}</span>
                                        </React.Fragment>
                                    ) : (
                                        <React.Fragment>
                                            <span className="w-2 h-2 rounded-full flex-none" style={{ background: typeColor(typeFilter || (c.signatures[0] || {}).type || '') }} />
                                            <span className="truncate">{c.category}</span>
                                            {c.signatures.length > 1 && (
                                                <span className="ml-auto flex-none text-[9px] text-fg-subtle" title="This category has several signatures — pick one in the properties panel after adding">{c.signatures.length} sigs</span>
                                            )}
                                            {c.group && <span className={(c.signatures.length > 1 ? '' : 'ml-auto ') + 'flex-none text-[9px] text-fg-subtle'}>{c.group}</span>}
                                            {c.local && <span className={(c.signatures.length > 1 || c.group ? '' : 'ml-auto ') + 'flex-none text-accent-fg-strong/90 border border-accent-wash/40 rounded px-1 text-[9px]'}>doc</span>}
                                        </React.Fragment>
                                    )}
                                </button>
                            ))}
                        </div>
                        <div className="px-3 py-1.5 border-t border-line text-[10px] text-fg-subtle">
                            {'↑↓'} select {'·'} Enter add {'·'} Esc close
                        </div>
                        </React.Fragment>)}
                    </div>
                </div>
            );
        }

        // Small blur/Enter-committing text field for the Interface metadata
        // group (params panel, i: nodes) and the Definition panel, mirroring
        // ParamRow's textField commit pattern since that pattern isn't exported standalone.
        function IfaceMetaField({ value, placeholder, onCommit, readOnly, className, title }) {
            const [draft, setDraft] = React.useState(value || '');
            React.useEffect(() => { setDraft(value || ''); }, [value]);
            const commit = () => { if (draft !== (value || '')) onCommit(draft); };
            return (
                <input
                    className={'flex-1 min-w-0 h-6 py-0 px-1.5 placeholder-fg-subtle bg-surface-sunken border border-line-strong rounded text-[11px] font-mono text-fg-soft focus:border-focus focus:outline-none'
                        + (readOnly ? ' opacity-60' : '') + (className ? ' ' + className : '')}
                    value={draft}
                    placeholder={placeholder}
                    title={title}
                    spellCheck={false}
                    readOnly={!!readOnly}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={commit}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') { commit(); e.target.blur(); }
                        if (e.key === 'Escape') { setDraft(value || ''); e.target.blur(); }
                    }}
                />
            );
        }

        // Type-picker dropdown: swatch-dotted, mono-font MtlxSelect over
        // a type list (defaults to IFACE_VALUE_TYPES). Forwards onChange
        // as the plain string value, not an event.
        function TypeSelect({ value, onChange, disabled, title, className, types, emptyOption, size = 'sm', variant = 'field', maxWidth }) {
            const typeList = types || IFACE_VALUE_TYPES;
            const labels = React.useMemo(() => {
                const m = {};
                typeList.forEach((t) => { m[t] = <span style={{ color: typeColor(t) }}>{t}</span>; });
                return m;
            }, [typeList]);
            const dots = React.useMemo(() => {
                const m = {};
                typeList.forEach((t) => { m[t] = typeColor(t); });
                return m;
            }, [typeList]);
            return (
                <MtlxSelect
                    value={value}
                    onChange={(v) => onChange(v)}
                    options={typeList}
                    labels={labels}
                    dots={dots}
                    defValue={null}
                    disabled={disabled}
                    title={title}
                    emptyOption={emptyOption}
                    size={size}
                    variant={variant}
                    maxWidth={maxWidth}
                    font="mono"
                    align="left"
                    className={className || 'flex-none w-28'}
                />
            );
        }

        // ---- Typed parameter controls --------------------------------------
        // Mirrors the docs-page previewer: color/vector spinners, a
        // range slider, enum/boolean dropdowns, text on blur/Enter.
        const VEC_SIZE = { color3: 3, color4: 4, vector2: 2, vector3: 3, vector4: 4 };
        const parseComps = (s, n) => {
            const parts = String(s || '').split(',').map((x) => parseFloat(x));
            const out = [];
            for (let i = 0; i < n; i++) out.push(isFinite(parts[i]) ? parts[i] : 0);
            return out;
        };
        const numStr = (x) => {
            const n = Number(x);
            return isFinite(n) ? String(parseFloat(n.toFixed(6))) : '0';
        };
        // Display-only rounding so the picker, spinner steps, and blur all read
        // consistently; the committed value keeps numStr's fuller precision.
        // Decimals: 3 for the tighter 4-component rows (color4/vector4), else 4.
        const numDec = (x, dec) => {
            const n = Number(x);
            return isFinite(n) ? String(parseFloat(n.toFixed(dec))) : '0';
        };
        const splitList = (s) => String(s || '').split(',').map((x) => x.trim()).filter((x) => x.length);

        // One row per param: connected inputs jump to their source node;
        // unconnected ones edit the value, debounced (each commit writes
        // the doc and recompiles); onLive fires per tick for a live preview.
        // `disabled`: the reason, shown as a tooltip, the controls are shown
        // greyed out and inert (a code node's inputs are set by its code).
        function ParamRow({ nodeId, inp, readOnly, disabled, sourceId, onJump, onCommit, onLive, onPickFile, onSetColorspace, hideHeader }) {
            // A ref (not state): blurring alone must never re-trigger the
            // re-seed effects below, only an actual value change should.
            const focusedRef = React.useRef(false);
            const [draft, setDraft] = React.useState(inp.value || '');
            React.useEffect(() => { if (!focusedRef.current) setDraft(inp.value || ''); }, [nodeId, inp.name, inp.value]);
            // Displayed decimals: 4-component rows (color4/vector4) are tighter,
            // so round to 3; color3/vector2/3 round to 4.
            const compDec = (VEC_SIZE[inp.type] || 0) === 4 ? 3 : 4;
            // Raw per-component TEXT for vector/color inputs, kept apart
            // from the numeric `comps` below so each <input>'s value is
            // exactly what was typed (see control()'s vecN branch).
            const [compText, setCompText] = React.useState(
                () => parseComps(inp.value || '', VEC_SIZE[inp.type] || 0).map((x) => numDec(x, compDec))
            );
            React.useEffect(() => {
                if (!focusedRef.current) {
                    setCompText(parseComps(inp.value || '', VEC_SIZE[inp.type] || 0).map((x) => numDec(x, compDec)));
                }
            }, [nodeId, inp.name, inp.value]);
            const onCommitRef = React.useRef(onCommit);
            onCommitRef.current = onCommit;
            const inpValRef = React.useRef(inp.value || '');
            inpValRef.current = inp.value || '';
            const timerRef = React.useRef(null);
            const pendingRef = React.useRef(null);
            const flush = () => {
                if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
                if (pendingRef.current !== null && pendingRef.current !== inpValRef.current) {
                    onCommitRef.current(pendingRef.current);
                }
                pendingRef.current = null;
            };
            const commitSoon = (v) => {
                setDraft(v);
                if (onLive) onLive(v);
                pendingRef.current = v;
                if (timerRef.current) clearTimeout(timerRef.current);
                timerRef.current = setTimeout(flush, 300);
            };
            // Like commitSoon, but the shown draft (`raw`, e.g. "-", "1.")
            // can differ from the committed `v` — controlled numeric
            // <input>s reset the caret on reformat, breaking backspace.
            const commitSoonRaw = (raw, v) => {
                setDraft(raw);
                if (onLive) onLive(v);
                pendingRef.current = v;
                if (timerRef.current) clearTimeout(timerRef.current);
                timerRef.current = setTimeout(flush, 300);
            };
            const commitNow = (v) => { setDraft(v); pendingRef.current = v; flush(); };
            // Step-arrow/PageUp/Down changes leave nativeEvent.inputType
            // undefined (typing sets it) — used to flush spinner edits
            // immediately instead of waiting out the typing debounce.
            const isSpinEvent = (e) => !(e && e.nativeEvent && e.nativeEvent.inputType);
            React.useEffect(() => flush, []); // unmount: don't drop a pending edit
            const commit = () => { flush(); if (draft !== (inp.value || '')) onCommit(draft); };
            // FilePickerField keeps its own edit draft and hands back the
            // committed string directly, so this mirrors commit() against
            // that fresh value instead of the (unrelated) outer `draft`.
            const commitFilename = (v) => { flush(); setDraft(v); if (v !== (inp.value || '')) onCommit(v); };

            const vecN = VEC_SIZE[inp.type] || 0;
            const isColor = inp.type === 'color3' || inp.type === 'color4';
            const enumNames = splitList(inp.enumNames);
            const enumValues = splitList(inp.enumValues);
            const boxCls = 'bg-surface-sunken border border-line-strong rounded text-[11px] font-mono text-fg-soft focus:border-focus focus:outline-none';

            // Hidden file input the FilePickerField's Choose button
            // clicks (the graph owns its own picker flow, rather than
            // FilePickerField's own internal-input fallback).
            const fileInputRef = React.useRef(null);

            // Shared colorspace row: always visible for the filename
            // branch and the color3/color4 branch alike, mirroring
            // node-preview's MtlxSelect presentation exactly.
            const colorspaceRow = () => (
                <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-fg-subtle flex-none font-mono">colorspace</span>
                    <MtlxSelect
                        value={inp.colorspace || ''}
                        options={COLORSPACES}
                        emptyOption={'(nodedef default' + (inp.defColorspace ? ': ' + inp.defColorspace : '') + ')'}
                        onChange={(v) => { if (onSetColorspace) onSetColorspace(v); }}
                        defValue={null}
                        size="sm"
                        variant="field"
                        icon="palette"
                        font="mono"
                        align="left"
                        block
                        className="flex-1 min-w-0"
                    />
                </div>
            );

            const textField = () => (
                <input
                    className={'flex-1 min-w-0 px-1.5 py-0.5 placeholder-fg-subtle ' + boxCls}
                    value={draft}
                    placeholder="(no value)"
                    spellCheck={false}
                    onChange={(e) => setDraft(e.target.value)}
                    onFocus={() => { focusedRef.current = true; }}
                    onBlur={() => { focusedRef.current = false; commit(); }}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') { commit(); e.target.blur(); }
                        if (e.key === 'Escape') { setDraft(inp.value || ''); e.target.blur(); }
                    }}
                />
            );

            const control = () => {
                // Enum → dropdown. Numeric enums map names onto enumvalues
                // (or the index); string enums: the name IS the value.
                if (enumNames.length) {
                    const isNum = inp.type === 'integer' || inp.type === 'float';
                    const useValues = isNum && enumValues.length === enumNames.length;
                    const valOf = (i) => useValues ? enumValues[i] : (isNum ? String(i) : enumNames[i]);
                    let sel = -1;
                    for (let i = 0; i < enumNames.length; i++) {
                        if (isNum ? parseFloat(valOf(i)) === parseFloat(draft) : valOf(i) === draft) { sel = i; break; }
                    }
                    // Nodedef-default option (when it's one of the enum's
                    // own values) gets a "default" badge.
                    let defIdx = -1;
                    if (inp.defValue !== undefined && inp.defValue !== '') {
                        for (let i = 0; i < enumNames.length; i++) {
                            if (isNum ? parseFloat(valOf(i)) === parseFloat(inp.defValue) : valOf(i) === inp.defValue) { defIdx = i; break; }
                        }
                    }
                    const enumOptions = enumNames.map((nm, i) => ({ value: String(i), label: nm }));
                    // Current value doesn't match any enum entry (stale or
                    // authored-only value): show it verbatim as an extra row.
                    if (sel === -1) enumOptions.unshift({ value: '', label: '(' + (draft === '' ? 'unset' : draft) + ')' });
                    return (
                        <MtlxSelect
                            value={sel === -1 ? '' : String(sel)}
                            options={enumOptions}
                            defValue={defIdx !== -1 ? String(defIdx) : null}
                            onChange={(v) => {
                                const i = parseInt(v, 10);
                                if (!isNaN(i)) commitNow(valOf(i));
                            }}
                            size="sm"
                            variant="field"
                            font="mono"
                            align="left"
                            block
                        />
                    );
                }
                if (inp.type === 'boolean') {
                    return (
                        <input
                            type="checkbox"
                            className="h-3.5 w-3.5 accent-accent-base"
                            checked={draft === 'true'}
                            onChange={(e) => commitNow(e.target.checked ? 'true' : 'false')}
                        />
                    );
                }
                // color3/4 and vector2/3/4: per-component spinners; colors
                // additionally get the native picker on the RGB part.
                if (vecN) {
                    // Numeric components (for the color picker + committing)
                    // derive from the RAW per-component text, not the other
                    // way around — see compText's declaration up top.
                    const comps = compText.map((s) => {
                        const n = parseFloat(s);
                        return isFinite(n) ? n : 0;
                    });
                    const setComp = (i, raw, spin) => {
                        const nv = compText.slice();
                        nv[i] = raw;
                        setCompText(nv);
                        const n = parseFloat(raw);
                        if (isNaN(n)) {
                            // e.g. "", "-", "1.": keep displaying, don't commit
                            // yet, and drop any earlier pending commit so it
                            // can't land later and stomp this component.
                            if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
                            pendingRef.current = null;
                            return;
                        }
                        const clamped = isColor ? Math.max(0, Math.min(1, n)) : n;
                        const nums = nv.map((s2, j) => {
                            if (j === i) return clamped;
                            const n2 = parseFloat(s2);
                            return isFinite(n2) ? n2 : 0;
                        });
                        // `draft` (the whole-vector string) isn't bound to
                        // any input's value directly anymore — it only
                        // needs to hold the canonical committed value.
                        commitSoon(nums.map(numStr).join(', '));
                        // Spinner (step-arrow) click, not typing — flush the
                        // debounce immediately instead of waiting 300ms (see
                        // isSpinEvent above).
                        if (spin) flush();
                    };
                    const chan = isColor ? 'RGBA' : 'XYZW';
                    const fmt = (n) => numDec(n, compDec); // display only (3dp for 4-comp rows, else 4dp)
                    return (
                        <div>
                            <div className="flex items-center gap-1">
                                {isColor && (
                                    <ColorSwatch
                                        rgb={comps.slice(0, 3)}
                                        className="flex-none w-6 h-6 p-0 bg-transparent border border-line-strong rounded cursor-pointer"
                                        title="Linear RGB — hex bytes map 1:1 onto the 0-1 values to the right"
                                        onChange={(nv) => {
                                            if (vecN === 4) nv.push(comps[3]);
                                            setCompText(nv.map((x) => numDec(x, compDec)));
                                            commitSoon(nv.map(numStr).join(', '));
                                        }}
                                    />
                                )}
                                {compText.map((s, i) => (
                                    <input
                                        key={i}
                                        {...decimalFieldProps({ step: 0.01, min: isColor ? 0 : undefined, max: isColor ? 1 : undefined })}
                                        title={chan[i] + (isColor ? ' (linear, 0-1)' : '')}
                                        className={'w-full min-w-0 px-1 py-0.5 ' + boxCls}
                                        value={s}
                                        onChange={(e) => setComp(i, e.target.value, isSpinEvent(e))}
                                        onFocus={() => { focusedRef.current = true; }}
                                        onBlur={(e) => {
                                            focusedRef.current = false;
                                            flush();
                                            const nv = compText.slice();
                                            if (isNaN(parseFloat(nv[i]))) {
                                                // Unparseable draft (fast backspacing
                                                // to empty): restore from the
                                                // document's own component value.
                                                const docComps = parseComps(inpValRef.current, vecN);
                                                nv[i] = numDec(docComps[i], compDec);
                                            } else {
                                                nv[i] = String(fmt(comps[i]));
                                            }
                                            e.target.value = nv[i];
                                            setCompText(nv);
                                        }}
                                    />
                                ))}
                            </div>
                            {isColor && (
                                <div className="mt-1">{colorspaceRow()}</div>
                            )}
                        </div>
                    );
                }
                if (inp.type === 'float' || inp.type === 'integer') {
                    const lo = parseFloat(inp.uisoftmin !== '' && inp.uisoftmin != null ? inp.uisoftmin : inp.uimin);
                    const hi = parseFloat(inp.uisoftmax !== '' && inp.uisoftmax != null ? inp.uisoftmax : inp.uimax);
                    const hasRange = isFinite(lo) && isFinite(hi) && hi > lo;
                    const step = inp.type === 'integer' ? 1 : (hasRange ? Math.max((hi - lo) / 200, 0.001) : 0.01);
                    const parse = (s) => (inp.type === 'integer' ? parseInt(s, 10) : parseFloat(s));
                    const cur = parseFloat(draft);
                    const curN = isFinite(cur) ? cur : 0;
                    // inp.defValue is the nodedef's own declared default
                    // (js/graph/model.jsx), already in hand — right click
                    // resets to it, same as SliderField.
                    const paramDefault = (inp.defValue !== undefined && inp.defValue !== '') ? parseFloat(inp.defValue) : null;
                    const resetParam = rangeResetOnContextMenu({
                        defaultValue: paramDefault,
                        min: hasRange ? lo : undefined, max: hasRange ? hi : undefined,
                        commit: (v) => commitNow(numStr(parse(v))),
                    });
                    const hasParamDefault = paramDefault != null && Number.isFinite(paramDefault);
                    return (
                        <div className="flex items-center gap-1.5">
                            {hasRange && (
                                <input
                                    type="range" className="flex-1 min-w-0 accent-accent-base"
                                    min={lo} max={hi} step={step}
                                    value={Math.max(lo, Math.min(hi, curN))}
                                    title={hasParamDefault ? 'Right click to reset' : undefined}
                                    onChange={(e) => commitSoon(numStr(parse(e.target.value)))}
                                    onContextMenu={resetParam}
                                    onFocus={() => { focusedRef.current = true; }}
                                    onBlur={() => { focusedRef.current = false; }}
                                />
                            )}
                            <input
                                {...decimalFieldProps({ step })}
                                className={(hasRange ? 'w-16 flex-none' : 'w-full min-w-0') + ' px-1 py-0.5 ' + boxCls}
                                value={draft}
                                onContextMenu={resetParam}
                                onChange={(e) => {
                                    const raw = e.target.value;
                                    const n = parse(raw);
                                    // Bind to the raw typed text, not a
                                    // reparsed number (see commitSoonRaw);
                                    // "", "-", "1." stay shown, uncommitted.
                                    if (!isNaN(n)) {
                                        commitSoonRaw(raw, numStr(n));
                                        // Spinner (step-arrow) click, not
                                        // typing — flush immediately (see
                                        // isSpinEvent above).
                                        if (isSpinEvent(e)) flush();
                                    }
                                    else {
                                        setDraft(raw);
                                        // Unparseable draft: drop any commit
                                        // still pending so it can't land
                                        // later and overwrite this field.
                                        if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
                                        pendingRef.current = null;
                                    }
                                }}
                                onFocus={() => { focusedRef.current = true; }}
                                onBlur={() => {
                                    focusedRef.current = false;
                                    flush();
                                    // If what's left doesn't parse (e.g. fast
                                    // backspacing to empty), restore from the
                                    // document value instead of a stale commit.
                                    if (isNaN(parse(draft))) setDraft(inpValRef.current || '');
                                    else setDraft(numStr(curN));
                                }}
                            />
                        </div>
                    );
                }
                // Filename → the shared FilePickerField (joins session
                // files, binds by name); the colorspace select underneath
                // recompiles the shader (a codegen decision).
                if (inp.type === 'filename') {
                    return (
                        <div className="space-y-1">
                            <FilePickerField
                                value={draft}
                                editable
                                mono
                                onCommit={commitFilename}
                                onClear={() => commitFilename('')}
                                icon="file"
                                disabled={readOnly}
                                accept={window.textureAccept()}
                                onChoose={() => { if (fileInputRef.current) fileInputRef.current.click(); }}
                            />
                            <input
                                ref={fileInputRef}
                                type="file" accept={window.textureAccept()}
                                className="hidden"
                                onChange={(e) => {
                                    const f = e.target.files && e.target.files[0];
                                    if (f && onPickFile) onPickFile(f);
                                    // Clear so re-picking the SAME file
                                    // still fires a change event.
                                    e.target.value = '';
                                }}
                            />
                            {/* Colorspace matters only for color3/4 output,
                                but stays visible if the instance already
                                authors one (e.g. after a signature swap). */}
                            {(inp.colorManaged || inp.colorspace) && colorspaceRow()}
                        </div>
                    );
                }
                // string / matrices / everything else.
                return <div className="flex items-center gap-1.5">{textField()}</div>;
            };

            const body = inp.connected ? (
                sourceId ? (
                    <button
                        onClick={() => onJump(sourceId)}
                        title="Select and show the node this input is connected to"
                        className={(hideHeader ? '' : 'mt-1 ') + 'max-w-full inline-flex items-center gap-1 text-left text-[10px] text-accent-fg-strong hover:text-accent-fg-bright font-mono underline decoration-dotted truncate'}
                    ><MtlxIcon name="arrow-left" className="w-3 h-3 shrink-0" /> from {sourceId.slice(2)}</button>
                ) : (
                    <div className={(hideHeader ? '' : 'mt-1 ') + 'inline-flex items-center gap-1 text-[10px] text-fg-subtle font-mono'}><MtlxIcon name="arrow-left" className="w-3 h-3 shrink-0" /> set by connection</div>
                )
            ) : readOnly ? (
                <div className={(hideHeader ? '' : 'mt-1 ') + 'text-[11px] text-fg-muted font-mono truncate'} title={inp.value}>
                    {inp.value !== '' ? inp.value : '\u2014'}
                </div>
            ) : disabled ? (
                <div className={(hideHeader ? '' : 'mt-1 ') + 'cursor-not-allowed'} title={disabled}>
                    <fieldset disabled className="min-w-0 opacity-50 pointer-events-none">{control()}</fieldset>
                </div>
            ) : (
                hideHeader ? control() : <div className="mt-1">{control()}</div>
            );

            if (hideHeader) return <div className="flex-1 min-w-0">{body}</div>;

            return (
                <div className="py-1.5 border-b border-line/60 last:border-b-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-mono">
                        <span className="w-2 h-2 rounded-full flex-none" style={{ background: typeColor(inp.type) }} />
                        <span className="text-fg-secondary truncate text-[11px] font-mono" title={inp.uiname ? inp.name : undefined}>{inp.uiname || inp.name}</span>
                        <span className="ml-auto flex-none text-[9px] font-mono" style={{ color: typeColor(inp.type) }}>{inp.type}</span>
                    </div>
                    {body}
                </div>
            );
        }

        // The swatch of a backdrop without a colour, and where its picker starts.
        const BD_NO_COLOR = [0.5, 0.5, 0.5];
        // Side panel for a selected <backdrop>: title, note, member list, size in position units, colour, minimized flag.
        function BackdropPanel({ bd, locked, renameIssue, onRename, onEdit, docRef, onSelectContents }) {
            const [title, setTitle] = React.useState(bd.name);
            const [note, setNote] = React.useState(bd.doc);
            const [size, setSize] = React.useState({ w: String(bd.rect.w), h: String(bd.rect.h) });
            React.useEffect(() => { setTitle(bd.name); }, [bd.name]);
            React.useEffect(() => { setNote(bd.doc); }, [bd.doc, bd.name]);
            // Fields already holding the stored value keep their text, so live edits never rewrite what is typed.
            React.useEffect(() => {
                const fmt = (k, cur) => (parseFloat(cur[k]) === bd.rect[k] ? cur[k] : String(Math.round(bd.rect[k] * 100) / 100));
                setSize((cur) => ({ w: fmt('w', cur), h: fmt('h', cur) }));
            }, [bd.rect.w, bd.rect.h, bd.name]);
            const issue = title !== bd.name ? renameIssue(bd.name, title) : null;
            // A canvas click keeps focus here (React Flow prevents it) and then deselects, so blur never
            // fires: commit pending note and title edits when the panel closes or switches backdrop.
            // Only text typed here counts (dirty flags): a rename from the canvas must not be undone.
            const latest = React.useRef(null);
            const dirty = React.useRef({ note: false, title: false });
            latest.current = { bd, note, title, issue, locked, onEdit, onRename };
            React.useEffect(() => () => {
                const L = latest.current, D = dirty.current;
                dirty.current = { note: false, title: false };
                if (L.locked) return;
                if (D.note && L.note !== L.bd.doc) L.onEdit(L.bd.name, { doc: L.note });
                if (D.title && !L.issue && L.title.trim() && L.title !== L.bd.name) L.onRename(L.bd.name, L.title);
            }, [bd.name]);
            const field = 'w-full text-[12px] font-mono px-1 py-0.5 bg-surface-sunken border rounded text-fg focus:outline-none disabled:opacity-60 ';
            const label = 'text-[11px] text-fg-muted mb-0.5';
            const commitSize = (k) => {
                const v = parseFloat(size[k]);
                if (isFinite(v) && v >= 0.5) { if (v !== bd.rect[k]) onEdit(bd.name, { [k]: v }); }
                else setSize((cur) => Object.assign({}, cur, { [k]: String(Math.round(bd.rect[k] * 100) / 100) }));
            };
            return (
                <div className="py-2 space-y-2.5 text-[11px]">
                    <div>
                        <div className={label}>Title</div>
                        <input value={title} spellCheck={false} disabled={locked} aria-label="Backdrop title"
                            title={issue || ''}
                            onChange={(e) => { dirty.current.title = true; setTitle(e.target.value); }}
                            onBlur={() => { dirty.current.title = false; if (!issue && title.trim() && title !== bd.name) onRename(bd.name, title); else setTitle(bd.name); }}
                            onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); else if (e.key === 'Escape') { setTitle(bd.name); e.target.blur(); } }}
                            className={field + (issue ? 'border-error-hue' : 'border-line-strong')} />
                    </div>
                    <div>
                        <div className={label}>Note</div>
                        <textarea ref={docRef} value={note} rows={3} disabled={locked} aria-label="Backdrop note"
                            onChange={(e) => { dirty.current.note = true; setNote(e.target.value); }}
                            onBlur={() => { dirty.current.note = false; if (note !== bd.doc) onEdit(bd.name, { doc: note }); }}
                            className={field + 'border-line-strong resize-y'} />
                    </div>
                    <div>
                        <div className="flex items-center justify-between mb-0.5">
                            <span className="text-[11px] text-fg-muted">Contains ({bd.contains.length})</span>
                            <span className="flex items-center gap-3">
                                <button type="button" onClick={() => onSelectContents(bd.name)} disabled={!bd.contains.length}
                                    className="text-[11px] text-accent-fg-strong hover:text-accent-fg-bright disabled:opacity-50">Select</button>
                                <button type="button" onClick={() => onEdit(bd.name, { contains: [] })} disabled={locked || !bd.contains.length}
                                    title="Remove every node from this backdrop, keeping the backdrop"
                                    className="text-[11px] text-accent-fg-strong hover:text-accent-fg-bright disabled:opacity-50">Ungroup all</button>
                            </span>
                        </div>
                        {bd.contains.length ? bd.contains.map((nm) => (
                            <div key={nm} className="flex items-center gap-1.5 py-0.5 font-mono text-[11px] text-fg-secondary">
                                <span className="truncate flex-1" title={nm}>{nm}</span>
                                <button type="button" disabled={locked} aria-label={'Remove ' + nm + ' from the backdrop'} title="Remove from this backdrop"
                                    onClick={() => onEdit(bd.name, { contains: bd.contains.filter((q) => q !== nm) })}
                                    className="flex-none w-5 h-5 rounded text-fg-muted hover:text-fg hover:bg-hover/60 disabled:opacity-50">{'×'}</button>
                            </div>
                        )) : <div className="text-fg-subtle">No nodes.</div>}
                    </div>
                    <div className="flex gap-2">
                        {[['w', 'Width'], ['h', 'Height']].map(([k, lab]) => (
                            <div key={k} className="flex-1 min-w-0">
                                <div className={label}>{lab}</div>
                                <input type="number" step="0.25" min="0.5" value={size[k]} disabled={locked} aria-label={'Backdrop ' + lab.toLowerCase()}
                                    onChange={(e) => {
                                        const s = e.target.value, v = parseFloat(s);
                                        setSize((cur) => Object.assign({}, cur, { [k]: s }));
                                        // Live: spinner steps and typed values apply at once, one undo step per run.
                                        if (isFinite(v) && v >= 0.5 && v !== bd.rect[k]) onEdit(bd.name, { [k]: v }, 'bd-size:' + bd.name);
                                    }}
                                    onBlur={() => commitSize(k)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }}
                                    className={field + 'border-line-strong'} />
                            </div>
                        ))}
                    </div>
                    <div>
                        <div className={label}>Color</div>
                        <div className="flex items-center gap-2">
                            {locked ? (
                                <span className="flex-none w-6 h-6 border border-line-strong rounded" style={{ background: backdropsCssColor(bd.color || BD_NO_COLOR) }} />
                            ) : (
                                <ColorSwatch key={bd.name} rgb={bd.color || BD_NO_COLOR} title="Backdrop color"
                                    className="flex-none w-6 h-6 p-0 bg-transparent border border-line-strong rounded cursor-pointer"
                                    onChange={(c) => onEdit(bd.name, { color: c }, 'bd-color:' + bd.name)} />
                            )}
                            <span className="flex-1 min-w-0 font-mono text-fg-secondary">{bd.color ? rgbToHex(bd.color) : 'Default'}</span>
                            {bd.color && (
                                <button type="button" disabled={locked} onClick={() => onEdit(bd.name, { color: null })} title="Back to the default gray"
                                    className="text-[11px] text-accent-fg-strong hover:text-accent-fg-bright disabled:opacity-50">Reset</button>
                            )}
                        </div>
                    </div>
                    <label className="flex items-center gap-2 text-fg-secondary">
                        <input type="checkbox" checked={bd.minimized} disabled={locked} onChange={(e) => onEdit(bd.name, { minimized: e.target.checked })} />
                        <span>Minimized</span>
                    </label>
                </div>
            );
        }

Object.assign(window, { BackdropPanel, AddNodeSearch, ParamRow, VEC_SIZE, IfaceMetaField, IFACE_VALUE_TYPES, TypeSelect });
