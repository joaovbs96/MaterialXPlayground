// page-contents.jsx: the node page's "On this page" index. Sections opt in with a
// data-docs-toc="Label" wrapper; its own column beside the page from 1280px, a compact
// menu above the page below that. No hash changes (deep links stay #/lib/group/node).

        // Nearest scrolling ancestor (the docs content card at md+, the dialog scroller
        // inline), or null for the viewport.
        const docsScrollParent = (el) => {
            for (let p = el && el.parentElement; p; p = p.parentElement) {
                const oy = getComputedStyle(p).overflowY;
                if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
            }
            return null;
        };

        // Sections present under rootRef (non-empty [data-docs-toc] wrappers), the one being read
        // (topmost section crossing the top third of the scroller), and goTo(index).
        // enabled: false where the index is not rendered (inline instances); no observers run then.
        function useDocsPageSections(rootRef, pageKey, enabled = true) {
            const [found, setFound] = React.useState({ labels: [], els: [] });
            const [active, setActive] = React.useState(0);
            const elsRef = React.useRef([]);
            // The clicked entry stays current while its smooth scroll settles (a short last section
            // never reaches the top third).
            const holdUntil = React.useRef(0);
            React.useEffect(() => {
                const root = rootRef.current;
                if (!enabled || !root || typeof MutationObserver === 'undefined') { setFound((p) => (p.els.length ? { labels: [], els: [] } : p)); return undefined; }
                let frame = 0;
                const scan = () => {
                    frame = 0;
                    const els = Array.from(root.querySelectorAll('[data-docs-toc]')).filter((el) => el.firstElementChild);
                    const labels = els.map((el) => el.getAttribute('data-docs-toc'));
                    elsRef.current = els;
                    setFound((prev) => (prev.els.length === els.length && prev.els.every((el, i) => el === els[i])
                        && prev.labels.join('\n') === labels.join('\n') ? prev : { labels, els }));
                };
                scan();
                const mo = new MutationObserver(() => { if (!frame) frame = requestAnimationFrame(scan); });
                mo.observe(root, { childList: true, subtree: true });
                return () => { mo.disconnect(); if (frame) cancelAnimationFrame(frame); };
            }, [rootRef, pageKey, enabled]);
            React.useEffect(() => { setActive(0); }, [pageKey]);
            React.useEffect(() => {
                const els = found.els;
                if (!els.length || typeof IntersectionObserver === 'undefined') return undefined;
                const inView = new Set();
                const io = new IntersectionObserver((entries) => {
                    entries.forEach((e) => { if (e.isIntersecting) inView.add(e.target); else inView.delete(e.target); });
                    const first = els.findIndex((el) => inView.has(el));
                    if (first !== -1 && Date.now() > holdUntil.current) setActive(first);
                }, { root: docsScrollParent(els[0]), rootMargin: '0px 0px -66% 0px' });
                els.forEach((el) => io.observe(el));
                return () => io.disconnect();
            }, [found]);
            const goTo = React.useCallback((i) => {
                const el = elsRef.current[i];
                if (!el) return;
                const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
                setActive(i);
                holdUntil.current = Date.now() + 1200;
                // Keyboard users continue from the section they jumped to.
                if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
                el.focus({ preventScroll: true });
            }, []);
            return { sections: found.labels, active, goTo };
        }

        const CONTENTS_ITEM = 'block w-full text-left px-2 py-1 rounded-md text-[12px] leading-4 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-fill/60';

        function ContentsList({ sections, active, goTo }) {
            return (
                <ul className="space-y-0.5">
                    {sections.map((label, i) => (
                        <li key={label + i}>
                            <button type="button" onClick={() => goTo(i)} aria-current={i === active ? 'location' : undefined}
                                className={CONTENTS_ITEM + (i === active ? ' text-accent-fg-strong bg-accent-wash/10' : ' text-fg-muted hover:text-fg hover:bg-hover')}>
                                {label}
                            </button>
                        </li>
                    ))}
                </ul>
            );
        }

        // Wide screens (xl, 1280px): a column outside the page card, which scrolls on its own,
        // so the index stays put while the page moves.
        function DocsPageContentsSide({ sections, active, goTo, className = '' }) {
            if (sections.length < 2) return null;
            return (
                <nav aria-label="On this page" className={'hidden xl:block w-48 2xl:w-56 shrink-0 bg-surface-raised overflow-y-auto custom-scrollbar ' + className}>
                    <div className="text-xs font-semibold text-fg-soft px-2 mb-2">On this page</div>
                    <ContentsList sections={sections} active={active} goTo={goTo} />
                </nav>
            );
        }

        // Narrower screens: a compact menu at the top of the page.
        function DocsPageContentsTop({ sections, active, goTo }) {
            const options = React.useMemo(() => sections.map((label, i) => ({ value: i, label })), [sections]);
            if (sections.length < 2) return null;
            return (
                <nav aria-label="On this page" className="xl:hidden mt-4">
                    <MtlxSelect value={Math.min(active, sections.length - 1)} options={options} onChange={goTo}
                        defValue={null} valuePrefix="On this page: " title="Jump to a section of this page"
                        ariaLabel="On this page" size="md" variant="field" commitFocus="none" className="max-w-full" />
                </nav>
            );
        }

        // ---- public API ----
        Object.assign(window, { useDocsPageSections, DocsPageContentsSide, DocsPageContentsTop });
