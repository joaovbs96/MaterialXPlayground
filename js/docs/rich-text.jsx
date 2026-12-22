// rich-text.jsx — inline markdown/math rendering for node prose: KaTeX
// math spans, footnote refs, cross-reference chips, and paragraph/
// sub-heading blocks. Loaded as text/babel, so each file runs in its
// own function scope — the public API is exported onto window below.

        // $inline$/$$display$$ math and [^footnote] refs render via KaTeX (raw text on failure).
        // Raw <sup>/<sub> HTML (e.g. "m<sup>−1</sup>") is captured so the angle-token styler
        // skips it; markdown links are captured whole so [`name`](url) stays one link.
        const RICH_SPLIT_RE = /(\$\$[^$]+\$\$|\$[^$\n]+\$|\[\^[^\]\s]+\]|<sup>[^<]*<\/sup>|<sub>[^<]*<\/sub>|\[[^\]^][^\]]*\]\(https?:[^)\s]+\)|`[^`\n]+`)/g;
        const FOOTNOTE_RE = /^\[\^([^\]\s]+)\]$/;

        // Plain-prose styling: vectors like [0.001, 0.001, 0.01] and
        // <nodename> tokens render in monospace. Vector needs >=2
        // comma-sep numbers; token must start with a letter ("a < b" is safe).
        const INLINE_STYLE_RE = /(\[\s*[+-]?\d[\d.eE+-]*(?:\s*,\s*[+-]?\d[\d.eE+-]*)+\s*\]|<[A-Za-z_][\w.:-]*>)/g;
        const MONO = 'font-mono text-[0.9em] bg-code-inline-bg/50 border border-line rounded px-1 py-px';
        // Code identifiers (spec code spans, port names): the font and colour
        // of the numeric range chips, without the chip box.
        const IDENT = 'font-mono text-[0.9em] text-code-inline-fg';
        // Port names of the open node to style as code in its prose: null, or
        // a RegExp from codeWordsRegExp below, applied with splitCodeWords.
        const DocsCodeWords = React.createContext(null);
        const codeWordsRegExp = (names) => {
            const esc = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length);
            return esc.length ? new RegExp('(' + esc.join('|') + ')(?![A-Za-z0-9_])', 'g') : null;
        };
        // text.split(words), skipping matches right after a word character (no lookbehind:
        // a syntax error before Safari 16.4). Odd indices are the matched names.
        const splitCodeWords = (text, words) => {
            const out = [];
            let last = 0;
            let m;
            words.lastIndex = 0;
            while ((m = words.exec(text))) {
                if (m.index > 0 && /[A-Za-z0-9_]/.test(text[m.index - 1])) { words.lastIndex = m.index + 1; continue; }
                out.push(text.slice(last, m.index), m[1]);
                last = words.lastIndex;
            }
            out.push(text.slice(last));
            return out;
        };
        // Spec terms (js/docs/glossary.js): true where prose gets the dotted
        // underline + tooltip, or {only: Set(ids)} to mark just those. `gloss`
        // ({seen, only}) keeps it to the first occurrence in the block.
        const DocsGlossary = React.createContext(false);
        const GLOSSARY_TIP_W = 288;
        function GlossaryTerm({ term, children }) {
            const ref = React.useRef(null);
            const [pos, setPos] = React.useState(null);
            const tipId = React.useId();
            const G = window.MtlxDocsGlossary;
            const t = typeof term === 'string' ? (G && G.byId[term]) : term;
            React.useEffect(() => {
                if (!pos) return undefined;
                const hide = () => setPos(null);
                window.addEventListener('scroll', hide, true);
                window.addEventListener('resize', hide);
                return () => { window.removeEventListener('scroll', hide, true); window.removeEventListener('resize', hide); };
            }, [pos]);
            if (!t) return <React.Fragment>{children}</React.Fragment>;
            const show = () => {
                const r = ref.current && ref.current.getBoundingClientRect();
                if (!r) return;
                const below = r.bottom + 200 < window.innerHeight;
                setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - GLOSSARY_TIP_W - 8)), top: below ? r.bottom + 6 : r.top - 6, below });
            };
            const hide = () => setPos(null);
            return (
                <React.Fragment>
                    <span ref={ref} tabIndex={0} data-glossary-term="" aria-describedby={pos ? tipId : undefined}
                        onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}
                        onKeyDown={(e) => { if (e.key === 'Escape') hide(); }}
                        className="underline decoration-dotted decoration-fg-subtle underline-offset-[3px] cursor-help rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-focus">
                        {children}
                    </span>
                    {pos && ReactDOM.createPortal(
                        <span role="tooltip" id={tipId}
                            style={{ position: 'fixed', left: pos.left, top: pos.top, width: GLOSSARY_TIP_W, transform: pos.below ? undefined : 'translateY(-100%)' }}
                            className="z-[70] rounded border border-line-strong bg-surface-raised shadow-xl px-2.5 py-2 text-[12px] leading-[18px] text-fg-secondary font-sans font-normal not-italic text-left pointer-events-none">
                            <span className="block font-medium text-fg">{t.label}</span>
                            {t.def}
                            <span className="block mt-1 text-[11px] text-fg-subtle">{t.cite}</span>
                        </span>,
                        document.body
                    )}
                </React.Fragment>
            );
        }
        const glossarize = (text, kp, gloss) => {
            const G = window.MtlxDocsGlossary;
            if (!gloss || !G) return text;
            const parts = text.split(G.PROSE_RE);
            if (parts.length === 1) return text;
            return parts.map((part, i) => {
                if (!(i % 2)) return part ? <React.Fragment key={kp + 'g' + i}>{part}</React.Fragment> : null;
                const term = G.termFor(part);
                if (!term || gloss.seen.has(term.id) || (gloss.only && !gloss.only.has(term.id))) return <React.Fragment key={kp + 'g' + i}>{part}</React.Fragment>;
                gloss.seen.add(term.id);
                return <GlossaryTerm key={kp + 'g' + i} term={term}>{part}</GlossaryTerm>;
            });
        };
        const styleCodeWords = (text, kp, words, gloss) => {
            if (!words) return [<React.Fragment key={kp}>{glossarize(text, kp, gloss)}</React.Fragment>];
            return splitCodeWords(text, words).map((part, i) => (i % 2
                ? <code key={kp + 'w' + i} className={IDENT}>{part}</code>
                : (part ? <React.Fragment key={kp + 'x' + i}>{glossarize(part, kp + 'x' + i + '-', gloss)}</React.Fragment> : null)));
        };
        const styleInlinePlain = (text, kp, words, gloss) => {
            const parts = String(text).split(INLINE_STYLE_RE);
            return parts.map((part, i) => {
                if (!part) return null;
                if (part[0] === '[' && part[part.length - 1] === ']') {
                    return <code key={kp + 'v' + i} className={MONO + ' text-code-inline-fg'}>{part}</code>;
                }
                if (part[0] === '<' && part[part.length - 1] === '>') {
                    // Cross-reference: <nodename> tokens that match a loaded
                    // node navigate to it in-app; unknown tokens (ports,
                    // placeholders like <geomname>) stay plain chips.
                    const inner = part.slice(1, -1);
                    const idx = window.__mtlxNodeIndex;
                    const key = /^[A-Za-z0-9_-]+$/.test(inner) ? inner.replace(/[-_]/g, '').toLowerCase() : null;
                    if (key && idx && idx[key]) {
                        return (
                            <code
                                key={kp + 'n' + i}
                                onClick={() => window.dispatchEvent(new CustomEvent('mtlx-open-node', { detail: { key } }))}
                                title={'Open node: ' + idx[key].name}
                                className={MONO + ' text-accent-fg-strong underline decoration-accent-wash/40 cursor-pointer hover:text-accent-fg-bright'}
                            >{part}</code>
                        );
                    }
                    return <code key={kp + 'n' + i} className={MONO + ' text-accent-fg-strong'}>{part}</code>;
                }
                return <React.Fragment key={kp + 't' + i}>{styleCodeWords(part, kp + 't' + i + '-', words, gloss)}</React.Fragment>;
            });
        };
        // Markdown links [text](https://...): a spec's #node-... anchor
        // opens the node in-app (via mtlx-open-node) when known;
        // anything else opens the official page in a new tab.
        const DOC_LINK_RE = /\[([^\]^][^\]]*)\]\((https?:[^)\s]+)\)/g;
        const SPEC_NODE_ANCHOR_RE = /documents\/Specification\/[^#)\s]*#(node-[A-Za-z0-9_-]+)/;
        const openDocLink = (url) => {
            const m = url.match(SPEC_NODE_ANCHOR_RE);
            if (m) {
                // Anchor conventions vary (hyphenated vs squashed); normalize
                // both sides by dropping separators and let the App resolve it.
                const key = m[1].slice(5).replace(/[-_]/g, '').toLowerCase();
                window.dispatchEvent(new CustomEvent('mtlx-open-node', { detail: { key, url } }));
                return;
            }
            window.open(url, '_blank', 'noopener');
        };
        // Link text keeps its code spans styled as code.
        const linkLabel = (label, kp) => label.split(/(`[^`\n]+`)/).map((p, i) => (i % 2
            ? <code key={kp + i} className={IDENT}>{p.slice(1, -1)}</code>
            : (p ? <React.Fragment key={kp + i}>{p}</React.Fragment> : null)));
        const styleInline = (text, kp, words, gloss) => {
            const src = String(text);
            const out = [];
            let last = 0, m, i = 0;
            DOC_LINK_RE.lastIndex = 0;
            while ((m = DOC_LINK_RE.exec(src)) !== null) {
                if (m.index > last) out.push(...styleInlinePlain(src.slice(last, m.index), kp + 'p' + i + '-', words, gloss));
                const url = m[2];
                out.push(
                    <a
                        key={kp + 'l' + i}
                        href={url}
                        onClick={(e) => { e.preventDefault(); openDocLink(url); }}
                        className="text-accent-fg hover:text-accent-fg-strong underline decoration-accent-wash/40 cursor-pointer"
                        title={url}
                    >{linkLabel(m[1], kp + 'l' + i + '-')}</a>
                );
                last = m.index + m[0].length;
                i++;
            }
            if (last < src.length) out.push(...styleInlinePlain(src.slice(last), kp + 'e-', words, gloss));
            return out;
        };

        // Cache: renderToString is synchronous and re-parses every call,
        // so without it every math span re-renders on every App render
        // (e.g. each keystroke). Never touch it while window.katex is absent.
        const KATEX_CACHE = new Map();
        const renderKatex = (src, displayMode) => {
            const key = (displayMode ? 'D:' : 'I:') + src;
            if (KATEX_CACHE.has(key)) return KATEX_CACHE.get(key);
            let html = null;
            try {
                html = window.katex.renderToString(src, { displayMode, throwOnError: true });
            } catch (err) {
                html = null;
            }
            KATEX_CACHE.set(key, html);
            return html;
        };

        // KaTeX loads via `defer`, so it may not exist on first render
        // (math shows raw until then). One shared module-level poll
        // notifies all useKatexReady() subscribers once it arrives.
        const katexSubs = new Set();
        let katexPollTimer = null;
        const startKatexPoll = () => {
            if (katexPollTimer || window.katex) return;
            katexPollTimer = setInterval(() => {
                if (!window.katex) return;
                clearInterval(katexPollTimer);
                katexPollTimer = null;
                katexSubs.forEach((fn) => fn());
            }, 200);
        };
        function useKatexReady() {
            const [ready, setReady] = React.useState(!!window.katex);
            React.useEffect(() => {
                if (ready) return undefined;
                const onReady = () => setReady(true);
                katexSubs.add(onReady);
                startKatexPoll();
                return () => { katexSubs.delete(onReady); };
            }, [ready]);
            return ready;
        }

        const MathText = React.memo(function MathText({ text, refs }) {
            // Return value unused: subscribing here re-renders MathText
            // once KaTeX loads. Without it, React.memo (props unchanged)
            // would skip that re-render and raw-text spans would stick.
            useKatexReady();
            const words = React.useContext(DocsCodeWords);
            // One block: each spec term is marked at its first occurrence only.
            const glossCtx = React.useContext(DocsGlossary);
            const gloss = glossCtx ? { seen: new Set(), only: glossCtx.only || null } : null;
            if (text == null || text === '') return null;
            const parts = String(text).split(RICH_SPLIT_RE);
            return (
                <React.Fragment>
                    {parts.map((part, i) => {
                        if (!part) return null;

                        // Inline HTML super/subscript from the spec markdown
                        // (e.g. "m<sup>−1</sup>") -> real <sup>/<sub>.
                        const supSub = part.match(/^<(sup|sub)>([^<]*)<\/\1>$/);
                        if (supSub) {
                            const Tag = supSub[1];
                            return <Tag key={i}>{styleInline(supSub[2], 'ss' + i + '-', words, gloss)}</Tag>;
                        }

                        // Spec code span -> code; a lone <nodename> keeps its chip/link.
                        if (part.length > 2 && part[0] === '`' && part[part.length - 1] === '`') {
                            const body = part.slice(1, -1);
                            if (/^<[A-Za-z_][\w.:-]*>$/.test(body)) return <span key={i}>{styleInlinePlain(body, 'cs' + i + '-', null)}</span>;
                            return <code key={i} className={IDENT}>{body}</code>;
                        }

                        // Footnote reference -> superscript link [n]
                        const fn = part.match(FOOTNOTE_RE);
                        if (fn) {
                            const ref = refs && refs[fn[1]];
                            if (ref) {
                                const marker = `[${ref.n}]`;
                                return (
                                    <sup key={i} className="text-accent-fg">
                                        {ref.url ? (
                                            <a href={ref.url} target="_blank" rel="noreferrer"
                                               title={ref.text || fn[1]}
                                               className="hover:underline">{marker}</a>
                                        ) : (
                                            <span title={ref.text || fn[1]}>{marker}</span>
                                        )}
                                    </sup>
                                );
                            }
                            return <span key={i}>{part}</span>; // unknown key: keep raw
                        }

                        // Math span -> KaTeX
                        const isDisplay = part.length > 4 && part.startsWith('$$') && part.endsWith('$$');
                        const isInline = !isDisplay && part.length > 2 && part.startsWith('$') && part.endsWith('$');
                        if ((isDisplay || isInline) && window.katex) {
                            const src = isDisplay ? part.slice(2, -2) : part.slice(1, -1);
                            const html = renderKatex(src, isDisplay);
                            if (html != null) {
                                return <span key={i} dangerouslySetInnerHTML={{ __html: html }} />;
                            }
                            return <span key={i}>{part}</span>; // parse failure: raw text
                        }
                        return <span key={i}>{styleInline(part, i + '-', words, gloss)}</span>;
                    })}
                </React.Fragment>
            );
        });

        // Renders multi-paragraph prose: split on \n\n; a paragraph
        // starting with '#'s becomes a sub-heading; a standalone
        // "$$...$$" paragraph becomes a centered display equation.
        const SUBHEADING_RE = /^#{1,6}\s+(.*)$/;
        // A "```\n...\n```" block (shading-model definitions) is verbatim code,
        // so its own blank lines must not split it into paragraphs.
        const CODE_FENCE_SPLIT_RE = /(```\n[\s\S]*?\n```)/;
        const CODE_BLOCK_CLASS = 'bg-code-block-bg border border-line rounded-[10px] px-3.5 py-3 font-mono text-[12.5px] leading-[18px] text-fg-soft';
        const splitRichBlocks = (text) => {
            if (text.indexOf('```\n') === -1) return text.split('\n\n');
            const out = [];
            text.split(CODE_FENCE_SPLIT_RE).forEach((part) => {
                if (CODE_FENCE_SPLIT_RE.test(part) && part.startsWith('```\n')) out.push({ code: part.slice(4, -4) });
                else part.split('\n\n').forEach((b) => { if (b.trim()) out.push(b); });
            });
            return out;
        };

        // Long code blocks (shading-model definitions) show their first lines with a Show all toggle.
        const CODE_BLOCK_VISIBLE_LINES = 20;
        function DocsCodeBlock({ code }) {
            const [open, setOpen] = React.useState(false);
            const lines = code.split('\n');
            const long = lines.length > CODE_BLOCK_VISIBLE_LINES + 4;
            const shown = long && !open ? lines.slice(0, CODE_BLOCK_VISIBLE_LINES).join('\n') : code;
            return (
                <div className="mb-4 flow-root">
                    <pre className={CODE_BLOCK_CLASS + ' whitespace-pre-wrap break-normal [overflow-wrap:anywhere]'
                        + (long && !open ? ' rounded-b-none border-b-0 [mask-image:linear-gradient(to_bottom,black_70%,transparent)]' : '')}>{shown}</pre>
                    {long && (
                        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
                            className={'flex items-center gap-1 w-full px-3.5 py-1.5 border border-line bg-surface-sunken/60 text-xs font-medium text-accent-fg hover:text-accent-fg-strong hover:bg-hover '
                                + (open ? 'mt-1 rounded-[10px]' : 'rounded-b-[10px]')}>
                            <MtlxIcon name={open ? 'chevron-up' : 'chevron-down'} className="w-3.5 h-3.5" />
                            {open ? 'Show fewer lines' : 'Show all ' + lines.length + ' lines'}
                        </button>
                    )}
                </div>
            );
        }

        // Node page section heading; count is an optional muted number, action a right-aligned control.
        // open/onToggle turn the heading into a disclosure button; headingRef makes it focusable.
        function DocsSectionHeading({ children, count, action, open, onToggle, headingRef }) {
            const label = (
                <React.Fragment>
                    {onToggle && <MtlxIcon name={open ? 'chevron-down' : 'chevron-right'} className="w-4 h-4 self-center text-fg-subtle" />}
                    <span>{children}</span>
                    {count != null && <span className="text-sm font-normal tabular-nums text-fg-subtle">{count}</span>}
                </React.Fragment>
            );
            return (
                <div className={'flex items-center flex-wrap gap-x-3 gap-y-2 pb-2 border-b border-line-subtle ' + (onToggle && !open ? 'mb-0' : 'mb-5')}>
                    <h3 ref={headingRef} tabIndex={headingRef ? -1 : undefined} className="text-lg font-semibold leading-7 text-fg tracking-[-0.01em] rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-fill/60">
                        {onToggle ? (
                            <button type="button" onClick={onToggle} aria-expanded={!!open}
                                className="flex items-baseline gap-2 text-left hover:text-accent-fg-strong focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-fill/60 rounded">
                                {label}
                            </button>
                        ) : <span className="flex items-baseline gap-2">{label}</span>}
                    </h3>
                    {action && <div className="ml-auto">{action}</div>}
                </div>
            );
        }

        const RichBlocks = React.memo(function RichBlocks({ text, refs, className }) {
            if (!text) return null;
            return (
                <div className={className}>
                    {splitRichBlocks(text).map((block, i) => {
                        if (typeof block !== 'string') {
                            return <DocsCodeBlock key={i} code={block.code} />;
                        }
                        const h = block.match(SUBHEADING_RE);
                        if (h) {
                            return (
                                <h4 key={i} className="text-base font-semibold text-fg mt-6 mb-2 first:mt-0">
                                    {h[1]}
                                </h4>
                            );
                        }
                        return (
                            <p key={i} className="max-w-[56rem] text-sm leading-6 text-fg-muted mb-3">
                                <DocsGlossary.Provider value={true}><MathText text={block} refs={refs} /></DocsGlossary.Provider>
                            </p>
                        );
                    })}
                </div>
            );
        });

        // A table is one block: assigns each term to the first cell whose text
        // has it (code spans, links and <chips> skipped). cells: [[key, text]].
        const glossaryCellOwners = (cells) => {
            const G = window.MtlxDocsGlossary;
            const owners = {};
            if (!G) return owners;
            const taken = new Set();
            const re = new RegExp(G.PROSE_RE.source, 'gi');
            cells.forEach(([key, text]) => {
                const plain = String(text || '').replace(/`[^`\n]*`|\[[^\]]*\]\([^)]*\)|<[^>]*>|\$[^$]*\$/g, ' ');
                let m;
                re.lastIndex = 0;
                while ((m = re.exec(plain))) {
                    const t = G.termFor(m[0]);
                    if (t && !taken.has(t.id)) {
                        taken.add(t.id);
                        (owners[key] = owners[key] || new Set()).add(t.id);
                    }
                }
            });
            return owners;
        };

        // ---- public API ----
        // styleInlinePlain/styleInline/openDocLink have no consumers
        // outside this file (repo-wide grep checked) — used internally
        // only, so they're omitted from the export below.
        Object.assign(window, {
            MathText, RichBlocks, DocsCodeBlock, DocsSectionHeading, DocsCodeWords, codeWordsRegExp, splitCodeWords, DocsGlossary, GlossaryTerm, glossaryCellOwners,
        });
