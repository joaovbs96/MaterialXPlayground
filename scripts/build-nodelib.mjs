#!/usr/bin/env node
// scripts/build-nodelib.mjs
//
// Pre-generates the Node Library docs (nodelib.json = spec-derived node
// database, nodelib-index.json = version groups, auto port tables, and
// impl-target matrix) instead of parsing live in-browser via WASM, plus the
// gallery "Uses node" index, the version history diff (nodelib-changes.json) and the
// Related strip (nodelib-related.json) and translation tables. All
// are committed; --check verifies without writing, so CI catches drift.
// Needs network unless vendor/materialx/ is populated.
// Usage: node scripts/build-nodelib.mjs [--check]

import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { readVersionMeta } from "./lib/version.mjs";
import {
  vecToArray,
  isUndocumented,
  groupDefVersions,
  dedupeDefsBySignature,
  buildAutoTablesFromDefs,
  buildDefPorts,
  libraryNodeDoc,
  buildSpecRangeFill,
  buildSpecFolders,
  nodedefOutputNames,
  buildImplIndex,
  buildImplRows,
} from "./lib/nodedef-extract.mjs";
import { parsePresetCatalog, buildExampleUsage, makeExampleReader } from "./lib/example-usage.mjs";
import { PLAYGROUND_ENTRIES, FAMILY_PREFIXES, FAMILY_LABELS, titleCase } from "./build-gallery.mjs";
import { EXAMPLES_PREFIX, parseAllowlistExamples, galleryCatalog, authoredNodes, buildNodeUses } from "./lib/node-uses.mjs";
import { decodeHistory, encodeHistory, serializeHistory, diffHistory, checkHistoryAgainstIndex, summarizeFiles, codeHash, changeKey } from "./lib/nodelib-history.mjs";
import { buildRelated } from "./lib/related-nodes.mjs";
import { extractTranslation, splitTranslationName } from "./lib/translation-tables.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

const NODELIB_PATH = path.join(REPO_ROOT, "js", "gen", "nodelib.json");
const NODELIB_INDEX_PATH = path.join(REPO_ROOT, "js", "gen", "nodelib-index.json");
const NODELIB_STATS_PATH = path.join(REPO_ROOT, "js", "gen", "nodelib-stats.json");
const NODELIB_USES_PATH = path.join(REPO_ROOT, "js", "gen", "nodelib-gallery-uses.json");
// Committed INPUT (scripts/build-nodelib-history.mjs, network, run per release);
// this build only reads it, checks it and diffs it into nodelib-changes.json.
const NODELIB_HISTORY_PATH = path.join(REPO_ROOT, "scripts", "data", "nodelib-history.json");
const NODELIB_CHANGES_PATH = path.join(REPO_ROOT, "js", "gen", "nodelib-changes.json");
const RELATIVE_NODELIB_CHANGES_PATH = path.relative(REPO_ROOT, NODELIB_CHANGES_PATH);
const NODELIB_RELATED_PATH = path.join(REPO_ROOT, "js", "gen", "nodelib-related.json");
const RELATIVE_NODELIB_RELATED_PATH = path.relative(REPO_ROOT, NODELIB_RELATED_PATH);
const NODELIB_TRANSLATIONS_PATH = path.join(REPO_ROOT, "js", "gen", "nodelib-translations.json");
const RELATIVE_NODELIB_TRANSLATIONS_PATH = path.relative(REPO_ROOT, NODELIB_TRANSLATIONS_PATH);
const RELATIVE_NODELIB_PATH = path.relative(REPO_ROOT, NODELIB_PATH);
const RELATIVE_NODELIB_INDEX_PATH = path.relative(REPO_ROOT, NODELIB_INDEX_PATH);
const RELATIVE_NODELIB_STATS_PATH = path.relative(REPO_ROOT, NODELIB_STATS_PATH);
const RELATIVE_NODELIB_USES_PATH = path.relative(REPO_ROOT, NODELIB_USES_PATH);

// Curated shading models for js/what-is-materialx.jsx's "By the numbers"
// caption: real surfaceshader-output nodes, minus plumbing (convert, dot,
// mix) and helpers (open_pbr_anisotropy). Kept hand-picked; only checked here.
const SHADING_MODELS = ["standard_surface", "open_pbr_surface", "gltf_pbr", "disney_principled", "UsdPreviewSurface"];

// Also for "By the numbers": vendored bxdf subfolders with one file per
// node/translation graph, counted by directory listing rather than the
// spec-derived db/index (neither of those tracks Lama or translation graphs).
const LAMA_DIR = path.join(REPO_ROOT, "libraries", "bxdf", "lama");
const TRANSLATION_DIR = path.join(REPO_ROOT, "libraries", "bxdf", "translation");

let cliValues;
try {
  ({ values: cliValues } = parseArgs({
    args: process.argv.slice(2),
    options: { check: { type: "boolean" } },
    strict: true,
  }));
} catch (err) {
  console.error(`error: ${err.message}`);
  process.exit(1);
}
const CHECK_MODE = !!cliValues.check;

