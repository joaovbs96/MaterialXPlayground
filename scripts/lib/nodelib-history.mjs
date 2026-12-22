// scripts/lib/nodelib-history.mjs: node library version history. Extracts
// nodedef summaries from library .mtlx text (scripts/build-nodelib-history.mjs),
// stores them delta-encoded, and diffs consecutive versions (build-nodelib.mjs).

import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import path from "node:path";

const require = createRequire(import.meta.url);
// The vendored xml-parser-xo (scripts/vendor-deps.mjs), CommonJS.
const xmlParserXo = require("../../vendor/xml-parser-xo/index.js");
const parseXml = xmlParserXo.default || xmlParserXo;

// Input attributes kept per port, in output key order (short key, attribute).
const INPUT_ATTRS = [
  ["v", "value"], ["dg", "defaultgeomprop"], ["u", "uniform"], ["e", "enum"], ["ev", "enumvalues"],
  ["min", "uimin"], ["max", "uimax"], ["smin", "uisoftmin"], ["smax", "uisoftmax"],
  ["step", "uistep"], ["adv", "uiadvanced"], ["vis", "uivisible"], ["un", "uiname"], ["uf", "uifolder"],
];
const UI_KEYS = ["min", "max", "smin", "smax", "step", "adv", "vis"];
const LANG_GRAPH = /^gen[^:]*:graph$/;

