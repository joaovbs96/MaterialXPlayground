// related.jsx: the node page's Related strip, small cards read off the
// build-time js/gen/nodelib-related.json (scripts/lib/related-nodes.mjs).
// Loaded as text/babel; exports onto window below.

        // `code` spans in a one-line description, as inline code.
        const RelatedLine = ({ text }) => String(text).split(/(`[^`]+`)/).map((part, i) => (
            /^`[^`]+`$/.test(part)
                ? <code key={i} className="font-mono text-fg-soft">{part.slice(1, -1)}</code>
                : <React.Fragment key={i}>{part}</React.Fragment>
        ));

        const RELATED_KIND_TITLES = {
            family: 'Same node family',
            variant: 'Variant of this node (dimension or tiling)',
            group: 'Same node group, closely named',
        };

        // items: [{lib, group, name, line, kind}]; jsonData resolves each to a
        // sidebar entry; onOpen(sel) selects it like a sidebar click.
        function DocsRelatedStrip({ items, jsonData, onOpen }) {
            const cards = (items || []).filter((r) => jsonData && jsonData[r.lib] && jsonData[r.lib][r.group] && jsonData[r.lib][r.group][r.name]);
            if (!cards.length) return null;
            return (
                <div className="mb-4" role="group" aria-label="Related nodes">
                    <div className="text-[11px] font-medium text-fg-subtle mb-1.5">Related</div>
                    <div className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]">
                        {cards.map((r) => {
                            const sel = { lib: r.lib, group: r.group, name: r.name, info: jsonData[r.lib][r.group][r.name] };
                            return (
                                <a key={r.lib + '/' + r.group + '/' + r.name}
                                    href={selToHash(sel)}
                                    onClick={(e) => { e.preventDefault(); onOpen(sel); }}
                                    title={(RELATED_KIND_TITLES[r.kind] || '') + ': ' + r.lib + '/' + r.group}
                                    className="block min-w-0 rounded-lg border border-line bg-surface-sunken/40 px-3 py-2 hover:border-line-strong hover:bg-hover transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-focus">
                                    <span className="inline-flex items-center gap-1.5 max-w-full font-mono text-xs text-accent-fg">
                                        <span className="truncate">{r.name}</span>
                                    </span>
                                    {r.line && (
                                        <span className="block mt-0.5 text-[11px] leading-4 text-fg-muted line-clamp-2"><RelatedLine text={r.line} /></span>
                                    )}
                                </a>
                            );
                        })}
                    </div>
                </div>
            );
        }

        // ---- public API ----
        Object.assign(window, { DocsRelatedStrip });
