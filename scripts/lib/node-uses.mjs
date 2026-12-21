// scripts/lib/node-uses.mjs: the "Uses node" index behind the docs node page's
// example cards and the gallery's node filter (js/gen/nodelib-gallery-uses.json).
// Catalog = every gallery material, in gallery manifest order.

import path from "node:path";

export const EXAMPLES_PREFIX = "resources/Materials/Examples/";

/** Upstream gallery examples ({ family, fileName }) from the .vscodeignore
 * allowlist, which lists every gallery example .mtlx and is checked against
 * the real catalog; sorted like build-gallery.mjs's directory scan. */
export function parseAllowlistExamples(text) {
  const re = /^!vendor\/materialx\/resources\/Materials\/Examples\/([^/\r\n]+)\/([^/\r\n]+\.mtlx)\r?$/gm;
  const out = [];
  let m;
  while ((m = re.exec(text))) out.push({ family: m[1], fileName: m[2] });
  return out.sort((a, b) => (a.family === b.family ? cmp(a.fileName, b.fileName) : cmp(a.family, b.family)));
}

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Gallery catalog: upstream examples, then the playground entries; same ids,
 * names and families as gallery/manifest.json. */
export function galleryCatalog(upstream, playground, { familyPrefixes, familyLabels, titleCase }) {
  const out = upstream.map(({ family, fileName }) => {
    const id = fileName.replace(/\.mtlx$/, "");
    const prefix = familyPrefixes[family] || "";
    const name = titleCase(id.startsWith(prefix) ? id.slice(prefix.length) : id);
    return { id, name, family, familyLabel: familyLabels[family] || family, docPath: EXAMPLES_PREFIX + family + "/" + fileName };
  });
  playground.forEach((e) => out.push({ id: e.id, name: e.name, family: "Playground", familyLabel: "Playground", docPath: e.docPath }));
  return out;
}

/** Nodes authored in one document (top level and inside its own nodegraphs),
 * collected BEFORE the data library is attached: afterwards getNodeGraphs()
 * also returns the library's implementation graphs. Returns [{ category, nd, path }]. */
export async function authoredNodes(mx, stdlib, xml) {
  const doc = mx.createDocument();
  await mx.readFromXmlString(doc, String(xml).replace(/<xi:include\b[^>]*>/g, ""));
  const found = [];
  doc.getNodes().forEach((n) => found.push([n, n.getName()]));
  doc.getNodeGraphs().forEach((g) => g.getNodes().forEach((n) => found.push([n, g.getName() + "/" + n.getName()])));
  doc.setDataLibrary(stdlib);
  return found.map(([n, p]) => {
    const nd = n.getNodeDef("");
    return { category: n.getCategory(), nd: nd ? nd.getName() : null, path: p };
  });
}

/** materials: galleryCatalog() entries. read(docPath) -> text; nodesOf(text) ->
 * authoredNodes() rows; libraryNodeDefs: Set of ND_ names to keep (library nodes
 * only). xi:include siblings count as the material's own document. */
export async function buildNodeUses({ materials, read, nodesOf, libraryNodeDefs }) {
  const uses = {};
  for (let i = 0; i < materials.length; i++) {
    const first = new Map();
    const seen = new Set();
    const visit = async (docPath) => {
      if (seen.has(docPath)) return;
      seen.add(docPath);
      const text = (await read(docPath)).replace(/\r\n/g, "\n");
      for (const { category, nd, path: p } of await nodesOf(text)) {
        if (!nd || !libraryNodeDefs.has(nd)) continue;
        const key = category + "\0" + nd;
        if (!first.has(key)) first.set(key, p);
      }
      const incRe = /<xi:include\s+href\s*=\s*"([^"]+)"/g;
      let m;
      while ((m = incRe.exec(text))) {
        if (/^[a-z]+:|^\//i.test(m[1])) continue;
        const next = path.posix.normalize(path.posix.join(path.posix.dirname(docPath), m[1]));
        if (!next.startsWith("..")) await visit(next);
      }
    };
    await visit(materials[i].docPath);
    first.forEach((p, key) => {
      const [category, nd] = key.split("\0");
      ((uses[category] = uses[category] || {})[nd] = uses[category][nd] || []).push([i, p]);
    });
  }
  const sorted = {};
  Object.keys(uses).sort().forEach((c) => {
    sorted[c] = {};
    Object.keys(uses[c]).sort().forEach((nd) => { sorted[c][nd] = uses[c][nd]; });
  });
  return { materials, uses: sorted };
}