function log(...args) {
  console.log(...args);
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

/** Shared by the write path and --check compare (mirrors
 * scripts/extract-mtlx-version.mjs's serialize()). Explicit '\n' is safe
 * on Windows since writeFile never translates newlines. */
function serialize(x) {
  return JSON.stringify(x, null, 1) + "\n";
}

/** The gallery uses index, one line per material and per node category. */
function serializeUses(x) {
  const block = (o) => Object.keys(o).map((k) => JSON.stringify(k) + ":" + JSON.stringify(o[k])).join(",\n");
  return "{\n\"meta\":" + JSON.stringify(x.meta) + ",\n\"materials\":[\n" + x.materials.map((m) => JSON.stringify(m)).join(",\n")
    + "\n],\n\"uses\":{\n" + block(x.uses) + "\n}\n}\n";
}

/** Instantiates the vendored WASM build (mirrors version.mjs's
 * extractVersionFromWasm() / mtlx-engine.js's getMxEnv()), plus a
 * GenContext + stdlib for walking nodedefs. `version` is the default
 * version's directory name under js/materialx/ (from readVersionMeta()).
 * Returns { mx, stdlib }. */
async function loadMxEnv(version) {
  const versionDir = path.join(REPO_ROOT, "js", "materialx", version);
  const jsPath = path.join(versionDir, "JsMaterialXGenShader.js");
  const mod = await import(pathToFileURL(jsPath));
  const mx = await mod.default({
    // .wasm and .data live next to the .js.
    locateFile: (p) => path.join(versionDir, p),
  });
  const gen = mx.EsslShaderGenerator.create();
  const ctx = new mx.GenContext(gen);
  const stdlib = mx.loadStandardLibraries(ctx);
  return { mx, stdlib };
}

/** Builds Layer 1 (db) and Layer 2 (index) in memory only; the caller
 * decides whether to write them or byte-compare against disk (--check). */
async function build() {
  const meta = await readVersionMeta();

  const require = createRequire(import.meta.url);
  const MtlxSpecParser = require("./lib/spec-parser.js");
  MtlxSpecParser.SPEC_TAG = meta.tag;

  const { mx, stdlib } = await loadMxEnv(meta.version);

  // Layer 1: spec-derived node database (description/notes/port_tables from
  // the spec markdown, joined against the WASM nodedefs).
  const db = await MtlxSpecParser.buildNodeDatabase({ mx, stdlib });

  // Layer 2: signature/version groups, auto tables, and the impl matrix.
  // A document with stdlib attached as a DATA LIBRARY (same pattern as
  // js/graph/model.jsx) is needed for getMatchingNodeDefs() to work.
  const doc = mx.createDocument();
  doc.setDataLibrary(stdlib);

  const implIndex = buildImplIndex({ mx, stdlib });

  const nodes = {};
  const allTargetsSet = new Set();

  // One index entry's payload (signature groups, auto tables or raw def
  // ports for undocumented nodes, impl rows) from a set of nodedefs and
  // the db entry they're documented under.
  const buildEntry = (defs, info) => {
    const entry = { sigGroups: groupDefVersions(defs) };
    // Which port-table rows are outputs, by name (js/docs/port-tables.jsx).
    if (defs.length) entry.outputPorts = nodedefOutputNames(defs);

    if (isUndocumented(info)) {
      // Spec-less: the nodedef doc string stands in for a description.
      const libDoc = libraryNodeDoc(defs);
      if (libDoc) entry.libDoc = libDoc;
      const autoTables = buildAutoTablesFromDefs(dedupeDefsBySignature(defs));
      if (autoTables.length) {
        entry.autoTables = autoTables;
      } else {
        const defPorts = buildDefPorts(defs);
        if (defPorts.length) entry.defPorts = defPorts;
      }
    } else {
      // Spec text wins; library ranges only fill empty accepted-values cells.
      const specFill = buildSpecRangeFill(defs, info.port_tables);
      if (specFill) entry.specFill = specFill;
      const specFolders = buildSpecFolders(defs);
      if (specFolders) entry.specFolders = specFolders;
    }

    const impl = buildImplRows(implIndex, defs);
    entry.impl = impl;
    impl.forEach((row) => {
      row.targets.forEach((t) => allTargetsSet.add(t));
      row.inherited.forEach((t) => allTargetsSet.add(t));
    });
    return entry;
  };

  // How many db lib/group rows each category appears under (see the
  // homes comment below).
  const homeCount = {};
  for (const lib of Object.keys(db)) {
    for (const group of Object.keys(db[lib])) {
      for (const category of Object.keys(db[lib][group])) {
        homeCount[category] = (homeCount[category] || 0) + 1;
      }
    }
  }

  for (const lib of Object.keys(db)) {
    for (const group of Object.keys(db[lib])) {
      for (const category of Object.keys(db[lib][group])) {
        const info = db[lib][group][category];
        const defs = vecToArray(doc.getMatchingNodeDefs(category));

        // Repeat category names (e.g. `mix`) overwrite in place; JS keeps
        // first-insertion key order. The top-level sigGroups/impl are the
        // UNION of every nodedef of that name (name-based lookup, what the
        // VS Code completions and hover links want); only undocumented-ness
        // can differ between the duplicates.
        const entry = buildEntry(defs, info);

        // A category that db lists under more than one lib/group (pbrlib's
        // BSDF/EDF/VDF `mix` vs. stdlib's compositing `mix`, `add`,
        // `multiply`, stdlib's shader vs. channel `convert`) also gets
        // entry.homes[lib][group]: the same payload built from ONLY the
        // nodedefs that db files under that lib/group (same source-URI
        // library + nodegroup rule as spec-parser.js's buildNodeDatabase).
        // The Node Specs page reads its signatures from there, so the
        // pbrlib `mix` page can't offer (or land on) a stdlib signature
        // its own docs, preview and spec link know nothing about.
        if (homeCount[category] > 1) {
          const prev = nodes[category] && nodes[category].homes;
          entry.homes = prev || {};
          const ownDefs = defs.filter((def) => {
            let uri = "";
            try { uri = def.getSourceUri() || ""; } catch (e) { /* none */ }
            let ng = "";
            try { ng = def.getNodeGroup() || ""; } catch (e) { /* none */ }
            return MtlxSpecParser.libraryFromSourceUri(uri) === lib && (ng || "uncategorized") === group;
          });
          if (!entry.homes[lib]) entry.homes[lib] = {};
          entry.homes[lib][group] = buildEntry(ownDefs, info);
        }

        nodes[category] = entry;
      }
    }
  }

  // Spec entries without a nodedef fall back to the "Output..." prefix rule
  // when the docs page tells outputs from inputs; counted for the log.
  let outputFallbackEntries = 0;
  for (const lib of Object.keys(db)) {
    for (const group of Object.keys(db[lib])) {
      for (const category of Object.keys(db[lib][group])) {
        const e = nodes[category];
        const home = (e && e.homes && e.homes[lib] && e.homes[lib][group]) || e;
        if (!home || !home.outputPorts) outputFallbackEntries++;
      }
    }
  }
  log(`output ports: ${outputFallbackEntries} spec entr${outputFallbackEntries === 1 ? "y uses" : "ies use"} the description-prefix fallback (no nodedef)`);

  const allTargets = [...allTargetsSet].sort();
  const index = {
    meta: { tag: meta.tag, version: meta.version },
    allTargets,
    nodes,
  };

  return { db, index, meta, mx, stdlib };
}

/** Count of lib/group rows in db, NOT unique category names (a few, like
 * mix/add/multiply/convert, appear under two). Matches how the Node Specs
 * sidebar walks db, so it and nodelib-stats.json's `documented` can't disagree. */
function countDocumented(db) {
  let count = 0;
  for (const lib of Object.keys(db)) {
    for (const group of Object.keys(db[lib])) {
      count += Object.keys(db[lib][group]).length;
    }
  }
  return count;
}

/** Total <nodedef> count: every version entry summed across every
 * category's sigGroups, across the distinct categories in index.nodes. */
function countNodedefs(index) {
  let total = 0;
  for (const category of Object.keys(index.nodes)) {
    for (const g of index.nodes[category].sigGroups) {
      total += g.versions.length;
    }
  }
  return total;
}

/** Same walk as countNodedefs, scoped to a single category, for the
 * "By the numbers" convert-nodedef count. */
function countCategoryNodedefs(index, category) {
  const entry = index.nodes[category];
  if (!entry) return 0;
  let total = 0;
  for (const g of entry.sigGroups) total += g.versions.length;
  return total;
}

/** Count of .mtlx files directly inside `dir` (both bxdf/lama and
 * bxdf/translation are flat: one file per node or translation graph). */
async function countMtlxFiles(dir) {
  const entries = await readdir(dir);
  return entries.filter((f) => f.toLowerCase().endsWith(".mtlx")).length;
}

/** Alphabetically first .mtlx stem in `dir`, preferring `preferred` when
 * present there, so a renamed/removed example file can't leave a stale
 * name on the page. */
async function pickExampleStem(dir, preferred) {
  const entries = await readdir(dir);
  const stems = entries
    .filter((f) => f.toLowerCase().endsWith(".mtlx"))
    .map((f) => f.slice(0, -".mtlx".length))
    .sort();
  return stems.includes(preferred) ? preferred : (stems[0] || "");
}

/** Example connections for the Related strip (scripts/lib/example-usage.mjs):
 * the Presets catalog in js/shared/mtlx-ui.jsx, then the gallery's committed
 * showcase materials not already in it. Upstream files read like the spec. */
async function buildExamples(index, meta) {
  const ui = await readFile(path.join(REPO_ROOT, "js", "shared", "mtlx-ui.jsx"), "utf8");
  const catalog = parsePresetCatalog(ui);
  const srcs = new Set(catalog.map((e) => e.src).filter(Boolean));
  PLAYGROUND_ENTRIES.forEach((e) => { if (!srcs.has(e.docPath)) catalog.push({ label: e.name, src: e.docPath }); });
  const local = existsSync(path.join(REPO_ROOT, "vendor", "materialx", "manifest.json"));
  log(`examples: ${catalog.length} documents, upstream ones from ${local ? "local vendor/materialx" : `GitHub @ ${meta.tag}`}`);
  const known = new Set(Object.keys(index.nodes));
  const { links } = await buildExampleUsage({ catalog, known, read: makeExampleReader({ repoRoot: REPO_ROOT, tag: meta.tag, local }) });
  return links;
}

/** Gallery "Uses node" index (scripts/lib/node-uses.mjs) over every gallery
 * material, each authored node resolved to its nodedef by MaterialX. The
 * upstream list is .vscodeignore's allowlist, so CI needs no directory listing. */
async function buildGalleryUses(index, meta, mx, stdlib) {
  const upstream = parseAllowlistExamples(await readFile(path.join(REPO_ROOT, ".vscodeignore"), "utf8"));
  const local = existsSync(path.join(REPO_ROOT, "vendor", "materialx", "manifest.json"));
  if (local) {
    const dir = path.join(REPO_ROOT, "vendor", "materialx", ...EXAMPLES_PREFIX.split("/").filter(Boolean));
    const onDisk = [];
    for (const fam of (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
      (await readdir(path.join(dir, fam))).filter((f) => f.endsWith(".mtlx")).sort().forEach((f) => onDisk.push(fam + "/" + f));
    }
    const listed = upstream.map((e) => e.family + "/" + e.fileName);
    if (onDisk.join("\n") !== listed.join("\n")) fail("gallery uses: .vscodeignore's example allowlist differs from vendor/materialx; update .vscodeignore (scripts/check-vsix-files.mjs)");
  }
  const materials = galleryCatalog(upstream, PLAYGROUND_ENTRIES, { familyPrefixes: FAMILY_PREFIXES, familyLabels: FAMILY_LABELS, titleCase });
  const reader = makeExampleReader({ repoRoot: REPO_ROOT, tag: meta.tag, local });
  const read = (docPath) => (docPath.startsWith(EXAMPLES_PREFIX) ? reader("upstream", docPath.slice(EXAMPLES_PREFIX.length)) : reader("site", docPath));
  const libraryNodeDefs = new Set();
  Object.values(index.nodes).forEach((top) => {
    const homes = top.homes ? Object.values(top.homes).flatMap((g) => Object.values(g)) : [top];
    homes.forEach((h) => (h.sigGroups || []).forEach((sg) => (sg.versions || []).forEach((v) => libraryNodeDefs.add(v.name))));
  });
  log(`gallery uses: ${materials.length} materials, ${libraryNodeDefs.size} library nodedefs`);
  const data = await buildNodeUses({ materials, read, nodesOf: (text) => authoredNodes(mx, stdlib, text), libraryNodeDefs });
  return { meta: { tag: meta.tag }, ...data };
}

/** The newest history version must summarise exactly like the committed
 * libraries/ mirror (unpacked from the default WASM), read offline. */
async function checkHistoryAgainstMirror(newest) {
  const root = path.join(REPO_ROOT, "libraries");
  const files = [];
  const walk = async (dir) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) await walk(p); else files.push(p);
    }
  };
  await walk(root);
  const code = new Map();
  const mtlx = [];
  for (const f of files.sort()) {
    const rel = path.relative(REPO_ROOT, f).split(path.sep).join("/");
    const text = await readFile(f, "utf8");
    if (rel.endsWith(".mtlx")) mtlx.push({ path: rel, text }); else code.set(rel, codeHash(text));
  }
  const mirror = summarizeFiles(mtlx, code);
  const names = [...new Set([...Object.keys(mirror), ...Object.keys(newest.defs)])];
  const bad = names.filter((nd) => JSON.stringify(mirror[nd]) !== JSON.stringify(newest.defs[nd]));
  if (bad.length) fail(`scripts/data/nodelib-history.json ${newest.version} differs from the libraries/ mirror in ${bad.length} nodedefs (${bad.slice(0, 5).join(", ")}): run \`npm run nodelib:history\``);
  log(`history: ${newest.version} matches the libraries/ mirror (${mtlx.length} mtlx of ${files.length} files, ${names.length} nodedefs)`);
}

