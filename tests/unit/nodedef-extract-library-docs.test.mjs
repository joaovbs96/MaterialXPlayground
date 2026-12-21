// Library doc strings and UI hints in scripts/lib/nodedef-extract.mjs,
// on fake nodedef elements (no WASM).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  libraryRange, libraryNodeDoc, buildSpecRangeFill, buildAutoTablesFromDefs, enumeratesValues, nodedefOutputNames, buildSpecFolders,
} from "../../scripts/lib/nodedef-extract.mjs";

const el = (name, type, attrs = {}, value = "") => ({
  getName: () => name,
  getType: () => type,
  getValueString: () => value,
  getAttribute: (k) => attrs[k] || "",
});
const def = (name, attrs, inputs, outputs = []) => ({
  ...el(name, outputs.length ? "multioutput" : "float", attrs),
  getActiveInputs: () => inputs,
  getActiveOutputs: () => outputs,
});

test("libraryRange formats hard, soft, one-sided and per-channel bounds", () => {
  assert.equal(libraryRange(el("a", "float", { uimin: "0", uimax: "1" })), "UI range [0, 1]");
  assert.equal(libraryRange(el("a", "float", { uisoftmin: "0", uisoftmax: "3" })), "soft [0, 3]");
  assert.equal(libraryRange(el("a", "float", { uimin: "0.0", uisoftmin: "1.0", uisoftmax: "3.0" })), "UI min 0.0, soft [1.0, 3.0]");
  assert.equal(libraryRange(el("a", "float", { uimin: "0.0", uisoftmax: "100.0" })), "UI min 0.0, soft max 100.0");
  assert.equal(libraryRange(el("a", "float", { uimin: "0" })), "UI min 0");
  assert.equal(libraryRange(el("a", "float", { uimin: "0", uimax: "1", uisoftmax: "0.5" })), "UI range [0, 1], soft max 0.5");
  assert.equal(libraryRange(el("a", "float", { uimin: "0", uimax: "1.0", uisoftmin: "0.0", uisoftmax: "1" })), "UI range [0, 1.0]");
  assert.equal(libraryRange(el("c", "color3", { uimin: "0,0,0", uimax: "1, 1, 1" })), "UI range [0, 1] per channel");
  assert.equal(libraryRange(el("v", "vector2", { uimin: "0,1", uimax: "2,3" })), "UI range [(0, 1), (2, 3)]");
  assert.equal(libraryRange(el("a", "float")), "");
});

test("libraryNodeDoc picks the most common doc string and says which nodedef", () => {
  const defs = [
    def("ND_a", { doc: "First text" }, []),
    def("ND_b", { doc: "Second  text" }, []),
    def("ND_c", { doc: "Second text" }, []),
    def("ND_d", {}, []),
  ];
  assert.deepEqual(libraryNodeDoc(defs), { text: "Second text", nodedef: "ND_b", defsWithText: 2, defs: 4, variants: 2 });
  assert.deepEqual(libraryNodeDoc(defs.slice(0, 1)), { text: "First text", nodedef: "ND_a", defsWithText: 1, defs: 1 });
  assert.equal(libraryNodeDoc([def("ND_x", {}, [])]), null);
});

test("auto tables carry input docs, ranges, enums, uiname and uifolder", () => {
  const d = def("ND_t", {}, [
    el("base", "float", { doc: "Base weight.", uimin: "0", uimax: "1", uiname: "Base Weight", uifolder: "Main" }, "1"),
    el("mode", "string", { enum: "a,b", uiname: "Mode", uifolder: "Main" }, "a"),
    el("plain", "float", {}, "0"),
  ], [el("out", "color3", { doc: "The color." })]);
  const [t] = buildAutoTablesFromDefs([d]);
  assert.deepEqual(t.headers, ["port", "description", "type", "default", "accepted_values"]);
  assert.deepEqual(t.ports.base, { description: "Base weight.", type: "float", default: "1", accepted_values: "UI range [0, 1]" });
  assert.deepEqual(t.ports.mode, { description: "", type: "string", default: "a", accepted_values: "a,b" });
  assert.deepEqual(t.ports.plain, { description: "", type: "float", default: "0" });
  assert.equal(t.ports.out.description, "Output: The color.");
  // "Mode" only re-cases "mode", so it is not kept as a readable name.
  assert.deepEqual(t.portMeta, { base: { range: true, uiname: "Base Weight", folder: "Main" }, mode: { folder: "Main" } });
});

