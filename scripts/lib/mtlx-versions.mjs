// scripts/lib/mtlx-versions.mjs
//
// Single source of truth for which MaterialX JS/WASM builds this repo
// ships. Upstream publishes MaterialX_JavaScript.zip for only a couple
// of releases (JS bindings + a release zip both have to exist), so this
// list is short and hand-maintained — see scripts/fetch-mtlx-versions.mjs
// for how each entry is turned into js/materialx/<version>/.
//
// MUST NOT import scripts/lib/version.mjs: that module imports
// DEFAULT_MTLX_VERSION from here (see its header comment), and
// scripts/vendor.mjs does a top-level `await readVersionMeta()` — an
// import cycle here would break the whole build at module-load time.

// `files` pins the ENTIRE upstream distribution, not just what the site
// loads. GenShader is a superset of Core, so Core is unused today and is
// shipped only so the option exists without re-deriving the file list.
//
// Newest first by convention; DEFAULT_MTLX_VERSION below is computed,
// not read off this ordering, so the ordering itself carries no meaning.
export const MTLX_VERSIONS = [
  {
    version: "1.39.6",
    tag: "v1.39.6",
    zipSha256: "3f46f0d16d2d15b08be17f9944ac8487c3eb9102de2785bfac119a2811fc2b2e",
    zipBytes: 1148209,
    files: {
      "JsMaterialXGenShader.js": 169408,
      "JsMaterialXGenShader.wasm": 2203815,
      "JsMaterialXGenShader.data": 1506099,
      "JsMaterialXCore.js": 135519,
      "JsMaterialXCore.wasm": 1139803,
      "JsMaterialXCore-1.39.6.js": 135519,
      "JsMaterialXGenShader-1.39.6.js": 169408,
    },
  },
  {
    version: "1.39.5",
    tag: "v1.39.5",
    zipSha256: "fbb0afe06064b4a5606d52dafe3b740f093de084000f11340ac0a6a88a7ecb0b",
    zipBytes: 1140418,
    files: {
      "JsMaterialXGenShader.js": 169263,
      "JsMaterialXGenShader.wasm": 2190442,
      "JsMaterialXGenShader.data": 1481718,
      "JsMaterialXCore.js": 135267,
      "JsMaterialXCore.wasm": 1134120,
      "JsMaterialXCore-1.39.5.js": 135267,
      "JsMaterialXGenShader-1.39.5.js": 169263,
    },
  },
  {
    version: "1.39.4",
    tag: "v1.39.4",
    zipSha256: "223146f9952e5471adb165b81f3065e16829c1ba2426bf89a8842da86e433c78",
    zipBytes: 1248166,
    files: {
      "JsMaterialXGenShader.js": 194647,
      "JsMaterialXGenShader.wasm": 2642151,
      "JsMaterialXGenShader.data": 1512004,
      "JsMaterialXCore.js": 157279,
      "JsMaterialXCore.wasm": 1429549,
      "JsMaterialXCore-1.39.4.js": 157279,
      "JsMaterialXGenShader-1.39.4.js": 194647,
    },
  },
];

/** Release asset URL for one MTLX_VERSIONS entry. */
export function mtlxVersionAssetUrl(entry) {
  return `https://github.com/AcademySoftwareFoundation/MaterialX/releases/download/${entry.tag}/MaterialX_JavaScript.zip`;
}

/** Descending numeric comparison of "X.Y.Z" version strings via localeCompare's numeric collation. */
function compareVersionsDesc(a, b) {
  return b.version.localeCompare(a.version, undefined, { numeric: true });
}

// ---------------------------------------------------------------------------
// DEFAULT_MTLX_VERSION is COMPUTED as the max by numeric version
// components, never hand-picked, so "the newest version is always the
// default" is a mechanical property of this table rather than a
// convention someone can forget to update. scripts/extract-mtlx-version.mjs
// asserts this equals the version the committed WASM actually reports.
// ---------------------------------------------------------------------------
export const DEFAULT_MTLX_VERSION = [...MTLX_VERSIONS].sort(compareVersionsDesc)[0].version;