/** Version history for the docs (js/gen/nodelib-changes.json): the committed
 * nodelib-history.json decoded and diffed, offline. Returns { changes, versions }. */
async function buildChanges() {
  if (!existsSync(NODELIB_HISTORY_PATH)) fail("scripts/data/nodelib-history.json is missing: run `npm run nodelib:history` (needs network) and commit it");
  const text = (await readFile(NODELIB_HISTORY_PATH, "utf8")).replace(/\r\n/g, "\n");
  const json = JSON.parse(text);
  const versions = decodeHistory(json);
  const provenance = json.commits ? { commits: json.commits, attrib: json.attrib || {} } : null;
  if (serializeHistory(encodeHistory(versions, json.meta && json.meta.source, provenance)) !== text) {
    fail("scripts/data/nodelib-history.json is not in canonical form (decode, encode, serialize differs): regenerate it with `npm run nodelib:history`");
  }
  await checkHistoryAgainstMirror(versions[versions.length - 1]);
  const diff = diffHistory(versions);
  // Upstream commits per change item (recorded by npm run nodelib:history), and the ones used.
  const commits = {};
  if (provenance) {
    Object.keys(diff.nodes).forEach((node) => (diff.nodes[node].changes || []).forEach(([version, items]) => items.forEach((it) => {
      const shas = provenance.attrib[changeKey(version, node, it)];
      if (!shas) return;
      it.c = shas;
      shas.forEach((sha) => { if (provenance.commits[sha]) commits[sha] = provenance.commits[sha]; });
    })));
  }
  log(`history: ${versions.length} versions (${diff.versions[0]} to ${diff.versions[diff.versions.length - 1]}), ${Object.keys(diff.nodes).length} nodes, ${diff.removedNodes.length} removed along the way`);
  return { versions, changes: { meta: { first: diff.versions[0], note: "Diffed from scripts/data/nodelib-history.json nodedefs, not specification text." }, versions: diff.versions, nodes: diff.nodes, removed: diff.removed, commits } };
}