const sha1 = (s) => createHash("sha1").update(s).digest("hex");
const short = (s) => sha1(s).slice(0, 10);
/** Git's blob id of a file's bytes (CRLF read as LF), so a checkout matches the tree API sha. */
export function gitBlobSha(content) {
  const text = (Buffer.isBuffer(content) ? content : Buffer.from(String(content), "utf8")).toString("latin1");
  const b = Buffer.from(text.replace(/\r\n/g, "\n"), "latin1");
  return createHash("sha1").update(`blob ${b.length}\0`).update(b).digest("hex");
}
const libRel = (p) => p.replace(/\\/g, "/").replace(/^libraries\//, "");

const decodeEntities = (s) => String(s)
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** Library folder of a libraries/-relative path, the same rule as
 * spec-parser.js's libraryFromSourceUri ("stdlib", "bxdf/lama", ...). */
export function libraryOfPath(relPath) {
  const parts = relPath.replace(/\\/g, "/").split("/");
  const i = parts.indexOf("libraries");
  const rest = i === -1 ? parts : parts.slice(i + 1);
  let lib = (rest[0] || "unknown").toLowerCase();
  if (rest.length > 2) lib += "/" + rest[1].toLowerCase();
  return lib;
}

/** Raw nodedefs in one .mtlx document: [{ name, node, group, lib, version,
 * isdefault, inherit, deprecated, inputs: [{n, t, ...}], outputs: [{n, t}] }]. */
export function extractNodedefs(xmlText, relPath) {
  const doc = parseXml(xmlText);
  const lib = libraryOfPath(relPath);
  const out = [];
  const walk = (el) => {
    for (const c of el.children || []) {
      if (c.type !== "Element") continue;
      if (c.name === "nodedef") out.push({ ...readNodedef(c, lib), file: relPath });
    }
  };
  walk(doc.root);
  return out;
}

const kids = (el) => (el.children || []).filter((c) => c.type === "Element");
const SKIP_ATTRS = new Set(["name", "nodename", "xpos", "ypos", "doc"]);
const attrText = (a) => Object.keys(a || {}).filter((k) => !SKIP_ATTRS.has(k)).sort().map((k) => k + "=" + decodeEntities(a[k])).join(",");

/** Fingerprint of a nodegraph: node categories, attributes, values and connections
 * hashed upstream from its outputs, so internal node names, unused nodes,
 * comments and layout do not count. */
export function graphFingerprint(g) {
  const nodes = new Map();
  const outputs = [], ifaces = [];
  kids(g).forEach((c) => {
    if (c.name === "output") outputs.push(c);
    else if (c.name === "input") ifaces.push(c);
    else nodes.set((c.attributes || {}).name, c);
  });
  const memo = new Map(), stack = new Set();
  const ref = (a) => (a.nodename ? "@" + nodeHash(a.nodename) + (a.output ? "." + a.output : "") : "");
  const port = (c) => c.name + ":" + (c.attributes || {}).name + "(" + attrText(c.attributes) + ref(c.attributes || {}) + ")";
  function nodeHash(n) {
    if (memo.has(n)) return memo.get(n);
    if (stack.has(n)) return "cycle";
    const el = nodes.get(n);
    if (!el) return "missing:" + n;
    stack.add(n);
    const h = short(el.name + "[" + attrText(el.attributes) + "]{" + kids(el).map(port).sort().join(";") + "}");
    stack.delete(n);
    memo.set(n, h);
    return h;
  }
  return short(outputs.map(port).sort().join(";") + "|" + ifaces.map(port).sort().join(";"));
}

/** Implementations and nodegraphs in one .mtlx document, for summarizeVersion's
 * per-nodedef implementation fingerprints. File references resolve later. */
export function extractImplementations(xmlText, relPath) {
  const doc = parseXml(xmlText);
  const out = { impls: [], graphs: [] };
  kids(doc.root).forEach((c) => {
    const a = c.attributes || {};
    const at = (k) => (a[k] == null ? "" : decodeEntities(a[k]));
    if (c.name === "implementation" && a.nodedef) {
      out.impls.push({
        nd: at("nodedef"), target: at("target"), file: at("file"), fn: at("function"), src: at("sourcecode"),
        graph: at("nodegraph"), extra: kids(c).map((k) => k.name + "(" + (k.attributes || {}).name + ":" + attrText(k.attributes) + ")").join(";"), from: relPath,
      });
    } else if (c.name === "nodegraph") {
      out.graphs.push({ name: at("name"), nd: at("nodedef"), fp: graphFingerprint(c), file: relPath });
    }
  });
  return out;
}

const genDir = (p) => { const m = /(^|\/)(gen[^/]*)\//.exec(p || ""); return m ? m[2] : ""; };
// Old target names ("osl" before 1.38.4) read as today's generator names.
const targetKey = (t) => (!t ? "any" : t.startsWith("gen") ? t : "gen" + t);

/** Hash of source code with comments and whitespace runs removed. */
export function codeHash(text) {
  const code = String(text).replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ").replace(/\s+/g, " ").trim();
  return short(code);
}

/** A source file named by an implementation in `from`: beside it, under libraries/,
 * or the only library file ending with that path. `paths`: Set of library file paths. */
export function resolveImplFile(from, file, paths) {
  const near = path.posix.normalize(path.posix.dirname(from) + "/" + file);
  if (paths.has(near)) return near;
  for (const c of [path.posix.normalize("libraries/" + file), path.posix.normalize(file)]) if (paths.has(c)) return c;
  const tail = "/" + file.replace(/^(\.\.?\/)+/, "");
  const hits = [...paths].filter((p) => p.endsWith(tail));
  if (hits.length === 1) return hits[0];
  const dir = path.posix.dirname(from) + "/";
  const near2 = hits.filter((p) => p.startsWith(dir));
  return near2.length === 1 ? near2[0] : "";
}

/** { nd: { key: [fingerprint, file?] } }: key "graph" (or "<gendir>:graph") for
 * nodegraphs, else the target. Source fingerprints hash the code (file content
 * or inline sourcecode), not its path or function name. */
function implementationMap(impl) {
  const out = new Map();
  const set = (nd, key, fp, file) => {
    if (!out.has(nd)) out.set(nd, {});
    const m = out.get(nd);
    if (!m[key]) m[key] = file ? [fp, libRel(file)] : [fp];
  };
  const graphs = new Map(impl.graphs.map((g) => [g.name, g]));
  const ordered = impl.graphs.slice().sort((x, y) => (genDir(x.file) ? 1 : 0) - (genDir(y.file) ? 1 : 0));
  ordered.forEach((g) => { if (g.nd) set(g.nd, genDir(g.file) && out.get(g.nd) && out.get(g.nd).graph ? genDir(g.file) + ":graph" : "graph", g.fp, g.file); });
  const paths = new Set(impl.code.keys());
  impl.impls.forEach((i) => {
    if (i.graph) {
      const g = graphs.get(i.graph);
      set(i.nd, i.target ? targetKey(i.target) + ":graph" : "graph", g ? g.fp : short("missing " + i.graph), g && g.file);
      return;
    }
    const file = i.file ? resolveImplFile(i.from, i.file, paths) : "";
    const code = file ? impl.code.get(file) : i.file ? "unresolved " + path.posix.basename(i.file) : codeHash(i.src);
    set(i.nd, targetKey(i.target), short(code + "#" + i.extra), file);
  });
  return out;
}

function readNodedef(el, lib) {
  const a = el.attributes || {};
  const attr = (k) => (a[k] == null ? undefined : decodeEntities(a[k]));
  const def = {
    name: attr("name"), node: attr("node"), group: attr("nodegroup") || "", lib,
    version: attr("version") || "", isdefault: attr("isdefaultversion") === "true",
    inherit: attr("inherit") || "", deprecated: /deprecat/i.test(attr("doc") || ""),
    inputs: [], outputs: [],
  };
  for (const c of el.children || []) {
    if (c.type !== "Element") continue;
    const ca = c.attributes || {};
    if (c.name === "input") {
      const port = { n: decodeEntities(ca.name), t: decodeEntities(ca.type || "") };
      for (const [k, name] of INPUT_ATTRS) if (ca[name] != null && ca[name] !== "") port[k] = decodeEntities(ca[name]);
      def.inputs.push(port);
    } else if (c.name === "output") {
      def.outputs.push({ n: decodeEntities(ca.name), t: decodeEntities(ca.type || "") });
    }
  }
  if (!def.name || !def.node) throw new Error(`nodedef without name or node attribute in ${lib}`);
  return def;
}

/** Applies `inherit` (parent ports first, the child's own override by name)
 * and returns the compact per-version map { ndName: summary }. */
export function summarizeVersion(allDefs, impl = null) {
  // A name defined twice (1.39.4 ships per-target copies such as
  // bxdf/genglsl/open_pbr_surface.mtlx): keep the shared, non-gen* file's copy.
  const genFile = (d) => /(^|\/)gen[^/]*\//.test(d.file || "");
  const byName = new Map();
  allDefs.forEach((d) => {
    const cur = byName.get(d.name);
    if (!cur) byName.set(d.name, d);
    else if (genFile(cur) && !genFile(d)) byName.set(d.name, d);
    else if (!genFile(cur) && !genFile(d)) throw new Error(`duplicate nodedef ${d.name} in ${cur.file} and ${d.file}`);
  });
  const rawDefs = [...byName.values()];
  const resolved = new Map();
  const resolve = (d, depth = 0) => {
    if (resolved.has(d.name)) return resolved.get(d.name);
    if (depth > 16) throw new Error(`nodedef inherit cycle at ${d.name}`);
    let inputs = d.inputs, outputs = d.outputs;
    if (d.inherit) {
      const parent = byName.get(d.inherit);
      if (!parent) throw new Error(`${d.name} inherits unknown nodedef ${d.inherit}`);
      const p = resolve(parent, depth + 1);
      const merge = (base, own) => {
        const list = base.map((x) => ({ ...x }));
        own.forEach((x) => {
          const i = list.findIndex((y) => y.n === x.n);
          if (i === -1) list.push(x); else list[i] = x;
        });
        return list;
      };
      inputs = merge(p.in, d.inputs);
      outputs = merge(p.out, d.outputs);
    }
    const s = { node: d.node, group: d.group, lib: d.lib };
    if (d.file) s.f = libRel(d.file);
    if (d.version) s.ver = d.version;
    if (d.isdefault) s.def = 1;
    if (d.deprecated) s.dep = 1;
    s.in = inputs;
    s.out = outputs;
    resolved.set(d.name, s);
    return s;
  };
  const ims = impl ? implementationMap(impl) : new Map();
  const out = {};
  [...rawDefs].sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0)).forEach((d) => {
    const s = { ...resolve(d) };
    const im = ims.get(d.name);
    if (im) { s.im = {}; Object.keys(im).sort().forEach((k) => { s.im[k] = im[k]; }); }
    out[d.name] = s;
  });
  return out;
}

