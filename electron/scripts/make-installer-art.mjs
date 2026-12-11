#!/usr/bin/env node
// make-installer-art.mjs: one-time generator for the Windows installer's
// branding bitmaps. Run it manually and commit its output; re-run it if
// the mark, the name or the colours change.
//
//   build/installerSidebar.bmp  164x314  welcome and finish pages (the
//                                        uninstaller reuses it)
//   build/installerHeader.bmp   150x57   top-right of every inner page
//
// electron-builder picks both up by these default names (nsis.installerSidebar
// / nsis.installerHeader), so electron/package.json needs no entry. NSIS
// wants uncompressed 24-bit BMPs at exactly these sizes.
//
// The art is drawn as HTML (the Playground mark from js/site-header.js,
// the app's graphite theme colours and the background grid used across the
// site and app) and rendered with the repo's Playwright Chromium, then
// re-encoded as 24-bit BMP. Pass a Chromium binary with PW_EXE if
// Playwright's own browser isn't installed.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { Jimp } from 'jimp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ELECTRON_DIR = path.resolve(__dirname, '..');
const BUILD_DIR = path.join(ELECTRON_DIR, 'build');

// The Playground mark (js/site-header.js's ICON_NAV_PLAYGROUND): a disc
// and a quarter-arc highlight. Drawn like the app icon (images/logo.png,
// electron/build/icon.png): the arc is white on the disc, not cut out of it.
const MARK_PATH = 'M12,2 C17.523000717163086,2 22,6.4770002365112305 22,12 C22,17.523000717163086 17.523000717163086,22 12,22 C6.4770002365112305,22 2,17.523000717163086 2,12 C2,6.4770002365112305 6.4770002365112305,2 12,2 C12,2 12,2 12,2 ZM18,11 C17.447715759277344,11 17,11.447714805603027 17,12 C17,14.76142406463623 14.76142406463623,17 12,17 C11.447714805603027,17 11,17.447715759277344 11,18 C11,18.552284240722656 11.447714805603027,19 12,19 C15.86599349975586,19 19,15.86599349975586 19,12 C19,11.447714805603027 18.552284240722656,11 18,11 C18,11 18,11 18,11 Z';
const [MARK_DISC, MARK_ARC] = MARK_PATH.split('ZM').map((d, i) => (i ? 'M' + d : d + 'Z'));
const mark = (size) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24"><path fill="${C.icon}" d="${MARK_DISC}"/><path fill="${C.iconArc}" d="${MARK_ARC}"/></svg>`;

// Graphite theme (js/gen theme tokens): surface base, a subtle line, the
// accent and the foreground ramp.
const C = {
    base: '#111827',
    raised: '#1f2937',
    grid: 'rgba(75, 85, 99, 0.7)',
    accent: '#60a5fa',
    // The app icon's own colours (images/logo.png).
    icon: '#60a5fa',
    iconArc: '#ffffff',
    fg: '#f3f4f6',
    muted: '#9ca3af',
    ink: '#111827',
    inkMuted: '#4b5563',
};
// The Playground's own stack (js/site-header.css's --site-font-sans), with
// single-quoted names: this goes inside double-quoted style attributes. It
// is the system UI font, so run this on Windows for the one the app shows
// there (Segoe UI Variable on Windows 11).
const FONT = "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif";
// The grid used across the site, shared by both images.
// `y` shifts the horizontal lines: the header moves them off its text.
const grid = (y = -1) => `background-color:${C.base};background-image:linear-gradient(${C.grid} 1px, transparent 1px),linear-gradient(90deg, ${C.grid} 1px, transparent 1px);background-size:16px 16px;background-position:-1px ${y}px`;

const SIDEBAR = `
<div style="width:164px;height:314px;box-sizing:border-box;position:relative;overflow:hidden;
    ${grid()};font-family:${FONT}">
  <div style="position:absolute;left:0;right:0;bottom:0;height:120px;background:linear-gradient(rgba(17,24,39,0),${C.base} 70%)"></div>
  <div style="position:absolute;left:20px;top:28px">${mark(56)}</div>
  <div style="position:absolute;left:20px;right:16px;top:100px;color:${C.fg};font-size:19px;line-height:23px;font-weight:700;letter-spacing:-0.2px">MaterialX<br>Playground</div>
  <div style="position:absolute;left:20px;right:16px;bottom:22px;color:${C.muted};font-size:11px;line-height:16px">Material Viewer<br>Graph Editor<br>Scene Viewer</div>
</div>`;

// The header: the sidebar's dark grid, with the mark and name centred
// vertically as one block. Each line box is exactly the font size, so the
// two lines' visual middle is the block's middle and lines up with the mark.
// Horizontal lines at 13, 29 and 45px: 29 falls in the gap between the
// two lines of the name, so no line runs through the text.
const HEADER_GRID_Y = -3;
const HEADER = `
<div style="width:150px;height:57px;box-sizing:border-box;${grid(HEADER_GRID_Y)};display:flex;align-items:center;justify-content:center;gap:8px;font-family:${FONT}">
  ${mark(28)}
  <div style="color:${C.fg};font-size:12px;line-height:13px;font-weight:700">MaterialX<br>Playground</div>
</div>`;

async function render(page, html, width, height, outName) {
    await page.setViewportSize({ width, height });
    await page.setContent(`<!doctype html><html><body style="margin:0">${html}</body></html>`);
    const png = await page.screenshot({ clip: { x: 0, y: 0, width, height }, omitBackground: false });
    const img = await Jimp.read(png);
    // Flatten onto opaque pixels: NSIS wants a plain 24-bit BMP.
    img.scan(0, 0, img.bitmap.width, img.bitmap.height, (x, y, idx) => { img.bitmap.data[idx + 3] = 255; });
    const bmp = await img.getBuffer('image/bmp');
    await fs.writeFile(path.join(BUILD_DIR, outName), bmp);
    console.log('[make-installer-art] wrote build/' + outName + ' (' + width + 'x' + height + ', ' + bmp.length + ' bytes)');
}

async function main() {
    // Grayscale antialiasing: a BMP shown on any machine must not carry the
    // subpixel (ClearType) colour fringes of the machine that rendered it.
    const launch = { args: ['--disable-lcd-text'] };
    if (process.env.PW_EXE) launch.executablePath = process.env.PW_EXE;
    const browser = await chromium.launch(launch);
    try {
        const page = await browser.newPage({ deviceScaleFactor: 1 });
        await render(page, SIDEBAR, 164, 314, 'installerSidebar.bmp');
        await render(page, HEADER, 150, 57, 'installerHeader.bmp');
    } finally {
        await browser.close();
    }
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