/** Related strip per sidebar entry (scripts/lib/related-nodes.mjs), described
 * by spec text or, for spec-less nodes, the nodedef doc string; example connections
 * resolve to the sidebar entry whose signatures output that type. */
function buildRelatedData(db, index, links, translations) {
  const entries = [];
  for (const lib of Object.keys(db)) {
    for (const group of Object.keys(db[lib])) {
      for (const name of Object.keys(db[lib][group])) {
        const top = index.nodes[name];
        const home = (top && top.homes && top.homes[lib] && top.homes[lib][group]) || top;
        const info = db[lib][group][name];
        const desc = info.description && info.description !== "No documentation available." ? info.description : (home && home.libDoc && home.libDoc.text) || "";
        entries.push({ lib, group, name, desc, section: info.section || "" });
      }
    }
  }
  const homeOf = (name, type) => {
    const homes = entries.filter((e) => e.name === name);
    if (homes.length < 2) return homes.length ? homes[0].lib + "/" + homes[0].group + "/" + name : null;
    const top = index.nodes[name];
    const hit = homes.find((e) => {
      const h = top && top.homes && top.homes[e.lib] && top.homes[e.lib][e.group];
      return h && (h.sigGroups || []).some((sg) => sg.type === type || (sg.versions || []).some((v) => Object.values(v.outputTypes || {}).includes(type)));
    });
    return hit ? hit.lib + "/" + hit.group + "/" + name : null;
  };
  return buildRelated(entries, { links, homeOf, translations });
}

