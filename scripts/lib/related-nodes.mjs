// scripts/lib/related-nodes.mjs: the node page's Related strip (js/gen/
// nodelib-related.json). Curated families with hand-written one-liners, each
// checked against the target's spec text, plus automatic type variants and stems.

const MAX_RELATED = 5;

// members: "name" or "group/name" (for names filed in several groups).
// lines: target -> difference line, worded from that node's spec description.
export const FAMILIES = [
  {
    id: "image", members: ["image", "tiledimage", "hextiledimage", "triplanarprojection", "latlongimage"],
    lines: {
      image: "Samples one image at the geometry's UV coordinates.",
      tiledimage: "Adds tiling and offsetting of the image across UV space.",
      hextiledimage: "Hex-tiles and randomizes the image across UV space.",
      triplanarprojection: "Projects three images along the X, Y and Z axes, blended by the geometric normal.",
      latlongimage: "Samples an equiangular (lat-long) map along a view direction.",
    },
  },
  {
    id: "noise", members: ["noise2d", "noise3d", "fractal2d", "fractal3d", "cellnoise2d", "cellnoise3d", "worleynoise2d", "worleynoise3d", "unifiednoise2d", "unifiednoise3d"],
    lines: {
      noise2d: "2D Perlin noise in 1 to 4 channels.",
      noise3d: "3D Perlin noise in 1 to 4 channels.",
      fractal2d: "Sums several octaves of 2D Perlin noise.",
      fractal3d: "Sums several octaves of 3D Perlin noise.",
      cellnoise2d: "2D cellular noise, float or vector3.",
      cellnoise3d: "3D cellular noise, float or vector3.",
      worleynoise2d: "2D Worley noise: distances to the 1 to 3 closest features.",
      worleynoise3d: "3D Worley noise: distances to the 1 to 3 closest features.",
      unifiednoise2d: "2D Perlin, cell, Worley or fractal noise behind one interface.",
      unifiednoise3d: "3D Perlin, cell, Worley or fractal noise behind one interface.",
    },
  },
  {
    id: "ramp", members: ["ramplr", "ramptb", "ramp4", "splitlr", "splittb", "ramp", "ramp_gradient"],
    lines: {
      ramplr: "Linear ramp from left to right.",
      ramptb: "Linear ramp from top to bottom.",
      ramp4: "Bilinear ramp between four corner values.",
      splitlr: "Left/right split matte at a U value.",
      splittb: "Top/bottom split matte at a V value.",
    },
  },
  {
    id: "blend", members: ["compositing/mix", "over", "plus", "minus", "difference", "screen", "overlay", "burn", "dodge"],
    lines: {
      "compositing/mix": "Linear blend from bg to fg by the mix amount.",
      over: "Composites fg over bg using their color4 alpha.",
      plus: "Adds the two inputs, with optional mixing against bg.",
      minus: "Subtracts the two inputs, with optional mixing against bg.",
      difference: "Absolute difference of the inputs, with optional mixing against bg.",
      screen: "Screen operator: 1-(1-F)(1-B).",
      overlay: "Overlay operator: 2FB where B < 0.5, else 1-2(1-F)(1-B).",
      burn: "Color burn operator: 1-(1-B)/F.",
      dodge: "Color dodge operator: B/(1-F).",
    },
  },
  {
    id: "closure-combine", members: ["pbr/mix", "pbr/layer", "pbr/add", "pbr/multiply"],
    lines: {
      "pbr/mix": "Horizontal layering: blends two closures by a weight.",
      "pbr/layer": "Vertical layering: a BSDF over a base BSDF or VDF.",
      "pbr/add": "Additively blends two closures of the same type.",
      "pbr/multiply": "Scales a closure's contribution by a float or color weight.",
    },
  },
  {
    id: "bsdf-lobes", members: ["dielectric_bsdf", "conductor_bsdf", "generalized_schlick_bsdf", "oren_nayar_diffuse_bsdf", "burley_diffuse_bsdf"],
    lines: {
      dielectric_bsdf: "Microfacet reflection and transmission with a dielectric Fresnel.",
      conductor_bsdf: "Microfacet reflection with a complex-IOR conductor Fresnel.",
      generalized_schlick_bsdf: "Microfacet reflection and transmission with a generalized Schlick Fresnel.",
      oren_nayar_diffuse_bsdf: "Oren-Nayar diffuse reflection.",
      burley_diffuse_bsdf: "Diffuse reflection from the Disney Principled model.",
    },
  },
  {
    id: "shading-models", members: ["standard_surface", "open_pbr_surface", "gltf_pbr", "UsdPreviewSurface", "disney_principled"],
    lines: {
      standard_surface: "Autodesk Standard Surface, the Arnold uber-shader of ten layered components.",
      open_pbr_surface: "OpenPBR Surface, maintained as a MaterialX subproject.",
      gltf_pbr: "The Khronos glTF metallic-roughness model with its KHR_materials extensions.",
      UsdPreviewSurface: "Pixar's intentionally constrained USD preview model.",
    },
  },
  {
    id: "conditional", members: ["ifgreater", "ifgreatereq", "ifequal", "switch"],
    lines: {
      ifgreater: "Picks in1 or in2 by whether value1 > value2.",
      ifgreatereq: "Picks in1 or in2 by whether value1 >= value2.",
      ifequal: "Picks in1 or in2 by whether value1 == value2.",
      switch: "Picks one of up to ten inputs by `which`.",
    },
  },
  {
    id: "normals", members: ["normalmap", "hextilednormalmap", "heighttonormal", "bump", "gltf_normalmap"],
    lines: {
      normalmap: "Decodes a [0-1] tangent-space normal to world space.",
      hextilednormalmap: "Samples a normal map with hex-tiling and randomization.",
      heighttonormal: "Converts a scalar height map to a tangent-space normal map.",
      bump: "Normal from offsetting the position along the surface normal.",
    },
  },
  {
    id: "channel", members: ["separate2", "separate3", "separate4", "combine2", "combine3", "combine4", "extract"],
    lines: {
      separate2: "Splits a 2-channel stream into float outputs.",
      separate3: "Splits a 3-channel stream into float outputs.",
      separate4: "Splits a 4-channel stream into float outputs.",
      combine2: "Combines two streams into one output stream.",
      combine3: "Combines three streams into one output stream.",
      combine4: "Combines four streams into one output stream.",
      extract: "Isolates one channel, or a matrix row, by index.",
    },
  },
  // Families without curated lines: the cards show each target's own first sentence.
  { id: "arithmetic", members: ["math/add", "subtract", "math/multiply", "divide", "modulo"], lines: {} },
  { id: "trig", members: ["sin", "cos", "tan", "asin", "acos", "atan2"], lines: {} },
  { id: "rounding", members: ["floor", "ceil", "round", "fract"], lines: {} },
  { id: "minmax", members: ["min", "max", "clamp", "mincomponent", "maxcomponent"], lines: {} },
  { id: "geometry-streams", members: ["position", "normal", "tangent", "bitangent", "texcoord"], lines: {} },
  { id: "geomprop", members: ["geompropvalue", "geompropvalueuniform", "geomcolor"], lines: {} },
  { id: "hsv", members: ["rgbtohsv", "hsvtorgb", "hsvadjust"], lines: {} },
  { id: "logic", members: ["and", "or", "xor", "not"], lines: {} },
  { id: "matrix", members: ["transpose", "determinant", "invertmatrix", "creatematrix", "transformmatrix"], lines: {} },
  { id: "lights", members: ["point_light", "directional_light", "spot_light"], lines: {} },
  { id: "translation", members: ["standard_surface_to_open_pbr_surface", "open_pbr_surface_to_standard_surface", "standard_surface_to_gltf_pbr", "standard_surface_to_UsdPreviewSurface"], lines: {} },
];

