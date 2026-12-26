// home-app.jsx - the shell's landing view (hash route "#!home", the
// default route). Hero live preview, grouped feature cards, a featured
// band, and a group filter. Classic JSX like the other view apps, no
// imports - the shell Babel-transforms it on first activation.

// Nav groups for the chip filter and each section's heading below.
const HOME_GROUPS = [
    { id: 'tools', label: 'Tools', blurb: 'Preview, compare, and build MaterialX materials, and browse the standard node library.' },
    { id: 'learn', label: 'Learn', blurb: 'Guides and reference for MaterialX and the Playground.' },
];
// All home page cards; `group` matches a HOME_GROUPS id. 'integrate' has
// no section: those render as sidebar links and can still be featured.
const HOME_CARDS = [
    { id: 'viewer', group: 'tools', href: '#!viewer', icon: 'camera', title: 'Material Viewer', desc: 'Drop in a .mtlx (with textures, a folder, or a .zip) or pick a preset, and see it rendered in real time with image-based lighting.', img: 'images/home/viewer.jpg', cta: 'Open Material Viewer' },
    { id: 'scene', group: 'tools', href: '#!scene', icon: 'cube', title: 'Scene Viewer', badge: 'Experimental', desc: 'Render USD, glTF, OBJ, PBRT and Mitsuba scenes with their MaterialX materials, and export them as USD.', img: 'images/home/scene.jpg', cta: 'Open Scene Viewer' },
    { id: 'compare', group: 'tools', href: '#!compare', icon: 'compare', title: 'Material Compare', desc: 'Render two MaterialX documents side by side, with a swipe slider or a difference heatmap and SSIM/RMSE stats.', img: 'images/home/compare.jpg', cta: 'Open Material Compare' },
    { id: 'graph', group: 'tools', href: '#!graph', icon: 'share', title: 'Node Graph Editor', desc: 'Build MaterialX graphs visually, with node thumbnails, ShadingLanguageX code and a live 3D preview.', img: 'images/home/graph.jpg', cta: 'Open Node Graph Editor' },
    { id: 'whatIsMaterialx', group: 'learn', href: '#!what-is-materialx', icon: 'world', iconImg: 'images/materialx-logo.svg', title: 'What is MaterialX?', desc: 'A guided introduction to the MaterialX standard: what it is, why it exists, and how its node graphs describe a material.', img: 'images/home/what.jpg', cta: 'Read the introduction' },
    { id: 'about', group: 'learn', href: '#!about', icon: 'info-circle', iconSvg: 'SITE_NAV_PLAYGROUND_ICON', title: 'Intro to the Tools', desc: 'What the Playground is for, the principles behind it and where it runs, with an interactive tour that writes one material and takes it through every tool.', img: 'images/home/about.jpg', cta: 'Read about the Playground' },
    { id: 'docs', group: 'learn', href: '#!docs', icon: 'file-code', title: 'Node Specs', desc: 'Every standard MaterialX node, with per-signature docs, port tables, live 3D previews, and shareable permalinks.', img: 'images/home/docs.jpg', cta: 'Browse Node Specs' },
    { id: 'gallery', group: 'learn', href: '#!gallery', icon: 'layout-grid', title: 'Material Gallery', desc: 'Browse, search, and preview every example material shipped with MaterialX plus our own showcase pieces, then reopen any of them in the Material Viewer or Graph Editor.', img: 'images/home/gallery.jpg', cta: 'Browse materials' },
    { id: 'builder', group: 'integrate', href: '#!builder', icon: 'code', title: 'Embed Builder', badge: 'Experimental', desc: 'Configure an embeddable viewer, preview it live, and copy an <iframe> or custom-element snippet for any web page.', img: 'images/preview-builder.jpg', cta: 'Open Embed Builder' },
    { id: 'vscode', group: 'integrate', href: '#!vscode', icon: 'brand-vscode', title: 'VS Code extension', badge: 'Experimental', desc: 'Edit .mtlx files with auto-complete and live preview, and open USD, glTF and OBJ scenes.', img: 'images/preview-vscode.jpg', cta: 'Get the extension' },
    { id: 'desktop', group: 'integrate', href: '#!desktop', icon: 'device-desktop', title: 'Desktop app', badge: 'Experimental', desc: 'The Playground offline on Windows, macOS and Linux, opening .mtlx files and scenes straight from disk.', img: 'images/preview-desktop.jpg', cta: 'Get the desktop app' },
];
// Featured gallery: what shipped recently, 3 to 5 entries, refreshed each
// release. Kicker and desc are never clamped, so keep both short; `img`
// overrides the card's thumbnail. Cycles every FEATURED_MS.
const HOME_FEATURED = [
    { card: 'graph', kicker: 'New: backdrops', desc: 'Group nodes under titled, coloured backdrops.', img: 'images/home/graph-backdrops.jpg' },
    { card: 'desktop', kicker: 'New: start screen', desc: 'Recent files with thumbnails, and live reload from disk.' },
    { card: 'viewer', kicker: 'New: record animations', desc: 'Record animated materials as GIFs.' },
    { card: 'scene', kicker: 'New: PBRT and Mitsuba', desc: 'Open PBRT v4 and Mitsuba scenes, and export USD.' },
];
const FEATURED_MS = 10000;
// Hero whitelist: untextured single-material presets, MaterialX ones by
// `path` and this repo's own by `src` (see MTLX_PRESETS in
// js/shared/mtlx-ui.jsx).
const HERO_PRESETS = [
    { label: 'Marble (solid)', path: 'StandardSurface/standard_surface_marble_solid.mtlx' },
    { label: 'Jade', path: 'StandardSurface/standard_surface_jade.mtlx' },
    { label: 'Gold', path: 'StandardSurface/standard_surface_gold.mtlx' },
    { label: 'Plastic', path: 'StandardSurface/standard_surface_plastic.mtlx' },
    { label: 'Copper', path: 'StandardSurface/standard_surface_copper.mtlx' },
    { label: 'Car paint', path: 'StandardSurface/standard_surface_carpaint.mtlx' },
    { label: 'Velvet', path: 'StandardSurface/standard_surface_velvet.mtlx' },
    { label: 'Chrome', path: 'StandardSurface/standard_surface_chrome.mtlx' },
    { label: 'OpenPBR default', path: 'OpenPbr/open_pbr_default.mtlx' },
    { label: 'OpenPBR car paint', path: 'OpenPbr/open_pbr_carpaint.mtlx' },
    { label: 'OpenPBR honey', path: 'OpenPbr/open_pbr_honey.mtlx' },
    { label: 'OpenPBR velvet', path: 'OpenPbr/open_pbr_velvet.mtlx' },
    { label: 'OpenPBR pearl', path: 'OpenPbr/open_pbr_pearl.mtlx' },
    { label: 'Animated noise', src: 'examples/animated_noise.mtlx' },
];
const HERO_PRESET = HERO_PRESETS[Math.floor(Math.random() * HERO_PRESETS.length)]; // one pick per page load
const HERO_CAMERA = '0,0.35,2.5,0,0,0'; // px,py,pz,tx,ty,tz, see docs/EMBEDDING.md