/** Input names of a shading model's default nodedef version, in nodedef order. */
function modelInputs(index, model) {
  const g = (index.nodes[model] && index.nodes[model].sigGroups[0]) || null;
  const v = g && (g.versions.find((x) => x.isDefaultVersion) || g.versions[0]);
  return v ? Object.keys(v.inputTypes || {}) : [];
}

/** Defaults of the nodedef a graph node resolves to (category, output type, given input
 * types): { input: { t, v } or { t, geom } }, for inputs the graph leaves unconnected. */
function nodeDefaults(index, category, type, types) {
  const entry = index.nodes[category];
  if (!entry) return {};
  for (const g of entry.sigGroups) for (const v of g.versions) {
    const outs = Object.values(v.outputTypes || {});
    if (!outs.includes(type) && !(outs.length > 1 && type === "multioutput")) continue;
    if (Object.keys(types).some((k) => v.inputTypes[k] !== types[k])) continue;
    const out = {};
    Object.keys(v.inputTypes).forEach((k) => {
      const d = (v.defaults || {})[k];
      if (d != null && d !== "") out[k] = { t: v.inputTypes[k], v: d };
      else if ((v.geomDefaults || {})[k]) out[k] = { t: v.inputTypes[k], geom: v.geomDefaults[k] };
    });
    return out;
  }
  return {};
}

/** Translation tables from the committed libraries/bxdf/translation graphs
 * (scripts/lib/translation-tables.mjs), keyed by translation node name, plus
 * per shading model the translations to and from it. */
async function buildTranslations(db, index) {
  const files = (await readdir(TRANSLATION_DIR)).filter((f) => f.toLowerCase().endsWith(".mtlx")).sort();
  const translations = {};
  const models = {};
  const home = (name) => {
    for (const lib of Object.keys(db)) for (const group of Object.keys(db[lib])) if (db[lib][group][name]) return { lib, group };
    return null;
  };
  for (const f of files) {
    const text = await readFile(path.join(TRANSLATION_DIR, f), "utf8");
    const node = (/<nodedef\b[^>]*\bnode="([^"]+)"/.exec(text) || [])[1] || "";
    const pair = splitTranslationName(node, SHADING_MODELS);
    if (!pair) fail(`translation graph ${f}: node "${node}" is not <model>_to_<model> over SHADING_MODELS`);
    const t = extractTranslation(text, { sourcePorts: modelInputs(index, pair.source), targetPorts: modelInputs(index, pair.target), nodeDefaults: (cat, type, types) => nodeDefaults(index, cat, type, types) });
    const where = home(node);
    translations[node] = { ...pair, file: "libraries/bxdf/translation/" + f, lib: where && where.lib, group: where && where.group, ...t };
    (models[pair.source] = models[pair.source] || []).push({ id: node, dir: "to", other: pair.target });
    (models[pair.target] = models[pair.target] || []).push({ id: node, dir: "from", other: pair.source });
  }
  const rank = (x) => (x.dir === "to" ? 0 : 10) + SHADING_MODELS.indexOf(x.other) / 100;
  Object.values(models).forEach((list) => list.sort((a, b) => rank(a) - rank(b)));
  return { translations, models };
}

/** One node per line, so a regenerated file diffs readably. */
function serializeChanges(c) {
  const lines = Object.keys(c.nodes).map((n) => JSON.stringify(n) + ":" + JSON.stringify(c.nodes[n]));
  return `{"meta":${JSON.stringify(c.meta)},\n"versions":${JSON.stringify(c.versions)},\n"removed":${JSON.stringify(c.removed || [])},\n"commits":${JSON.stringify(c.commits || {})},\n"nodes":{\n${lines.join(",\n")}\n}}\n`;
}

