// impl-matrix.jsx: which shading-language targets ship an <implementation> per nodedef signature.
// Presentational only: rows come pregenerated in js/gen/nodelib-index.json (scripts/build-nodelib.mjs).
// Loaded as text/babel in its own scope; the public API is exported onto window at the bottom.

        // Documentation aid, not a certification tool: renders nothing (rather than
        // throwing) when the expected data is missing; MaterialX calls go through mxSafe.
        const IMPL_TARGET_LABELS = {
            genglsl: 'GLSL', genessl: 'ESSL', genosl: 'OSL', genmdl: 'MDL', genmsl: 'MSL',
        };
        const friendlyTargetLabel = (target) => {
            if (IMPL_TARGET_LABELS[target]) return IMPL_TARGET_LABELS[target];
            const stripped = String(target || '').replace(/^gen/i, '');
            return (stripped || target || '').toUpperCase();
        };

        // props: { nodeName, signature, implRows, allTargets, action, bare }. implRows:
        // pregenerated per-signature array (scripts/build-nodelib.mjs); `signature` picks one
        // row, else all (collapsed if identical); action: right-aligned control; bare: no label.
        function ImplTargetMatrix({ nodeName, signature, implRows, allTargets, action, bare }) {
            if (!nodeName || implRows == null || !implRows.length) return null;

            const bySig = {};
            implRows.forEach((r) => { bySig[r.key] = r; });

            // Deliberately ignores files/graphFile: two rows with the
            // same target sets but different source files still collapse
            // to one row: only the explicit/inherited/missing pattern needs to match.
            const sameImpl = (a, b) => a.graph === b.graph
                && a.targets.length === b.targets.length
                && a.targets.every((t) => b.targets.indexOf(t) !== -1)
                && a.inherited.length === b.inherited.length
                && a.inherited.every((t) => b.inherited.indexOf(t) !== -1);

            let rows;
            if (signature && bySig[signature]) {
                rows = [bySig[signature]];
            } else {
                // Collapse to a single row when every signature shares the
                // exact same implementation set: the common case.
                rows = implRows.length > 1 && implRows.every((r) => sameImpl(r, implRows[0]))
                    ? [implRows[0]] : implRows;
            }

            const targets = allTargets || [];
            const badgeBase = 'px-2 py-0.5 rounded-md border font-mono text-[11px]';
            const anyInherited = !rows.some((r) => r.graph) && rows.some((r) => targets.some((t) => r.targets.indexOf(t) === -1 && r.inherited.indexOf(t) !== -1));

            return (
                <div className={bare ? 'text-xs' : 'mt-3 mb-6 text-xs'}>
                    <div className="flex items-start gap-2 flex-wrap">
                        {!bare && (
                            <span className="text-[11px] font-medium text-fg-subtle pt-0.5">
                                <GlossaryTerm term="implementation">Implementations</GlossaryTerm>:
                            </span>
                        )}
                        <div className="flex flex-col gap-1.5">
                            {rows.map((row, i) => (
                                <div key={row.key || i} className="flex items-center gap-1.5 flex-wrap">
                                    {row.graph ? (
                                        // Feature 1: link to the nodegraph's GitHub
                                        // source when resolved; else fall back to a
                                        // plain span.
                                        implFileUrl(row.graphFile) ? (
                                            <a
                                                href={implFileUrl(row.graphFile)}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                title={'Nodegraph implementation, view source: ' + row.graphFile}
                                                aria-label="View nodegraph implementation source"
                                                className={badgeBase + ' border-info-border/60 bg-info-bg/40 text-info'}
                                            >
                                                Graph (all targets)
                                            </a>
                                        ) : (
                                            <span className={badgeBase + ' border-info-border/60 bg-info-bg/40 text-info'}>
                                                Graph (all targets)
                                            </span>
                                        )
                                    ) : targets.length ? (
                                        targets.map((t) => {
                                            const explicit = row.targets.indexOf(t) !== -1;
                                            const inherited = !explicit && row.inherited.indexOf(t) !== -1;
                                            // Explicit/inherited badges link to source;
                                            // inherited bakes to the GLSL parent's path
                                            // at build time. '–' never links.
                                            const path = (explicit || inherited) && row.files ? row.files[t] : null;
                                            const href = implFileUrl(path);
                                            const badgeClassName = badgeBase + (
                                                explicit
                                                    ? ' border-success-border/60 bg-success-bg/30 text-success'
                                                    : inherited
                                                        ? ' border-success-border/30 border-dashed bg-success-bg/10 text-success/75'
                                                        : ' border-line bg-surface-sunken text-fg-disabled'
                                            );
                                            const badgeChildren = (
                                                <React.Fragment>{explicit || inherited ? '✓' : '–'} {friendlyTargetLabel(t)}</React.Fragment>
                                            );
                                            if (href) {
                                                const title = inherited
                                                    ? 'Inherited from GLSL: no explicit implementation, but MaterialX falls back to the GLSL source at generation time. Source: ' + path
                                                    : t + ', view source: ' + path;
                                                return (
                                                    <a
                                                        key={t}
                                                        href={href}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        title={title}
                                                        aria-label={'View ' + friendlyTargetLabel(t) + ' implementation source'}
                                                        className={badgeClassName}
                                                    >
                                                        {badgeChildren}
                                                    </a>
                                                );
                                            }
                                            return (
                                                <span
                                                    key={t}
                                                    title={
                                                        inherited
                                                            ? 'Inherited from GLSL: no explicit implementation, but MaterialX falls back to the GLSL source at generation time.'
                                                            : t
                                                    }
                                                    className={badgeClassName}
                                                >
                                                    {badgeChildren}
                                                </span>
                                            );
                                        })
                                    ) : (
                                        <span className="text-fg-faint italic">No implementations found.</span>
                                    )}
                                </div>
                            ))}
                        </div>
                        {action && <div className="ml-auto shrink-0">{action}</div>}
                    </div>
                    {anyInherited && (
                        <p className="mt-2 text-xs text-fg-subtle">Dashed: no implementation of its own; MaterialX uses the GLSL one.</p>
                    )}
                </div>
            );
        }

        // ---- public API ---- (IMPL_TARGET_LABELS/friendlyTargetLabel
        // are internal-only; TARGET_INHERITANCE/getImplIndex no longer
        // live here: see scripts/lib/nodedef-extract.mjs.)
        Object.assign(window, {
            ImplTargetMatrix,
        });