// 1x1 transparent PNG data URI, used as the hero element's poster so
// there's no placeholder flash before the first real frame renders.
const TRANSPARENT_PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

// Shared badge tone: 'Experimental' gets the amber treatment, anything
// else (e.g. 'In progress') gets a neutral gray one.
const badgeClassFor = (badge) => (badge === 'Experimental'
    ? 'text-[10px] font-medium px-2 py-0.5 rounded-full border border-line-strong text-experimental'
    : 'text-[10px] font-medium px-2 py-0.5 rounded-full border border-line-strong/60 bg-chip/40 text-fg-muted');

// Diagonal-stripe placeholder for a card with no screenshot yet.
function ComingSoonMedia() {
    return (
        <div
            className="w-full aspect-[2/1] border-b border-line flex items-center justify-center"
            style={{ backgroundImage: 'repeating-linear-gradient(135deg, rgb(var(--mtlx-line-heavy) / calc(41 / 255)) 0 10px, transparent 10px 20px)' }}
        >
            <span className="text-xs text-fg-subtle">Coming soon</span>
        </div>
    );
}

// Same stripe background with the logo mark and a caption (the supported
// platforms by default), for a card that has no screenshot but is not "coming soon".
function BrandMedia({ caption }) {
    return (
        <div
            className="w-full aspect-[2/1] border-b border-line flex flex-col items-center justify-center gap-2.5"
            style={{ backgroundImage: 'repeating-linear-gradient(135deg, rgb(var(--mtlx-line-heavy) / calc(41 / 255)) 0 10px, transparent 10px 20px)' }}
        >
            <svg
                xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"
                className="w-12 h-12 text-accent-fg"
                dangerouslySetInnerHTML={{ __html: window.SITE_LOGO_PATHS }}
            />
            <span className="text-xs font-medium text-fg-muted">{caption || 'Windows · macOS · Linux'}</span>
        </div>
    );
}

// One grid card. Link cards (internal or external) get the hover
// treatment; a card with no `href` renders as a static placeholder.
// A wordmark with a baked-in fill cannot inherit currentColor as an <img>,
// so it is masked and tinted instead. Same w-8 h-8 box as MtlxIcon, and
// self-start keeps the flex column from stretching it out of alignment.
const maskIconStyle = (url) => ({
    WebkitMaskImage: 'url(' + url + ')', maskImage: 'url(' + url + ')',
    WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat',
    WebkitMaskPosition: 'center', maskPosition: 'center',
    WebkitMaskSize: 'contain', maskSize: 'contain',
});

// Hover expand: the description panel drops below the card over the next
// row, so the grid never reflows. Touch screens show it inline instead.
// One outline (::after) wraps card and panel and grows with the panel (same
// .24s ease, height from --hc-up), so there is no seam to round. The card's
// bottom corners square on hover and round again once the panel has folded.
const HOME_CARD_STYLE = '.mtlx-hc{position:relative;border-radius:12px;transition:border-color .2s ease,transform .24s ease,border-radius 0s .24s}'
    + '.mtlx-hc::after{content:"";position:absolute;inset:0;border:1px solid;border-color:inherit;border-radius:12px;pointer-events:none;z-index:2;'
    + 'transition:bottom .24s ease,box-shadow .24s ease}'
    + '.mtlx-hc-media{position:relative;overflow:hidden;border-radius:12px 12px 0 0}'
    + '.mtlx-hc-more{position:absolute;left:0;right:0;top:calc(100% - 1px);display:grid;grid-template-rows:0fr;visibility:hidden;'
    + 'transition:grid-template-rows .24s ease,visibility 0s .24s;background:rgb(var(--mtlx-surface-raised));'
    + 'border-radius:0 0 12px 12px;z-index:1;pointer-events:none}'
    + '.mtlx-hc-inner{overflow:hidden;min-height:0}'
    + '@media (hover:hover){.mtlx-hc:hover,.mtlx-hc:focus-visible{z-index:20;border-bottom-left-radius:0;border-bottom-right-radius:0;transition:border-color .2s ease,transform .24s ease}'
    + '.mtlx-hc:hover::after,.mtlx-hc:focus-visible::after{bottom:calc(1px - var(--hc-up, 0px));box-shadow:0 18px 40px rgb(var(--mtlx-shadow) / calc(89 / 255))}'
    + '.mtlx-hc.up:hover,.mtlx-hc.up:focus-visible{transform:translateY(calc(-1 * var(--hc-up, 0px) + 1px))}'
    + '.mtlx-hc:hover .mtlx-hc-more,.mtlx-hc:focus-visible .mtlx-hc-more{grid-template-rows:1fr;visibility:visible;pointer-events:auto;transition:grid-template-rows .24s ease}}'
    + '@media (hover:none){.mtlx-hc-more{position:static;grid-template-rows:1fr;visibility:visible}}'
    + '@media (prefers-reduced-motion: reduce){.mtlx-hc-more,.mtlx-hc,.mtlx-hc::after,.mtlx-hc-media{transition:none!important}}';

