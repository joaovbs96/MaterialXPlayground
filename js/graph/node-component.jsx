// js/graph/node-component.jsx — renders each graph node as a React Flow
// card (data nodes, nodegraphs, ShadingLanguageX code nodes, interface
// input/output pseudo-nodes). Split out of js/graph-app.jsx. Loaded after
// js/graph/style.jsx (needs its getNodeColor/typeColor/handleStyle/
// nodeWidth/slxEditorHeight globals; ShadingLanguageX nodes also use
// js/graph/code-view.jsx's SlxCodeEditor when it's loaded) per js/shell.jsx's
// VIEW_DEPS.graph. No top-level import/export — self-exports via
// Object.assign(window, {}) at the bottom, like other lazy-loaded files.

        const { Handle, Position, NodeResizeControl, NodeToolbar, useStore } = window.ReactFlow;

        // Perf logging (MTLX_PERF_LOG global, defined in js/graph/model.jsx):
        // counts renders and logs a summary at most once/sec, piggybacked
        // on render calls instead of a timer, so nothing to clean up on unmount.
        let __mtlxRenderCount = 0;
        let __mtlxRenderWindowStart = 0;

        // Render-phase guard: graph-app.jsx's rebuild helpers already read
        // `n.data.allInputs || n.data.inputs || []` defensively when
        // re-deriving node data, but this component historically read
        // data.inputs/outputs non-defensively — a malformed or missing
        // array here would throw mid-render and (per shell.jsx's per-view
        // error boundary) blank at least this view's slot. Degrade to an
        // empty list instead, but warn once per node+field so a real
        // upstream data bug doesn't go silently unnoticed.
        const __mtlxWarnedPortLists = new Set();
        function safePortList(list, nodeId, field) {
            if (Array.isArray(list)) return list;
            const key = nodeId + ':' + field;
            if (!__mtlxWarnedPortLists.has(key)) {
                __mtlxWarnedPortLists.add(key);
                console.warn('[mtlx] MtlxGraphNode: node "' + nodeId + '" has a non-array '
                    + field + ' (' + typeof list + ') — rendering it as empty.', list);
            }
            return [];
        }

        // Swatch fill for a literal color3/color4 value, as written: clamped to [0,1], no colour
        // management, alpha ignored. null when the string does not parse.
        function valueSwatchColor(type, value) {
            const n = type === 'color3' ? 3 : (type === 'color4' ? 4 : 0);
            if (!n || typeof value !== 'string') return null;
            const parts = value.split(/[\s,]+/).filter(Boolean);
            if (parts.length !== n) return null;
            const c = [];
            for (let k = 0; k < 3; k++) {
                const v = Number(parts[k]);
                if (!Number.isFinite(v)) return null;
                c.push(Math.round(Math.min(1, Math.max(0, v)) * 255));
            }
            if (n === 4 && !Number.isFinite(Number(parts[3]))) return null;
            return 'rgb(' + c.join(', ') + ')';
        }

        // Non-interactive glyph left of a literal value: a colour swatch or a boolean box.
        function ValueGlyph({ type, value }) {
            if (type === 'boolean') {
                const v = String(value).trim().toLowerCase();
                if (v !== 'true' && v !== 'false') return null;
                return v === 'true' ? (
                    <span aria-hidden="true" className="flex-none flex items-center justify-center border bg-accent-fill border-accent-base text-on-accent"
                        style={{ width: 12, height: 12, borderRadius: 3 }}>
                        <svg width="8" height="8" viewBox="0 0 8 8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M1.3 4.2 3.2 6 6.7 2" />
                        </svg>
                    </span>
                ) : (
                    <span aria-hidden="true" className="flex-none border border-line-strong" style={{ width: 12, height: 12, borderRadius: 3 }} />
                );
            }
            const fill = valueSwatchColor(type, value);
            if (!fill) return null;
            // Wider than tall, so a white swatch never reads as the square unticked checkbox.
            return <span aria-hidden="true" className="flex-none border border-line-strong" style={{ width: 16, height: 10, borderRadius: 2, background: fill }} />;
        }

        // Zoom detail levels: the canvas root carries data-zoom-level; CSS in graph-preview.css hides detail.
        const GRAPH_ZOOM_LEVELS = { closeMin: 0.6, middleMin: 0.35 };
        const zoomLevelOf = (z) => (z >= GRAPH_ZOOM_LEVELS.closeMin ? 'close' : (z >= GRAPH_ZOOM_LEVELS.middleMin ? 'middle' : 'far'));
        // Inside <ReactFlow>: re-renders only when the bucket string changes, never per zoom tick.
        function GraphZoomLevel() {
            const level = useStore((s) => zoomLevelOf(s.transform[2]));
            const ref = React.useRef(null);
            React.useLayoutEffect(() => {
                const host = ref.current && ref.current.closest('.mtlx-graph-editor-canvas');
                if (host) host.setAttribute('data-zoom-level', level);
            }, [level]);
            return <span ref={ref} style={{ display: 'none' }} />;
        }

        // Float/integer scrub on a card value. One gesture is one undo entry: every update of it
        // carries the same history tag, which the app coalesces (see applyParamEdit).
        let __spinSeq = 0;
        let __spinGesture = null;
        const spinNum = (v) => { const n = Number(String(v).trim()); return String(v).trim() !== '' && Number.isFinite(n) ? n : null; };
        const spinBounds = (inp) => {
            const lo = spinNum(inp.uimin), hi = spinNum(inp.uimax);
            return { lo: lo === null ? -Infinity : lo, hi: hi === null ? Infinity : hi };
        };
        // Value change per pixel: from the soft (else hard) range when both ends exist, else 0.01 / 1.
        const spinStep = (inp) => {
            if (inp.type === 'integer') return 1;
            let a = spinNum(inp.uisoftmin), b = spinNum(inp.uisoftmax);
            if (a === null || b === null) { a = spinNum(inp.uimin); b = spinNum(inp.uimax); }
            if (a !== null && b !== null && b > a) {
                const raw = (b - a) / 200;
                const mag = Math.pow(10, Math.floor(Math.log10(raw)));
                return Math.max(1e-6, Math.round(raw / mag) * mag);
            }
            return 0.01;
        };
        const spinFormat = (inp, v, step) => {
            const bd = spinBounds(inp);
            let x = Math.min(bd.hi, Math.max(bd.lo, v));
            if (inp.type === 'integer') return String(Math.round(x));
            const dec = Math.min(6, Math.max(0, -Math.floor(Math.log10(step / 10) + 1e-9)));
            return String(Number(x.toFixed(dec)));
        };
        function spinPointerDown(e, data, inp) {
            if (e.button !== 0 || __spinGesture) return;
            const start = spinNum(inp.value);
            if (start === null) return;
            const step = spinStep(inp);
            const g = __spinGesture = { x0: e.clientX, start, step, moved: false, last: null, raf: 0, tag: 'param:' + data.id + ':' + inp.name + ':s' + (++__spinSeq) };
            const send = () => {
                g.raf = 0;
                if (g.last !== null && data.onValueEdit) { data.onValueEdit(data.id, inp.name, g.last, g.tag); g.sent = g.last; }
            };
            const move = (ev) => {
                const dx = ev.clientX - g.x0;
                if (!g.moved && Math.abs(dx) < 3) return;
                g.moved = true;
                const fine = ev.shiftKey ? 0.1 : 1;
                const delta = inp.type === 'integer' ? Math.round(dx / (ev.shiftKey ? 16 : 4)) : dx * step * fine;
                const val = spinFormat(inp, g.start + delta, step);
                if (val !== g.sent && val !== g.last) { g.last = val; if (!g.raf) g.raf = requestAnimationFrame(send); }
            };
            const up = () => {
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', up);
                window.removeEventListener('pointercancel', up);
                if (g.raf) { cancelAnimationFrame(g.raf); send(); }
                __spinGesture = null;
            };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
            window.addEventListener('pointercancel', up);
        }
        // The value as text, or an input while editing (double-click). Enter or blur commits, Escape cancels.
        function SpinValueInput({ data, inp, onDone }) {
            const [draft, setDraft] = React.useState(String(inp.value));
            const done = React.useRef(false);
            const finish = (commit) => {
                if (done.current) return;
                done.current = true;
                const n = spinNum(draft);
                if (commit && n !== null && data.onValueEdit) {
                    const out = spinFormat(inp, n, spinStep(inp));
                    if (out !== String(inp.value)) data.onValueEdit(data.id, inp.name, out, 'param:' + data.id + ':' + inp.name + ':t' + (++__spinSeq));
                }
                onDone();
            };
            return (
                <input autoFocus spellCheck={false} value={draft}
                    onFocus={(e) => e.target.select()}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => finish(true)}
                    onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') finish(true);
                        else if (e.key === 'Escape') finish(false);
                    }}
                    className="nodrag nopan w-16 bg-surface-sunken border border-line-strong rounded py-0 px-1 text-right text-fg text-[12px] focus:outline-none" />
            );
        }

        // Node card: header + one 22px port row each (row height must
        // match nodeHeight() above). Interface input/output GRAPH BOUNDARY
        // pseudo-nodes use a dashed border, darker body, and diamond dot.
        // In-place name editor on the card. Same semantics as the sidebar's
        // field: Enter commits when valid, Escape reverts, blur commits.
        // `nodrag` keeps a click in the field from dragging the node.
        function InlineRename({ data, isIface }) {
            const [draft, setDraft] = React.useState(data.name);
            React.useEffect(() => { setDraft(data.name); }, [data.name]);
            const issue = data.renameIssueFor ? data.renameIssueFor(draft) : null;
            const commit = () => { if (data.onRenameCommit) data.onRenameCommit(draft); };
            return (
                <div className="relative flex-1 min-w-0">
                    <input
                        autoFocus
                        spellCheck={false}
                        onFocus={(e) => e.target.select()}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onBlur={commit}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                // Invalid: swallow the Enter and stay in edit
                                // mode, the balloon below says why.
                                if (!issue) commit();
                            } else if (e.key === 'Escape') {
                                setDraft(data.name);
                                if (data.onRenameCancel) data.onRenameCancel();
                            }
                        }}
                        className={'nodrag w-full bg-surface-sunken border rounded py-0 px-1 focus:outline-none '
                            + (isIface ? 'italic text-fg-secondary' : 'font-semibold text-fg')
                            + (issue ? ' border-error-hue' : ' border-line-strong')}
                    />
                    {issue && (
                        // Same palette as the panel's own rename message, but
                        // floated with a pointer since there is no room under
                        // the field on a card. pointer-events-none so it can
                        // never swallow a click meant for the canvas.
                        <div className="absolute left-0 top-full mt-1.5 z-50 w-max max-w-[15rem] pointer-events-none
                            rounded border border-error-border/60 bg-error-bg/95 backdrop-blur shadow-lg
                            px-2 py-1 text-[10px] leading-snug font-normal text-error-text
                            flex items-start gap-1.5">
                            <span className="absolute -top-1 left-3 w-2 h-2 rotate-45 border-l border-t border-error-border/60 bg-error-bg/95" />
                            <MtlxIcon name="alert-triangle" className="w-3 h-3 flex-none mt-px" />
                            <span>{issue}</span>
                        </div>
                    )}
                </div>
            );
        }

        // A ShadingLanguageX node's code, under its ports: the code view's
        // editor (SlxCodeEditor, js/graph/code-view.jsx: highlighting,
        // completion, parameter hints, error squiggles, Ctrl/Cmd+click
        // docs), or plain read-only text where that isn't loaded (graph
        // previews outside the Graph Editor). Edits stay a local draft
        // (mirrored to the app through onSlxDraft so it survives the card
        // remounting) until compiled: Ctrl/Cmd+Enter, the Compile button,
        // or leaving the code. While a draft has errors the node keeps its
        // last good compile. Without onSlxCompile (read-only scope, VS
        // Code) the code is read-only. `nodrag nowheel` keep pointer and
        // wheel input in the editor away from React Flow; the dblclick stop
        // keeps a word-select double-click from opening the nodegraph.
        function SlxNodeCode({ data }) {
            const slx = data.slx;
            const Editor = window.SlxCodeEditor;
            const editable = !!data.onSlxCompile && !!Editor;
            const [draft, setDraft] = React.useState(() => (slx.draft ? slx.draft.draft : slx.source));
            // The last compile that failed, { code, text }: the message, and
            // the code its line numbers point into, which gets squiggled.
            const [failed, setFailed] = React.useState(() => (slx.draft ? slx.draft.failed : null));
            const [busy, setBusy] = React.useState(false);
            // A ref, not `busy`: a blur and a click can both ask within one render.
            const busyRef = React.useRef(false);
            const boxRef = React.useRef(null);
            const mountedRef = React.useRef(true);
            React.useEffect(() => () => { mountedRef.current = false; }, []);
            // The function library behind underlines, completion and hints,
            // shared with the code view and loaded once for the page.
            const [library, setLibrary] = React.useState(null);
            React.useEffect(() => {
                if (!Editor || typeof window.loadSlxLibrary !== 'function') return;
                window.loadSlxLibrary().then((lib) => { if (mountedRef.current) setLibrary(lib); }).catch(() => {});
            }, []);
            // A freshly added node puts the caret straight in its code. React
            // Flow keeps a new card hidden until it has measured it, and a
            // hidden field can't take focus, so retry for a few frames.
            React.useEffect(() => {
                if (!slx.focus || !editable) return undefined;
                let raf = 0, tries = 0;
                const tryFocus = () => {
                    const ta = boxRef.current && boxRef.current.querySelector('textarea');
                    if (!ta) return;
                    ta.focus({ preventScroll: true });
                    if (document.activeElement !== ta && ++tries < 30) raf = requestAnimationFrame(tryFocus);
                };
                tryFocus();
                return () => cancelAnimationFrame(raf);
            }, []);
            // The source this draft started from: when the node's code
            // changes underneath it (a compile, or the graph was edited from
            // the inside and decompiled) an untouched draft follows along.
            const baseRef = React.useRef(slx.source);
            React.useEffect(() => {
                if (slx.source === baseRef.current) return;
                const untouched = draft === baseRef.current;
                baseRef.current = slx.source;
                if (untouched || draft === slx.source) { setDraft(slx.source); setFailed(null); }
            }, [slx.source]);
            const dirty = draft !== slx.source;

            const remember = (code, fail) => {
                if (data.onSlxDraft) data.onSlxDraft(code === slx.source ? null : { base: slx.source, draft: code, failed: fail || null });
            };
            // Undoing a failed edit puts back the node's own code, so its
            // error no longer applies (and Compile has nothing to do).
            const update = (code) => {
                const fail = code === slx.source ? null : failed;
                setDraft(code);
                setFailed(fail);
                remember(code, fail);
            };
            const compile = async () => {
                if (!editable || busyRef.current || !dirty) return;
                const code = draft;
                busyRef.current = true;
                setBusy(true);
                let res;
                try { res = await data.onSlxCompile(code); } catch (e) { res = { ok: false, error: String((e && e.message) || e) }; }
                busyRef.current = false;
                if (!mountedRef.current) return; // renamed by the compile: a new card took over
                setBusy(false);
                if (res && res.ok) {
                    setFailed(null);
                } else {
                    const fail = { code, text: (res && res.error) || 'The code did not compile.' };
                    setFailed(fail);
                    remember(code, fail);
                }
            };
            // A new object only when the failure changes: the editor keeps
            // carrying the squiggle through edits until then.
            const diagnostics = React.useMemo(() => {
                const line = (failed && typeof window.slxErrorLine === 'function') ? window.slxErrorLine(failed.text) : null;
                return line != null ? { source: failed.code, items: [{ line, message: failed.text }] } : null;
            }, [failed]);

            // Nothing once compiled.
            const status = busy ? { text: 'Compiling\u2026', cls: 'text-fg-muted' }
                : dirty ? { text: 'modified', cls: 'text-warning' }
                : !editable ? { text: slx.unavailable ? 'Read only: editing needs the browser or desktop app' : 'Read only', cls: 'text-fg-subtle' }
                : null;
            return (
                // The empty title keeps the card's own tooltip off its code.
                <div className="mtlx-slx-editor nodrag nowheel border-t border-line px-1.5 pt-1.5 pb-1 cursor-default"
                    title=""
                    onDoubleClick={(e) => e.stopPropagation()}>
                    <div
                        ref={boxRef}
                        className={'flex rounded border overflow-hidden ' + (failed ? 'border-error-border/70' : 'border-line')}
                        style={{ height: slxEditorHeight(draft) }}
                    >
                        {Editor ? (
                            <Editor
                                value={draft}
                                onChange={update}
                                onSubmit={compile}
                                onBlur={() => { if (dirty && !(failed && failed.code === draft)) compile(); }}
                                readOnly={!editable}
                                library={library}
                                onOpenNodeDocs={data.onOpenNodeDocs}
                                diagnostics={diagnostics}
                            />
                        ) : (
                            <pre className="flex-1 m-0 px-2 py-2 overflow-auto custom-scrollbar font-mono text-[12px] leading-[18px] text-fg-secondary whitespace-pre select-text bg-surface-sunken/60"
                                style={{ tabSize: 4 }}>{slx.source}</pre>
                        )}
                    </div>
                    <div className="flex items-center gap-1.5 h-6 text-[10px] min-w-0">
                        {status && <span className={'truncate ' + status.cls} title={status.text}>{status.text}</span>}
                        {editable && (
                            <button
                                type="button"
                                // Keeps the code focused, so its blur doesn't compile too.
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={compile}
                                disabled={busy || !dirty}
                                title={'Compile the code (' + (window.graphMenuKeys ? window.graphMenuKeys('slxCompile') : 'Ctrl+Enter') + ')'}
                                className="ml-auto flex-none text-[10px] px-1.5 py-px rounded border border-accent-base/50 text-accent-fg-bright hover:bg-accent-wash/20 disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
                            >Compile</button>
                        )}
                    </div>
                    {failed && (
                        <pre className="mtlx-slx-error mb-0.5 max-h-28 overflow-auto custom-scrollbar rounded border border-error-border/60 bg-error-bg/60 px-1.5 py-1 text-[10px] leading-snug text-error-text whitespace-pre-wrap select-text">{failed.text}</pre>
                    )}
                </div>
            );
        }

        // Full-width square preview on top of the card. State comes from the stable store passed
        // in node data, so a bitmap arriving redraws this canvas only and never rebuilds the flow.
        const SHADER_PENDING_TITLE = {
            queued: 'Queued: shader thumbnails render after pattern thumbnails',
            generate: 'Compiling shader', compile: 'Compiling shader', render: 'Rendering',
        };
        function NodeThumb({ thumbKey, store, isIface, small, rowH, center }) {
            const sub = React.useCallback((fn) => store.subscribe(thumbKey, fn), [store, thumbKey]);
            const snap = React.useSyncExternalStore(sub, () => store.get(thumbKey));
            const canvasRef = React.useRef(null);
            const bmp = snap.bitmap;
            const failed = snap.state === 'error';
            const showImage = !!bmp && !failed;
            React.useEffect(() => {
                const cv = canvasRef.current;
                if (!cv || !showImage) return;
                try {
                    // The bitmap is always the large render. Small scales it down, in two halving
                    // steps so noise patterns do not alias.
                    const side = small ? Math.round(THUMB_SMALL * Math.min(window.devicePixelRatio || 1, 2)) : bmp.width;
                    if (cv.width !== side || cv.height !== side) { cv.width = side; cv.height = side; }
                    const g = cv.getContext('2d');
                    g.imageSmoothingEnabled = true;
                    g.imageSmoothingQuality = 'high';
                    g.clearRect(0, 0, side, side);
                    let src = bmp;
                    if (small && bmp.width >= side * 2) {
                        const half = document.createElement('canvas');
                        half.width = half.height = Math.round(bmp.width / 2);
                        const h = half.getContext('2d');
                        h.imageSmoothingEnabled = true;
                        h.imageSmoothingQuality = 'high';
                        h.drawImage(bmp, 0, 0, half.width, half.height);
                        src = half;
                    }
                    g.drawImage(src, 0, 0, side, side);
                } catch (e) { /* the bitmap was closed by cache eviction; the next result redraws */ }
            }, [bmp, showImage, small]);
            // Same separator the header draws, so the image and header read as one stack.
            // Small: the left end of the header, 64px plus a 1px vertical separator; the header clips its corner.
            const sep = isIface ? 'border-line/60 border-dashed ' : 'border-line ';
            const wrap = small ? 'relative flex-none self-stretch overflow-hidden border-r ' + sep
                : 'relative overflow-hidden rounded-t-lg border-b ' + sep;
            const shader = snap.kind === 'shader';
            const pendingShader = shader && !showImage && snap.state === 'pending';
            const state = showImage ? '' : pendingShader ? 'flex items-center justify-center bg-surface-sunken text-fg-subtle' : failed ? 'flex items-center justify-center bg-surface-sunken text-fg-subtle' : 'bg-surface-sunken animate-pulse';
            const centered = !small && center;
            const box = (
                <div className={centered ? wrap.replace('rounded-t-lg ', '').replace(/border-b /, '') + state : wrap + state}
                    style={small ? { width: THUMB_SMALL + 1 } : centered ? { width: THUMB_SIDE, height: THUMB_SIDE, flex: 'none' } : { height: rowH }} data-mtlx-thumb={snap.state} data-mtlx-thumb-size={small ? 'small' : 'large'}
                    title={failed ? (snap.title || 'No thumbnail for this node') : pendingShader ? SHADER_PENDING_TITLE[snap.phase || 'queued'] : undefined}>
                    {showImage && <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />}
                    {showImage && snap.state === 'approx' && (
                        <span className={'absolute rounded-full bg-warning-marker ' + (small ? 'bottom-1 right-1 w-1.5 h-1.5' : 'bottom-2 right-2 w-2 h-2')}
                            title={snap.title || (shader ? 'Approximate shaderball render' : 'Approximate: a texture format this preview cannot read is shown as a stand-in')} />
                    )}
                    {pendingShader && <MtlxIcon name={snap.phase && snap.phase !== 'queued' ? 'rotate' : 'sphere'} className={(small ? 'w-4 h-4' : 'w-6 h-6') + (snap.phase && snap.phase !== 'queued' ? ' animate-spin' : '')} />}
                    {failed && <MtlxIcon name="alert-triangle" className={small ? 'w-4 h-4' : 'w-6 h-6'} />}
                </div>
            );
            if (!centered) return box;
            // Code nodes: the normal-size square sits centered on a header-colored full-width row.
            return (
                <div className={'flex justify-center overflow-hidden rounded-t-lg border-b ' + sep + (isIface ? 'bg-transparent' : 'bg-graph-node-header/70')}
                    style={{ height: rowH }}>
                    {box}
                </div>
            );
        }

        function MtlxGraphNode({ data, selected }) {
            if (window.graphCount) window.graphCount('card.render');
            if (MTLX_PERF_LOG) {
                const now = performance.now();
                if (!__mtlxRenderWindowStart) __mtlxRenderWindowStart = now;
                __mtlxRenderCount++;
                const elapsed = now - __mtlxRenderWindowStart;
                if (elapsed > 1000) {
                    console.log('[mtlx-perf] MtlxGraphNode renders: ' + __mtlxRenderCount
                        + ' in the last ' + elapsed.toFixed(0) + 'ms');
                    __mtlxRenderCount = 0;
                    __mtlxRenderWindowStart = now;
                }
            }
            const [spinEdit, setSpinEdit] = React.useState(null);
            const isIface = data.kind === 'input' || data.kind === 'output';
            // A definition card: a bare nodedef ('d:'), or a functional
            // nodegraph implementing one ('g:' with data.functional).
            const isDef = data.kind === 'nodedef' || !!data.functional;
            const openScope = data.onOpen
                ? (e) => { e.stopPropagation(); data.onOpen(); }
                : undefined;
            // Corner toggle: reveal/hide this node's nodedef-default inputs.
            // Only offered when the node actually has some.
            const hasDefaults = (data.allInputs || []).some((i) => i.authored === false);
            const expanded = data.portMode === 'all';
            const showToggle = hasDefaults && !!data.onTogglePorts;
            const showEdit = data.kind === 'nodegraph' && !!data.onOpen;
            const showImpl = !!data.onOpenImpl;
            const toggleLabel = expanded ? 'Hide default inputs' : 'Show all inputs';
            const actionCls = 'mtlx-node-act mtlx-node-open border text-[10px] leading-none bg-chip border-accent-wash text-accent-fg-strong hover:bg-hover-strong hover:text-accent-fg-bright';
            const hasThumb = !!(data.thumb && data.thumbStore);
            const smallThumb = hasThumb && data.thumbSize === 'small';
            const dotEl = isIface ? (
                <span className="w-2 h-2 rotate-45 flex-none border"
                    style={{ background: 'transparent', borderColor: getNodeColor(data) }} />
            ) : (
                <span className="w-2 h-2 rounded-full flex-none" style={{ background: getNodeColor(data) }} />
            );
            // One line, ellipsis; the full name (and the rename hint) is in the tooltip.
            const nameEl = data.renaming ? (
                <InlineRename data={data} isIface={isIface} />
            ) : (
                <span
                    className={(isIface ? 'italic text-fg-secondary' : 'font-semibold text-fg')
                        + ' mtlx-node-name min-w-0 truncate' + (data.onRenameStart ? ' cursor-text' : '')}
                    title={data.onRenameStart ? data.name + '. Double-click to rename' : data.name}
                    onDoubleClick={(e) => {
                        // Stops React Flow's own node dblclick (open nodegraph); the native
                        // listener is handled by .mtlx-node-name.
                        e.stopPropagation();
                        if (data.onRenameStart) data.onRenameStart();
                    }}
                >
                    {data.name}
                </span>
            );
            // Diagnostics: header badge (icon + count) in the right corner; the border below follows it.
            const iss = data.issues;
            const issErr = !!(iss && iss.errors > 0);
            const issBadge = iss && (iss.errors > 0 || iss.warnings > 0) ? (
                <span data-issue-badge={issErr ? 'error' : 'warning'} title={iss.first}
                    className={'ml-auto flex-none inline-flex items-center gap-0.5 text-[10px] leading-none ' + (issErr ? 'text-error-text' : 'text-warning-text')}>
                    <MtlxIcon name="alert-triangle" className="w-3 h-3" />
                    {issErr ? iss.errors : iss.warnings}
                </span>
            ) : null;
            // Diagnostics bar: a solid strip across the card top with the first message, readable at low zoom.
            const issBar = issBadge ? (
                <div data-issue-bar={issErr ? 'error' : 'warning'} title={iss.first}
                    className={'flex items-center gap-1 px-2 rounded-t-[6px] text-[10px] leading-none font-semibold '
                        + (issErr ? 'bg-error-fill text-on-accent' : 'bg-warning-bg text-warning-text-strong')}
                    style={{ height: 16 }}>
                    <MtlxIcon name="alert-triangle" className="w-3 h-3 flex-none" />
                    <span className="truncate">{iss.first}</span>
                </div>
            ) : null;
            const nameRow = (
                <div className="flex items-center gap-1.5 min-w-0" style={{ height: 18 }}>
                    {dotEl}
                    {nameEl}
                    {issBadge}
                </div>
            );
            // DEFINITION / INTERFACE / OUTPUT, right-aligned on the type row.
            const badgeText = isDef ? 'definition' : (isIface ? (data.kind === 'input' ? 'interface' : 'output') : '');
            const badgeEl = badgeText ? (
                <span className="ml-auto flex-none text-[9px] leading-[10px] text-fg-subtle border border-line-strong border-dashed rounded px-1">
                    {badgeText}
                </span>
            ) : null;
            // Far zoom: a colour constant's whole card takes its colour (CSS reads --mtlx-const-fill).
            let constFill = null;
            if (data.category === 'constant') {
                const cv = (data.allInputs || data.inputs || []).find((i) => i.name === 'value' && !i.connected);
                if (cv) constFill = valueSwatchColor(cv.type, cv.value);
            }
            const subtle = isIface ? 'text-fg-disabled italic' : 'text-fg-subtle';
            return (
                <div
                    title={isDef
                        ? 'Definition ' + data.nodedef + (data.onOpen ? '. Double-click to open its implementation graph' : '')
                        : (data.kind === 'nodegraph' && data.onOpen
                            ? (data.slx ? 'ShadingLanguageX node. Double-click to open its nodegraph'
                                : 'Double-click to open this nodegraph')
                            : undefined)}
                    className={'relative rounded-lg font-mono text-[11px] ' + (issBadge && !selected ? 'border-2 ' : 'border ')
                        + (isIface ? 'border-dashed bg-graph-node-header/70 ' : (isDef ? 'border-dashed bg-graph-node shadow-md ' : 'bg-graph-node shadow-md '))
                        + (selected ? 'border-graph-node-selected ring-1 ring-graph-node-selected/50'
                                    : (issBadge ? (issErr ? 'border-error-border' : 'border-warning-border')
                                        : ((isIface || isDef) ? 'border-graph-node-line-iface' : 'border-graph-node-line')))}
                    data-issue={issBadge ? (issErr ? 'error' : 'warning') : undefined}
                    data-const-fill={constFill ? '1' : undefined}
                    style={constFill ? { width: nodeWidth(data), '--mtlx-const-fill': constFill } : { width: nodeWidth(data) }}>
                    {(showToggle || showEdit || showImpl) && (
                        // Round chips on the right edge, stacked; each grows to the right into a labelled pill
                        // on hover or keyboard focus (CSS in graph-preview.css). The open chips keep
                        // mtlx-node-open so read-only previews stay inert except for them.
                        <div className="mtlx-node-acts absolute -top-2 left-full -ml-2 z-10 flex flex-col items-start gap-1 w-max">
                            {showToggle && (
                                <button
                                    onClick={(e) => { e.stopPropagation(); data.onTogglePorts(); }}
                                    onDoubleClick={(e) => e.stopPropagation()}
                                    title={toggleLabel}
                                    aria-label={toggleLabel}
                                    className={'mtlx-node-act border text-[10px] leading-none '
                                        + (expanded
                                            ? 'bg-accent-fill border-accent-base text-on-accent hover:bg-accent-fill-hover'
                                            : 'bg-chip border-graph-node-line-iface text-fg-secondary hover:bg-hover-strong hover:text-fg')}
                                >
                                    <span className="mtlx-node-act-icon">{expanded ? '−' : '+'}</span>
                                    <span className="mtlx-node-act-label">{toggleLabel}</span>
                                </button>
                            )}
                            {showEdit && (
                                <button
                                    onClick={openScope}
                                    onDoubleClick={openScope}
                                    title={data.viewOnly ? 'Open this nodegraph (view only)' : 'Open this nodegraph'}
                                    aria-label={data.viewOnly ? 'Open nodegraph' : 'Edit nodegraph'}
                                    className={actionCls}
                                >
                                    <span className="mtlx-node-act-icon"><MtlxIcon name={data.viewOnly ? 'eye' : 'pencil'} className="w-2.5 h-2.5" /></span>
                                    <span className="mtlx-node-act-label">{data.viewOnly ? 'Open nodegraph' : 'Edit nodegraph'}</span>
                                </button>
                            )}
                            {showImpl && (
                                <button
                                    onClick={(e) => { e.stopPropagation(); data.onOpenImpl(); }}
                                    onDoubleClick={(e) => { e.stopPropagation(); data.onOpenImpl(); }}
                                    title="Explore the implementation nodegraph (view only)"
                                    aria-label="View implementation"
                                    className={actionCls}
                                >
                                    <span className="mtlx-node-act-icon"><MtlxIcon name="eye" className="w-2.5 h-2.5" /></span>
                                    <span className="mtlx-node-act-label">View implementation</span>
                                </button>
                            )}
                        </div>
                    )}
                    {issBar}
                    {hasThumb && !smallThumb && <NodeThumb thumbKey={data.thumbKey} store={data.thumbStore} isIface={isIface} rowH={thumbRowH(data)} center={!!data.slx} />}
                    {smallThumb ? (
                        // Small preview: it fills the header's full height at the left end, three fixed rows to its right.
                        <div className={'flex border-b leading-tight overflow-hidden ' + (issBar ? '' : 'rounded-t-lg ')
                                + (isIface ? 'border-line/60 border-dashed bg-transparent' : 'border-line bg-graph-node-header/70')}
                            style={{ height: THUMB_SMALL + 1 }}>
                            <NodeThumb thumbKey={data.thumbKey} store={data.thumbStore} isIface={isIface} small />
                            <div className="flex-1 min-w-0 px-2 flex flex-col justify-center gap-0.5 overflow-hidden">
                                {nameRow}
                                <div className={'text-[10px] truncate pl-3.5 ' + subtle} style={{ height: 13 }}>{data.slx ? 'ShadingLanguageX' : data.category}</div>
                                <div className="flex items-center gap-1.5 min-w-0 pl-3.5" style={{ height: 13 }}>
                                    <span className="min-w-0 truncate text-[10px]" style={{ color: data.type ? typeColor(data.type) : undefined }}>{data.type}</span>
                                    {badgeEl}
                                </div>
                            </div>
                        </div>
                    ) : (
                    <div className={'px-2 py-1 border-b leading-tight ' + (hasThumb || issBar ? '' : 'rounded-t-lg ')
                            + (isIface ? 'border-line/60 border-dashed bg-transparent'
                                       : 'border-line bg-graph-node-header/70')}>
                        {nameRow}
                        <div className="flex items-center gap-1.5 min-w-0 pl-3.5" style={{ height: 13 }}>
                            <span className={'min-w-0 truncate text-[10px] ' + subtle}>
                                {data.slx ? 'ShadingLanguageX' : data.category}{data.type ? ' : ' + data.type : ''}
                            </span>
                            {badgeEl}
                        </div>
                    </div>
                    )}
                    <div className="mtlx-node-rows py-0.5">
                        {safePortList(data.inputs, data.id, 'inputs').map((inp) => {
                            const spinOn = !!data.onValueEdit && typeof data.id === 'string' && data.id.indexOf('n:') === 0
                                && (inp.type === 'float' || inp.type === 'integer') && inp.authored !== false;
                            return (
                            <div key={'in:' + inp.name}
                                className={'relative flex items-center gap-1.5 px-2' + (inp.authored === false && !isDef ? ' opacity-50' : '')}
                                style={{ height: 22 }}
                                title={inp.authored === false ? (isDef ? 'Interface input (default shown)' : 'Not set in the document — nodedef default') : undefined}>
                                <Handle type="target" position={Position.Left} id={'in:' + inp.name}
                                    onDoubleClick={(e) => { e.stopPropagation(); if (data.onPortAdd) data.onPortAdd({ nodeId: data.id, port: inp.name, portType: inp.type, dir: 'in' }); }}
                                    // Occupied handles are click-through so
                                    // drags fall through to the edge-updater
                                    // circle to reconnect/delete the wire.
                                    className={inp.connected ? 'mtlx-handle-connected' : undefined}
                                    style={handleStyle(typeColor(inp.type))} />
                                <span className="text-fg-secondary truncate">{inp.name}</span>
                                {!inp.connected && inp.value !== '' && (inp.interfacename || inp.nodename || inp.nodegraph ? (
                                    <span className="mtlx-val-text ml-auto text-fg-subtle truncate max-w-[7.5rem] text-right"
                                        title={inp.value}>{inp.value}</span>
                                ) : (
                                    // Literal value: glyph for colours and booleans; authored values in full-strength text.
                                    <span className="ml-auto flex items-center gap-1 min-w-0 max-w-[7.5rem]" title={inp.value}>
                                        <ValueGlyph type={inp.type} value={inp.value} />
                                        {spinOn && spinEdit === inp.name ? (
                                            <SpinValueInput data={data} inp={inp} onDone={() => setSpinEdit(null)} />
                                        ) : spinOn && spinNum(inp.value) !== null ? (
                                            <span data-value-spin={inp.name}
                                                className="mtlx-val-text nodrag nopan select-none cursor-ew-resize truncate text-right text-fg text-[12px]"
                                                title={inp.value + '. Drag to scrub (Shift: fine), double-click to type'}
                                                onPointerDown={(e) => spinPointerDown(e, data, inp)}
                                                onDoubleClick={(e) => { e.stopPropagation(); setSpinEdit(inp.name); }}>{inp.value}</span>
                                        ) : (
                                            <span className={'mtlx-val-text truncate text-right ' + (inp.authored === false ? 'text-fg-subtle' : 'text-fg text-[12px]')}>{inp.value}</span>
                                        )}
                                    </span>
                                ))}
                                {inp.connected && (
                                    <span className="ml-auto text-[9px]" style={{ color: typeColor(inp.type) }}>{inp.type}</span>
                                )}
                            </div>
                            );
                        })}
                        {data.value !== undefined && data.value !== '' && (
                            <div className="mtlx-val-text px-2 text-fg-subtle truncate" style={{ height: 22, lineHeight: '22px' }}
                                title={data.value}>= {data.value}</div>
                        )}
                        {safePortList(data.outputs, data.id, 'outputs').map((out) => (
                            <div key={'out:' + out.name} className="relative flex items-center justify-end gap-1.5 px-2" style={{ height: 22 }}>
                                <span className="text-[9px]" style={{ color: typeColor(out.type) }}>{out.type}</span>
                                <span className="text-fg-secondary truncate">{out.name}</span>
                                <Handle type="source" position={Position.Right} id={'out:' + out.name}
                                    onDoubleClick={(e) => { e.stopPropagation(); if (data.onPortAdd) data.onPortAdd({ nodeId: data.id, port: out.name, portType: out.type, dir: 'out' }); }}
                                    style={handleStyle(typeColor(out.type))} />
                            </div>
                        ))}
                    </div>
                    {data.slx && <SlxNodeCode data={data} />}
                </div>
            );
        }
        // In-place note editor of a backdrop (double-click on its body). Drawn in a NodeToolbar so cards never
        // cover it. Commits on a press outside (the canvas keeps focus, so blur alone is not enough),
        // Ctrl+Enter or blur; Escape cancels, Enter is a new line.
        function BackdropNoteEditor({ id, doc, onDone }) {
            const [draft, setDraft] = React.useState(doc || '');
            const ref = React.useRef(null);
            const done = React.useRef(false);
            const zoom = useStore((s) => s.transform[2]);
            const w = useStore((s) => { const n = s.nodeInternals.get(id); return (n && n.width) || 240; });
            const h = useStore((s) => { const n = s.nodeInternals.get(id); return (n && n.height) || 160; });
            const finish = (text) => { if (done.current) return; done.current = true; onDone(text); };
            const commitRef = React.useRef(null);
            commitRef.current = () => finish(draft);
            React.useEffect(() => {
                const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) commitRef.current(); };
                window.addEventListener('pointerdown', onDown, true);
                return () => window.removeEventListener('pointerdown', onDown, true);
            }, []);
            React.useLayoutEffect(() => {
                const el = ref.current;
                if (!el) return;
                el.style.height = 'auto';
                el.style.height = Math.min(Math.max(el.scrollHeight + 2, 48), Math.max(h - 52, 48)) + 'px';
            }, [draft, h]);
            const stop = (e) => e.stopPropagation();
            return (
                <NodeToolbar isVisible position={Position.Top} align="start" offset={0} style={{ zIndex: 1003 }}>
                    <div style={{ position: 'relative', width: 0, height: 0 }}>
                        <div style={{ position: 'absolute', left: 0, top: 0, transform: 'scale(' + zoom + ')', transformOrigin: 'top left' }}>
                            <textarea ref={ref} autoFocus value={draft} spellCheck={false} placeholder="Note" aria-label="Edit backdrop note"
                                onFocus={(e) => { const n = e.target.value.length; e.target.setSelectionRange(n, n); }}
                                onChange={(e) => setDraft(e.target.value)}
                                onBlur={() => finish(draft)}
                                onMouseDown={stop} onClick={stop} onDoubleClick={stop}
                                onKeyDown={(e) => {
                                    e.stopPropagation();
                                    if (e.key === 'Escape') finish(null);
                                    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) finish(draft);
                                }}
                                className="nodrag nopan nowheel block font-mono text-[10px] text-fg bg-surface-sunken border border-line-strong rounded px-1 py-0.5 resize-none focus:outline-none"
                                style={{ position: 'absolute', left: 4, top: 43, width: Math.max(w - 8, 80), boxSizing: 'border-box' }} />
                        </div>
                    </div>
                </NodeToolbar>
            );
        }
        // A <backdrop> box drawn as a sibling of the node cards. Only the header and the resize corner take
        // the pointer (see .react-flow__node-backdrop in graph-app.jsx); a click on the body selects it via
        // the pane click. data.api is a ref to the editor's backdrop actions; without it the box is read-only.
        function BackdropNode({ id, data, selected }) {
            const T = window.MtlxTheme;
            const ro = !data.api;
            const act = () => (data.api && data.api.current) || {};
            const hl = data.hl;
            // `uicolor` tints over the theme surfaces, so the text keeps its contrast in every theme.
            const tint = (a) => (data.color ? { backgroundImage: 'linear-gradient(' + backdropsCssColor(data.color, a) + ', ' + backdropsCssColor(data.color, a) + ')' } : null);
            // The dot is the type marker, like every card's: it never takes the backdrop's own colour.
            const dotEl = <span className="w-2 h-2 rounded-full flex-none bg-fg-faint" />;
            const edge = data.color && !selected ? { borderColor: backdropsCssColor(data.color, 0.7) } : null;
            const renameData = {
                name: data.name,
                renameIssueFor: (d) => (d !== data.name && act().renameIssue ? act().renameIssue(data.name, d) : null),
                onRenameCommit: (d) => {
                    const bad = d !== data.name && act().renameIssue && act().renameIssue(data.name, d);
                    if (bad) act().cancelRename(); else act().commitRename(data.name, d);
                },
                onRenameCancel: () => act().cancelRename(),
            };
            // Member count, always at the right end of the header row (a button that selects them when editable).
            const countText = data.count + (data.count === 1 ? ' node' : ' nodes');
            const countEl = ro ? (
                <span className="flex-none text-[10px] text-fg-subtle">{countText}</span>
            ) : (
                <button type="button" className="nodrag flex-none text-[10px] text-fg-subtle hover:text-fg"
                    aria-label={'Select the ' + countText + ' in ' + data.name} title="Select the nodes in this backdrop"
                    onClick={(e) => { e.stopPropagation(); act().selectContents(data.name); }}
                    onDoubleClick={(e) => e.stopPropagation()}>{countText}</button>
            );
            // Same corner chips as the node cards: stacked at the top-right corner, each widening into a
            // labelled pill on hover (graph-preview.css).
            const chipCls = 'mtlx-node-act border text-[10px] leading-none bg-chip border-graph-node-line-iface text-fg-secondary hover:bg-hover-strong hover:text-fg';
            const chip = (label, icon, onClick) => (
                <button type="button" className={chipCls} title={label} aria-label={label}
                    onClick={(e) => { e.stopPropagation(); onClick(e); }} onDoubleClick={(e) => e.stopPropagation()}>
                    <span className="mtlx-node-act-icon">{icon}</span>
                    <span className="mtlx-node-act-label">{label}</span>
                </button>
            );
            // A backdrop sits below the wire layer, so its chips live in a NodeToolbar (drawn above the
            // whole viewport), scaled by the zoom to match the card chips, overlapping the corner by 8px.
            const zoom = useStore((s) => s.transform[2]);
            // Only Minimize/Expand, like the cards' single-purpose chips: rename is a double-click on the
            // name and the other actions are on right-click.
            const acts = (ro || data.locked) ? null : (
                <NodeToolbar isVisible position={Position.Right} align="start" offset={-8 * zoom}
                    style={{ zIndex: 1002 }}>
                    <div className="mtlx-node-acts nodrag flex flex-col items-start gap-1 w-max"
                        style={{ transform: 'translateY(' + (-8 * zoom) + 'px) scale(' + zoom + ')', transformOrigin: 'top left' }}>
                        {!data.locked && chip(data.minimized ? 'Expand' : 'Minimize',
                            <MtlxIcon name={data.minimized ? 'chevron-down' : 'chevron-up'} className="w-2.5 h-2.5" />,
                            () => act().toggleMinimized(data.name))}
                    </div>
                </NodeToolbar>
            );
            const frame = hl === 'target' ? { borderColor: T.var('graph-node-selected') }
                : hl === 'leaving' ? { borderStyle: 'dashed', borderColor: T.var('graph-node-line-iface') } : null;
            if (data.minimized) {
                const names = Array.isArray(data.members) ? data.members : [];
                const tip = [data.doc, names.length ? 'Hidden: ' + names.join(', ') : ''].filter(Boolean).join('\n');
                // Anchors only: the dashed wires show where they attach, a dot on the edge read as a stray mark.
                const hs = Object.assign({}, handleStyle(T.var('graph-node-line-iface')), { opacity: 0 });
                return (
                    <div className={'mtlx-bd-header relative rounded-lg border font-mono text-[11px] select-none '
                            + (selected ? 'border-graph-node-selected ring-1 ring-graph-node-selected/50' : 'border-graph-node-line')}
                        title={tip || undefined} data-bd-peek={data.peek || undefined}
                        style={Object.assign({ width: '100%', height: '100%', boxSizing: 'border-box', pointerEvents: 'auto', cursor: data.locked || ro ? 'default' : 'grab', background: T.rgba('graph-node', 0.9) }, edge,
                            // A selected hidden member (graph-app bdPeek): a steady glow, brighter while its flash runs.
                            data.peek ? { borderColor: T.var('graph-node-selected'), boxShadow: '0 0 0 ' + (hl === 'target' ? 4 : 2) + 'px ' + T.rgba('graph-node-selected', hl === 'target' ? 0.45 : 0.3) } : null)}
                        onClick={ro ? undefined : (e) => act().select && act().select(e, data.name)}
                        onDoubleClick={ro || data.locked ? undefined : (e) => { e.stopPropagation(); act().toggleMinimized(data.name); }}>
                        <div className="h-full box-border overflow-hidden px-2 pt-1 bg-graph-node-header/70 rounded-[7px] leading-tight" style={tint(0.28) || undefined}>
                            <div className="flex items-center gap-1.5 min-w-0" style={{ height: 18 }}>
                                {dotEl}
                                {data.editing ? (
                                    <InlineRename data={renameData} isIface={false} />
                                ) : (
                                    <span className="font-semibold text-fg mtlx-node-name min-w-0 truncate" title={data.name}>{data.name}</span>
                                )}
                                {/* The node-list hover chip: graph-app sets data-hover-peek here, CSS shows it with the name. */}
                                <span data-bd-hover-slot="" aria-hidden="true" className="min-w-0 items-center gap-1 px-1.5 rounded-full bg-selection/20 text-accent-fg-strong text-[10px]"
                                    style={{ display: 'none', maxWidth: '60%', height: 14, flexShrink: 1 }}>
                                    <MtlxIcon name="arrow-right" className="w-2.5 h-2.5 flex-none" />
                                </span>
                                <span className="flex-1" />
                                {countEl}
                            </div>
                            <div className="min-w-0 truncate pl-3.5 text-[10px] text-fg-subtle" style={{ height: 13 }}>backdrop</div>
                        </div>
                        {/* Minimized = the header alone; crossing wires attach to its edges, the note is in the tooltip. */}
                        <Handle type="target" position={Position.Left} id="bd-in" isConnectable={false} style={hs} />
                        <Handle type="source" position={Position.Right} id="bd-out" isConnectable={false} style={hs} />
                        {acts}
                    </div>
                );
            }
            return (
                <div className={'relative rounded-lg border font-mono text-[11px] '
                        + (selected ? 'border-graph-node-selected ring-1 ring-graph-node-selected/50' : 'border-graph-node-line')}
                    style={Object.assign({
                        width: '100%', height: '100%', boxSizing: 'border-box', pointerEvents: 'none',
                        background: T.rgba('graph-node', hl === 'target' ? 0.4 : 0.22),
                    }, tint(0.1), edge, frame)}>
                    <div className="mtlx-bd-header px-2 py-1 border-b border-line bg-graph-node-header/70 rounded-t-lg leading-tight select-none"
                        style={Object.assign(ro ? {} : { pointerEvents: 'auto', cursor: data.locked ? 'default' : 'grab' }, tint(0.28))}
                        onClick={ro ? undefined : (e) => act().select && act().select(e, data.name)}>
                        <div className="flex items-center gap-1.5 min-w-0" style={{ height: 18 }}>
                            {dotEl}
                            {data.editing ? (
                                <InlineRename data={renameData} isIface={false} />
                            ) : (
                                <span className={'font-semibold text-fg mtlx-node-name min-w-0 truncate' + (data.locked || ro ? '' : ' cursor-text')}
                                    title={data.locked || ro ? data.name : data.name + '. Double-click to rename'}
                                    onDoubleClick={(e) => { e.stopPropagation(); if (!ro && !data.locked) act().startRename(data.name); }}>{data.name}</span>
                            )}
                            <span className="flex-1" />
                            {countEl}
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0 pl-3.5" style={{ height: 13 }}>
                            <span className="min-w-0 truncate text-[10px] text-fg-subtle">backdrop</span>
                        </div>
                    </div>
                    {acts}
                    {data.noteEditing && !ro && !data.locked && (
                        <BackdropNoteEditor id={id} doc={data.doc} onDone={(text) => act().finishNote(data.name, text)} />
                    )}
                    {data.doc ? (
                        <div className="px-2 pt-1 overflow-hidden text-[10px] text-fg-subtle"
                            style={{ whiteSpace: 'pre-wrap', maxHeight: 'calc(100% - 48px)' }}>{data.doc}</div>
                    ) : null}
                    {!ro && !data.locked && NodeResizeControl && (
                        <NodeResizeControl position="bottom-right" minWidth={120} minHeight={64}
                            className="mtlx-bd-resize nodrag nopan" style={{ width: 18, height: 18, background: 'transparent', border: 'none', transform: 'translate(-100%, -100%)', pointerEvents: 'auto' }}
                            onResizeEnd={(e, p) => act().resizeEnd(data.name, p)}>
                            <svg width="14" height="14" viewBox="0 0 14 14" style={{ position: 'absolute', right: 3, bottom: 3, cursor: 'nwse-resize' }} aria-label="Resize backdrop">
                                <path d="M12 4L4 12M12 8L8 12" stroke={T.var('graph-node-line-iface')} strokeWidth="1.5" strokeLinecap="round" fill="none" />
                            </svg>
                        </NodeResizeControl>
                    )}
                </div>
            );
        }

        // Defined ONCE at module scope — React Flow warns (and thrashes) when
        // the nodeTypes object identity changes between renders.
        const NODE_TYPES = { mtlx: MtlxGraphNode, backdrop: BackdropNode };

Object.assign(window, { MtlxGraphNode, BackdropNode, NODE_TYPES, GraphZoomLevel, GRAPH_ZOOM_LEVELS });
