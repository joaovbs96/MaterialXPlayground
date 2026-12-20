// js/shared/code-block.jsx: MtlxCodeBlock, the read-only code viewer: highlight.js
// colouring through the code-syntax theme tokens, line numbers, a focus line,
// wrap, copy and download. Loaded as text/babel; exports onto window below.

        // highlight.js is lazy: the xmlHighlight bundle (js/shell.jsx VIEW_DEPS)
        // carries the core build, whose common languages include c and cpp.
        const useHljsReady = () => {
            const [ready, setReady] = React.useState(() => !!window.hljs);
            React.useEffect(() => {
                if (ready || !window.mtlxLoadViewDeps) return undefined;
                let cancelled = false;
                window.mtlxLoadViewDeps('xmlHighlight').then(() => { if (!cancelled) setReady(!!window.hljs); }, () => { /* plain text */ });
                return () => { cancelled = true; };
            }, [ready]);
            return ready;
        };

        const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

        // Splits highlight.js HTML into per-line HTML, closing the spans still
        // open at each newline and reopening them on the next line.
        const splitHighlightedLines = (html) => {
            const lines = [];
            const open = [];
            let cur = '';
            const re = /(<span[^>]*>)|(<\/span>)|(\n)|([^<\n]+)/g;
            let m;
            while ((m = re.exec(html))) {
                if (m[1]) { open.push(m[1]); cur += m[1]; }
                else if (m[2]) { open.pop(); cur += m[2]; }
                else if (m[3]) { cur += '</span>'.repeat(open.length); lines.push(cur); cur = open.join(''); }
                else cur += m[4];
            }
            lines.push(cur);
            return lines;
        };

        const CODE_BLOCK_BTN = 'h-6 inline-flex items-center gap-1 text-[11px] px-2 rounded border transition-colors bg-control/80 border-line-strong text-fg-secondary hover:bg-hover/80';

        // code: text; language: a highlight.js id ('xml', 'c', 'cpp'), or null for
        // plain text; filename: Download's name (no button without it); focusLine:
        // 1-based line to mark and scroll to; toolbar: extra controls on the left;
        // frameless: no own border or rounding, for hosts that are the frame.
        function MtlxCodeBlock({ code, language, filename, focusLine, toolbar, maxHeight = '28rem', frameless = false }) {
            const hlReady = useHljsReady();
            const [wrap, setWrap] = React.useState(false);
            const [copied, setCopied] = React.useState(false);
            const scrollRef = React.useRef(null);
            const lines = React.useMemo(() => {
                const text = String(code || '').replace(/\r\n/g, '\n').replace(/\n$/, '');
                let html = null;
                if (language && hlReady && window.hljs && window.hljs.getLanguage && window.hljs.getLanguage(language)) {
                    try { html = window.hljs.highlight(text, { language, ignoreIllegals: true }).value; } catch (e) { html = null; }
                }
                return splitHighlightedLines(html != null ? html : escapeHtml(text));
            }, [code, language, hlReady]);
            React.useEffect(() => {
                const box = scrollRef.current;
                if (!box || !focusLine) return;
                const row = box.querySelector('[data-line="' + focusLine + '"]');
                if (row) box.scrollTop = Math.max(0, row.offsetTop - box.clientHeight / 3);
            }, [focusLine, lines]);
            const copy = async () => {
                if (!(await copyTextToClipboard(String(code || '')))) return;
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
            };
            const download = () => downloadBlob(new Blob([String(code || '')], { type: 'text/plain' }), filename);
            const digits = String(lines.length).length;
            return (
                <div className={(frameless ? '' : 'rounded-xl border border-line ') + 'bg-code-block-bg overflow-hidden'}>
                    <div className="flex items-center gap-2 flex-wrap px-3 py-1.5 border-b border-line bg-chrome/70">
                        <div className="flex items-center gap-2 flex-wrap min-w-0 flex-1">{toolbar}</div>
                        <button type="button" onClick={() => setWrap((v) => !v)} aria-pressed={wrap} title="Wrap long lines"
                            className={CODE_BLOCK_BTN + (wrap ? ' text-accent-fg-strong border-accent-base' : '')}>
                            Wrap
                        </button>
                        <button type="button" onClick={copy} title="Copy the code to the clipboard"
                            className={CODE_BLOCK_BTN + (copied ? ' bg-success-fill/70 border-success-hue text-on-accent' : '')}>
                            <MtlxIcon name={copied ? 'copy-check' : 'copy'} className="w-3.5 h-3.5" />
                            {copied ? 'Copied' : 'Copy'}
                        </button>
                        {filename && (
                            <button type="button" onClick={download} title={'Download ' + filename} className={CODE_BLOCK_BTN}>
                                <MtlxIcon name="download" className="w-3.5 h-3.5" />
                                Download
                            </button>
                        )}
                    </div>
                    <div ref={scrollRef} className="relative overflow-auto custom-scrollbar py-2" style={{ maxHeight }}>
                        <div className={'font-mono text-[12px] leading-[18px] ' + (wrap ? '' : 'w-max min-w-full')}>
                            {lines.map((html, i) => (
                                <div key={i} data-line={i + 1}
                                    className={'flex ' + (focusLine === i + 1 ? 'bg-selection/20' : '')}>
                                    <span aria-hidden="true" className="sticky left-0 shrink-0 select-none text-right pr-3 pl-3 text-fg-faint bg-code-block-bg"
                                        style={{ minWidth: (digits + 2) + 'ch' }}>{i + 1}</span>
                                    <code className={'hljs pr-4 ' + (wrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre')}
                                        dangerouslySetInnerHTML={{ __html: html || ' ' }} />
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            );
        }

        // ---- public API ----
        Object.assign(window, { MtlxCodeBlock, splitHighlightedLines });
