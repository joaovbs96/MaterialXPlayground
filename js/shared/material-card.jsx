// material-card.jsx: one gallery material card (square lazy thumbnail with a neutral
// placeholder, name, subtitle, optional action buttons), shared by the desktop start
// screen's samples and the docs node page's example materials. Exports onto window.

        const MATERIAL_CARD_CLASS = 'flex flex-col gap-2.5 p-3 rounded-xl border transition-colors min-w-0 w-full';

        // gallery/manifest.json once per page session; null when absent (a plain
        // checkout or a build without gallery data) or unreadable.
        let __mtlxGalleryManifestPromise = null;
        function mtlxGalleryManifest() {
            if (!__mtlxGalleryManifestPromise) {
                __mtlxGalleryManifestPromise = fetch('gallery/manifest.json', { cache: 'no-cache' })
                    .then((r) => (r.ok ? r.json() : null))
                    .then((data) => (data && Array.isArray(data.materials) ? data : null))
                    .catch(() => null);
            }
            return __mtlxGalleryManifestPromise;
        }

        // thumb: manifest-relative ("thumbs/x.jpg") or null; href makes the whole card a link,
        // actions (buttons) sit under the text instead; frame: border and fill classes.
        // wrapText: name and subtitle wrap instead of truncating, actions stay on one row.
        function MtlxMaterialCard({ name, thumb, subtitle, subtitleTitle, href, actions, frame = 'border-line-subtle bg-surface-raised', wrapText = false }) {
            const fit = wrapText ? 'break-words [overflow-wrap:anywhere]' : 'truncate';
            const [imgFailed, setImgFailed] = React.useState(false);
            React.useEffect(() => { setImgFailed(false); }, [thumb]);
            const body = (
                <React.Fragment>
                    <span className="aspect-square rounded-lg overflow-hidden bg-surface-sunken flex items-center justify-center text-fg-faint">
                        {thumb && !imgFailed
                            ? <img src={'gallery/' + thumb} alt="" loading="lazy" className="w-full h-full object-cover" onError={() => setImgFailed(true)} />
                            : <MtlxIcon name="sphere" className="w-8 h-8" />}
                    </span>
                    <span className={'text-[13px] font-medium text-fg ' + fit} title={name}>{name}</span>
                    {subtitle && <span className={(wrapText ? 'text-[11px] text-fg-subtle ' : 'font-mono text-[11px] text-fg-subtle ') + fit} title={subtitleTitle || subtitle}>{subtitle}</span>}
                </React.Fragment>
            );
            if (href) return <a href={href} className={MATERIAL_CARD_CLASS + ' ' + frame + ' hover:border-line-strong'}>{body}</a>;
            return (
                <div className={MATERIAL_CARD_CLASS + ' ' + frame}>
                    {body}
                    {actions && <div className={'mt-auto flex items-center ' + (wrapText ? 'gap-1' : 'flex-wrap gap-1.5')}>{actions}</div>}
                </div>
            );
        }

        Object.assign(window, { MtlxMaterialCard, mtlxGalleryManifest });
