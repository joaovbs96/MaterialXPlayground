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

/** Node uses in one document: Map category -> { types:Set, first: instance name }.
 * `known` limits it to library categories. xi:include hrefs are returned too. */
export function scanDocument(text, known) {
  const uses = new Map();
  const tagRe = /<\s*([A-Za-z_][\w]*)\b([^>]*)>/g;
  let m;
  while ((m = tagRe.exec(text))) {
    const tag = m[1];
    if (STRUCTURAL.has(tag.toLowerCase()) || !known.has(tag)) continue;
    const type = (/\btype\s*=\s*"([^"]*)"/.exec(m[2]) || [])[1] || "";
    const name = (/\bname\s*=\s*"([^"]*)"/.exec(m[2]) || [])[1] || "";
    if (!uses.has(tag)) uses.set(tag, { types: new Set(), first: name });
    if (type) uses.get(tag).types.add(type);
  }
  const includes = [];
  const incRe = /<xi:include\s+href\s*=\s*"([^"]+)"/g;
  while ((m = incRe.exec(text))) includes.push(m[1]);
  return { uses, includes };
}

/** catalog: [{label, path} (upstream Examples-relative) | {label, src} (site)].
 * read(kind, relPath) -> text ('upstream' | 'site'). Returns the committed
 * nodelib-examples.json payload. */
export async function buildExampleUsage({ catalog, known, read }) {
  const examples = [];
  const uses = {};
  for (const entry of catalog) {
    const kind = entry.path ? "upstream" : "site";
    const rel = entry.path || entry.src;
    const merged = new Map();
    const seen = new Set();
    const visit = async (docRel) => {
      if (seen.has(docRel)) return;
      seen.add(docRel);
      const text = (await read(kind, docRel)).replace(/\r\n/g, "\n");
      const { uses: docUses, includes } = scanDocument(text, known);
      docUses.forEach((u, cat) => {
        if (!merged.has(cat)) merged.set(cat, { types: new Set(), first: u.first });
        u.types.forEach((t) => merged.get(cat).types.add(t));
      });
      for (const href of includes) {
        if (/^[a-z]+:|^\//i.test(href)) continue; // same-folder relative includes only
        const next = path.posix.normalize(path.posix.join(path.posix.dirname(docRel), href));
        if (!next.startsWith("..")) await visit(next);
      }
    };
    await visit(rel);
    const idx = examples.length;
    examples.push(entry.path ? { label: entry.label, path: entry.path } : { label: entry.label, src: entry.src });
    [...merged.keys()].sort().forEach((cat) => {
      const u = merged.get(cat);
      (uses[cat] = uses[cat] || []).push([idx, [...u.types].sort(), u.first]);
    });
  }
  const sortedUses = {};
  Object.keys(uses).sort().forEach((k) => { sortedUses[k] = uses[k]; });
  return { examples, uses: sortedUses };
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
    const res = await fetch(url);
    if (!res.ok) throw new Error(`example fetch failed (${res.status}): ${url}`);
    return res.text();
  };
}
