# MaterialX Playground

[![Build, verify & deploy](https://github.com/joaovbs96/MaterialXPlayground/actions/workflows/deploy.yml/badge.svg)](https://github.com/joaovbs96/MaterialXPlayground/actions/workflows/deploy.yml) [![License: Apache 2.0](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE) [![MaterialX](https://img.shields.io/badge/MaterialX-v1.39.6-blue?logo=data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGEAAAA4CAMAAADaWWauAAAAQlBMVEVHcEz%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F%2F1bZCPAAAAFXRSTlMAeOfxAQIF%2FfX6jMizHjJGENqdWGkkbYMPAAADoElEQVRYw7VY23LjIAzFwY6Q06ZJGv3%2Fry43YwRIdjqznT40oeggHd2N2X%2BWxVyn248x19n85We%2BGvNzm65B0PB8CedE8Pr2YH8A8He%2BXwgU3rjMw%2FP7FxE6Ijc9It5n8hfzmCyRRaKve%2F9G%2F%2FmxOgIAJCB6%2FhpJVSMa4PfpDQDOyyC3PjiGF7a8w7n%2FxfBvJKoqEhAMEC46iHIu74qORFA6jwjpz%2FN0RAIg3Y8IzRvjeZa%2FIcSP9hwd0QMv8eEFIYkrdASCsvwdgQod80kCiCHEbyIdZvl9FnyGUJ6hRMe87AS0CIUOfl4jpGdodAQDr8ju1wiJDmNd%2FR1HILSOLlKQBgLel9oALULAAHPxQeaGViIIB1ago6QADtAg%2BAj0CCGQsUfw8kNs2DEdPQECgvMIsEljCBkVbBSDK6MjpgAcyPdv5t9BRsgW2RGK5QJC8oqdjjEBug5Z6IYAOzMJIXlFokMiYIwAFUIyTMh8zlVBYdvokAg41iGTi7X8CqHQkXKwID%2Fk1t6XWDjY5nqFkOhYnwIB%2BR90HbwSsK5QYzAEii9UFCBa1zYCGYLzZE%2FczAzBEwWqfJ%2Bx34QiQnAmoGlLlj0PXj6RYqAY%2B5OIkDwUvQ7XXHGB%2B5JzmvxcTq5GQtjuR4S6KG0I6FCVn0uiiFDuJ4SqsCaEQ%2FlbyRwj5GiuEVKnEehAe4aA95wzyhCBGbggxCc9JuczGWoEBBnrXs%2BHCOx9FULuEaxmoJDHWBEcIjgVYUVVAW%2FgAwSrWCl0KVa1T7iKrAntEMAmprFDmHngCQr4e8ia0KEOMV0NvFXN0bsHI%2Bt6xjoIEYeq%2FGJbTBEBUsTt2RvrrFG3iap8yvL8p5A1FjlrlBKXMt%2FtlIEqhDOZL72sy959igCeQrBpQrXsvVUg1GtME%2BLITuGgAqUqqhbJroriR1U0dgKaAsFjml6YIyCqCLmbkQ006maQyYeDjgxIRNjnlZk7GzL5ipVKyKEgP7r70s9Vpc%2FNKfJ8Zzwsknw4T661KaD0fDz1oVQkWXe%2FJy5k8scI4oTCCFiEEdFtBIgIzZTV6KANvbmANP7ZT1kHkyIdTYqvw0mxmTUQdQLkdUM%2FA%2BVp1%2FB2nU%2FspUvRNgK8FvYTezPzIbLzM1uHmW0V2q3D3M6t1ebk%2FtHmhOTNCR%2F9%2Frz92d442v4MNliX9%2FLZBmunI26wmuGY7UDiFq7dcJ3CmOMbyxZu4IEbHcMt3flFFmoG%2Fj%2Fb0H%2BoyQV84EOiGQAAAABJRU5ErkJggg%3D%3D)](https://github.com/AcademySoftwareFoundation/MaterialX)

MaterialX Playground is a set of in-browser tools to explore the standard MaterialX node library, preview materials in real-time 3D, compare them side by side, and build node graphs visually, all without installing anything. Everything runs 100% client-side: no data leaves your browser. Shaders are generated and compiled live through the MaterialX WebAssembly modules.

> This is an independent community project. It is **not affiliated with, endorsed by, or sponsored by** the [MaterialX](https://materialx.org/) project, the Academy Software Foundation, or the Linux Foundation. In case of any discrepancy, the [MaterialX specification](https://github.com/AcademySoftwareFoundation/MaterialX/tree/main/documents/Specification) is the definitive source of truth. See [Trademarks](#trademarks) below.

## Try it live

**[joaovbs96.github.io/MaterialXPlayground](https://joaovbs96.github.io/MaterialXPlayground/)**. You'll need a WebGL2-capable browser; it works best on desktop.

## Features

### 📖 Node Library & Documentation

![Node Library & Documentation](images/preview-docs.jpg)

A searchable, browsable reference for the entire MaterialX standard node library.

- **Every standard node**, organized by library (`stdlib`, `pbrlib`, `bxdf`, and more) and group (`npr`, `pbr`, etc.).
- **Per-signature documentation.** Nodes with multiple type signatures are documented individually, with the exact inputs, outputs, and defaults of each variant.
- **Port tables** generated directly from the node definitions (names, types, defaults), with descriptions pulled from the MaterialX specification where available and reconstructed from the `nodedef`s otherwise.
- **Live 3D preview** of each node, with editable parameters so you can see how inputs affect the result in real time; translation nodes preview a swipe comparison against their source shading model.
- **Implementation-target matrix** showing which render targets (GLSL, ESSL, MSL, Slang, OSL, MDL) each node supports, distinguishing explicit per-target implementations from ones inherited from GLSL, with a view of nodegraph implementation sources.
- **Shareable permalinks.** Every node has its own URL (`index.html#/<library>/<group>/<node>`), so you can link straight to a specific node's docs, e.g. [`#/bxdf/pbr/standard_surface`](https://joaovbs96.github.io/MaterialXPlayground/index.html#/bxdf/pbr/standard_surface).
- **Export and hand-off.** Export any node (with your edited values) as a `.mtlx` document, or send it straight into the Node Graph Editor.

### 🖼️ Material Viewer

![Material Viewer](images/preview-material.jpg)

Load and inspect MaterialX materials in 3D.

- **Image-based lighting** from a built-in HDR environment, with automatic key-light extraction (a strong sun in the image becomes a sharp analytic directional light, toggleable) and a three-way backdrop choice: a white studio room (the default), the environment itself, or none (the environment's lighting stays on in all three).
- **Drag-and-drop loading.** Drop a `.mtlx` document anywhere on the page, alone or with loose textures, a folder of textures, or a `.zip`. Textures are matched by relative path, with a UV-checker fallback for anything unresolved.
- **Curated examples.** Load official MaterialX example materials, textures included, plus the Playground's own examples (currently an animated, time-driven noise material), from a built-in presets list.
- **Interactive viewport** with orbit and zoom, optional turntable, selectable preview geometry (the Standard Shader Ball, the Shader Ball used by official MaterialX viewers, a 2D buffer view, a sphere, a cube, or a draped cloth mesh), a material picker when a document defines several, save-as-PNG, 360° turntable GIF export, and fullscreen.
- **Send to Graph Editor** to keep working on the current material in the Node Graph Editor.
- **Animated materials.** `time` and `frame` nodes are driven the way MaterialXView drives them: seconds since the page loaded and a per-frame counter, shared by every view so the Compare panes stay in lockstep. Both reach the shader as 32-bit floats, so after a couple of days with the same page open the animation timing gets coarser; reloading the page resets it.

### 🔀 Material Compare

![Material Compare](images/preview-compare.jpg)

Render two MaterialX materials side by side and see exactly where they differ.

- **Two independent documents**, loaded the same way as the Material Viewer — drag-and-drop (a single `.mtlx`, a `.zip`, or loose files) or file/folder pickers — one per side, with identical camera and lighting.
- **Per-pane MaterialX version.** Each side can render through its own vendored MaterialX version, so you can see exactly what a document looks like under one MaterialX release versus another.
- **Three display modes**: side by side, a swipe slider, and a difference heatmap. A **Show difference** checkbox adds the difference as a third pane in side-by-side mode, or into either half of the slider (**Switch Views** swaps which side it takes).
- **GPU difference rendering** that updates live while orbiting: a per-pixel absolute color difference, log-scaled through a false-color ramp.
- **Live statistics** — SSIM, RMSE, PSNR, and mean absolute difference — recomputed automatically as the camera, documents, or environment change.
- **Synced cameras** and shared environment controls (import `.hdr`/`.exr`, rotation, exposure, background) and geometry selection, so both renders stay lit and framed identically.

### 🕸️ Node Graph Editor

![Node Graph Editor](images/preview-nodegraph.jpg)

Build MaterialX node graphs visually.

- **Drag-and-drop graph editing** built on React Flow, with an add-node search (filterable by type), automatic wiring, and keyboard shortcuts throughout.
- **Quick insert from a wire.** Drag a connection onto empty canvas to pick a compatible node, pre-filtered and wired up automatically.
- **Nested nodegraphs.** Enter and edit nodegraph scopes with breadcrumb navigation, group a selection into a new nodegraph in one step, or dissolve one back into its nodes.
- **Undo/redo** across edits, including structural ones.
- **Live 3D preview** of the selected node or output, with a pin option to freeze the preview on a specific node while you work elsewhere.
- **Copy/paste** that preserves the nodes' relative arrangement.
- **One-click automatic layout** of the current graph.
- **Document colorspace picker**, setting the working colorspace of the document.
- **Non-destructive disconnects.** Removing a connection or deleting an upstream node restores the input's previous value, or the definition default.
- **Document view** to inspect the generated MaterialX XML with syntax highlighting, and copy it.
- **ShadingLanguageX code editor.** Read and edit the document as [ShadingLanguageX](https://github.com/jakethorn/ShadingLanguageX) code beside the graph: Compile rebuilds the node graph from the code, and Decompile rewrites the code from the graph.
- **ShadingLanguageX nodes.** Write a nodegraph as ShadingLanguageX code on the node itself.
- **Validate** the current document and see errors and warnings.
- **Import/export** `.mtlx`, with a `.zip` export option that bundles the textures used. Start from an empty document, a curated official example, or a material handed off from the docs pages or the Material Viewer.
- **Cross-links.** Open the current material in the Material Viewer, or jump from any node to its documentation page.

## Running locally

Requires Node 24.8 or newer.

A fresh clone runs with one setup pass, then serve the folder with any static file server:

```bash
npm ci
npm run vendor
npm run build

# Python 3
python -m http.server 8000

# or Node
npx serve .
```

`npm run vendor` needs network access once; it also fetches the ~20 MB OpenUSD Scene Viewer runtime into `vendor/usd-webview-bindings/`, which only USD stages need (the Scene Viewer also opens glTF, GLB, OBJ, PBRT v4 and Mitsuba scene files, with their materials converted to MaterialX), and the ShadingLanguageX (`.mxsl`) compiler into `vendor/mxslc/`. If your clone lives inside a OneDrive-synced folder, `npm run vendor` can fail with `EPERM`; clone outside synced folders instead.

Then open <http://localhost:8000/>. Serving over HTTP is required; opening `index.html` via `file://` won't work, because the app fetches its `.jsx`, WASM, and library files.

Development works the same way: edit a `.jsx`/`.js` file and reload. Sources are transformed in the browser by Babel Standalone, and every derived artifact (vendored libraries, pre-generated node-library data) is committed. Build tooling is only needed when you change one of those generated inputs; see [Generated files](#generated-files).

### URLs / routing

The app is a hash-routed single page:

| View | URL |
| --- | --- |
| Home | `index.html` (or `#!home`) |
| Node Library & Documentation | `index.html#!docs` (deep links: `#/<library>/<group>/<node>`) |
| Material Viewer | `index.html#!viewer` |
| Material Compare | `index.html#!compare` |
| Node Graph Editor | `index.html#!graph` |
| What is MaterialX? | `index.html#!what-is-materialx` |
| VS Code extension | `index.html#!vscode` |

### Debugging

Verbose console output is off by default. Two opt-in flags can be set in the browser console (reload afterwards):

```js
localStorage.setItem('mtlxDebugShaders', '1'); // log generated GLSL, uniforms, and preview documents
localStorage.setItem('mtlxPerfLog', '1');      // log graph-editor timing (scope builds, layout, previews)
```

Remove the keys (`localStorage.removeItem(...)`) and reload to turn them off again.

Compile-speed kill switches, all on by default, set to `'0'` to disable:

```js
localStorage.setItem('mtlx_light_limit', '0');            // per-tool stage-light slot tiers
localStorage.setItem('mtlx_const_inputs', '0');            // fold compile-heavy scalar inputs into GLSL consts
localStorage.setItem('mtlx_scene_parallel_compile', '0');  // no-await parallel driver compiles in the Scene
localStorage.setItem('mtlx_scene_fast_display', '0');      // skip full regen on a display-transform-only change
localStorage.setItem('mtlx_scene_overlap_geometry', '0');  // join Scene driver compiles before textures and geometry
localStorage.setItem('mtlx_feature_gated_shaders', '0');   // generate shadow, occlusion and sky-visibility code always
localStorage.setItem('mtlx_scene_texture_fast', '0');      // header-read dimensions and one resized PNG/JPEG decode
localStorage.setItem('mtlx_texture_decode_limit', '0');    // cap on concurrent EXR, HDR and TIF decodes
localStorage.setItem('mtlx_scene_prefilter_fix', '0');     // use the GGX-prefiltered environment in the Scene
```

## VS Code extension (experimental)

The playground also ships as a VS Code extension: opening a `.mtlx` file brings up the Node Graph Editor and Material Viewer beside the text editor, with edits synced live in both directions (graph edits keep your file's formatting and comments), plus in-editor validation diagnostics, hover documentation, outline and go-to-definition/find-references, rename, document formatting, file links, snippets, auto-complete, color swatches with a picker, and the node library documentation as its own panel. A MaterialX Playground sidebar holds quick actions, an Insert Node panel, the document's textures and files, and an outline. A read-only Scene Viewer opens USD (`.usd`, `.usda`, `.usdc`, `.usdz`), glTF (`.gltf`, `.glb`) and OBJ files, and a "New Material from Example" gallery drops a ready-made material into your workspace. The views follow your VS Code color theme by default.

> ⚠️ **Early, experimental release.** The extension is a work in progress and hasn't had wide testing yet, so expect rough edges and please report anything broken on the [issue tracker](https://github.com/joaovbs96/MaterialXPlayground/issues).

### Install

Requires VS Code 1.100 or newer.

Install [MaterialX Playground from the VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=MaterialXPlayground.materialx-playground), or run `code --install-extension MaterialXPlayground.materialx-playground`. Then open any `.mtlx` file: the playground opens beside the text editor automatically (configurable via the `materialxPlayground.*` settings; the older `materialx.*` names still work). All commands are under "MaterialX Playground:" in the Command Palette, including the standalone node documentation browser.

For offline machines and editors without the Marketplace, install from the `.vsix`:

1. Download the `.vsix` asset (named like `materialx-playground-vscode-v2026.8.3.vsix`) from the [VS Code extension page](https://joaovbs96.github.io/MaterialXPlayground/#!vscode) or the [latest release](https://github.com/joaovbs96/MaterialXPlayground/releases/latest).
2. Install it either way:
   - **VS Code UI:** Extensions view → `···` (Views and More Actions) menu → **Install from VSIX…** → pick the downloaded file. Equivalently, run **"Extensions: Install from VSIX…"** from the Command Palette, or just drag the `.vsix` file onto the Extensions view.
   - **Command line:** `code --install-extension path/to/materialx-playground-vscode-<version>.vsix`

The packaged extension is fully self-contained: it bundles the MaterialX libraries, curated examples, and spec content, and performs no network requests.

### Update / uninstall

Marketplace installs update themselves. A `.vsix` install does not: download the `.vsix` from a newer release and install it over the existing one the same way. To uninstall, remove "MaterialX Playground" from the Extensions view, or run `code --uninstall-extension MaterialXPlayground.materialx-playground`. If you installed a `.vsix` from an older release, its ID was `local.materialx-playground`: uninstall that one first, before installing a new version.

## Desktop app (experimental)

The playground also ships as a standalone desktop app for Windows, macOS and Linux. It is the same playground, packaged with the MaterialX libraries and examples inside, so it runs fully offline: its only network request is an optional check for new releases on GitHub, which can be turned off in Settings. `.mtlx` files can be associated with it and opened straight from the file manager.

> ⚠️ **Early, experimental release.** The desktop builds are new and have had far less testing than the website. Please report anything broken on the [issue tracker](https://github.com/joaovbs96/MaterialXPlayground/issues). There are no auto-updates: download a newer release and install it over the old one.

### Install

Download the asset for your platform from the [latest release](https://github.com/joaovbs96/MaterialXPlayground/releases/latest):

- **Windows:** the `.exe` installer, or the portable `.exe` if you would rather not install.
- **macOS:** the `.dmg` (or the `.zip` if you prefer to unpack it yourself).
- **Linux:** the `.AppImage` (mark it executable and run it) or the `.deb`. AppImage needs `libfuse2` on recent distributions.

To make it the default app for its file types (`.mtlx`, USD, glTF/GLB, OBJ/MTL, pbrt) on Windows, tick **Set as default app** on the installer's last page. Windows only lets you choose default apps yourself, so this opens **Settings > Default apps** on MaterialX Playground's page, where you confirm the types you want; you can also go there any time later. On macOS, use Finder's **Get Info > Open with > Change All...** on a file of that type.

### First launch on macOS

The macOS builds are **not notarized** (that needs a paid Apple Developer account), so the first launch takes an extra step:

1. Open the app. macOS refuses it and says it cannot verify the developer.
2. Go to **System Settings > Privacy & Security**, scroll to the Security section, and choose **Open Anyway** next to the message about the app.
3. Confirm. Later launches behave normally.

Right-clicking the app and choosing Open no longer works as a bypass on macOS 15 and newer, so use System Settings.

### Troubleshooting

- **Safe mode.** Turns off hardware acceleration (software rendering, slower but more compatible). Turn it on from **Settings > Safe mode**, or launch the app with `--safe-mode`. Use it if a view stays blank or the app crashes on your machine; a repeated graphics crash also offers to turn it on for you.
- **Crash dialogs.** If a window's page crashes, a dialog offers to reload it (the document is restored from disk, with unsaved graph edits offered from the autosave) or close the window. If the graphics process itself crashes, a small notice appears and rendering keeps going; use **View > Reload** if a view stays blank. If a page stops responding, a dialog appears after a delay (shader compilation can legitimately take a while) offering to keep waiting, force-reload, or close the window.
- **Settings file location.** Preferences (including safe mode) live in `mtlx-settings.json` under the app's user data folder: Windows `%APPDATA%\materialx-playground-desktop`, macOS `~/Library/Application Support/materialx-playground-desktop`, Linux `~/.config/materialx-playground-desktop`.

## Embedding (experimental)

Drop a single material into any other web page as a lightweight, chromeless viewer, the same idea as embedding a YouTube video. The easiest way to start is the **Embed Builder** on the home page: configure the embed against a live preview and copy a ready-made snippet.

- **Two ways to embed**: a plain `<iframe>` configured entirely through the query string (no JavaScript needed), or the `<materialx-viewer>` custom element, one `<script>` tag with an HTML attribute API. The element also lazy-loads and caps how many viewers run at once, which matters for pages showing many materials.
- **Everything is configurable**: document URL, geometry, which material to show, initial camera, environment map, lighting, auto-rotate, an opt-in HUD, transparent backgrounds, theming, and the MaterialX version.
- **Sane defaults for someone else's page**: plain scrolling reaches the host page (zoom is Ctrl/Cmd+wheel), reduced-motion settings pause auto-rotate, and configuration mistakes fall back safely and report through an event instead of failing silently.
- **Self-hostable**: the offline release zip ships everything the embed needs.

See [docs/EMBEDDING.md](docs/EMBEDDING.md) for the full reference: every query parameter and attribute, the element's methods and events, loading documents the embed can't fetch itself, performance notes, and self-hosting instructions.

## Compressed textures (KTX2)

Both the Material Viewer and the Scene understand `.ktx2` (Basis Universal UASTC) textures through the same texture path as `.png`/`.jpg`/`.tif`/`.exr`/`.hdr`. Install the encoder once with:

```
npm run setup:ktx
```

This downloads Khronos [KTX-Software](https://github.com/KhronosGroup/KTX-Software) into a repo-local `tools/ktx/` folder (not committed) and reports the resulting `toktx --version`. Then cook a folder of textures with:

```
node scripts/cook-textures.mjs <folder> [--quality fast|default|high] [--jobs N] [--dry-run] [--force] [--encoder auto|toktx|basis]
```

This recurses into subfolders and writes a `.ktx2` sibling next to each source texture (skipping `.tx`/`.tex` and never overwriting an existing `.ktx2`, unless `--force`). When you drop or pick a folder that contains both `name.<ext>` and `name.ktx2` (per UDIM tile too), the app always prefers the `.ktx2` sibling and ignores the original — the original file is never modified or deleted.

`--encoder auto` (the default) uses `toktx` when it can be found (`KTX_TOKTX` env var, `tools/ktx/bin/toktx`, or PATH), and otherwise falls back to a vendored wasm Basis Universal encoder with a loud warning. The wasm fallback hard-caps source images at 12,582,912 pixels, so a 4096x4096 source is silently downscaled to about 3547x3547 before encoding; `toktx` has no such cap and encodes true 4096x4096 output. Run `npm run setup:ktx` to get `toktx` and avoid the fallback.

## Tech stack

- [MaterialX](https://github.com/AcademySoftwareFoundation/MaterialX) (WebAssembly build: core + GenShader)
- [React 18](https://react.dev/) (UMD) + [Babel Standalone](https://babeljs.io/docs/babel-standalone) (in-browser JSX)
- [three.js](https://threejs.org/) for the 3D previews
- [React Flow](https://reactflow.dev/) for the node graph editor, with [dagre](https://github.com/dagrejs/dagre) for automatic layout
- [Tailwind CSS](https://tailwindcss.com/) (vendored Play build) for styling
- [KaTeX](https://katex.org/) for math in the docs, [highlight.js](https://highlightjs.org/) for XML highlighting, [JSZip](https://stuk.github.io/jszip/) for zipped texture sets

All third-party JS/CSS libraries are vendored into a committed `vendor/` folder (pinned versions, refreshed via `npm run vendor`), so the app makes no CDN requests at runtime. The one runtime exception is MaterialX example/preset/texture content, fetched from `raw.githubusercontent.com` on demand. If a local `vendor/materialx/` snapshot is present (as in the packaged offline build), that too is read from disk and the app performs zero network access. See [docs/BUILDING.md](docs/BUILDING.md) for the details.

## Generated files

Some files in this repo are produced by scripts rather than written by hand: the vendored third-party libraries in `vendor/`, the pre-parsed node-library data in `js/gen/`, the extracted MaterialX version, the precompiled embed viewer bundles in `embed/gen/`, and the VS Code webview mirror. All of them are committed, which is why a clone runs without any build step. They only need to be regenerated when one of their inputs changes (for example, bumping a library version), using `npm run build`; `npm run check` and CI then verify that the committed files match their inputs, so the two can't drift apart. See [docs/BUILDING.md](docs/BUILDING.md) for the full pipeline, deployment details, and a "what changed → what to run" table.

---

## Roadmap

The full, current roadmap lives in [ROADMAP.md](ROADMAP.md) and renders on the site's [Roadmap page](#!roadmap) at view time.

- Custom geometry load support as GLB/GLTF/OBJ for all tools (USD/USDZ TBD).
- **Interactive tutorials subsite**: a guided, hands-on set of MaterialX tutorials, served alongside the app (in progress).
- **VS Code extension**: a custom `.mtlx` editor with live preview, validation, and hover docs, built on the same engine as the web app (in progress — [early experimental builds](#vs-code-extension-experimental) are available from the releases page).

Have a feature request or idea? File it on the [issue tracker](https://github.com/joaovbs96/MaterialXPlayground/issues).

## Contributing

Issues and pull requests are welcome. Please file bugs and feature requests via the [issue tracker](https://github.com/joaovbs96/MaterialXPlayground/issues).

## Versioning

Releases use calendar versioning in the form `YYYY.M.patch`: for example, `2026.8.0` is the first release of August 2026, and a second release that month would be `2026.8.1`. The playground's version is independent of the MaterialX library version it ships (shown in the badge at the top of this page). See the [changelog](CHANGELOG.md) for what each release contains.

## Asset credits

**Shader Ball.** `models/shaderball.glb` and `models/shaderball_simple.glb` are GLB conversions of the ["Standard Shader Ball"](https://github.com/usd-wg/assets) by Chris Rydalch and André Mazzone (USD Working Group; original scene concept by Thomas Anagnostou), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [`models/LICENSE_shaderball.txt`](models/LICENSE_shaderball.txt) for the full attribution and modification notice.

**MaterialX Shader Ball.** `models/shaderball_mtlx.glb` is an unmodified copy of [`Geometry/shaderball.glb`](https://github.com/AcademySoftwareFoundation/MaterialX/tree/gh-pages/Geometry) from the [MaterialX](https://github.com/AcademySoftwareFoundation/MaterialX) project's gh-pages branch, licensed [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). See [`models/LICENSE_shaderball_mtlx.txt`](models/LICENSE_shaderball_mtlx.txt).

**Cloth mesh.** `models/cloth_base_mesh.glb` is ["Cloth base mesh"](https://sketchfab.com/3d-models/cloth-base-mesh-3892a25754c7452eabe772ff691e4c6f) by Javier.Herrera, via Sketchfab, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [`models/LICENSE_cloth.txt`](models/LICENSE_cloth.txt).

**Dragon.** `models/dragon.glb`, shown on the About page, is sourced from the [DragonAttenuation](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/DragonAttenuation) model in the Khronos glTF Sample Assets repository. The dragon model is based on the one from [Morgan McGuire's Computer Graphics Archive](https://casual-effects.com/data). Original dragon mesh data based on a [Stanford Scan](http://www.graphics.stanford.edu/data/3Dscanrep/) © 1996 Stanford University (conversion and cleanup © 2017 Morgan McGuire). It is not covered by this repository's Apache 2.0 license: Stanford allows redistribution and research use with acknowledgement, but not commercial use without its permission. See [`models/LICENSE_dragon.txt`](models/LICENSE_dragon.txt).

**HDRI.** The default environment lighting (`env_maps/standard_shader_ball_env_512.exr`) is a studio environment built to match the Standard Shader Ball scene's geometry, see license above. The repo also ships ["Studio Kontrast 04"](https://polyhaven.com/a/studio_kontrast_04) by Grzegorz Wronkowski, via [Poly Haven](https://polyhaven.com/), licensed [CC0](https://polyhaven.com/license). See [`env_maps/LICENSE.txt`](env_maps/LICENSE.txt).

**UV checker texture.** `images/CustomUVChecker_byValle_2K.png` was generated with the ["UV Checker Map Maker"](https://uvchecker.atlux.one) tool by Valle, whose [EULA](https://uvchecker.atlux.one/EULA.html) grants free use of the images it produces.

**Icons.** UI icons are from [Tabler Icons](https://tabler.io/icons) by Paweł Kuna, licensed [MIT](images/tabler-icons/LICENSE.txt), inlined as SVG paths in `js/shared/ui-commons.js`.

**MaterialX logo.** `images/materialx-logo.svg` is the official MaterialX project logo, © the Academy Software Foundation, from [AcademySoftwareFoundation/artwork](https://github.com/AcademySoftwareFoundation/artwork). It is used here only to identify the MaterialX project; see [Trademarks](#trademarks).

**Patchwork rug material.** `materials/Motley_Patchwork_Rug/` is the Motley Patchwork Rug material from the [AMD GPU Open](https://gpuopen.com/) material library, licensed [MIT](materials/Motley_Patchwork_Rug/LICENSE.txt), copyright 2022 AMD.

**Draco decoder.** `vendor/three/DRACOLoader.js` and `vendor/three/draco/` are the [Draco](https://github.com/google/draco) mesh-compression decoder bundled with three.js@0.128.0, © Google, licensed [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). See [`vendor/three/draco/LICENSE.txt`](vendor/three/draco/LICENSE.txt).

## License

Released under the [Apache License 2.0](LICENSE). The MaterialX standard libraries vendored under `libraries/` are © the Academy Software Foundation and its contributors, also under the Apache License 2.0.

## Trademarks

MaterialX™ is a trademark of the Academy Software Foundation, a project of the Linux Foundation. All other trademarks are the property of their respective owners.

References to MaterialX in this project are nominative and descriptive only, used to identify the technology this tool works with. The MaterialX logo appears in this project's interface solely to identify the MaterialX project and the version of the MaterialX libraries in use, and links to the official MaterialX documentation; this use does not imply any affiliation with or endorsement by the trademark holders. This project is **not affiliated with, endorsed by, or sponsored by** the MaterialX project, the Academy Software Foundation, or the Linux Foundation, and nothing here should be read as implying any official status. Where this document and any policy published by the Academy Software Foundation or the Linux Foundation (including the Linux Foundation Trademark Usage Guidelines) differ, the Foundation's policy governs.
