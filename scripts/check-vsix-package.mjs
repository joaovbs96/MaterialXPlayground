#!/usr/bin/env node
// The file rules for a packaged offline .vsix, shared by the PR packaging job, release.yml and the Marketplace publish.
// Usage: unzip -Z1 <file.vsix> | node scripts/check-vsix-package.mjs
// Reads only .vscodeignore, js/gen/vendor-deps.js and js/gen/mtlx-version.json from the repo; never runs the package.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const root = process.cwd();
const names = fs.readFileSync(0, "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const have = new Set(names);
const errors = [];
const fail = (msg) => errors.push(msg);

const mtlx = JSON.parse(fs.readFileSync(path.join(root, "js/gen/mtlx-version.json"), "utf8")).version;
globalThis.window = {};
createRequire(import.meta.url)(path.join(root, "js/gen/vendor-deps.js"));
const noShip = Object.values(globalThis.window.MTLX_VENDOR_DEPS || {}).filter((d) => d.vscode === false).map((d) => d.dir);
const keep = new Set(fs.readFileSync(path.join(root, ".vscodeignore"), "utf8").split(/\r?\n/)
  .filter((l) => l.startsWith("!vendor/materialx/")).map((l) => l.slice(1)));

if (!names.length) fail("the .vsix file list is empty");

// Present: what the extension host and the offline webview load.
const required = [
  "extension.vsixmanifest", "extension/package.json", "extension/readme.md", "extension/changelog.md", "extension/LICENSE.txt",
  "extension/vscode_extension/src/extension.js", "extension/vscode_extension/media/webview.html",
  "extension/vscode_extension/media/bootstrap.js", "extension/environment_map.mtlx",
  "extension/js/gen/build-id.json", "extension/js/gen/mtlx-version.json",
  "extension/vendor/vendor-manifest.json", "extension/vendor/materialx/manifest.json",
  ...["js", "wasm", "data"].map((x) => `extension/js/materialx/${mtlx}/JsMaterialXGenShader.${x}`),
];
for (const f of required) if (!have.has(f)) fail(`${f} is missing`);

// Absent: dev-only trees, registry deps with vscode: false, extra gallery files, unlisted MaterialX files, other versions.
const forbiddenDirs = ["node_modules", "scripts", "tests", "electron", "docs", "embed", ".github", ...noShip.map((d) => "vendor/" + d)];
for (const n of names) {
  if (!n.startsWith("extension/")) continue;
  const p = n.slice("extension/".length);
  const dir = forbiddenDirs.find((d) => p.startsWith(d + "/"));
  if (dir) fail(`${p} ships from ${dir}/, which must never ship`);
  else if (p.startsWith("gallery/") && !/^gallery\/(manifest\.json|thumbs\/[^/]+\.jpg)$/.test(p)) fail(`${p} ships beyond the gallery manifest and thumbnails`);
  else if (p.startsWith("vendor/materialx/") && !p.endsWith("/") && !keep.has(p)) fail(`${p} is outside the vendor/materialx keep list in .vscodeignore`);
  else if (/^js\/materialx\/[^/]+\//.test(p) && !p.startsWith(`js/materialx/${mtlx}/`)) fail(`${p} is a non-default MaterialX version`);
}

if (errors.length) {
  for (const e of errors) console.log(`::error::${e}`);
  process.exit(1);
}
console.log(`check-vsix-package: OK, ${names.length} entries, MaterialX ${mtlx}, ${keep.size} vendor/materialx keep-list files.`);
