# Changelog

Notable changes to MaterialX Playground, newest first. Versions are calendar-based (`YYYY.M.patch`); see [Versioning](https://github.com/joaovbs96/MaterialXPlayground/blob/main/README.md#versioning) in the README.

Full notes for every release, including every fix, are on the [GitHub Releases page](https://github.com/joaovbs96/MaterialXPlayground/releases). This file is a plain-language summary.

## 2026.12.5 (2026-12-17)

### VS Code extension
- Scene Viewer: pressing Cancel right after opening a scene now stays cancelled and offers Reload; before, the loading overlay could come back on its own.
- Released so the extension can be published to the Visual Studio Marketplace. Publishing now uses Marketplace Trusted Publishing, with no stored credentials.

## 2026.12.4 (2026-12-16)

### VS Code extension
- "Filter Node Docs by Current File" now keeps the filter when it opens the Node Documentation panel; before, the panel taking focus cleared it straight away.
- Released so the extension can be published to the Visual Studio Marketplace.

## 2026.12.3 (2026-12-16)

### VS Code extension
- Same contents as 2026.12.2, released again so the extension can be published to the Visual Studio Marketplace. The 2026.12.2 package was held back by an over-strict publish check, which is now fixed.

## 2026.12.2 (2026-12-16)

### Node Graph Editor
- The node list's filter box now searches the whole document, grouped by nodegraph with the current one first. Ctrl+F focuses it, and picking a result opens its nodegraph and frames the node.
- Nodes inside a minimized backdrop stay reachable without opening it: clicking one in the node list or the search shows it in the side panel and highlights its backdrop, hovering its row names it on the backdrop, and double-clicking the row expands the backdrop. Double-clicking a backdrop's row expands it too, and deleting such a node opens its backdrop first.
- Align and Distribute for the selected nodes, as icon rows in the Edit menu and the right-click menu.
- F frames the selection and Shift+F fits the whole graph; Select upstream and Select downstream; wires between selected nodes are highlighted in their type color.
- Auto Layout keeps each backdrop together: an open backdrop is fitted around its own nodes, and a minimized one is placed like a single node and carries its hidden nodes along.
- Node inputs show color swatches and checkboxes, and values set in the document read brighter than defaults.
- Older documents show a bar offering to upgrade them to the current MaterialX version.
- Dropping or importing only textures binds them without reloading the document, so unsaved edits and undo history are kept.
- Moving nodes and backdrops saves the exact dropped positions, and box selection is faster on large graphs.
- Keyboard shortcuts are listed in Help and next to menu items, with Cmd and Option labels on macOS; menus can be used fully from the keyboard.

### VS Code extension
- The Scene Viewer opens USD scenes in VS Code again (it reported that the USD runtime was not installed).

## 2026.12.1 (2026-12-15)

### MaterialX 1.39.6
- MaterialX 1.39.6 is now the default runtime, with the new `maxcomponent` and `mincomponent` nodes and the Color Interop Forum color spaces; 1.39.5 and 1.39.4 stay available in the Material Viewer, Compare and embeds.
- Materials can look slightly different on 1.39.6 because of upstream shading changes (layering of opaque BSDFs, Fresnel-tinted energy compensation, the OpenPBR thin-walled subsurface and thin-film fixes); a colorspace MaterialX cannot convert is now ignored with a notice instead of failing the material.
- The Material Gallery thumbnails are rendered with MaterialX 1.39.6, and the gallery page says which version renders them.
- VS Code completions and Insert Node now include the nodes added in 1.39.6.
- Exporting shader code after switching the MaterialX version in the Material Viewer now uses the version you switched to.
- An embed that asks for an older MaterialX version loads only that version and reports it in `mtlx-ready`; the Embed Builder greys out versions that are not available.

### Home page
- A reworked home page: a sidebar with featured news, the latest blog posts and project links, compact tool cards that show their description on hover, and an Open material menu to open a material, open a scene or start a new material graph.
- New Browse gallery and Use it locally buttons; the second links to the desktop app and VS Code extension pages.

### Node Graph Editor
- Create and edit MaterialX backdrops to group and document nodes: Ctrl+B wraps the selected nodes, Ctrl+Shift+B removes a backdrop and keeps its nodes, and backdrops can be moved, minimized, renamed, annotated and colored. Backdrops already in a file are shown too.
- The camera button opens a menu with Save Screenshot and Record GIF.

### Material Viewer and Compare
- Editing an open `.mtlx` file outside the app now re-renders the Material Viewer in place, keeping its camera, environment, backdrop and picked material.
- Animated materials can be recorded as GIFs from the current camera; Turntable also plays the animation.
- The 2D buffer geometry is available in the Material Viewer and Material Compare.

### Scene Viewer
- Export USD now keeps the dome light, with its texture, intensity and orientation; PBRT and Mitsuba image lights export as a textured dome light.
- USD stages that reference several `.mtlx` files now pick the right file for each material, and a material that cannot be found shows a warning instead of using another one.

### Textures
- Image textures now reach the shader the way MaterialX reads them: RGB stays as stored under any alpha (TIF and TGA RGBA normal maps no longer lose their color), 1 and 2 channel EXRs and gray+alpha PNG, TIF and TGA files read like MaterialX, and the zip export's texture conversion keeps RGB under alpha.

### Node Specs
- Nodes that share a name across libraries, such as the BSDF `mix` and the compositing `mix`, now show only their own signatures.

### Desktop app
- A start screen with recent files and thumbnails, open actions for materials and scenes, and links to each tool.
- Open scenes from File > Open, Open Recent and the Scene Viewer's picker.
- Open `.mxsl` files, with hot reload; documents also reload when their textures change on disk, and files opened from the in-page pickers hot reload too.
- The Windows installer registers the app in Settings > Default apps and has the Playground's own art.

### Look and feel
- A quieter design across the site, the desktop app and VS Code: sentence-case labels, no glows, and number fields that always use a dot as the decimal separator.

## 2026.10.1 to 2026.10.3 (2026-10-08 to 2026-10-09)

- Added a Desktop app page with downloads for Windows, macOS and Linux, install steps for each system, and a list of what the app can do.
- The VS Code extension page is up to date again: it now covers the sidebar, formatting, rename, themes, the example gallery and the Scene Viewer, and shows the right install and uninstall steps.
- Added a blog, linked from the header, with a "Latest posts" strip on the home page.
- The Scene Viewer now honours clamp and mirror texture address modes on PNG and JPG textures.
- A material opened from the Scene Viewer's "Open in Graph Editor" now opens as view only, with a banner and an Export .mtlx button to save an editable copy.
- The Scene Viewer's wording is now generic instead of USD-specific: "Scene" instead of "Stage", "Scene selection" instead of "Root layer", "objects" instead of "prims", and so on.
- The Scene Viewer's Scene card now shows the loaded file, its format, the files loaded (with a list that marks missing files), units and up axis where the scene declares them, a camera picker and a Reload button, including in VS Code.
- The Scene Viewer's Statistics now count nodes separately from meshes and show how many meshes are visible; the scene name row is gone.
- The Scene Viewer's selection outline is now smooth instead of jagged, 2 px wide and scaled for high-density displays.
- Fixed the Scene Viewer loading every scene file in a folder instead of just the one you opened; it now loads only the opened file and what it actually references.
- In VS Code, binary USD scene files (`.usdc`, binary `.usd`) now load the files they reference on demand, and UDIM textures referenced from `.mtlx` files in a scene are found.
- In VS Code, finding and loading a scene's files is now part of the Scene Viewer's progress bar, shows files and MB loaded, and can be cancelled; a cancelled load offers Reload. Files already loaded are reused when the scene reloads.
- The Scene Viewer's Scene selection dropdown and "Load" controls are hidden in VS Code, since the opened file is always the root there.
- The Scene Viewer's material panel no longer shows an unusable 3D preview column in VS Code; the node graph now fills the panel.
- The VS Code extension's webviews (playground, docs panel, Scene Viewer) no longer have an extra gap on the left and right edge.
- The VS Code extension now has "Open in Graph Editor" and "Open in Material Viewer" commands, in the Command Palette and the Explorer/editor-tab context menus, in place of the old single "Open MaterialX Document" command there; opening a file that's already open switches its view in place instead of opening a second tab.
- The VS Code extension's settings moved to `materialxPlayground.defaultView`, `materialxPlayground.openBehavior` and `materialxPlayground.autoOpenPlayground`; the old `materialx.*` names still work but are marked deprecated.
- The VS Code extension can now open USD stages (`.usd`, `.usda`, `.usdc`, `.usdz`), glTF/GLB scenes (`.gltf`, `.glb`) and OBJ meshes (`.obj`) in the experimental Scene Viewer, with the "Open in Scene Viewer" command or Open With.
- The Scene Viewer now opens automatically when you open a scene file, same as the Playground does for `.mtlx` files; turn it off with the new `materialxPlayground.autoOpenSceneViewer` setting.
- The VS Code extension now has a "New Material from Example" command that copies a ready-made standard_surface or OpenPBR material into your workspace and opens it, also available from the Explorer folder context menu.
- The VS Code extension now offers snippets for common material patterns and auto-complete for node names, node inputs and reference attributes in `.mtlx` files.
- Attribute auto-complete now offers only the attributes valid for the element you're editing (a node, a node definition input, a look, and so on), instead of one generic list.
- The VS Code extension now has a toolbar preview button, a file icon for `.mtlx` files, an outline with go to definition and find references, and color swatches with a picker in the text editor.
- Large 4K and 8K textures now load in the VS Code extension.
- The VS Code extension is ready for publishing to the VS Code Marketplace and Open VSX as a preview; until it is listed, install the `.vsix` from the releases page. If you installed it from a GitHub release before, uninstall `local.materialx-playground` first, because the extension ID changed.
- Referenced textures and includes must now stay inside the opened workspace folder (or next to the file, if no folder is open).
- Validation now runs off the editor thread and no longer reads files named by an `xi:include`.
- Added support for VS Code's Restricted Mode.
- The extension package is smaller: it now ships only the spec docs, license and one fallback material from the offline MaterialX snapshot, not the whole thing.

## 2026.9.4 (2026-09-15)

- Adjusted the wording of warnings shown while loading USD scenes in the Scene Viewer.

## 2026.9.3 (2026-09-15)

- Added a new Scene Viewer (experimental): load OpenUSD scenes whose materials are MaterialX, with lights, shadows, cameras, subdivision, transparency, screenshots and GIF recording.
- The Material Viewer can now record turntable GIFs.
- Saving in the Node Graph Editor now preserves your file's original formatting, comments and node order, changing only what you actually edited.
- Fixed the VS Code extension failing to open the Node Graph Editor, and fixed embeds not loading in Safari.

## 2026.9.2 (2026-09-14)

- Internal changes to how release packages are built and tested.
- This release's VS Code extension package was broken and has been removed; use v2026.9.3 or later instead.

## 2026.9.1 (2026-09-13)

- Added a desktop app for Windows, macOS and Linux, working fully offline with its own file menu, drag-and-drop opening, and crash recovery.
- Added a Material Gallery for browsing example and showcase materials, with search, filters, and a shared preset picker across tools.
- The Node Graph Editor can now create and edit node definitions, browse library nodes read-only, and autosave your work with a session browser.

## 2026.8.11 (2026-08-24)

- Added support for previewing materials on your own imported 3D models (`.obj`, `.glb`, `.gltf`).
- Added animated materials: MaterialX's time-based nodes now animate across every tool, with a new animated example.
- Added an introductory "What is MaterialX?" page, a procedural studio backdrop for the Viewer and Compare, and a visual refresh of the Node Specs and Node Graph Editor pages.

## 2026.8.10 (2026-08-21)

- Reworked the Viewer, Compare, Node Specs, Graph Editor and Embed Builder with docked panels, clearer settings, and a consistent look.
- The Node Graph Editor gained a menu bar, right-click menus, and in-place renaming of nodes.
- Fixed several small bugs, including a stale version number in the header and flicker in the Embed Builder.

## 2026.8.9 (2026-08-18)

- Added a dedicated page describing the VS Code extension, with a one-click download and setup steps.
- Updated the extension's own documentation to match its current behavior.

## 2026.8.8 (2026-08-18)

- Redesigned the home page with a live rotating material preview and clearer sections for tools, learning material, and integrations.
- Redesigned the site header with shorter tabs and grouped menus that hold up better on small screens.
- Embeds gained an option to disable zooming while still allowing drag-to-orbit.

## 2026.8.7 (2026-08-18)

- The embeddable viewer now stays quiet about settings that do not apply, instead of reporting them as errors.
- The default example material is now bundled with the site, so opening a viewer or embed no longer depends on GitHub being reachable.
- Expanded automated test coverage for the embeddable viewer.

## 2026.8.6 (2026-08-17)

- Added an embeddable version of the Material Viewer: a single script tag or a minimal page that other websites can drop in.
- The embed supports a custom camera, lighting, background, and material, plus a small API for controlling it from the host page.
- Added an Embed Builder tool that generates the embed code for you, with a live preview.

## 2026.8.5 (2026-08-16)

- The Compare tool can now load the same material under two different MaterialX versions to see how the render changes.
- A rendering error in the Graph Editor no longer blanks the whole page; it now offers a reload option instead.
- The site now detects when a new version has been published and offers to reload the page.

## 2026.8.4 (2026-08-11)

- The VS Code extension is now attached to every release as a downloadable, fully offline package.
- Fixed links inside the extension's preview panel that VS Code was blocking, and fixed the node documentation panel losing its place.

## 2026.8.3 (2026-08-11)

- Reworked transparent material rendering so overlapping transparent surfaces resolve in the correct order.
- Added a draped cloth preview geometry, useful for judging materials on a curved surface.
- Renamed the Compare tool and shader ball options for consistency across the site.

## 2026.8.2 (2026-08-09)

- Added the Material Compare tool: view two materials side by side, as a swipe, or as a live difference heatmap, with similarity statistics.
- Materials that translate between shading models now preview a live before-and-after comparison.
- Fixed several rendering bugs, including broken anisotropic highlights and upside-down textures.

## 2026.8.1 (2026-08-07)

- Redesigned node previews with a square viewport and an editable parameter panel alongside it.
- Added a flat "2D Buffer" preview mode, useful for patterns and other flat operations.
- The Node Graph Editor gained a delete-nodes button and a panel listing where a node's output is used.

## 2026.8.0 (2026-08-01)

First public release, built on MaterialX v1.39.5.

**[Try it live](https://joaovbs96.github.io/MaterialXPlayground/)**

### Node Library & Documentation

- Searchable reference for the entire MaterialX standard node library, organized by library and group, with each type signature documented individually.
- Port tables generated from the node definitions, with descriptions from the MaterialX specification where available.
- Live 3D preview of every node, with editable parameters.
- Implementation-target matrix per node (GLSL, ESSL, MSL, Slang, OSL, MDL), including nodegraph implementation sources.
- Shareable permalinks to every node's documentation.
- Export any node as `.mtlx` or send it to the Node Graph Editor.

### Material Viewer

- Drag-and-drop loading of `.mtlx` documents, alone or with textures (loose files, a folder, or a `.zip`).
- Image-based lighting from a built-in HDR environment, with an optional visible backdrop.
- Curated official MaterialX example materials, textures included.
- Interactive viewport: orbit and zoom, turntable, shaderball/sphere/cube geometry, material picker, save-as-PNG, fullscreen.
- Hand the current material off to the Node Graph Editor.

### Node Graph Editor

- Visual graph editing with add-node search, automatic wiring, and keyboard shortcuts.
- Quick insert from a wire, nested nodegraph editing with breadcrumbs, group and dissolve nodegraphs.
- Undo/redo, copy/paste, and one-click automatic layout.
- Live 3D preview of the selected node, with pinning.
- Document XML view with syntax highlighting, document validation, and a colorspace picker.
- Import/export `.mtlx`, including a `.zip` export that bundles textures; start from an empty document, a curated example, or a hand-off from the other pages.
- Cross-links to the Material Viewer and to each node's documentation.
