// scripts/lib/example-usage.mjs: the node docs' "Used in examples" reverse
// index. Catalog = the Presets list in js/shared/mtlx-ui.jsx (MTLX_PRESETS)
// plus the gallery's committed showcase materials (scripts/build-gallery.mjs).

import { readFile } from "node:fs/promises";
import path from "node:path";

// MaterialX structural elements: never node categories (same list as
// js/docs-app.jsx's file filter, which scans documents the same way).
const STRUCTURAL = new Set([
  "materialx", "nodegraph", "nodedef", "nodegraphoutput", "input", "output",
  "token", "member", "implementation", "typedef", "attributedef", "attributeset",
  "targetdef", "unitdef", "unittypedef", "unit", "propertyset", "property",
  "propertyassign", "variantset", "variant", "variantassign", "geominfo",
  "geomprop", "geomattr", "geomattrvalue", "collection", "collectionadd",
  "collectionremove", "look", "lookgroup", "materialassign", "visibility", "backdrop",
]);

/** MTLX_PRESETS entries ({label, path} or {label, src}) read from the
 * mtlx-ui.jsx source text, in order; throws when the block is not found. */
export function parsePresetCatalog(source) {
  const start = source.indexOf("const MTLX_PRESETS = [");
  if (start === -1) throw new Error("MTLX_PRESETS not found in js/shared/mtlx-ui.jsx");
  const block = source.slice(start, source.indexOf("];", start));
  const out = [];
  const re = /\{\s*label:\s*'([^']+)'[^}]*?\b(path|src):\s*'([^']+)'[^}]*\}/g;
  let m;
  while ((m = re.exec(block))) out.push({ label: m[1], [m[2]]: m[3] });
  const literal = (block.match(/\{\s*label:/g) || []).length;
  if (literal !== out.length) throw new Error(`MTLX_PRESETS: parsed ${out.length} of ${literal} entries`);
  return out;
}

/** Node uses in one document: Map category -> { types:Set, first: {type: path} },
 * path being the first instance's name, "graph/name" inside a nodegraph (the Graph
 * Editor's select hint). `known` limits it to library categories; comments are skipped.
 * links: Set of "fromCategory:type>toCategory:type", one per library-node connection. */
export function scanDocument(text, known) {
  const uses = new Map();
  const src = String(text).replace(/<!--[\s\S]*?-->/g, "");
  const tagRe = /<\s*(\/?)\s*([A-Za-z_][\w]*)\b([^>]*)>/g;
  const graphs = [];
  // Connections: node names resolve inside their nodegraph scope (or the document).
  const scopes = [new Map()];
  const pending = [];
  // Nodegraph outputs ("graph/output" -> [scope, node name]) for inputs that connect to a graph.
  const graphOuts = new Map();
  let current = null;
  let m;
  while ((m = tagRe.exec(src))) {
    const [, closing, tag, attrs] = m;
    const name = (/\bname\s*=\s*"([^"]*)"/.exec(attrs) || [])[1] || "";
    if (tag === "nodegraph") {
      if (closing) { graphs.pop(); scopes.pop(); }
      else if (!/\/\s*$/.test(attrs)) { graphs.push(name); scopes.push(new Map()); }
      continue;
    }
    if (tag === "input" && current && !closing) {
      const from = (/\bnodename\s*=\s*"([^"]*)"/.exec(attrs) || [])[1];
      const ng = (/\bnodegraph\s*=\s*"([^"]*)"/.exec(attrs) || [])[1];
      if (from) pending.push([scopes[scopes.length - 1], from, current]);
      else if (ng) pending.push([null, ng + "/" + ((/\boutput\s*=\s*"([^"]*)"/.exec(attrs) || [])[1] || "out"), current]);
      continue;
    }
    if (tag === "output" && !closing && graphs.length) {
      const from = (/\bnodename\s*=\s*"([^"]*)"/.exec(attrs) || [])[1];
      if (from) graphOuts.set(graphs[graphs.length - 1] + "/" + name, [scopes[scopes.length - 1], from]);
      continue;
    }
    if (closing && current && tag === current.cat) { current = null; continue; }
    if (closing || STRUCTURAL.has(tag.toLowerCase()) || !known.has(tag)) continue;
    const type = (/\btype\s*=\s*"([^"]*)"/.exec(attrs) || [])[1] || "";
    const node = { cat: tag, type };
    if (name) scopes[scopes.length - 1].set(name, node);
    current = /\/\s*$/.test(attrs) ? null : node;
    if (!uses.has(tag)) uses.set(tag, { types: new Set(), first: {} });
    const u = uses.get(tag);
    if (type) u.types.add(type);
    if (!(type in u.first)) u.first[type] = graphs.length ? graphs[graphs.length - 1] + "/" + name : name;
  }
  const includes = [];
  const incRe = /<xi:include\s+href\s*=\s*"([^"]+)"/g;
  while ((m = incRe.exec(src))) includes.push(m[1]);
  const links = new Set();
  pending.forEach(([scope, from, to]) => {
    if (!scope) [scope, from] = graphOuts.get(from) || [new Map(), ""];
    const f = scope.get(from);
    if (f) links.add(f.cat + ":" + f.type + ">" + to.cat + ":" + to.type);
  });
  return { uses, includes, links };
}