/** Runs sanity checks against the in-memory db/index (never committed
 * files), so --check catches stale files AND bad generation. Collects
 * every failure and returns them as an array of strings (empty = ok). */
function runSanityChecks(db, index, extra) {
  const problems = [];
  const check = (cond, msg) => { if (!cond) problems.push(msg); };

  // Layer-1 category count (total categories across all lib/group pairs) >= 200.
  const categoryCount = countDocumented(db);
  check(categoryCount >= 200, `Layer-1 category count is ${categoryCount}, expected >= 200`);

  // Every Layer-1 entry has EXACTLY the keys {description, notes, section,
  // references, port_tables, spec_url}, no more, no fewer.
  const EXPECTED_KEYS = ["description", "notes", "section", "references", "port_tables", "spec_url"];
  const EXPECTED_KEY_SET = new Set(EXPECTED_KEYS);
  const SPEC_URL_RE = /^https:\/\/github\.com\/AcademySoftwareFoundation\/MaterialX\/blob\/v[\d.]+\/documents\/Specification\/MaterialX\.\w+\.md#/;
  let specUrlProblems = 0;
  let keyShapeProblems = 0;
  for (const lib of Object.keys(db)) {
    for (const group of Object.keys(db[lib])) {
      for (const category of Object.keys(db[lib][group])) {
        const entry = db[lib][group][category];
        const keys = Object.keys(entry);
        const sameSize = keys.length === EXPECTED_KEYS.length;
        const sameSet = sameSize && keys.every((k) => EXPECTED_KEY_SET.has(k));
        if (!sameSet) {
          keyShapeProblems++;
          if (keyShapeProblems <= 5) {
            problems.push(`db.${lib}.${group}.${category} has keys [${keys.join(", ")}], expected exactly [${EXPECTED_KEYS.join(", ")}]`);
          }
        }
        if (!SPEC_URL_RE.test(entry.spec_url || "")) {
          specUrlProblems++;
          if (specUrlProblems <= 5) {
            problems.push(`db.${lib}.${group}.${category}.spec_url does not match the expected pattern: ${JSON.stringify(entry.spec_url)}`);
          }
        }
      }
    }
  }
  if (keyShapeProblems > 5) problems.push(`... and ${keyShapeProblems - 5} more Layer-1 entries with the wrong key shape`);
  if (specUrlProblems > 5) problems.push(`... and ${specUrlProblems - 5} more Layer-1 entries with a malformed spec_url`);

  // Total version entries summed across every category's sigGroups[*].versions >= 750.
  const totalVersions = countNodedefs(index);
  check(totalVersions >= 750, `Total sigGroups version-entry count is ${totalVersions}, expected >= 750`);

  // standard_surface: at least 2 versions on its first sigGroup, at least
  // one marked isDefaultVersion, at least one version's inputTypes or
  // defaults has a key named 'base'.
  const ss = index.nodes["standard_surface"];
  check(!!ss, "index.nodes['standard_surface'] is missing");
  if (ss) {
    const firstGroup = ss.sigGroups[0];
    check(!!firstGroup && firstGroup.versions.length >= 2,
      `index.nodes['standard_surface'].sigGroups[0].versions.length is ${firstGroup ? firstGroup.versions.length : "undefined"}, expected >= 2`);
    if (firstGroup) {
      check(firstGroup.versions.some((v) => v.isDefaultVersion === true),
        "index.nodes['standard_surface'].sigGroups[0].versions has no entry with isDefaultVersion: true");
      check(firstGroup.versions.some((v) => Object.prototype.hasOwnProperty.call(v.inputTypes || {}, "base")
          || Object.prototype.hasOwnProperty.call(v.defaults || {}, "base")),
        "index.nodes['standard_surface'].sigGroups[0].versions has no version with a 'base' key in inputTypes or defaults");
    }
  }

  // open_pbr_surface exists.
  check(!!index.nodes["open_pbr_surface"], "index.nodes['open_pbr_surface'] is missing");

  // Every curated shading model (js/what-is-materialx.jsx's "By the
  // numbers" caption) must still exist, or an upstream rename/removal
  // would silently leave a lie on that page instead of failing here.
  for (const name of SHADING_MODELS) {
    check(!!index.nodes[name], `index.nodes['${name}'] is missing (SHADING_MODELS in scripts/build-nodelib.mjs)`);
  }

  // Same page's Lama/translation/convert counts (`extra`, computed in
  // main() from index.nodes.convert and the libraries/bxdf/* directory
  // listings): each must be a real, non-empty value.
  check(!!index.nodes["convert"], "index.nodes['convert'] is missing");
  check(extra.convertNodedefs > 0, `extra.convertNodedefs is ${extra.convertNodedefs}, expected > 0`);
  check(extra.lamaNodes > 0, `extra.lamaNodes is ${extra.lamaNodes}, expected > 0`);
  check(extra.translationGraphs > 0, `extra.translationGraphs is ${extra.translationGraphs}, expected > 0`);
  check(!!extra.translationExample, "extra.translationExample is empty");

  // multiply has more than one signature group.
  const mul = index.nodes["multiply"];
  check(!!mul && mul.sigGroups.length > 1,
    `index.nodes['multiply'].sigGroups.length is ${mul ? mul.sigGroups.length : "undefined"} (node missing?), expected > 1`);

  // allTargets includes genglsl, genosl, genmdl, genmsl.
  for (const t of ["genglsl", "genosl", "genmdl", "genmsl"]) {
    check(index.allTargets.includes(t), `index.allTargets is missing '${t}' (got: [${index.allTargets.join(", ")}])`);
  }

  // Pin known-good resolved paths so a regression in
  // nodedef-extract.mjs's repoPathFromSourceUri/resolveImplFile is
  // caught here instead of silently shipping broken GitHub links.
  const imageFloat = (index.nodes.image?.impl || []).find((r) => r.type === "float");
  check(!!imageFloat, "index.nodes['image'] has no float-signature impl row");
  if (imageFloat) {
    check((imageFloat.files || {}).genosl === "libraries/stdlib/genosl/mx_image_float.osl",
      `image (float) files.genosl is ${JSON.stringify((imageFloat.files || {}).genosl)}, expected 'libraries/stdlib/genosl/mx_image_float.osl'`);
  }
  const addFloat = (index.nodes.add?.impl || []).find((r) => r.type === "float");
  check(!!addFloat, "index.nodes['add'] has no float-signature impl row");
  if (addFloat) {
    const files = addFloat.files || {};
    check(!!files.essl && files.essl === files.genglsl,
      `add (float) files.essl (${JSON.stringify(files.essl)}) does not equal files.genglsl (${JSON.stringify(files.genglsl)})`);
  }
  const tiledimageRow = (index.nodes.tiledimage?.impl || [])[0];
  check(!!tiledimageRow && tiledimageRow.graphFile === "libraries/stdlib/stdlib_ng.mtlx",
    `index.nodes['tiledimage'].impl[0].graphFile is ${JSON.stringify(tiledimageRow && tiledimageRow.graphFile)}, expected 'libraries/stdlib/stdlib_ng.mtlx'`);
  const surfaceShaderRow = (index.nodes.standard_surface?.impl || [])[0];
  check(!!surfaceShaderRow && surfaceShaderRow.graphFile === "libraries/bxdf/standard_surface.mtlx",
    `index.nodes['standard_surface'].impl[0].graphFile is ${JSON.stringify(surfaceShaderRow && surfaceShaderRow.graphFile)}, expected 'libraries/bxdf/standard_surface.mtlx'`);

  // Version history: committed input consistent with this build's index.
  checkHistoryAgainstIndex(extra.historyVersions, index, index.meta.version).forEach((p) => problems.push(p));
  const ssHist = extra.changes.nodes.standard_surface;
  check(!!ssHist, "nodelib-changes has no standard_surface entry");
  const newestDefs = (extra.historyVersions[extra.historyVersions.length - 1] || { defs: {} }).defs;
  const newestNodes = new Set(Object.values(newestDefs).map((d) => d.node));
  check(Object.keys(extra.changes.nodes).length === newestNodes.size, "nodelib-changes node count differs from the newest history version");

  // Related strip: the common families resolve.
  for (const [k, want] of [["stdlib/texture2d/image", "tiledimage"], ["stdlib/compositing/mix", "over"], ["pbrlib/pbr/mix", "layer"], ["stdlib/procedural2d/noise2d", "noise3d"]]) {
    check((extra.related[k] || []).some((r) => r.name === want), `nodelib-related: ${k} does not list ${want}`);
  }

  // Translation tables: the known direct and computed mappings.
  const toOpenPbr = extra.translations.translations.standard_surface_to_open_pbr_surface;
  check(!!toOpenPbr, "nodelib-translations has no standard_surface_to_open_pbr_surface");
  if (toOpenPbr) {
    const row = (t) => toOpenPbr.rows.find((r) => r.target === t) || {};
    check(row("base_weight").how === "direct" && row("base_weight").sources[0] === "base", "nodelib-translations: base -> base_weight is not direct");
    check(row("coat_weight").how === "computed", "nodelib-translations: coat_weight is not computed");
  }
  check((extra.translations.models.standard_surface || []).length >= 4, "nodelib-translations: standard_surface has fewer than 4 translations");

  // Gallery "Uses node": the full catalog, common nodes found, library internals excluded.
  const gu = extra.galleryUses;
  check(gu.materials.length >= 50, `nodelib-gallery-uses has ${gu.materials.length} materials, expected >= 50`);
  for (const name of ["standard_surface", "open_pbr_surface", "image", "fractal3d"]) {
    check(!!gu.uses[name], `nodelib-gallery-uses has no material using '${name}'`);
  }
  const jade = gu.materials.findIndex((m) => m.id === "standard_surface_jade");
  const jadeUses = Object.keys(gu.uses).filter((c) => Object.values(gu.uses[c]).some((l) => l.some(([i]) => i === jade)));
  check(jadeUses.join() === "standard_surface,surfacematerial", `nodelib-gallery-uses: jade uses ${jadeUses.join()}, expected only its own nodes`);

  return problems;
}

