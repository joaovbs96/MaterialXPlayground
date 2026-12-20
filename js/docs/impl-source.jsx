// impl-source.jsx: inline implementation-source panel for code-implemented nodes,
// the counterpart of impl-preview.jsx's graph panel, reading the libraries/ mirror
// (served on the web, packaged in the .vsix and staged by electron/scripts/stage-site.mjs).

        const IMPL_SOURCE_LABELS = { genglsl: 'GLSL', essl: 'ESSL', genosl: 'OSL', genmdl: 'MDL', genmsl: 'MSL', genslang: 'Slang' };
        const IMPL_SOURCE_PARENT = { essl: 'genglsl', genmsl: 'genglsl', genslang: 'genglsl' };
        // highlight.js ids per file extension; the core build has no GLSL/OSL/MDL
        // grammars, so the C family stands in for them.
        const IMPL_SOURCE_LANG = { glsl: 'c', osl: 'cpp', h: 'cpp', metal: 'cpp', msl: 'cpp', slang: 'cpp', mdl: 'cpp', mtlx: 'xml' };
        const implSourceText = new Map();
        const fetchImplSource = (file) => {
            if (!implSourceText.has(file)) {
                implSourceText.set(file, fetch(file).then((r) => {
                    if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + file);
                    return r.text();
                }).catch((e) => { implSourceText.delete(file); throw e; }));
            }
            return implSourceText.get(file);
        };

        // An .mtlx impl file: show just the <implementation> element for this
        // nodedef and target, with what it says about where the code lives.
        const implElementXml = (text, ndNames, target) => {
            const doc = new DOMParser().parseFromString(text, 'application/xml');
            const impls = Array.from(doc.getElementsByTagName('implementation'));
            const hit = ndNames.map((nd) => impls.find((el) => el.getAttribute('nodedef') === nd
                && (el.getAttribute('target') || '').split(',').map((t) => t.trim()).indexOf(target) !== -1)).find(Boolean);
            if (!hit) return null;
            return { xml: new XMLSerializer().serializeToString(hit).replace(/ xmlns="[^"]*"/, ''),
                file: hit.getAttribute('file') || '', fn: hit.getAttribute('function') || '', inline: hit.hasAttribute('sourcecode') };
        };

        // The entry point of a function file: by convention named like the file
        // (mx_noise2d_float.glsl defines mx_noise2d_float). 0 when not found.
        const functionLine = (text, file) => {
            const stem = file.split('/').pop().replace(/\.[^.]+$/, '');
            const re = new RegExp('^[^\\n/#]*\\b' + stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\(');
            const lines = text.split('\n');
            for (let i = 0; i < lines.length; i++) if (re.test(lines[i])) return i + 1;
            return 0;
        };

        // Escape closes the panel only while it is visible (keep-alive views stay mounted)
        // and nothing else owns it: no open tooltip, listbox, menu or modal dialog,
        // focus not on a glossary term or in a text field outside the panel.
        const shownAll = (sel) => Array.from(document.querySelectorAll(sel)).filter((el) => el.getClientRects().length > 0);
        const TEXT_INPUT = /^(text|search|email|number|password|tel|url)$/;
        const isTextEntry = (a) => a.isContentEditable || a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && TEXT_INPUT.test(a.type || 'text'));
        const implSourceEscapeOwned = (panel) => {
            if (!panel || !panel.getClientRects().length) return false;
            if (shownAll('[role="tooltip"], [role="listbox"], [role="menu"]').length) return false;
            if (shownAll('[aria-modal="true"]').some((m) => !m.contains(panel))) return false;
            const a = document.activeElement;
            if (!a || !a.closest) return true;
            if (a.closest('[data-glossary-term]')) return false;
            return !(isTextEntry(a) && !panel.contains(a));
        };

        // implRow: the signature's nodelib-index impl row (targets, inherited,
        // files); ndNames: its nodedef names, the selected version first.
        function DocsImplSourcePanel({ lib, group, nodeName, implRow, ndNames, onClose }) {
            const targets = React.useMemo(() => {
                const files = implRow.files || {};
                return implRow.targets.concat(implRow.inherited).filter((t) => files[t]).sort();
            }, [implRow]);
            const [target, setTarget] = React.useState(() => (targets.indexOf('genglsl') !== -1 ? 'genglsl' : targets[0]));
            const [state, setState] = React.useState({ status: 'loading' });
            const panelRef = React.useRef(null);
            const onCloseRef = React.useRef(onClose);
            onCloseRef.current = onClose;
            React.useEffect(() => {
                const onKey = (e) => { if (e.key === 'Escape' && !e.defaultPrevented && implSourceEscapeOwned(panelRef.current)) onCloseRef.current(); };
                window.addEventListener('keydown', onKey);
                return () => window.removeEventListener('keydown', onKey);
            }, []);
            const file = (implRow.files || {})[target];
            const inherited = implRow.inherited.indexOf(target) !== -1;
            React.useEffect(() => {
                if (!file) return undefined;
                let cancelled = false;
                setState({ status: 'loading' });
                fetchImplSource(file).then((text) => {
                    if (cancelled) return;
                    const ext = file.split('.').pop().toLowerCase();
                    if (ext === 'mtlx') {
                        const genTarget = inherited ? IMPL_SOURCE_PARENT[target] : target;
                        const hit = implElementXml(text, ndNames, genTarget);
                        // No sourcecode and no file: the generator emits the code itself.
                        const note = !hit ? '' : hit.inline ? 'Inline source code in ' + file
                            : hit.file ? (hit.fn ? hit.fn + ' in ' : '') + hit.file + ', outside the libraries folder (' + file + ')'
                            : 'Built into the ' + (IMPL_SOURCE_LABELS[genTarget] || genTarget) + ' shader generator; no library source file (' + file + ')';
                        if (!hit) setState({ status: 'error', message: 'No implementation element for this signature in ' + file });
                        else setState({ status: 'ready', code: hit.xml, language: 'xml', focusLine: 0, note, builtin: !hit.inline && !hit.file });
                    } else {
                        setState({ status: 'ready', code: text, language: IMPL_SOURCE_LANG[ext] || null, focusLine: functionLine(text, file), note: file });
                    }
                }).catch((e) => { if (!cancelled) setState({ status: 'error', message: String((e && e.message) || e) }); });
                return () => { cancelled = true; };
            }, [file, target, inherited, ndNames]);
            const toolbar = (
                <React.Fragment>
                    <label className="flex items-center gap-1.5 text-[11px] text-fg-muted">
                        <span>{window.GlossaryTerm ? <GlossaryTerm term="target">Target</GlossaryTerm> : 'Target'}</span>
                        <MtlxSelect
                            value={target}
                            options={targets.map((t) => ({ value: t, label: IMPL_SOURCE_LABELS[t] || t }))}
                            onChange={setTarget}
                            defValue={null}
                            size="sm"
                            variant="toolbar"
                            font="mono"
                            ariaLabel="Implementation target"
                        />
                    </label>
                    {state.note && <span className={'min-w-0 truncate text-[11px] ' + (state.builtin ? 'text-fg-muted' : 'font-mono text-fg-subtle')} title={state.note}>{state.note}</span>}
                    {inherited && <span className="text-[11px] text-fg-subtle">inherited from GLSL</span>}
                </React.Fragment>
            );
            return (
                <div ref={panelRef} className="bg-surface-raised border border-line rounded-xl overflow-hidden">
                    <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-line bg-chrome/70">
                        <div className="min-w-0 flex flex-col">
                            <span className="text-[11px] text-fg-muted truncate">{lib}<span className="text-fg-faint"> / </span>{group}</span>
                            <span className="text-sm font-semibold text-fg truncate">{nodeName} implementation</span>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close implementation source"
                            title="Close"
                            className="inline-flex items-center justify-center w-6 h-6 rounded-md border border-line-strong/50 bg-chrome/70 text-fg-secondary hover:bg-hover hover:border-line-strong hover:text-fg transition-colors"
                        >
                            <MtlxIcon name="x" className="w-3.5 h-3.5" />
                        </button>
                    </div>
                    {state.status === 'ready' ? (
                        <MtlxCodeBlock code={state.code} language={state.language} focusLine={state.focusLine} frameless
                            filename={file && file.split('/').pop().replace(/\.mtlx$/i, '_' + target + '.mtlx')} toolbar={toolbar} />
                    ) : (
                        <div>
                            <div className="flex items-center gap-2 flex-wrap px-3 py-1.5 border-b border-line bg-chrome/70">{toolbar}</div>
                            {state.status === 'error'
                                ? <div className="flex items-start gap-2 px-3 py-3 text-sm text-warning"><MtlxIcon name="alert-triangle" className="w-4 h-4 shrink-0 mt-px" />{state.message}</div>
                                : <div className="h-40 flex items-center justify-center text-fg-muted text-sm animate-pulse">Loading source</div>}
                        </div>
                    )}
                </div>
            );
        }

        Object.assign(window, { DocsImplSourcePanel });