test("buildSpecRangeFill only fills empty accepted-values cells, skips disagreeing nodedefs", () => {
  const defs = [
    def("ND_1", {}, [el("a", "float", { uimin: "0", uimax: "1" }), el("b", "float", { uimin: "0" }), el("c", "float", { uimin: "0" })]),
    def("ND_2", {}, [el("a", "float", { uimin: "0", uimax: "1" }), el("c", "float", { uimin: "1" })]),
  ];
  const tables = [{
    headers: ["port", "description", "type", "default", "accepted_values"],
    ports: { a: { accepted_values: "" }, b: { accepted_values: "[0, 5]" }, c: { accepted_values: "" } },
  }];
  assert.deepEqual(buildSpecRangeFill(defs, tables), { a: { accepted_values: "UI range [0, 1]" } });
  assert.equal(buildSpecRangeFill(defs, [{ headers: ["port", "type"], ports: { a: {} } }]), null);
});

test("a description that enumerates its values gets no range fill", () => {
  const NOISE = "The type of noise function to use.  One of 0 (Perlin), 1 (Cell), 2 (Worley), or 3 (Fractal)";
  assert.equal(enumeratesValues(NOISE), true);
  assert.equal(enumeratesValues('One of "linear" or "srgb"'), true);
  assert.equal(enumeratesValues("One of: 0 (Off), 1 (On)"), true);
  assert.equal(enumeratesValues("Selects one of several streams."), false);
  assert.equal(enumeratesValues("One of two forms:"), false);
  const defs = [def("ND_n", {}, [
    el("type", "integer", { uisoftmin: "0", uisoftmax: "3" }),
    el("octaves", "integer", { uimin: "1", uimax: "8" }),
  ])];
  const tables = [{
    headers: ["port", "description", "type", "default", "accepted_values"],
    ports: { type: { description: NOISE, accepted_values: "" }, octaves: { description: "The number of octaves", accepted_values: "" } },
  }];
  assert.deepEqual(buildSpecRangeFill(defs, tables), { octaves: { accepted_values: "UI range [1, 8]" } });
  const [t] = buildAutoTablesFromDefs([def("ND_n", {}, [el("type", "integer", { doc: NOISE, uisoftmin: "0", uisoftmax: "3" })])]);
  assert.equal(t.ports.type.accepted_values, undefined);
});

test("auto tables group inputs by uifolder in first-appearance order", () => {
  const d = def("ND_g", {}, [
    el("a", "float", { uifolder: "Main" }), el("b", "float", { uifolder: "SSS" }),
    el("c", "float", { uifolder: "Main" }), el("d", "float"), el("e", "float", { uifolder: "SSS" }),
  ], [el("out", "BSDF")]);
  const [t] = buildAutoTablesFromDefs([d]);
  assert.deepEqual(Object.keys(t.ports), ["a", "c", "b", "e", "d", "out"]);
});

test("output ports come from the nodedefs, not from description text", () => {
  const multi = def("ND_m", {}, [el("in", "float", { doc: "Output scale, an input." })],
    [el("outr", "float"), el("outg", "float", { doc: "Green." })]);
  const single = def("ND_s", {}, [el("in", "float")]);
  assert.deepEqual(nodedefOutputNames([multi, single]), ["out", "outg", "outr"]);
  const [t] = buildAutoTablesFromDefs([multi]);
  assert.deepEqual(t.outputs, ["outg", "outr"]);
  assert.equal(t.ports.outr.description, "Output");
  assert.deepEqual(buildAutoTablesFromDefs([single])[0].outputs, ["out"]);
});

test("buildSpecFolders maps inputs to their uifolder, dropping unfoldered and disagreeing ports", () => {
  const defs = [
    def("ND_a", {}, [el("base", "float", { uifolder: "Base" }), el("tint", "color3", { uifolder: "Base" }), el("mode", "integer")]),
    def("ND_b", {}, [el("base", "float", { uifolder: "Base" }), el("tint", "color3", { uifolder: "Coat" })]),
  ];
  assert.deepEqual(buildSpecFolders(defs), { base: "Base" });
  assert.equal(buildSpecFolders([def("ND_c", {}, [el("x", "float")])]), null);
});