/** catalog: [{label, path} (upstream Examples-relative) | {label, src} (site)].
 * read(kind, relPath) -> text ('upstream' | 'site'). Returns the committed
 * nodelib-examples.json payload plus links: { "a:t>b:t": [example indices] }
 * (build-time only, for the Related strip's "Often connected"). */
export async function buildExampleUsage({ catalog, known, read }) {
  const examples = [];
  const uses = {};
  const links = {};
  for (const entry of catalog) {
    const kind = entry.path ? "upstream" : "site";
    const rel = entry.path || entry.src;
    const merged = new Map();
    const docLinks = new Set();
    const seen = new Set();
    const visit = async (docRel) => {
      if (seen.has(docRel)) return;
      seen.add(docRel);
      const text = (await read(kind, docRel)).replace(/\r\n/g, "\n");
      const { uses: docUses, includes, links: found } = scanDocument(text, known);
      found.forEach((l) => docLinks.add(l));
      docUses.forEach((u, cat) => {
        if (!merged.has(cat)) merged.set(cat, { types: new Set(), first: {} });
        const into = merged.get(cat);
        u.types.forEach((t) => into.types.add(t));
        Object.keys(u.first).forEach((t) => { if (!(t in into.first)) into.first[t] = u.first[t]; });
      });
      for (const href of includes) {
        if (/^[a-z]+:|^\//i.test(href)) continue; // same-folder relative includes only
        const next = path.posix.normalize(path.posix.join(path.posix.dirname(docRel), href));
        if (!next.startsWith("..")) await visit(next);
      }
    };
    await visit(rel);
    const idx = examples.length;
    [...docLinks].sort().forEach((l) => (links[l] = links[l] || []).push(idx));
    examples.push(entry.path ? { label: entry.label, path: entry.path } : { label: entry.label, src: entry.src });
    [...merged.keys()].sort().forEach((cat) => {
      const u = merged.get(cat);
      const first = {};
      Object.keys(u.first).sort().forEach((t) => { first[t] = u.first[t]; });
      (uses[cat] = uses[cat] || []).push([idx, [...u.types].sort(), first]);
    });
  }
  const sortedUses = {};
  Object.keys(uses).sort().forEach((k) => { sortedUses[k] = uses[k]; });
  return { examples, uses: sortedUses, links };
}

/** Reader for buildExampleUsage: site files from the repo, upstream files
 * from vendor/materialx/ when present, else the pinned tag on GitHub
 * (the same split as spec-parser.js's spec markdown reads). */
export function makeExampleReader({ repoRoot, tag, local }) {
  const examplesDir = path.join(repoRoot, "vendor", "materialx", "resources", "Materials", "Examples");
  return async (kind, rel) => {
    if (kind === "site") return readFile(path.join(repoRoot, ...rel.split("/")), "utf8");
    if (local) return readFile(path.join(examplesDir, ...rel.split("/")), "utf8");
    const url = `https://raw.githubusercontent.com/AcademySoftwareFoundation/MaterialX/${tag}/resources/Materials/Examples/${rel}`;
    // One retry after a short delay, for a transient network or 5xx failure.
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`example fetch failed (${res.status}): ${url}`);
        return await res.text();
      } catch (e) {
        if (attempt >= 1) throw e;
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  };
}
