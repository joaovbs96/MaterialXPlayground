// related.jsx: the node page's Related strip, small cards read off the
// build-time js/gen/nodelib-related.json (scripts/lib/related-nodes.mjs).
// Loaded as text/babel; exports onto window below.

        // `code` spans in a one-line description, as inline code.
        const RelatedLine = ({ text }) => String(text).split(/(`[^`]+`)/).map((part, i) => (
            /^`[^`]+`$/.test(part)
                ? <code key={i} className="font-mono text-fg-soft">{part.slice(1, -1)}</code>
                : <React.Fragment key={i}>{part}</React.Fragment>
        ));

        // Reason per group, in display order.
        const RELATED_GROUPS = [
            ['variant', '2D/3D variant'],
            ['family', 'Same family'],
            ['nearby', 'Nearby in the specification'],
            ['often', 'Often connected'],
            ['usedwith', 'Used with'],
            ['translates', 'Translates to/from'],
        ];

        // items: [{lib, group, name, line, kind, n?}]; jsonData resolves each to a
        // sidebar entry; onOpen(sel) selects it like a sidebar click.
        function DocsRelatedStrip({ items, jsonData, onOpen }) {
            const cards = (items || []).filter((r) => jsonData && jsonData[r.lib] && jsonData[r.lib][r.group] && jsonData[r.lib][r.group][r.name]);
            if (!cards.length) return null;
            return (
                <div className="mt-8 pt-6 border-t border-line" role="group" aria-label="Related nodes">
                    <h4 className="text-[11px] font-medium text-fg-subtle mb-3">Related</h4>
                    <div className="space-y-3">
                        {RELATED_GROUPS.map(([kind, label]) => {
                            const group = cards.filter((r) => r.kind === kind);
                            if (!group.length) return null;
                            return (
                                <div key={kind}>
                                    <div className="text-[11px] text-fg-subtle mb-1.5">{label}</div>
                                    <div className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]">
                                        {group.map((r) => {
                                            const sel = { lib: r.lib, group: r.group, name: r.name, info: jsonData[r.lib][r.group][r.name] };
                                            const why = kind === 'often' && r.n ? label + ' in ' + r.n + ' example materials' : label;
                                            return (
                                                <a key={r.lib + '/' + r.group + '/' + r.name}
                                                    href={selToHash(sel)}
                                                    onClick={(e) => { e.preventDefault(); onOpen(sel); }}
                                                    title={why + ': ' + r.lib + '/' + r.group}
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
                        })}
                    </div>
                </div>
            );
        }

        // ---- public API ----
        Object.assign(window, { DocsRelatedStrip });