function HomeCardIcon({ card }) {
    return card.iconSvg && window[card.iconSvg]
        ? <span aria-hidden="true" className="w-5 h-5 shrink-0 mt-0.5 text-accent-fg [&>svg]:w-full [&>svg]:h-full"
            dangerouslySetInnerHTML={{ __html: window[card.iconSvg] }} />
        : card.iconImg
        ? <span aria-hidden="true" className="w-5 h-5 shrink-0 mt-0.5 bg-current text-accent-fg"
            style={maskIconStyle(card.iconImg)} />
        : <MtlxIcon name={card.icon} className="w-5 h-5 shrink-0 mt-0.5 text-accent-fg" />;
}

// Opens the panel upward (the card slides up by its height) when there is
// no room for it below inside the scroll area, so the page never grows.
function homeCardAim(e) {
    const a = e.currentTarget;
    const inner = a.querySelector('.mtlx-hc-inner');
    let p = a.parentElement;
    while (p && !/(auto|scroll)/.test(getComputedStyle(p).overflowY)) p = p.parentElement;
    if (!inner || !p) return;
    const r = a.getBoundingClientRect();
    const scale = a.offsetHeight ? r.height / a.offsetHeight : 1;
    const h = inner.scrollHeight;
    const up = p.getBoundingClientRect().bottom - r.bottom < h * scale + 8;
    a.style.setProperty('--hc-up', h + 'px');
    a.classList.toggle('up', up);
}

