// scripts/lib/translation-tables.mjs: shading-model translation tables for the
// node docs (js/gen/nodelib-translations.json), read off the library graphs in
// libraries/bxdf/translation/*.mtlx: which source input feeds each target input.

import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const xmlParserXo = require("../../vendor/xml-parser-xo/index.js");
const parseXml = xmlParserXo.default || xmlParserXo;

const elements = (el, name) => (el.children || []).filter((c) => c.type === "Element" && (!name || c.name === name));

const commentText = (c) => String(c.content || "").replace(/^<!--|-->$/g, "").replace(/\s+/g, " ").trim();
// Short headings ("Coat", "Specular Index of Refraction") label sections; sentences are notes.
const isLabel = (t) => !/[.,:;!?=]/.test(t) && t.split(" ").length <= 4;

/** A port value as typed data: numbers, number arrays, booleans or strings. */
export function parseValue(text, type) {
  if (type === "boolean") return String(text).trim() === "true";
  if (type === "float" || type === "integer") return Number(text);
  if (/^(color[34]|vector[234])$/.test(type)) return String(text).split(/[\s,]+/).filter(Boolean).map(Number);
  return String(text);
}

const fmtNum = (n) => (Number.isInteger(n) ? n.toFixed(1) : String(+n.toPrecision(6)));
const fmtValue = (v) => (Array.isArray(v) ? "(" + v.map(fmtNum).join(", ") + ")" : typeof v === "number" ? fmtNum(v) : String(v));
const INFIX = { add: ["+", 2], subtract: ["-", 2], multiply: ["*", 3], divide: ["/", 3], power: ["^", 4] };
const COMPARE = { ifgreater: ">", ifgreatereq: ">=", ifequal: "==" };
const FIELDS = { outx: "x", outy: "y", outz: "z", outw: "w", outr: "r", outg: "g", outb: "b", outa: "a" };
// Formulas longer than this, or with more operations, read as "complex (uses ...)".
const MAX_FORMULA_CHARS = 72;
const MAX_FORMULA_OPS = 6;

/** Readable infix text of an expression tree: { text, ops }. */
export function formatExpr(e) {
  let ops = 0;
  const go = (x) => {
    if (!x) return { s: "?", p: 9 };
    if (x.i) return { s: x.i, p: 9 };
    if ("v" in x) return { s: fmtValue(x.v), p: 9 };
    if (x.geom) return { s: x.geom, p: 9 };
    const a = x.a || {};
    if (x.op === "constant") return go(a.value);
    ops++;
    if (INFIX[x.op]) {
      const [sym, p] = INFIX[x.op];
      const l = go(a.in1), r = go(a.in2);
      const right = x.op === "power" ? r.p <= p : (x.op === "subtract" || x.op === "divide") ? r.p <= p : r.p < p;
      const left = x.op === "power" ? l.p <= p : l.p < p;
      return { s: (left ? "(" + l.s + ")" : l.s) + " " + sym + " " + (right ? "(" + r.s + ")" : r.s), p };
    }
    if (COMPARE[x.op]) {
      const w = (y) => { const g = go(y); return g.p <= 1 ? "(" + g.s + ")" : g.s; };
      return { s: w(a.value1) + " " + COMPARE[x.op] + " " + w(a.value2) + " ? " + w(a.in1) + " : " + w(a.in2), p: 1 };
    }
    const call = (name, list) => ({ s: name + "(" + list.map((y) => go(y).s).join(", ") + ")", p: 9 });
    switch (x.op) {
      case "mix": return call("mix", [a.bg, a.fg, a.mix]);
      case "convert": return call(x.t, [a.in]);
      case "dotproduct": return call("dot", [a.in1, a.in2]);
      case "extract": { const g = go(a.in); return { s: (g.p < 9 ? "(" + g.s + ")" : g.s) + "[" + go(a.index).s.replace(/\.0$/, "") + "]", p: 9 }; }
      case "separate2": case "separate3": case "separate4": { const g = go(a.in); return { s: g.s + "." + (FIELDS[x.o] || x.o), p: 9 }; }
      default: return call(x.op, Object.keys(a).map((k) => a[k]));
    }
  };
  const r = go(e);
  return { text: r.s, ops };
}

/** One translation document -> { nodedef, node, graph, inputs, rows, notes, unmappedTargets,
 * unusedSources, extraSources }. rows: [{ target, type, sources, how, expr, formula?, steps?, notes?, ... }];
 * how: "direct" (dots from one input), "computed" or "constant"; expr: expression tree. */