/** Spec markdown to one plain sentence (backticks kept for code), at most ~140 characters. */
export function firstSentence(md) {
  const text = String(md || "")
    .replace(/\[\^[^\]\s]+\]/g, "")
    .replace(/\[([^\]]*)\]\([^)\s]*\)/g, "$1")
    .replace(/<\/?(sup|sub|br|em|b|i)\s*\/?>/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || text === "No documentation available.") return "";
  const m = /^(.+?[.!?])(?=\s+[A-Z`<(]|$)/.exec(text);
  let s = m ? m[1] : text;
  if (s.length > 140) s = s.slice(0, s.lastIndexOf(" ", 137)) + "...";
  return s;
}

const dimStem = (n) => { const m = /^(.*?)(2d|3d)$/i.exec(n); return m ? { stem: m[1].toLowerCase(), dim: m[2].toLowerCase() } : null; };
const shapeStem = (n) => n.toLowerCase().replace(/^(hex)?tiled/, "").replace(/s$/, "");
const commonPrefix = (a, b) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };
// Name-prefix neighbours that share letters but not meaning.
const NOT_RELATED = new Set(["normalize|normalmap", "invert|invertmatrix"]);
const notRelated = (a, b) => NOT_RELATED.has(a < b ? a + "|" + b : b + "|" + a);
const underscoreSuffix = (a, b) => {
  let i = 0;
  while (i < a.length && i < b.length && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  const suf = a.slice(a.length - i);
  const cut = suf.indexOf("_");
  return cut === -1 ? 0 : suf.length - cut;
};

/** entries: [{ lib, group, name, desc }] (desc: spec markdown or the nodedef
 * doc string). Returns { "lib/group/name": [{ lib, group, name, line, kind }] }. */
export function buildRelated(entries) {
  const key = (e) => e.lib + "/" + e.group + "/" + e.name;
  const byName = new Map();
  entries.forEach((e) => { if (!byName.has(e.name)) byName.set(e.name, []); byName.get(e.name).push(e); });
  const resolve = (member) => {
    const slash = member.indexOf("/");
    const name = slash === -1 ? member : member.slice(slash + 1);
    const list = byName.get(name) || [];
    return slash === -1 ? (list.length === 1 ? list[0] : null) : list.find((e) => e.group === member.slice(0, slash)) || null;
  };
  const familyOf = new Map();
  const curated = new Map();
  FAMILIES.forEach((f) => f.members.forEach((m) => {
    const e = resolve(m);
    if (!e) throw new Error(`related family ${f.id}: member ${m} does not resolve to exactly one node`);
    familyOf.set(key(e), f);
    if (f.lines[m]) curated.set(key(e), f.lines[m]);
  }));
  FAMILIES.forEach((f) => Object.keys(f.lines).forEach((m) => {
    if (!f.members.includes(m)) throw new Error(`related family ${f.id}: line for non-member ${m}`);
  }));
  const lineFor = (e) => curated.get(key(e)) || firstSentence(e.desc);

  const out = {};
  entries.forEach((e) => {
    const cands = new Map();
    const add = (t, score, kind) => {
      if (!t || key(t) === key(e)) return;
      const cur = cands.get(key(t));
      if (!cur || cur.score < score) cands.set(key(t), { t, score, kind });
    };
    const ed = dimStem(e.name);
    const fam = familyOf.get(key(e));
    if (fam) {
      fam.members.forEach((m, i) => {
        const t = resolve(m);
        const td = dimStem(t.name);
        const twin = ed && td && ed.stem === td.stem;
        const sameDim = !ed || !td || ed.dim === td.dim;
        add(t, (twin ? 300 : sameDim ? 200 : 100) - i, twin ? "variant" : "family");
      });
    }
    entries.forEach((t) => {
      if (key(t) === key(e)) return;
      const td = dimStem(t.name);
      if (ed && td && ed.stem === td.stem) add(t, 290, "variant");
      else if (t.group === e.group && shapeStem(t.name) === shapeStem(e.name)) add(t, 250, "variant");
      else if (t.group === e.group && t.lib === e.lib && !notRelated(e.name, t.name) && (commonPrefix(e.name, t.name) >= 6 || underscoreSuffix(e.name, t.name) >= 8)) {
        add(t, 50 - Math.min(40, Math.abs(e.name.length - t.name.length)), "group");
      }
    });
    const list = [...cands.values()]
      .sort((a, b) => b.score - a.score || a.t.name.localeCompare(b.t.name))
      .slice(0, MAX_RELATED)
      .map(({ t, kind }) => {
        const r = { lib: t.lib, group: t.group, name: t.name, kind };
        const line = lineFor(t);
        if (line) r.line = line;
        if (curated.has(key(t))) r.curated = 1;
        return r;
      });
    if (list.length) out[key(e)] = list;
  });
  return out;
}
