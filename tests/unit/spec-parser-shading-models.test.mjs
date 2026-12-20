// Shading-model sections ("# Shading Models" / "## Title") in
// scripts/lib/spec-parser.js: naming, anchors, notes and code blocks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const P = require("../../scripts/lib/spec-parser.js");
P.SPEC_TAG = "v0.0.0";

const MD = [
  "# Shading Models",
  "",
  "Intro prose.",
  "",
  "## Shading Model Notation",
  "",
  "```",
  "surfaceshader model_name(",
  "    float input_a)",
  "```",
  "",
  '<a id="node-fancy-surface"> </a>',
  "",
  "## Fancy *Surface*",
  "",
  "A fancy model[^Ref1].",
  "",
  "|Port|Description|Type|Default|Accepted Values|",
  "|----|-----------|----|-------|---------------|",
  "|`base`|Weight|float|1.0|[0, 1]|",
  "|`out`|Output: the surface shader|surfaceshader| | |",
  "",
  "### Fancy Surface Shader Definition",
  "",
  "See [fancy.mtlx](../../libraries/bxdf/fancy.mtlx).",
  "",
  "```",
  "surfaceshader fancy_surface(",
  "    float base)",
  "{",
  "    BSDF a = x(base);",
  "",
  "    return surface(bsdf = a);",
  "}",
  "```",
  "",
  "## Khronos glTF PBR",
  "",
  "|Port|Description|Type|",
  "|----|-----------|----|",
  "|`alpha`|Opacity|float|",
  "",
  "# Next Chapter",
  "",
  "### `real_node`",
  "",
  "Plain node.",
  "",
  "# References",
  "",
  "[^Ref1]: Someone, A Paper, 2024.",
].join("\n");

const docs = P.parseMdDocs(MD, "MaterialX.PBRSpec.md");

test("name comes from the code signature, sections without a port table are dropped", () => {
  assert.deepEqual(Object.keys(docs).sort(), ["fancy_surface", "gltf_pbr", "real_node"]);
});

test("description, table, anchor and section of a shading model", () => {
  const e = docs.fancy_surface[0];
  assert.equal(e.description, "A fancy model[^Ref1].");
  assert.equal(e.section, "Shading Models");
  assert.equal(e.anchor, "node-fancy-surface");
  assert.deepEqual(Object.keys(e.port_tables[0].ports), ["base", "out"]);
  assert.deepEqual(e.references.map((r) => r.key), ["Ref1"]);
});

test("Shader Definition prose is a notes sub-heading, code stays verbatim", () => {
  const notes = docs.fancy_surface[0].notes.split("\n\n");
  assert.equal(notes[0], "### Fancy Surface Shader Definition");
  assert.equal(notes[1], "See [fancy.mtlx](https://github.com/AcademySoftwareFoundation/MaterialX/blob/v0.0.0/libraries/bxdf/fancy.mtlx).");
  assert.equal(docs.fancy_surface[0].notes.slice(notes[0].length + notes[1].length + 4),
    "```\nsurfaceshader fancy_surface(\n    float base)\n{\n    BSDF a = x(base);\n\n    return surface(bsdf = a);\n}\n```");
});

test("no signature: fallback name map and GitHub heading slug", () => {
  const e = docs.gltf_pbr[0];
  assert.equal(e.anchor, "khronos-gltf-pbr");
  assert.equal(e.notes, "");
});

test("regular backtick nodes after the chapter are unchanged", () => {
  const e = docs.real_node[0];
  assert.equal(e.description, "Plain node.");
  assert.equal(e.section, "Next Chapter");
});

test("single-asterisk emphasis is stripped, multiplication is not", () => {
  assert.equal(P.cleanText("a *preview* model"), "a preview model");
  assert.equal(P.cleanText("x * y * z"), "x * y * z");
  assert.equal(P.cleanText("$a*b*c$ and 2*3"), "$a*b*c$ and 2*3");
});

test("code spans keep their asterisks and underscores", () => {
  assert.equal(P.cleanText("use `*.mtlx` or `*.exr` files"), "use *.mtlx or *.exr files");
  assert.equal(P.cleanText("`__x__` and `&lt;image&gt;`"), "__x__ and <image>");
  assert.equal(P.cleanText("*it* with `a_b_`"), "it with a_b_");
});