/** Tiny stats file for js/what-is-materialx.jsx's "By the numbers" strip,
 * all computed from db/index/meta/extra so a MaterialX version bump can't
 * leave a stale literal on the page. */
function buildStats(db, index, meta, extra) {
  return {
    nodedefs: countNodedefs(index),
    documented: countDocumented(db),
    targets: index.allTargets.length,
    libraryVersion: meta.version,
    shadingModels: SHADING_MODELS,
    convertNodedefs: extra.convertNodedefs,
    lamaNodes: extra.lamaNodes,
    translationGraphs: extra.translationGraphs,
    translationExample: extra.translationExample,
  };
}

async function main() {
  const { db, index, meta, mx, stdlib } = await build();

  const extra = {
    convertNodedefs: countCategoryNodedefs(index, "convert"),
    lamaNodes: await countMtlxFiles(LAMA_DIR),
    translationGraphs: await countMtlxFiles(TRANSLATION_DIR),
    translationExample: await pickExampleStem(TRANSLATION_DIR, "standard_surface_to_gltf_pbr"),
  };
  const exampleLinks = await buildExamples(index, meta);
  extra.galleryUses = await buildGalleryUses(index, meta, mx, stdlib);
  const hist = await buildChanges();
  extra.historyVersions = hist.versions;
  extra.changes = hist.changes;
  extra.translations = await buildTranslations(db, index);
  extra.related = buildRelatedData(db, index, exampleLinks, extra.translations);

  const problems = runSanityChecks(db, index, extra);
  if (problems.length > 0) {
    console.error("Sanity checks failed, refusing to write anything:");
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }

  const dbSerialized = serialize(db);
  const indexSerialized = serialize(index);
  const statsSerialized = serialize(buildStats(db, index, meta, extra));
  const usesSerialized = serializeUses(extra.galleryUses);
  const changesSerialized = serializeChanges(extra.changes);
  const translationsSerialized = serialize(extra.translations);
  const relatedSerialized = "{\n" + Object.keys(extra.related).map((k) => JSON.stringify(k) + ":" + JSON.stringify(extra.related[k])).join(",\n") + "\n}\n";

  if (CHECK_MODE) {
    let stale = false;

    for (const [relPath, absPath, serialized] of [
      [RELATIVE_NODELIB_PATH, NODELIB_PATH, dbSerialized],
      [RELATIVE_NODELIB_INDEX_PATH, NODELIB_INDEX_PATH, indexSerialized],
      [RELATIVE_NODELIB_STATS_PATH, NODELIB_STATS_PATH, statsSerialized],
      [RELATIVE_NODELIB_USES_PATH, NODELIB_USES_PATH, usesSerialized],
      [RELATIVE_NODELIB_CHANGES_PATH, NODELIB_CHANGES_PATH, changesSerialized],
      [RELATIVE_NODELIB_RELATED_PATH, NODELIB_RELATED_PATH, relatedSerialized],
      [RELATIVE_NODELIB_TRANSLATIONS_PATH, NODELIB_TRANSLATIONS_PATH, translationsSerialized],
    ]) {
      if (!existsSync(absPath)) {
        console.error(`${relPath}: js/gen is stale, run \`npm run build:nodelib\` (or \`npm run build\`) and commit`);
        stale = true;
        continue;
      }
      const committed = await readFile(absPath, "utf8");
      if (committed !== serialized) {
        console.error(`${relPath}: js/gen is stale, run \`npm run build:nodelib\` (or \`npm run build\`) and commit`);
        stale = true;
      }
    }

    if (stale) process.exit(1);
    log(`OK: ${RELATIVE_NODELIB_PATH}, ${RELATIVE_NODELIB_INDEX_PATH}, ${RELATIVE_NODELIB_STATS_PATH}, ${RELATIVE_NODELIB_USES_PATH}, ${RELATIVE_NODELIB_CHANGES_PATH}, ${RELATIVE_NODELIB_RELATED_PATH} and ${RELATIVE_NODELIB_TRANSLATIONS_PATH} match a fresh build.`);
    return;
  }

  await mkdir(path.dirname(NODELIB_PATH), { recursive: true });
  await writeFile(NODELIB_PATH, dbSerialized);
  await writeFile(NODELIB_INDEX_PATH, indexSerialized);
  await writeFile(NODELIB_STATS_PATH, statsSerialized);
  await writeFile(NODELIB_USES_PATH, usesSerialized);
  await writeFile(NODELIB_CHANGES_PATH, changesSerialized);
  await writeFile(NODELIB_RELATED_PATH, relatedSerialized);
  await writeFile(NODELIB_TRANSLATIONS_PATH, translationsSerialized);
  log(`wrote ${RELATIVE_NODELIB_PATH}: ${Buffer.byteLength(dbSerialized)} bytes`);
  log(`wrote ${RELATIVE_NODELIB_INDEX_PATH}: ${Buffer.byteLength(indexSerialized)} bytes`);
  log(`wrote ${RELATIVE_NODELIB_STATS_PATH}: ${Buffer.byteLength(statsSerialized)} bytes`);
  log(`wrote ${RELATIVE_NODELIB_USES_PATH}: ${Buffer.byteLength(usesSerialized)} bytes`);
  log(`wrote ${RELATIVE_NODELIB_CHANGES_PATH}: ${Buffer.byteLength(changesSerialized)} bytes`);
  log(`wrote ${RELATIVE_NODELIB_RELATED_PATH}: ${Buffer.byteLength(relatedSerialized)} bytes`);
  log(`wrote ${RELATIVE_NODELIB_TRANSLATIONS_PATH}: ${Buffer.byteLength(translationsSerialized)} bytes`);
}

await main();
