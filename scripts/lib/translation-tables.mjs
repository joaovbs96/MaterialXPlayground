// scripts/lib/translation-tables.mjs: shading-model translation tables for the
// node docs (js/gen/nodelib-translations.json), read off the library graphs in
// libraries/bxdf/translation/*.mtlx: which source input feeds each target input.

import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const xmlParserXo = require("../../vendor/xml-parser-xo/index.js");
const parseXml = xmlParserXo.default || xmlParserXo;

const elements = (el, name) => (el.children || []).filter((c) => c.type === "Element" && (!name || c.name === name));

/** One translation document -> { nodedef, node, graph, rows, unmappedTargets,
 * unusedSources, extraSources }. rows: [{ target, sources, how, via, values }],
 * how: "direct" (a dot chain or interfacename from one source input), "computed"
 * or "constant" (no source input reaches it). Ports: source/target model input names. */
export function extractTranslation(xmlText, { sourcePorts, targetPorts }) {
  const doc = parseXml(xmlText);
  const nd = elements(doc.root, "nodedef")[0];
  if (!nd) throw new Error("translation document has no nodedef");
  const ndName = nd.attributes.name;
  const ng = elements(doc.root, "nodegraph").find((g) => g.attributes.nodedef === ndName);
  if (!ng) throw new Error(`no nodegraph implements ${ndName}`);
  const ndInputs = elements(nd, "input").map((i) => i.attributes.name);
  const nodes = new Map();
  const outputs = [];
  elements(ng).forEach((c) => {
    if (c.name === "output") outputs.push(c.attributes);
    else if (c.name !== "input") nodes.set(c.attributes.name, { category: c.name, inputs: elements(c, "input").map((i) => i.attributes) });
  });

  // Follows one connection upstream: { direct: input name | null, sources, via, values }.
  const trace = (ref) => {
    const sources = new Set();
    const via = new Set();
    let values = 0;
    let onlyDots = true;
    const seen = new Set();
    const walk = (r) => {
      if (r.interfacename) { sources.add(r.interfacename); return; }
      if (!r.nodename) { if (r.value != null) values++; return; }
      if (seen.has(r.nodename)) return;
      seen.add(r.nodename);
      const n = nodes.get(r.nodename);
      if (!n) throw new Error(`${ndName}: unknown node ${r.nodename}`);
      if (n.category !== "dot") { onlyDots = false; via.add(n.category); }
      n.inputs.forEach(walk);
    };
    walk(ref);
    const direct = onlyDots && sources.size === 1 && values === 0 ? [...sources][0] : null;
    return { direct, sources: [...sources], via: [...via].sort(), values };
  };

  const rows = outputs.map((o) => {
    const target = o.name.replace(/_out$/, "");
    const t = trace(o);
    const row = { target, sources: t.sources };
    if (t.direct) row.how = "direct";
    else if (!t.sources.length) row.how = "constant";
    else row.how = "computed";
    if (row.how !== "direct" && t.via.length) row.via = t.via;
    if (!targetPorts.includes(target)) row.unknownTarget = 1;
    return row;
  });
  const order = (list, ref) => list.slice().sort((a, b) => ref.indexOf(a) - ref.indexOf(b));
  rows.forEach((r) => { r.sources = order(r.sources, ndInputs); });
  const produced = new Set(rows.filter((r) => r.how !== "constant").map((r) => r.target));
  const used = new Set();
  rows.forEach((r) => r.sources.forEach((s) => used.add(s)));
  return {
    nodedef: ndName,
    node: nd.attributes.node,
    graph: ng.attributes.name,
    rows,
    unmappedTargets: targetPorts.filter((p) => !produced.has(p)),
    unusedSources: sourcePorts.filter((p) => !used.has(p)),
    extraSources: ndInputs.filter((p) => !sourcePorts.includes(p)),
  };
}

/** "A_to_B" translation node name -> { source, target } among known models, or null. */
export function splitTranslationName(node, models) {
  const i = node.indexOf("_to_");
  if (i === -1) return null;
  const source = node.slice(0, i), target = node.slice(i + 4);
  return models.includes(source) && models.includes(target) ? { source, target } : null;
}
