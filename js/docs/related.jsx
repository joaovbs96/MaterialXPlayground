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

        // items: [{lib, group, name, line, kind, n?}]; jsonData resolves each to a sidebar
        // entry; onOpen(sel) selects it like a sidebar click. Entries without a line are name-only links.
        function DocsRelatedStrip({ items, jsonData, onOpen }) {
            const cards = (items || []).filter((r) => jsonData && jsonData[r.lib] && jsonData[r.lib][r.group] && jsonData[r.lib][r.group][r.name]);
            if (!cards.length) return null;
            return (
                <div role="group" aria-label="Related nodes">
                    <DocsSectionHeading>Related nodes</DocsSectionHeading>
                    <div className="space-y-5">
                        {RELATED_GROUPS.map(([kind, label]) => {
                            const group = cards.filter((r) => r.kind === kind);
                            if (!group.length) return null;
                            const described = group.filter((r) => (r.line || '').trim());
                            const bare = group.filter((r) => !(r.line || '').trim());
                            return (
                                <div key={kind}>
                                    <h4 className="text-sm font-medium text-fg-muted mb-2">{label}</h4>
                                    {described.length > 0 && <div className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]">
                                        {described.map((r) => {
                                            const sel = { lib: r.lib, group: r.group, name: r.name, info: jsonData[r.lib][r.group][r.name] };
                                            const why = kind === 'often' && r.n ? label + ' in ' + r.n + ' example materials' : label;
                                            return (
                                                <a key={r.lib + '/' + r.group + '/' + r.name}
                                                    href={selToHash(sel)}
                                                    onClick={(e) => { e.preventDefault(); onOpen(sel); }}
                                                    title={why + ': ' + r.lib + '/' + r.group}
                                                    className="block min-w-0 rounded-lg border border-line bg-surface-sunken/40 px-3 py-2 hover:border-line-strong hover:bg-hover transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-focus">
                                                    <span className="block font-mono text-xs text-accent-fg break-words">{r.name}</span>
                                                    <span className="block mt-1 text-xs leading-4 text-fg-muted"><RelatedLine text={r.line} /></span>
                                                </a>
                                            );
                                        })}
                                    </div>}
                                    {bare.length > 0 && (
                                        <div className={'flex flex-wrap gap-x-5 gap-y-1.5' + (described.length ? ' mt-3' : '')}>
                                            {bare.map((r) => {
                                                const sel = { lib: r.lib, group: r.group, name: r.name, info: jsonData[r.lib][r.group][r.name] };
                                                return (
                                                    <a key={r.lib + '/' + r.group + '/' + r.name} href={selToHash(sel)}
                                                        onClick={(e) => { e.preventDefault(); onOpen(sel); }}
                                                        title={label + ': ' + r.lib + '/' + r.group}
                                                        className="min-w-0 font-mono text-xs text-accent-fg hover:underline [overflow-wrap:anywhere] rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-focus">{r.name}</a>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
            );
        }

        // ---- public API ----
        Object.assign(window, { DocsRelatedStrip });
