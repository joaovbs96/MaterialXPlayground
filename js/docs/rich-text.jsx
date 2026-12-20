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
        // a RegExp with ONE capture group (see codeWordsRegExp below).
        const DocsCodeWords = React.createContext(null);
        const codeWordsRegExp = (names) => {
            const esc = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length);
            return esc.length ? new RegExp('(?<![A-Za-z0-9_])(' + esc.join('|') + ')(?![A-Za-z0-9_])') : null;
        };
        const styleCodeWords = (text, kp, words) => {
            if (!words) return [<React.Fragment key={kp}>{text}</React.Fragment>];
            return text.split(words).map((part, i) => (i % 2
                ? <code key={kp + 'w' + i} className={IDENT}>{part}</code>
                : (part ? <React.Fragment key={kp + 'x' + i}>{part}</React.Fragment> : null)));
        };
        const styleInlinePlain = (text, kp, words) => {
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
                return <React.Fragment key={kp + 't' + i}>{styleCodeWords(part, kp + 't' + i + '-', words)}</React.Fragment>;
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
        const styleInline = (text, kp, words) => {
            const src = String(text);
            const out = [];
            let last = 0, m, i = 0;
            DOC_LINK_RE.lastIndex = 0;
            while ((m = DOC_LINK_RE.exec(src)) !== null) {
                if (m.index > last) out.push(...styleInlinePlain(src.slice(last, m.index), kp + 'p' + i + '-', words));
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
            if (last < src.length) out.push(...styleInlinePlain(src.slice(last), kp + 'e-', words));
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
                            return <Tag key={i}>{styleInline(supSub[2], 'ss' + i + '-', words)}</Tag>;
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
                        return <span key={i}>{styleInline(part, i + '-', words)}</span>;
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

        const RichBlocks = React.memo(function RichBlocks({ text, refs, className }) {
            if (!text) return null;
            return (
                <div className={className}>
                    {splitRichBlocks(text).map((block, i) => {
                        if (typeof block !== 'string') {
                            return (
                                <pre key={i} className={CODE_BLOCK_CLASS + ' mb-3 whitespace-pre-wrap break-normal [overflow-wrap:anywhere]'}>{block.code}</pre>
                            );
                        }
                        const h = block.match(SUBHEADING_RE);
                        if (h) {
                            return (
                                <h4 key={i} className="text-xs font-medium text-fg mt-5 mb-2">
                                    {h[1]}
                                </h4>
                            );
                        }
                        return (
                            <p key={i} className="text-sm leading-6 text-fg-muted mb-3">
                                <MathText text={block} refs={refs} />
                            </p>
                        );
                    })}
                </div>
            );
        });

        // ---- public API ----
        // styleInlinePlain/styleInline/openDocLink have no consumers
        // outside this file (repo-wide grep checked) — used internally
        // only, so they're omitted from the export below.
        Object.assign(window, {
            MathText, RichBlocks, DocsCodeWords, codeWordsRegExp,
        });