function HomeCard({ card }) {
    const media = card.img ? (
        <img src={card.img} alt="" loading="lazy" className="w-full aspect-[16/10] object-cover object-top border-b border-line" />
    ) : card.media === 'brand' ? (
        <BrandMedia caption={card.mediaCaption} />
    ) : (
        <ComingSoonMedia />
    );
    const title = (
        <div className="flex items-start gap-2">
            <HomeCardIcon card={card} />
            <span className="text-base font-semibold text-fg leading-snug">{card.title}</span>
        </div>
    );
    const badge = card.badge && (
        <span className={badgeClassFor(card.badge) + ' absolute top-2 left-2 bg-surface-base/85'}>{card.badge}</span>
    );
    return (
        <a href={card.href}
            {...(card.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
            onMouseEnter={homeCardAim}
            onFocus={homeCardAim}
            className={'mtlx-hc group flex flex-col bg-surface-raised border-line-subtle hover:border-accent-base/50 focus-visible:outline-none focus-visible:border-accent-base'}>
            <div className="mtlx-hc-media">
                {media}
                {badge}
            </div>
            <div className="px-4 py-3">{title}</div>
            <div className="mtlx-hc-more">
                <div className="mtlx-hc-inner">
                    <div className="px-4 pb-3.5 pt-0">
                        <p className="text-[13px] leading-5 text-fg-muted">{card.desc}</p>
                        <span className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-accent-fg">
                            {card.cta} <MtlxIcon name={card.external ? 'external-link' : 'arrow-right'} className="w-3.5 h-3.5" />
                        </span>
                    </div>
                </div>
            </div>
        </a>
    );
}

// Crossfade for a swap. Injected here rather than in index.html so the
// whole band stays in one file.
const FEATURED_STYLE = '@keyframes mtlxFeatureIn{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}'
    + '.mtlx-feature-in{animation:mtlxFeatureIn 320ms ease-out}'
    + '@keyframes mtlxFeatureProgress{from{transform:scaleX(0)}to{transform:scaleX(1)}}'
    + '.mtlx-feature-progress{transform-origin:left;animation:mtlxFeatureProgress ' + FEATURED_MS + 'ms linear forwards}'
    + '@media (prefers-reduced-motion: reduce){.mtlx-feature-in{animation:none}}';

// Featured band, cycling through HOME_FEATURED every FEATURED_MS. The dots
// are siblings of the card anchor, not children: a button inside an anchor
// is invalid HTML and would swallow the click.
function FeaturedGallery({ items, active, fadeRef }) {
    const [idx, setIdx] = React.useState(0);
    const [held, setHeld] = React.useState(false);
    const [reduce] = React.useState(() => {
        try { return (window.MtlxMotion ? window.MtlxMotion.reduced() : window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
    });

    const count = items.length;
    const at = Math.min(idx, count - 1);
    const entry = items[at];
    const card = HOME_CARDS.find((c) => c.id === entry.card);

    // Held while the view is hidden (the shell keeps every view mounted) and
    // while a pointer or focus is inside, so the card cannot swap out from
    // under a click. `at` in the deps gives a hand-picked card a full turn.
    React.useEffect(() => {
        if (!active || held || reduce || count < 2) return undefined;
        const t = setTimeout(() => setIdx((i) => (i + 1) % count), FEATURED_MS);
        return () => clearTimeout(t);
    }, [active, held, reduce, count, at]);

    if (!card) return null;

    return (
        <div
            ref={fadeRef}
            className="relative"
            onMouseEnter={() => setHeld(true)}
            onMouseLeave={() => setHeld(false)}
            onFocus={() => setHeld(true)}
            onBlur={() => setHeld(false)}
        >
            <style>{FEATURED_STYLE}</style>
            <a
                href={card.href}
                className="relative block overflow-hidden rounded-xl border border-line-strong bg-surface-raised p-4 sm:p-5 hover:border-line-heavy transition-colors"
            >
                <div className="flex items-center gap-1.5 mb-3 text-xs font-medium text-fg-secondary">
                    <MtlxIcon name="star" className="w-3 h-3" />
                    Featured
                </div>
                {/* Every slide sits in the same grid cell, the inactive ones
                    hidden, so the card keeps the tallest slide's size. */}
                <div className="grid">
                    {items.map((it, i) => {
                        const c = HOME_CARDS.find((x) => x.id === it.card);
                        if (!c) return null;
                        const on = i === at;
                        const img = it.img || c.img;
                        return (
                            <div
                                key={it.card + (on ? '-on' : '')}
                                aria-hidden={on ? undefined : 'true'}
                                style={{ gridArea: '1 / 1', visibility: on ? 'visible' : 'hidden' }}
                                className={(on ? 'mtlx-feature-in ' : '') + 'flex flex-col sm:flex-row sm:items-center lg:flex-col lg:items-stretch gap-4 sm:gap-6 lg:gap-4'}
                            >
                                <div className="flex-1 min-w-0 space-y-2">
                                    <div className="text-xs font-medium text-fg-muted">{it.kicker}</div>
                                    <div className="flex items-center flex-wrap gap-2.5">
                                        <span className="text-xl lg:text-lg font-semibold text-fg">{c.title}</span>
                                        {c.badge && <span className={badgeClassFor(c.badge)}>{c.badge}</span>}
                                    </div>
                                    <p className="text-sm text-fg-muted max-w-[560px]">{it.desc || c.desc}</p>
                                    <span className="inline-flex items-center gap-1 text-sm font-medium text-accent-fg">
                                        {c.cta} <MtlxIcon name="arrow-right" className="w-3.5 h-3.5" />
                                    </span>
                                </div>
                                {img ? (
                                    <img
                                        src={img}
                                        alt=""
                                        className="w-full sm:w-[240px] lg:w-full shrink-0 aspect-[2/1] object-cover object-top rounded-lg border border-line order-first sm:order-last lg:order-first"
                                    />
                                ) : (
                                    <div className="w-full sm:w-[240px] lg:w-full shrink-0 aspect-[2/1] rounded-lg overflow-hidden border border-line order-first sm:order-last lg:order-first">
                                        {c.media === 'brand' ? <BrandMedia /> : <ComingSoonMedia />}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
                {/* Countdown to the next auto-advance, pinned inside the card's
                    bottom edge. Keyed on the run state too: the advance timer
                    re-arms from zero after a hold, so the bar restarts with it. */}
                {count > 1 && !reduce && (
                    <div className="absolute inset-x-0 bottom-0 h-0.5 bg-chip/40">
                        <div
                            key={at + ((active && !held) ? '-run' : '-hold')}
                            className="h-full bg-accent-base mtlx-feature-progress"
                            style={{ animationPlayState: (active && !held) ? 'running' : 'paused' }}
                        />
                    </div>
                )}
            </a>
            {count > 1 && (
                <div className="mt-2 flex justify-center gap-1">
                    {items.map((it, i) => {
                        const c = HOME_CARDS.find((x) => x.id === it.card);
                        const on = i === at;
                        return (
                            <button
                                key={it.card}
                                type="button"
                                aria-label={'Show ' + (c ? c.title : it.card)}
                                aria-current={on ? 'true' : undefined}
                                onClick={() => setIdx(i)}
                                className={'p-2 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/60 '
                                    + (on ? '' : '[&:hover>span]:bg-fg-muted')}
                            >
                                <span className={'block h-1.5 rounded-full transition-all duration-200 '
                                    + (on ? 'w-6 bg-accent-base' : 'w-1.5 bg-fg-faint')} />
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

// Hero's live <materialx-viewer>, built off-DOM like builder-app.jsx's
// preview so eager/src/geometry are set before it connects. Falls back to
// a static screenshot without WebGL2 or on an error before the first frame.
function HeroStage({ active, busy, onOpen }) {
    const mountRef = React.useRef(null);
    const elRef = React.useRef(null);
    const loadedRef = React.useRef(false);
    const [failed, setFailed] = React.useState(() => !(window.mtlxHasWebGL2 ? window.mtlxHasWebGL2() : true));
    const [loaded, setLoaded] = React.useState(false);

    // Created lazily on first activation, then LEFT in the DOM for good.
    // It used to be removed whenever the view went inactive, on the theory
    // that re-appending reuses the instance — but this element is backed by
    // an iframe, and re-appending an iframe reloads its document, so every
    // return to the home view flashed the iframe's white ground before the
    // first frame arrived. The shell hides this view with display:none,
    // which already stops it rendering, so removal bought nothing.
    React.useEffect(() => {
        if (failed || !active) return;
        if (!elRef.current) {
            if (!customElements.get('materialx-viewer')) {
                setFailed(true);
                return;
            }
            const el = document.createElement('materialx-viewer');
            // Follows the site's Light/Dark/System preference live.
            if (window.MtlxTheme && window.MtlxTheme.bindEmbed) window.MtlxTheme.bindEmbed(el);
            el.eager = true;
            el.transparent = true;
            el.autorotate = true;
            el.geometry = 'shaderball';
            el.wheel = 'none';
            // Slightly closer than the engine's default framing (0,0.5,3.6)
            // so the shaderball fills the stage without clipping while turning.
            el.camera = HERO_CAMERA;
            el.poster = TRANSPARENT_PIXEL;
            // Absolute on purpose: the embed iframe resolves src against /embed/.
            el.src = HERO_PRESET.src
                ? new URL(HERO_PRESET.src, document.baseURI).href
                : window.MtlxAssets.repoUrl('resources/Materials/Examples/' + HERO_PRESET.path);
            el.style.width = '100%';
            el.style.height = '100%';
            el.addEventListener('mtlx-renderables', (e) => {
                if (Array.isArray(e.detail) && e.detail.length) {
                    loadedRef.current = true;
                    setLoaded(true);
                }
            });
            el.addEventListener('mtlx-error', () => {
                if (!loadedRef.current) setFailed(true);
            });
            elRef.current = el;
        }
        // Append only when it isn't already parented here: an unconditional
        // appendChild of an attached iframe still counts as a re-insertion,
        // and reloads it.
        if (elRef.current.parentElement !== mountRef.current) {
            mountRef.current.appendChild(elRef.current);
        }
    }, [active, failed]);

    // Belt-and-braces: an error reported mid-session also tears the
    // element down immediately, not just on the next active/failed run.
    React.useEffect(() => {
        if (failed && elRef.current) elRef.current.remove();
    }, [failed]);

    const basename = (HERO_PRESET.src || HERO_PRESET.path).split('/').pop();

    return (
        <div className="relative group h-[260px] lg:h-[290px] w-full">
            <div className="absolute left-1/2 -translate-x-1/2 bottom-10 w-56 h-6 rounded-[100%] bg-shadow/50 blur-xl pointer-events-none" />
            {failed ? (
                <img
                    src="images/preview-material.jpg"
                    alt=""
                    className="absolute inset-0 w-full h-full object-cover rounded-2xl border border-line"
                />
            ) : (
                <>
                    <div ref={mountRef} className="absolute inset-0" />
                    {!loaded && (
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                            <span className="text-xs text-fg-subtle">Loading material</span>
                        </div>
                    )}
                </>
            )}
            {!failed && (
                <div className="absolute top-3 left-3 flex items-center gap-2 text-[11px] leading-[14px] pointer-events-none">
                    <span className="w-1.5 h-1.5 rounded-full bg-accent-base" />
                    <span className="text-fg-muted">{HERO_PRESET.label}</span>
                    <span className="text-fg-faint">/</span>
                    <span className="font-mono text-fg-subtle">{basename}</span>
                </div>
            )}
            <div className="absolute bottom-2 left-0 right-0 flex justify-center gap-2 transition-all duration-150 opacity-0 translate-y-1 pointer-events-none group-hover:opacity-100 group-hover:translate-y-0 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:translate-y-0 focus-within:pointer-events-auto [@media(hover:none)]:opacity-100 [@media(hover:none)]:translate-y-0 [@media(hover:none)]:pointer-events-auto">
                <button type="button" disabled={!!busy} onClick={() => onOpen('viewer')} className={PILL_PAGE}>
                    <MtlxIcon name="camera" className="w-3.5 h-3.5 text-fg-subtle transition-colors" />
                    {busy === 'viewer' ? 'Loading' : 'Open in Material Viewer'}
                </button>
                <button type="button" disabled={!!busy} onClick={() => onOpen('graph')} className={PILL_PAGE}>
                    <MtlxIcon name="share" className="w-3.5 h-3.5 text-fg-subtle transition-colors" />
                    {busy === 'graph' ? 'Loading' : 'Open in Graph Editor'}
                </button>
            </div>
        </div>
    );
}

// Blog posts for the "Latest posts" strip: the blog build writes
// blog/posts.json. Anything off (fetch, shape, url) keeps the strip hidden.
const BLOG_POSTS_URL = 'blog/posts.json';
const BLOG_POST_URL_RE = /^blog\/[a-z0-9/-]*$/;
const BLOG_POSTS_MAX = 5;

function validBlogPosts(data) {
    if (!Array.isArray(data)) return [];
    return data.filter((p) => p && typeof p === 'object'
        && typeof p.title === 'string' && p.title.trim()
        && typeof p.url === 'string' && BLOG_POST_URL_RE.test(p.url))
        .slice(0, BLOG_POSTS_MAX);
}

// Post date as e.g. "5 Oct 2026"; the raw string when it does not parse.
function formatPostDate(d) {
    if (typeof d !== 'string') return '';
    const t = Date.parse(d);
    if (isNaN(t)) return d;
    try { return new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }); } catch (e) { return d; }
}

// Fetched once per page load, web only (the blog is not shipped in the
// extension or the desktop app, and embeds have no home view).
function useBlogPosts() {
    const [posts, setPosts] = React.useState([]);
    React.useEffect(() => {
        if (window.__MTLX_VSCODE__ || window.__MTLX_ELECTRON__ || window.__MTLX_EMBED) return undefined;
        let alive = true;
        fetch(BLOG_POSTS_URL, { cache: 'no-cache' })
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => { if (alive) setPosts(validBlogPosts(data)); })
            .catch(() => {});
        return () => { alive = false; };
    }, []);
    return posts;
}

function LatestPosts({ posts }) {
    if (!posts.length) return null;
    return (
        <section aria-labelledby="home-posts-h" className="space-y-4">
            <div className="flex items-end justify-between gap-3 flex-wrap">
                <div className="space-y-0.5">
                    <h2 id="home-posts-h" className="text-xl font-semibold text-fg">Latest posts</h2>
                    <p className="text-sm text-fg-subtle">News and notes from the Playground blog.</p>
                </div>
                <a href="blog/" className="inline-flex items-center gap-1 text-sm font-medium text-accent-fg hover:text-accent-fg-strong transition-colors">
                    All posts <MtlxIcon name="arrow-right" className="w-3.5 h-3.5" />
                </a>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
                {posts.slice(0, 3).map((p) => (
                    <a
                        key={p.url}
                        href={p.url}
                        className="group flex flex-col gap-2 bg-surface-raised border border-line-subtle rounded-xl p-5 transition-colors hover:border-accent-base/50 hover:bg-hover-subtle"
                    >
                        <div className="flex items-center gap-1.5 text-xs text-fg-subtle">
                            <MtlxIcon name="news" className="w-3.5 h-3.5" />
                            <span>{formatPostDate(p.date)}</span>
                        </div>
                        <span className="text-base font-semibold text-fg">{p.title}</span>
                        {typeof p.description === 'string' && p.description && (
                            <p className="text-sm text-fg-muted flex-1">{p.description}</p>
                        )}
                        <span className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-accent-fg group-hover:text-accent-fg-strong transition-colors">
                            Read post <MtlxIcon name="arrow-right" className="w-3.5 h-3.5" />
                        </span>
                    </a>
                ))}
            </div>
        </section>
    );
}

// Desktop-width sidebar: section jumps, latest posts and project links.
// Buttons, not anchors: a '#...' href would go through the hash router.
function HomeLinkList({ title, items, head, box }) {
    return (
        <div>
            <div className={head}><span>{title}</span></div>
            <div className="flex flex-col gap-1.5">
                {items.map((it) => (
                    <a key={it.label} href={it.href} className={box}
                        {...(it.ext ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                        <MtlxIcon name={it.icon} className="w-4 h-4 text-fg-subtle" />
                        <span className="flex-1">{it.label}</span>
                        {it.ext && <MtlxIcon name="external-link" className="w-3.5 h-3.5 text-fg-faint" />}
                    </a>
                ))}
            </div>
        </div>
    );
}

const HOME_LINK_HEAD = 'flex items-baseline justify-between text-xs font-medium text-fg-secondary mb-2';
const HOME_LINK_BOX = 'flex items-center gap-2.5 px-3 py-1.5 rounded-lg border border-line-subtle bg-surface-raised text-sm text-fg-secondary hover:border-accent-base/50 hover:text-fg transition-colors';

// Integrations and project links: in the sidebar on desktop, under the
// sections below lg.
function HomeLinks({ links }) {
    const integrate = HOME_CARDS.filter((c) => c.group === 'integrate')
        .map((c) => ({ href: c.href, icon: c.icon, label: c.title }));
    const project = [
        { href: '#!roadmap', icon: 'list-details', label: 'Roadmap' },
        { href: links.repo, icon: 'code', label: 'Source on GitHub', ext: true },
        { href: links.issues, icon: 'alert-triangle', label: 'Report an issue', ext: true },
    ];
    return (
        <>
            <HomeLinkList title="Integrate" items={integrate} head={HOME_LINK_HEAD} box={HOME_LINK_BOX} />
            <HomeLinkList title="Project" items={project} head={HOME_LINK_HEAD} box={HOME_LINK_BOX} />
        </>
    );
}

// Height of the nearest scrolling ancestor, so the sidebar can pin itself
// and scroll on its own while the tools column scrolls with the page.
function useScrollParentHeight(ref) {
    const [h, setH] = React.useState(null);
    React.useEffect(() => {
        let p = ref.current && ref.current.parentElement;
        while (p && !/(auto|scroll)/.test(getComputedStyle(p).overflowY)) p = p.parentElement;
        if (!p) return undefined;
        const update = () => setH(p.clientHeight);
        update();
        const ro = new ResizeObserver(update);
        ro.observe(p);
        return () => ro.disconnect();
    }, []);
    return h;
}

// Screens bigger than Full HD get the Full HD layout scaled up, so a 4K
// screen at 100% or 150% reads like 1920x1080 instead of a small island.
const HOME_DESIGN_W = 1880;
const HOME_FIT_MIN = 0.75;
// Fits the content to the scroll area on desktop: scales up past Full HD,
// and down (to HOME_FIT_MIN) when it overflows, so no scrollbar. Searches by
// measuring, since card heights reflow with the scaled width.
function useHomeZoom(ref, contentRef) {
    const [zoom, setZoom] = React.useState(1);
    React.useEffect(() => {
        let p = ref.current && ref.current.parentElement;
        while (p && !/(auto|scroll)/.test(getComputedStyle(p).overflowY)) p = p.parentElement;
        if (!p || !contentRef.current) return undefined;
        let busy = false;
        const update = () => {
            const el = contentRef.current;
            if (busy || !el || !p.clientHeight) return;
            busy = true;
            const prev = el.style.zoom;
            // The sidebar's cap follows the zoom, so it is measured uncapped.
            const pin = el.lastElementChild.firstElementChild;
            const saved = pin ? pin.style.maxHeight : '';
            if (pin) pin.style.maxHeight = 'none';
            const fits = (z) => { el.style.zoom = String(z); return p.scrollHeight <= p.clientHeight + 1; };
            let z = 1;
            if (p.clientWidth >= 1024) {
                const hi = Math.max(1, Math.floor(p.clientWidth / HOME_DESIGN_W * 20) / 20);
                if (fits(hi)) z = hi;
                else if (fits(HOME_FIT_MIN)) {
                    let lo = HOME_FIT_MIN, top = hi;
                    while (top - lo > 0.01) { const mid = (lo + top) / 2; if (fits(mid)) lo = mid; else top = mid; }
                    z = Math.floor(lo * 100) / 100;
                }
            }
            el.style.zoom = prev;
            if (pin) pin.style.maxHeight = saved;
            setZoom(z);
            requestAnimationFrame(() => { busy = false; });
        };
        update();
        const ro = new ResizeObserver(update);
        ro.observe(p);
        ro.observe(contentRef.current.firstElementChild || contentRef.current);
        // Sidebar blocks arrive late (posts fetch), so watch them too.
        const pin = contentRef.current.lastElementChild.firstElementChild;
        const watch = () => { if (pin) Array.from(pin.children).forEach((k) => ro.observe(k)); };
        watch();
        const mo = new MutationObserver(() => { watch(); update(); });
        if (pin) mo.observe(pin, { childList: true });
        return () => { ro.disconnect(); mo.disconnect(); };
    }, []);
    return zoom;
}

function HomeSidebar({ posts, links, featured, active, zoom }) {
    const pinRef = React.useRef(null);
    const scrollH = useScrollParentHeight(pinRef);
    const head = 'flex items-baseline justify-between text-xs font-medium text-fg-secondary mb-2';
    // Pin cap: scroll area minus the shell's padding (48) and the content's (64).
    const box = 'flex items-center gap-2.5 px-3 py-1.5 rounded-lg border border-line-subtle bg-surface-raised text-sm text-fg-secondary hover:border-accent-base/50 hover:text-fg transition-colors';
    return (
        <aside className="hidden lg:block min-w-0">
          <div ref={pinRef} className="sticky top-6 flex flex-col gap-5 overflow-y-auto overscroll-contain custom-scrollbar -mx-2 px-2 pt-1 pb-2"
            style={scrollH ? { maxHeight: (scrollH - 48) / (zoom || 1) - 65 } : undefined}>
            {featured.length > 0 && <FeaturedGallery items={featured} active={active} />}
            {posts.length > 0 && (
                <div>
                    <div className={head}>
                        <span id="home-side-posts-h">Latest posts</span>
                        <a href="blog/" className="font-medium text-accent-fg hover:text-accent-fg-strong">All posts</a>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        {posts.map((p) => (
                            <a key={p.url} href={p.url} className="flex flex-col items-start px-3 py-1.5 rounded-lg border border-line-subtle bg-surface-raised text-sm hover:border-accent-base/50 transition-colors">
                                <span className="text-[11px] text-fg-subtle">{formatPostDate(p.date)}</span>
                                <span className="text-fg leading-snug">{p.title}</span>
                            </a>
                        ))}
                    </div>
                </div>
            )}
            <HomeLinks links={links} />
          </div>
        </aside>
    );
}

// Hero's primary action, styled like the desktop start screen's split
// button. Web has no file dialog to hand off, so the rows go to each tool,
// whose own picker stays the one open path.
const HERO_OPEN_ITEMS = [
    { id: 'material', href: '#!viewer', icon: 'folder', label: 'Open material', hint: 'Material Viewer' },
    { id: 'scene', href: '#!scene', icon: 'cube', label: 'Open scene', hint: 'Scene Viewer' },
    { id: 'graph', icon: 'file-plus', label: 'New material graph', hint: 'Graph Editor' },
];
const HERO_EMPTY_DOC = '<?xml version="1.0"?>\n<materialx version="1.39">\n</materialx>\n';

// Open state for a hero menu: closes on an outside press or Escape.
function useHeroMenu() {
    const [open, setOpen] = React.useState(false);
    const wrapRef = React.useRef(null);
    React.useEffect(() => {
        if (!open) return undefined;
        const onDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
        const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('mousedown', onDown);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onDown);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);
    return [open, setOpen, wrapRef];
}

function HeroOpenButton() {
    const [open, setOpen, wrapRef] = useHeroMenu();
    const newGraph = async () => {
        setOpen(false);
        try {
            await window.mtlxLoadViewDeps('graph');
            window.openInGraphEditor({ xml: HERO_EMPTY_DOC, name: 'untitled' });
        } catch (e) {
            console.error('[home] new graph failed', e);
            window.location.hash = '#!graph';
        }
    };
    // The header's menu classes (js/site-header.css), so hover and focus match.
    const row = 'mtlx-menu-item w-full text-left';
    return (
        <div ref={wrapRef} className="relative">
            <div className="flex h-10 rounded-lg bg-accent-fill text-on-accent text-sm font-medium overflow-hidden">
                <a href="#!viewer" title="Opens in the Material Viewer" className="flex items-center gap-2 pl-4 pr-3 hover:bg-accent-fill-hover transition-colors">
                    <MtlxIcon name="folder" className="w-[18px] h-[18px]" />
                    Open material
                </a>
                <button
                    type="button"
                    aria-label="More ways to start"
                    aria-haspopup="menu"
                    aria-expanded={open}
                    onClick={() => setOpen((v) => !v)}
                    className="w-9 flex items-center justify-center border-l border-on-accent/25 hover:bg-accent-fill-hover transition-colors"
                >
                    <MtlxIcon name="chevron-down" className="w-4 h-4" />
                </button>
            </div>
            {open && (
                <div role="menu" className="mtlx-menu is-open" style={{ top: 'calc(100% + 4px)', minWidth: 280 }}>
                    {HERO_OPEN_ITEMS.map((it) => {
                        const body = (
                            <React.Fragment>
                                <MtlxIcon name={it.icon} />
                                <span className="mtlx-menu-label">{it.label}</span>
                                <span className="text-xs font-normal text-fg-subtle">{it.hint}</span>
                            </React.Fragment>
                        );
                        return it.href
                            ? <a key={it.id} role="menuitem" href={it.href} onClick={() => setOpen(false)} className={row}>{body}</a>
                            : <button key={it.id} type="button" role="menuitem" onClick={newGraph} className={row}>{body}</button>;
                    })}
                </div>
            )}
        </div>
    );
}

// Secondary hero action: the integration pages, for running it off the web.
const HERO_LOCAL_ITEMS = [
    { id: 'desktop', href: '#!desktop', icon: 'device-desktop', label: 'Desktop app', hint: 'Windows, macOS, Linux' },
    { id: 'vscode', href: '#!vscode', icon: 'brand-vscode', label: 'VS Code extension', hint: 'On the VS Code Marketplace' },
];

function HeroLocalButton() {
    const [open, setOpen, wrapRef] = useHeroMenu();
    // Inside the desktop app or the extension it is already local.
    if (window.__MTLX_ELECTRON__ || window.__MTLX_VSCODE__) return null;
    return (
        <div ref={wrapRef} className="relative">
            <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
                className="inline-flex items-center gap-2 h-10 pl-4 pr-3 rounded-lg border border-line-strong bg-control/80 hover:bg-hover text-sm font-medium text-fg transition-colors"
            >
                <MtlxIcon name="download" className="w-[18px] h-[18px] text-fg-muted" />
                Use it locally
                <MtlxIcon name="chevron-down" className="w-4 h-4 text-fg-muted" />
            </button>
            {open && (
                <div role="menu" className="mtlx-menu is-open" style={{ top: 'calc(100% + 4px)', minWidth: 280 }}>
                    {HERO_LOCAL_ITEMS.map((it) => (
                        <a key={it.id} role="menuitem" href={it.href} onClick={() => setOpen(false)} className="mtlx-menu-item w-full text-left">
                            <MtlxIcon name={it.icon} />
                            <span className="mtlx-menu-label">{it.label}</span>
                            <span className="text-xs font-normal text-fg-subtle">{it.hint}</span>
                        </a>
                    ))}
                </div>
            )}
        </div>
    );
}

function HomeApp({ active } = {}) {
    const title = window.SITE_TITLE || 'MaterialX Playground';
    // js/site-header.js sets window.SITE_LINKS synchronously before any app
    // JSX runs (in both the browser shell and the VS Code webview).
    const links = window.SITE_LINKS;

    const [filter, setFilter] = React.useState('all');
    const [busy, setBusy] = React.useState(null);
    const posts = useBlogPosts();

    // Loads the target view's deps (mtlx-ui.jsx + the app itself), then
    // hands the hero's preset off to it via the same session-stash path
    // the presets dialog uses, so "Open in ..." lands on a live document.
    const openHeroIn = async (target) => {
        if (busy) return;
        setBusy(target);
        try {
            await window.mtlxLoadViewDeps(target);
            const { map, rootKey } = await window.fetchPresetFiles(HERO_PRESET);
            const xml = await map[rootKey].text();
            const files = window.looseFilesFrom(map);
            const name = rootKey.replace(/\.mtlx$/i, '');
            (target === 'viewer' ? window.openInViewer : window.openInGraphEditor)({ xml, name, files });
        } catch (e) {
            console.error('[home] hero hand-off failed', e);
        } finally {
            setBusy(null);
        }
    };

    // Linked cards only: the band is one big anchor, so a "coming soon" card
    // with no href has nowhere to go.
    const featured = HOME_FEATURED.filter((f) => HOME_CARDS.some((c) => c.id === f.card && c.href));
    const chips = [{ id: 'all', label: 'All' }, ...HOME_GROUPS];

    // Grid extent: spans the shell's scroll wrapper edge to edge (two
    // levels up, see shell.jsx's home wrapper) and fades from the
    // featured band's top to its bottom (or across the hero's lower half).
    const rootRef = React.useRef(null);
    const contentRef = React.useRef(null);
    const zoom = useHomeZoom(rootRef, contentRef);
    const fadeRef = React.useRef(null);

    return (
        <div ref={rootRef} className="relative">
            <HeroGrid rootRef={rootRef} fadeRef={fadeRef} fadeFrom="middle" />
            <style>{HOME_CARD_STYLE}</style>
        <div ref={contentRef} style={zoom !== 1 ? { zoom } : undefined} className="relative max-w-[1440px] mx-auto px-2 sm:px-2 py-6 sm:py-8 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_260px] xl:grid-cols-[minmax(0,1fr)_300px] gap-8 xl:gap-10">
        <div className="min-w-0 space-y-8 sm:space-y-10">
            {/* Hero */}
            <div ref={fadeRef} className="flex flex-col lg:flex-row lg:items-center gap-8">
                <div className="flex-1 min-w-0 space-y-4">
                    <div className="flex items-center gap-3">
                        <svg
                            xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="currentColor"
                            className="icon icon-tabler icons-tabler-filled icon-tabler-inner-shadow-bottom-right w-10 h-10 text-accent-fg"
                            dangerouslySetInnerHTML={{ __html: window.SITE_LOGO_PATHS }}
                        />
                        <h1 className="text-3xl sm:text-4xl font-semibold text-fg">{title}</h1>
                    </div>
                    <p className="text-fg-muted text-sm sm:text-base max-w-xl">
                        An interactive, open-source, in-browser playground to browse the standard
                        MaterialX node library, preview materials in real-time 3D, and
                        build node graphs visually.
                    </p>
                    <div className="flex flex-wrap gap-3 pt-1">
                        <HeroOpenButton />
                        <a href="#!gallery" className="inline-flex items-center gap-2 h-10 px-4 rounded-lg border border-line-strong bg-control/80 hover:bg-hover text-sm font-medium text-fg transition-colors">
                            <MtlxIcon name="layout-grid" className="w-[18px] h-[18px] text-fg-muted" />
                            Browse gallery
                        </a>
                        <HeroLocalButton />
                    </div>
                    <p className="text-fg-subtle text-xs lg:hidden">
                        <a
                            href={links.repo}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-fg-muted hover:text-fg underline decoration-line-strong underline-offset-2"
                        >View the source on GitHub</a>
                    </p>
                </div>
                <div className="w-full max-w-[360px] mx-auto lg:mx-0 shrink-0">
                    <HeroStage active={active} busy={busy} onOpen={openHeroIn} />
                </div>
            </div>

            {/* Featured gallery */}
            {featured.length > 0 && <div className="lg:hidden"><FeaturedGallery items={featured} active={active} /></div>}

            {/* Latest blog posts (hidden until blog/posts.json loads) */}
            <div className="lg:hidden"><LatestPosts posts={posts} /></div>

            {/* Group filter */}
            <div className="flex justify-center gap-2 flex-wrap lg:hidden">
                {chips.map((g) => {
                    const isActive = filter === g.id;
                    return (
                        <button
                            key={g.id}
                            type="button"
                            aria-pressed={isActive}
                            onClick={() => setFilter(g.id)}
                            className={'h-8 px-3.5 rounded-full border text-[13px] font-medium transition-colors '
                                + (isActive
                                    ? 'border-accent-base bg-selection/20 text-accent-fg-strong'
                                    : 'border-line-strong bg-control/80 text-fg-secondary hover:bg-hover hover:text-fg')}
                        >
                            {g.label}
                        </button>
                    );
                })}
            </div>

            {/* Sections */}
            {HOME_GROUPS.filter((g) => filter === 'all' || g.id === filter).map((group) => (
                <section key={group.id} id={'home-sec-' + group.id} className="space-y-3 scroll-mt-6">
                    <div className="space-y-0.5">
                        <h2 className="text-xl font-semibold text-fg">{group.label}</h2>
                        <p className="text-sm text-fg-subtle">{group.blurb}</p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                        {HOME_CARDS.filter((c) => c.group === group.id).map((c) => (
                            <HomeCard key={c.id} card={c} />
                        ))}
                    </div>
                </section>
            ))}
            <div className="lg:hidden grid grid-cols-1 sm:grid-cols-2 gap-6"><HomeLinks links={links} /></div>
        </div>
            <HomeSidebar posts={posts} links={links} featured={featured} active={active} zoom={zoom} />
        </div>
        </div>
    );
}

window.HomeApp = HomeApp;