export function extractTranslation(xmlText, { sourcePorts, targetPorts, nodeDefaults = () => ({}) }) {
  const doc = parseXml(xmlText, { comments: true });
  const nd = elements(doc.root, "nodedef")[0];
  if (!nd) throw new Error("translation document has no nodedef");
  const ndName = nd.attributes.name;
  const ng = elements(doc.root, "nodegraph").find((g) => g.attributes.nodedef === ndName);
  if (!ng) throw new Error(`no nodegraph implements ${ndName}`);
  const ndInputs = elements(nd, "input").map((i) => i.attributes.name);
  const ndOutputTypes = new Map(elements(nd, "output").map((o) => [o.attributes.name, o.attributes.type]));
  const nodes = new Map();
  const outputs = [];
  // Each sentence comment belongs to the element right after it; headings are dropped.
  const nodeNotes = new Map();
  const notes = [];
  let pending = [];
  (ng.children || []).forEach((c) => {
    if (c.type === "Comment") { const t = commentText(c); if (t && !isLabel(t)) pending.push(t); return; }
    if (c.type !== "Element") return;
    if (c.name === "output") { outputs.push(c.attributes); notes.push(...pending); }
    else if (c.name !== "input") {
      nodes.set(c.attributes.name, { category: c.name, type: c.attributes.type, inputs: elements(c, "input").map((i) => i.attributes) });
      if (pending.length) nodeNotes.set(c.attributes.name, pending);
    } else notes.push(...pending);
    pending = [];
  });
  notes.push(...pending);
  (doc.root.children || []).forEach((c) => { if (c.type === "Comment") { const t = commentText(c); if (t && !isLabel(t)) notes.push(t); } });
  (nd.children || []).forEach((c) => { if (c.type === "Comment") { const t = commentText(c); if (t && !isLabel(t)) notes.push(t); } });

  // Expression tree of one connection: { i } interface input, { v, t } value,
  // { geom } geometric stream default, { op, t, a: {input: tree}, o? } node; dots skipped.
  const exprOf = (ref, type, seen = new Set(), used = new Set()) => {
    if (ref.interfacename) return { i: ref.interfacename };
    if (ref.nodename) {
      const n = nodes.get(ref.nodename);
      if (!n) throw new Error(`${ndName}: unknown node ${ref.nodename}`);
      if (seen.has(ref.nodename)) throw new Error(`${ndName}: cycle at ${ref.nodename}`);
      const inner = new Set(seen).add(ref.nodename);
      used.add(ref.nodename);
      if (n.category === "dot") return exprOf(n.inputs.find((i) => i.name === "in") || {}, n.type, inner, used);
      const a = {};
      n.inputs.forEach((i) => { a[i.name] = exprOf(i, i.type, inner, used); });
      const types = {};
      n.inputs.forEach((i) => { types[i.name] = i.type; });
      const defs = nodeDefaults(n.category, n.type, types);
      Object.keys(defs).forEach((k) => {
        if (a[k]) return;
        const d = defs[k];
        if (d.geom) a[k] = { geom: d.geom };
        else if (d.v != null && d.v !== "") a[k] = { v: parseValue(d.v, d.t), t: d.t };
      });
      const e = { op: n.category, t: n.type, a };
      if (ref.output && ref.output !== "out") e.o = ref.output;
      return e;
    }
    if (ref.value != null) return { v: parseValue(ref.value, ref.type || type), t: ref.type || type };
    return null;
  };

  // Follows one connection upstream: { direct: input name | null, sources, via, values }.
  const trace = (ref) => {
    const sources = new Set();
    const via = new Set();
    const values = [];
    let onlyDots = true;
    const seen = new Set();
    const walk = (r) => {
      if (r.interfacename) { sources.add(r.interfacename); return; }
      if (!r.nodename) { if (r.value != null) values.push(r.value); return; }
      if (seen.has(r.nodename)) return;
      seen.add(r.nodename);
      const n = nodes.get(r.nodename);
      if (!n) throw new Error(`${ndName}: unknown node ${r.nodename}`);
      if (n.category !== "dot") { onlyDots = false; via.add(n.category); }
      n.inputs.forEach(walk);
    };
    walk(ref);
    const direct = onlyDots && sources.size === 1 && !values.length ? [...sources][0] : null;
    return { direct, sources: [...sources], via: [...via].sort(), values, steps: seen.size };
  };

  const rows = outputs.map((o) => {
    const target = o.name.replace(/_out$/, "");
    const t = trace(o);
    const row = { target, type: ndOutputTypes.get(o.name) || o.type, sources: t.sources };
    if (t.direct) row.how = "direct";
    else if (!t.sources.length) { row.how = "constant"; if (t.values.length === 1) row.value = t.values[0]; }
    else row.how = "computed";
    if (row.how !== "direct" && t.via.length) row.via = t.via;
    // Nodes upstream of the output, dots included: what its graph excerpt shows.
    if (row.how === "computed") row.steps = t.steps;
    if (!targetPorts.includes(target)) row.unknownTarget = 1;
    const used = new Set();
    row.expr = exprOf(o, row.type, new Set(), used);
    if (row.how !== "direct") {
      const f = formatExpr(row.expr);
      if (f.text.length <= MAX_FORMULA_CHARS && f.ops <= MAX_FORMULA_OPS) row.formula = f.text;
    }
    const own = [...nodes.keys()].filter((n) => used.has(n) && nodeNotes.has(n)).flatMap((n) => nodeNotes.get(n));
    if (own.length) row.notes = [...new Set(own)];
    return row;
  });
  // Notes on nodes no output uses go to the general notes.
  const usedNotes = new Set(rows.flatMap((r) => r.notes || []));
  nodeNotes.forEach((list) => list.forEach((t) => { if (!usedNotes.has(t)) notes.push(t); }));
  const inputs = elements(nd, "input").map((i) => {
    const a = i.attributes;
    const x = { n: a.name, t: a.type };
    if (a.value != null) x.v = parseValue(a.value, a.type);
    if (a.defaultgeomprop) x.geom = a.defaultgeomprop;
    return x;
  });
  const order = (list, ref) => list.slice().sort((a, b) => ref.indexOf(a) - ref.indexOf(b));
  rows.forEach((r) => { r.sources = order(r.sources, ndInputs); });
  // Constant outputs are set (listed under Fixed values), so they are not "unmapped".
  const produced = new Set(rows.map((r) => r.target));
  const used = new Set();
  rows.forEach((r) => r.sources.forEach((s) => used.add(s)));
  return {
    nodedef: ndName,
    node: nd.attributes.node,
    graph: ng.attributes.name,
    inputs,
    rows,
    ...(notes.length ? { notes: [...new Set(notes)] } : {}),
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