/** One release from its library files: mtlx [{ path, text }] (paths keep the
 * libraries/ prefix) and code Map(path -> codeHash) of every other library file. */
export function summarizeFiles(mtlx, code) {
  const raw = [], impl = { impls: [], graphs: [], code };
  mtlx.forEach(({ path: p, text }) => {
    extractNodedefs(text, p).forEach((d) => raw.push(d));
    const x = extractImplementations(text, p);
    impl.impls.push(...x.impls);
    impl.graphs.push(...x.graphs);
  });
  return summarizeVersion(raw, impl);
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** [{version, tag, defs}] oldest first -> committed shape: the first
 * version in full, every later one as { changed, removed } against the previous. */
export function encodeHistory(versions, source, provenance = null) {
  const out = { meta: { source, note: "Nodedef summaries per MaterialX release; regenerate with npm run nodelib:history." }, versions: [] };
  if (provenance) {
    const sorted = (m) => { const o = {}; Object.keys(m).sort().forEach((k) => { o[k] = m[k]; }); return o; };
    out.commits = sorted(provenance.commits);
    out.attrib = sorted(provenance.attrib);
  }
  let prev = null;
  for (const v of versions) {
    if (!prev) {
      out.versions.push({ version: v.version, tag: v.tag, defs: v.defs });
    } else {
      const changed = {};
      Object.keys(v.defs).forEach((nd) => { if (!prev[nd] || !same(prev[nd], v.defs[nd])) changed[nd] = v.defs[nd]; });
      const removed = Object.keys(prev).filter((nd) => !v.defs[nd]);
      out.versions.push({ version: v.version, tag: v.tag, changed, removed });
    }
    prev = v.defs;
  }
  return out;
}

/** Inverse of encodeHistory: [{version, tag, defs}] oldest first. */
export function decodeHistory(json) {
  const out = [];
  let prev = null;
  for (const v of json.versions || []) {
    let defs;
    if (v.defs) {
      defs = v.defs;
    } else {
      if (!prev) throw new Error(`history version ${v.version} is a delta with no base`);
      const merged = { ...prev };
      (v.removed || []).forEach((nd) => { delete merged[nd]; });
      Object.assign(merged, v.changed || {});
      defs = {};
      Object.keys(merged).sort().forEach((nd) => { defs[nd] = merged[nd]; });
    }
    out.push({ version: v.version, tag: v.tag, defs });
    prev = defs;
  }
  return out;
}

/** Stable, diff-friendly text: one nodedef per line. */
export function serializeHistory(json) {
  const defLines = (defs) => Object.keys(defs).map((nd) => "    " + JSON.stringify(nd) + ": " + JSON.stringify(defs[nd])).join(",\n");
  const parts = json.versions.map((v) => {
    const head = `  { "version": ${JSON.stringify(v.version)}, "tag": ${JSON.stringify(v.tag)},\n`;
    if (v.defs) return head + `   "defs": {\n${defLines(v.defs)}\n   } }`;
    return head + `   "removed": ${JSON.stringify(v.removed)},\n   "changed": {\n${defLines(v.changed)}\n   } }`;
  });
  const table = (m) => "{\n" + Object.keys(m).map((k) => "  " + JSON.stringify(k) + ": " + JSON.stringify(m[k])).join(",\n") + "\n }";
  const prov = json.commits ? `,\n "commits": ${table(json.commits)},\n "attrib": ${table(json.attrib)}` : "";
  return `{ "meta": ${JSON.stringify(json.meta)},\n "versions": [\n${parts.join(",\n")}\n ]${prov} }\n`;
}

/** Stable id of one change item, for its upstream commit attribution. */
export function changeKey(version, node, it) {
  return [version, node, it.nd || "", it.k, it.port || it.target || "", it.k === "node-added" ? it.lib + "/" + (it.group || "") : ""].join("|");
}

/** The library file a change item is about ("libraries/..."), from its row's files. */
export function changePath(it, files) {
  const f = it.file || it.pfile || (files || [])[it.fi || 0];
  return f ? "libraries/" + f : "";
}

/** Text a commit's patch must touch to have made this change, or null when any edit of the file could. */
export function changeNeedle(it, node) {
  switch (it.k) {
    case "node-added": return { plus: 'node="' + node + '"' };
    case "impl": return it.target === "graph" || /:graph$/.test(it.target) ? null : { code: true };
    case "uiname": return { plus: 'uiname="' + it.new + '"' };
    case "uifolder": return { plus: 'uifolder="' + it.new + '"' };
    case "nd-added": case "renamed": return { plus: 'name="' + it.nd + '"' };
    case "nd-removed": return { minus: 'name="' + it.nd + '"' };
    case "input-added": case "output-added": return { plus: 'name="' + it.port + '"' };
    case "input-removed": case "output-removed": return { minus: 'name="' + it.port + '"' };
    case "default": case "ui": case "enum": case "uniform": case "type": return { any: 'name="' + it.port + '"' };
    case "version": case "nodegroup": case "deprecated": return { any: 'name="' + it.nd + '"' };
    case "lgraph-added": return { status: "added" };
    case "impl-added": return { plus: 'nodedef="' + it.nd + '"' };
    case "lgraph-removed": return { status: "removed" };
    case "impl-removed": return { minus: 'nodedef="' + it.nd + '"' };
    default: return null;
  }
}

const outSummary = (d) => (d.out.length === 1 ? d.out[0].t : d.out.map((o) => o.t).join("+")) || "";
const uiOf = (p) => UI_KEYS.filter((k) => p[k] != null).map((k) => k + "=" + p[k]).join(" ");
const enumOf = (p) => [p.e, p.ev].filter((x) => x != null).join(" | ");
const defaultOf = (p) => (p.v != null ? p.v : p.dg != null ? "geomprop " + p.dg : null);

/** Changes between two nodedef summaries of one name: [{k, ...}]. */
function diffNodedef(nd, a, b) {
  const items = [];
  const base = { nd, lib: b.lib, group: b.group, ...(b.f ? { f: b.f } : {}) };
  if (a.group !== b.group) items.push({ ...base, k: "nodegroup", old: a.group, new: b.group });
  if ((a.ver || "") !== (b.ver || "") || !!a.def !== !!b.def) {
    items.push({ ...base, k: "version", old: (a.ver || "") + (a.def ? " (default)" : ""), new: (b.ver || "") + (b.def ? " (default)" : "") });
  }
  if (!a.dep && b.dep) items.push({ ...base, k: "deprecated" });
  const ports = (kind, la, lb) => {
    const ma = new Map(la.map((p) => [p.n, p]));
    const mb = new Map(lb.map((p) => [p.n, p]));
    lb.forEach((p) => {
      const q = ma.get(p.n);
      if (!q) {
        const it = { ...base, k: kind + "-added", port: p.n, type: p.t };
        if (kind === "input" && defaultOf(p) != null) it.value = defaultOf(p);
        items.push(it);
        return;
      }
      if (q.t !== p.t) items.push({ ...base, k: "type", io: kind, port: p.n, old: q.t, new: p.t });
      if (kind !== "input") return;
      if (defaultOf(q) !== defaultOf(p)) items.push({ ...base, k: "default", port: p.n, old: defaultOf(q), new: defaultOf(p) });
      if ((q.u === "true") !== (p.u === "true")) items.push({ ...base, k: "uniform", port: p.n, old: q.u === "true", new: p.u === "true" });
      if (enumOf(q) !== enumOf(p)) items.push({ ...base, k: "enum", port: p.n, old: enumOf(q), new: enumOf(p) });
      if (uiOf(q) !== uiOf(p)) items.push({ ...base, k: "ui", port: p.n, old: uiOf(q), new: uiOf(p) });
      if ((q.un || "") !== (p.un || "")) items.push({ ...base, k: "uiname", port: p.n, old: q.un || "", new: p.un || "" });
      if ((q.uf || "") !== (p.uf || "")) items.push({ ...base, k: "uifolder", port: p.n, old: q.uf || "", new: p.uf || "" });
    });
    la.forEach((q) => { if (!mb.has(q.n)) items.push({ ...base, k: kind + "-removed", port: q.n, type: q.t }); });
  };
  ports("input", a.in, b.in);
  ports("output", a.out, b.out);
  // Implementations per graph or target. A target's source appearing or going (new
  // generators, MSL inheriting GLSL) is not listed; a shared graph appearing or going is.
  const ia = a.im, ib = b.im;
  if (ia && ib) {
    const files = (x, y) => ({ ...(y && y[1] ? { file: y[1] } : {}), ...(x && x[1] ? { pfile: x[1] } : {}) });
    const fp = (m, k) => (m[k] ? m[k][0] : null);
    Object.keys(ib).forEach((t) => {
      if (LANG_GRAPH.test(t)) return;
      if (!ia[t]) { if (t === "graph") items.push({ ...base, k: "impl-added", target: t, ...files(null, ib[t]) }); }
      else if (ia[t][0] !== ib[t][0]) items.push({ ...base, k: "impl", target: t, ...files(ia[t], ib[t]) });
    });
    Object.keys(ia).forEach((t) => { if (t === "graph" && !ib[t]) items.push({ ...base, k: "impl-removed", target: t, ...files(ia[t], null) }); });
    // Language-specific graphs override the shared one for that language; one identical
    // to the shared graph changes nothing, and a change is only news when the shared one held.
    const langs = new Set([...Object.keys(ia), ...Object.keys(ib)].filter((t) => LANG_GRAPH.test(t)));
    [...langs].sort().forEach((t) => {
      const lang = t.split(":")[0];
      const was = fp(ia, t), now = fp(ib, t);
      if (!was && now && now !== fp(ib, "graph")) items.push({ ...base, k: "lgraph-added", target: lang, ...files(null, ib[t]) });
      else if (was && !now && was !== fp(ia, "graph")) items.push({ ...base, k: "lgraph-removed", target: lang, ...files(ia[t], null) });
      else if (was && now && was !== now && fp(ia, "graph") === fp(ib, "graph")) items.push({ ...base, k: "lgraph-changed", target: lang, ...files(ia[t], ib[t]) });
    });
  }
  return items;
}

/** Per node of the newest version: { since (null = first version), homes? ("lib/group": since,
 * multi-group names only), sig: {nd: version}, changes: [[version, items, files]] newest first },
 * plus versions, removedNodes (names) and removed ([{ node, last, lib, group }]). */
export function diffHistory(versions) {
  if (!versions.length) return { versions: [], nodes: {}, removedNodes: [] };
  const first = versions[0].version;
  const nodesOf = (defs) => {
    const m = new Map();
    Object.keys(defs).forEach((nd) => {
      const n = defs[nd].node;
      if (!m.has(n)) m.set(n, []);
      m.get(n).push(nd);
    });
    return m;
  };
  const nodeSince = new Map();
  const ndSince = new Map();
  const changes = new Map();
  const removedNodes = new Set();
  // A row is [version, items, files]: items point at their defining file by index
  // (fi, omitted for 0); implementation paths stay only where they differ from it.
  const push = (node, version, items) => {
    if (!items.length) return;
    const files = [...new Set(items.map((it) => it.f).filter(Boolean))].sort();
    items.forEach((it) => {
      if (it.file && it.file === it.f) delete it.file;
      if (it.pfile && it.pfile === it.f) delete it.pfile;
      const i = files.indexOf(it.f);
      delete it.f;
      if (i > 0) it.fi = i;
    });
    if (!changes.has(node)) changes.set(node, []);
    changes.get(node).push(files.length ? [version, items, files] : [version, items]);
  };
  const homeOf = (d) => d.lib + "/" + (d.group || "uncategorized");
  const homeSince = new Map();
  const renameKey = (d) => [homeOf(d), d.ver || "", outSummary(d)].join("|");
  const inputsOverlap = (a, b) => {
    const na = new Set(a.in.map((p) => p.n));
    const shared = b.in.filter((p) => na.has(p.n)).length;
    return shared * 2 >= Math.max(na.size, b.in.length);
  };
  // Same release, same home, version and output type, and most input names
  // shared: a rename (ND_normalmap -> ND_normalmap_float), not a remove plus add.
  const pairRenames = (prevNds, nds, prevDefs, defs) => {
    const byKey = new Map();
    prevNds.filter((nd) => !defs[nd]).forEach((nd) => { const k = renameKey(prevDefs[nd]); byKey.set(k, [...(byKey.get(k) || []), nd]); });
    const addedByKey = new Map();
    nds.filter((nd) => !prevDefs[nd]).forEach((nd) => { const k = renameKey(defs[nd]); addedByKey.set(k, [...(addedByKey.get(k) || []), nd]); });
    const pairs = new Map();
    addedByKey.forEach((adds, k) => {
      const rems = byKey.get(k);
      if (adds.length === 1 && rems && rems.length === 1 && inputsOverlap(prevDefs[rems[0]], defs[adds[0]])) pairs.set(adds[0], rems[0]);
    });
    return pairs;
  };
  const byHome = (defs, nds) => {
    const m = new Map();
    nds.forEach((nd) => { const h = homeOf(defs[nd]); m.set(h, [...(m.get(h) || []), defs[nd]]); });
    return m;
  };
  let prev = null;
  let prevVersion = null;
  const removedLast = new Map();
  for (const v of versions) {
    const cur = nodesOf(v.defs);
    Object.keys(v.defs).forEach((nd) => { if (!ndSince.has(nd)) ndSince.set(nd, v.version); });
    const prevNodes = prev ? nodesOf(prev) : new Map();
    cur.forEach((nds, node) => {
      if (!nodeSince.has(node)) nodeSince.set(node, v.version);
      const items = [];
      const renames = prev && prevNodes.has(node) ? pairRenames(prevNodes.get(node), nds, prev, v.defs) : new Map();
      const earlier = (nd) => (prev && prev[nd] ? nd : renames.get(nd));
      // A home's since: its first release, or inherited from the home a carried-over nodedef moved from.
      const carried = nds.filter((nd) => earlier(nd));
      carried.concat(nds.filter((nd) => !earlier(nd))).forEach((nd) => {
        const k = node + "|" + homeOf(v.defs[nd]);
        if (homeSince.has(k)) return;
        const old = earlier(nd);
        homeSince.set(k, old ? homeSince.get(node + "|" + homeOf(prev[old])) : v.version);
      });
      if (!prev) return;
      if (!prevNodes.has(node)) {
        byHome(v.defs, nds).forEach((ds) => items.push({ k: "node-added", lib: ds[0].lib, group: ds[0].group, f: ds[0].f, count: ds.length }));
        removedNodes.delete(node);
      } else {
        const renamedFrom = new Set(renames.values());
        // Homes the name already had: every previous home, plus where carried-over nodedefs live now.
        const prevHomes = new Set(carried.map((nd) => homeOf(v.defs[nd])));
        prevNodes.get(node).forEach((nd) => prevHomes.add(homeOf(prev[nd])));
        const newHome = [];
        nds.forEach((nd) => {
          const b = v.defs[nd];
          const old = renames.get(nd);
          if (old) {
            if (ndSince.get(nd) === v.version) ndSince.set(nd, ndSince.get(old));
            items.push({ k: "renamed", nd, lib: b.lib, group: b.group, f: b.f, old, new: nd });
            diffNodedef(nd, prev[old], b).forEach((x) => items.push(x));
          } else if (prev[nd]) {
            diffNodedef(nd, prev[nd], b).forEach((x) => items.push(x));
          } else if (!prevHomes.has(homeOf(b))) {
            newHome.push(nd);
          } else {
            items.push({ k: "nd-added", nd, lib: b.lib, group: b.group, f: b.f, type: outSummary(b), ...(b.ver ? { ver: b.ver } : {}) });
          }
        });
        // First nodedefs of a name in another lib/group: added to that home.
        byHome(v.defs, newHome).forEach((ds) => items.push({ k: "node-added", home: true, lib: ds[0].lib, group: ds[0].group, f: ds[0].f, count: ds.length }));
        prevNodes.get(node).forEach((nd) => {
          if (!v.defs[nd] && !renamedFrom.has(nd)) items.push({ k: "nd-removed", nd, lib: prev[nd].lib, group: prev[nd].group, f: prev[nd].f, type: outSummary(prev[nd]), ...(prev[nd].ver ? { ver: prev[nd].ver } : {}) });
        });
      }
      push(node, v.version, items);
    });
    prevNodes.forEach((nds, node) => {
      if (!cur.has(node)) { removedNodes.add(node); const d = prev[nds[0]]; removedLast.set(node, { node, last: prevVersion, lib: d.lib, group: d.group }); }
    });
    prev = v.defs;
    prevVersion = v.version;
  }
  const last = versions[versions.length - 1];
  const nodes = {};
  const orNull = (s) => (s === first ? null : s);
  [...nodesOf(last.defs).keys()].sort().forEach((node) => {
    const since = nodeSince.get(node);
    const entry = { since: orNull(since) };
    const nds = Object.keys(last.defs).filter((nd) => last.defs[nd].node === node);
    const homes = [...new Set(nds.map((nd) => homeOf(last.defs[nd])))].sort();
    if (homes.length > 1) {
      entry.homes = {};
      homes.forEach((h) => { entry.homes[h] = orNull(homeSince.get(node + "|" + h)); });
    }
    const sig = {};
    nds.forEach((nd) => {
      const s = ndSince.get(nd);
      if (s !== first && s !== homeSince.get(node + "|" + homeOf(last.defs[nd]))) sig[nd] = s;
    });
    if (Object.keys(sig).length) entry.sig = sig;
    const ch = (changes.get(node) || []).slice().reverse();
    if (ch.length) entry.changes = ch;
    nodes[node] = entry;
  });
  const sorted = [...removedNodes].sort();
  return { versions: versions.map((v) => v.version), nodes, removedNodes: sorted, removed: sorted.map((n) => removedLast.get(n)) };
}

/** Consistency of the committed history against the generated node index:
 * newest version equals the default MaterialX version, and its nodedef set
 * matches nodelib-index.json's. Returns problem strings (empty = ok). */
export function checkHistoryAgainstIndex(versions, index, defaultVersion) {
  const problems = [];
  if (!versions.length) return ["nodelib-history.json has no versions"];
  const last = versions[versions.length - 1];
  if (last.version !== defaultVersion) problems.push(`nodelib-history.json newest version is ${last.version}, the default MaterialX version is ${defaultVersion}: run npm run nodelib:history`);
  for (let i = 1; i < versions.length; i++) {
    if (versions[i - 1].version.localeCompare(versions[i].version, undefined, { numeric: true }) >= 0) {
      problems.push(`nodelib-history.json versions are not in ascending order at ${versions[i].version}`);
    }
  }
  const histNds = new Set(Object.keys(last.defs));
  const indexNds = new Set();
  Object.values(index.nodes).forEach((e) => (e.sigGroups || []).forEach((g) => (g.versions || []).forEach((v) => indexNds.add(v.name))));
  const missing = [...indexNds].filter((n) => !histNds.has(n));
  const extra = [...histNds].filter((n) => !indexNds.has(n));
  if (missing.length) problems.push(`nodelib-history.json ${last.version} lacks ${missing.length} nodedefs of nodelib-index.json (${missing.slice(0, 5).join(", ")})`);
  if (extra.length) problems.push(`nodelib-history.json ${last.version} has ${extra.length} nodedefs not in nodelib-index.json (${extra.slice(0, 5).join(", ")})`);
  return problems;
}
