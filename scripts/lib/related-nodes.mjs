// scripts/lib/related-nodes.mjs: the node page's Related strip (js/gen/nodelib-related.json).
// Groups: 2D/3D variants, the same (curated) family, spec neighbours in small sections,
// nodes often connected in the example materials, and shading-model translations.

// Per-group caps; a node listed by an earlier group is not repeated.
const CAPS = { variant: 2, family: 4, nearby: 2, often: 3, usedwith: 2, translates: 3 };
// A connection counts as "often" when at least this many different examples make it.
const MIN_EXAMPLES = 3;
// Spec sections up to this size give neighbour suggestions.
const SMALL_GROUP = 4;
// Small sections whose members are not alternatives to each other: no neighbour suggestions.
const NO_NEARBY = new Set(["PBR Shader Nodes", "Convolution Nodes"]);
// Utility nodes wired everywhere: "often connected" says nothing about them.
const HUBS = new Set(["add", "subtract", "multiply", "divide", "mix", "dot", "constant", "convert", "clamp", "extract", "combine2", "combine3", "combine4", "separate2", "separate3", "separate4"]);

// members: "name" or "group/name" (for names filed in several groups); sets: the closest
// siblings, listed first on a member's page; lines: target -> one-liner from its spec text.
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
    sets: [["ramplr", "ramptb", "ramp4"], ["splitlr", "splittb"], ["ramp", "ramp_gradient", "ramp4"]],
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
    sets: [["burn", "dodge"], ["screen", "overlay"], ["plus", "minus", "difference"], ["compositing/mix", "over"]],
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
    sets: [["combine2", "separate2"], ["combine3", "separate3"], ["combine4", "separate4"], ["combine2", "combine3", "combine4"],
      ["separate2", "separate3", "separate4", "extract"]],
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
  { id: "trig", members: ["sin", "cos", "tan", "asin", "acos", "atan2"], sets: [["sin", "asin"], ["cos", "acos"], ["tan", "atan2"], ["asin", "acos", "atan2"]], lines: {} },
  { id: "rounding", members: ["floor", "ceil", "round", "fract"], lines: {} },
  { id: "minmax", members: ["min", "max", "clamp", "mincomponent", "maxcomponent"], lines: {} },
  { id: "geometry-streams", members: ["position", "normal", "tangent", "bitangent", "texcoord"], lines: {} },
  { id: "geomprop", members: ["geompropvalue", "geompropvalueuniform", "geomcolor"], lines: {} },
  { id: "hsv", members: ["rgbtohsv", "hsvtorgb", "hsvadjust"], lines: {} },
  { id: "logic", members: ["and", "or", "xor", "not"], lines: {} },
  { id: "matrix", members: ["transpose", "determinant", "invertmatrix", "creatematrix", "transformmatrix"], lines: {} },
  { id: "lights", members: ["point_light", "directional_light", "spot_light"], lines: {} },
  { id: "vector-math", members: ["dotproduct", "crossproduct", "normalize", "magnitude", "distance"], lines: {} },
  { id: "exponent", members: ["power", "safepower", "sqrt", "exp", "ln"], lines: {} },
  { id: "gltf-images", members: ["gltf_image", "gltf_colorimage", "gltf_normalmap", "gltf_anisotropy_image", "gltf_iridescence_thickness"], lines: {} },
  {
    id: "lama-closures", lines: {},
    members: ["LamaDiffuse", "LamaConductor", "LamaDielectric", "LamaGeneralizedSchlick", "LamaSheen", "LamaSSS", "LamaTranslucent", "LamaIridescence", "LamaEmission"],
    sets: [["LamaDiffuse", "LamaSSS", "LamaTranslucent", "LamaEmission"], ["LamaConductor", "LamaDielectric", "LamaGeneralizedSchlick", "LamaIridescence"],
      ["LamaSheen", "LamaDiffuse", "LamaIridescence", "LamaEmission"]],
  },
  { id: "lama-combine", members: ["LamaLayer", "LamaMix", "LamaAdd", "LamaSurface"], lines: {} },
  // Sets group each colour space; scene-linear wide gamuts last.
  {
    id: "colour-transforms", lines: {},
    members: ["g18_rec709_to_lin_rec709", "g22_rec709_to_lin_rec709", "rec709_display_to_lin_rec709", "srgb_texture_to_lin_rec709",
      "acescg_to_lin_rec709", "g22_ap1_to_lin_rec709", "srgb_ap1_scene_to_lin_rec709", "lin_ap0_scene_to_lin_rec709",
      "adobergb_to_lin_rec709", "lin_adobergb_to_lin_rec709", "srgb_displayp3_to_lin_rec709", "lin_displayp3_to_lin_rec709",
      "lin_rec2020_scene_to_lin_rec709", "lin_ciexyzd65_scene_to_lin_rec709"],
    sets: [["g18_rec709_to_lin_rec709", "g22_rec709_to_lin_rec709", "rec709_display_to_lin_rec709", "srgb_texture_to_lin_rec709"],
      ["acescg_to_lin_rec709", "g22_ap1_to_lin_rec709", "srgb_ap1_scene_to_lin_rec709", "lin_ap0_scene_to_lin_rec709"],
      ["adobergb_to_lin_rec709", "lin_adobergb_to_lin_rec709"], ["srgb_displayp3_to_lin_rec709", "lin_displayp3_to_lin_rec709"],
      ["lin_rec2020_scene_to_lin_rec709", "lin_ciexyzd65_scene_to_lin_rec709", "lin_ap0_scene_to_lin_rec709", "lin_displayp3_to_lin_rec709", "lin_adobergb_to_lin_rec709"]],
  },
  // Pairs: a node and its closest counterpart elsewhere in the library.
  { id: "npr-view", members: ["viewdirection", "facingratio"], lines: {} },
  { id: "usd-primvar", members: ["UsdPrimvarReader", "geompropvalue"], lines: {} },
  { id: "usd-transform", members: ["UsdTransform2d", "place2d"], lines: {} },
  { id: "usd-texture", members: ["UsdUVTexture", "image"], lines: {} },
  { id: "surface-unlit", members: ["surface_unlit", "pbr/surface"], lines: {} },
  { id: "materials", members: ["surfacematerial", "volumematerial"], lines: {} },
  { id: "random", members: ["randomfloat", "randomcolor"], lines: {} },
  { id: "translation", members: ["standard_surface_to_open_pbr_surface", "open_pbr_surface_to_standard_surface", "standard_surface_to_gltf_pbr", "standard_surface_to_UsdPreviewSurface"], lines: {} },
];

// "Used with": a node and the node it is wired into, curated (not a family).
export const USED_WITH = [["displacement", "surfacematerial"]];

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

/** entries: [{ lib, group, name, desc, section }] in spec order; links: { "a:t>b:t": [examples] };
 * homeOf(name, type) -> entry key or null; translations: nodelib-translations.json. Returns
 * { key: [{ lib, group, name, kind, line?, curated?, n? }] }, kind: variant|family|nearby|often|usedwith|translates. */
export function buildRelated(entries, { links = {}, homeOf = () => null, translations = null } = {}) {
  const key = (e) => e.lib + "/" + e.group + "/" + e.name;
  const byKey = new Map(entries.map((e, i) => [key(e), { ...e, order: i }]));
  const all = [...byKey.values()];
  const byName = new Map();
  all.forEach((e) => { if (!byName.has(e.name)) byName.set(e.name, []); byName.get(e.name).push(e); });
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
    if (!familyOf.has(key(e))) familyOf.set(key(e), []);
    familyOf.get(key(e)).push(f);
    if (f.lines[m] && !curated.has(key(e))) curated.set(key(e), f.lines[m]);
  }));
  FAMILIES.forEach((f) => (f.sets || []).flat().forEach((m) => {
    if (!f.members.includes(m)) throw new Error(`related family ${f.id}: set lists non-member ${m}`);
  }));
  USED_WITH.flat().forEach((m) => { if (!resolve(m)) throw new Error(`related used-with: ${m} does not resolve to exactly one node`); });
  FAMILIES.forEach((f) => Object.keys(f.lines).forEach((m) => {
    if (!f.members.includes(m)) throw new Error(`related family ${f.id}: line for non-member ${m}`);
  }));
  const lineFor = (e) => curated.get(key(e)) || firstSentence(e.desc);
  const groupOf = (e) => (e.section ? "s:" + e.section : "g:" + e.lib + "/" + e.group);
  const peers = new Map();
  all.forEach((e) => { const g = groupOf(e); if (!peers.has(g)) peers.set(g, []); peers.get(g).push(e); });

  // Distinct examples connecting two entries (union over their type pairs), hubs left out.
  const pairs = new Map();
  Object.keys(links).forEach((l) => {
    const [a, b] = l.split(">").map((x) => { const i = x.lastIndexOf(":"); return homeOf(x.slice(0, i), x.slice(i + 1)); });
    if (!a || !b || a === b || !byKey.has(a) || !byKey.has(b)) return;
    if (HUBS.has(byKey.get(a).name) || HUBS.has(byKey.get(b).name)) return;
    [[a, b], [b, a]].forEach(([x, y]) => {
      if (!pairs.has(x)) pairs.set(x, new Map());
      const m = pairs.get(x);
      if (!m.has(y)) m.set(y, new Set());
      links[l].forEach((i) => m.get(y).add(i));
    });
  });
  const often = new Map();
  pairs.forEach((m, x) => m.forEach((ex, y) => {
    if (ex.size < MIN_EXAMPLES) return;
    if (!often.has(x)) often.set(x, new Map());
    often.get(x).set(y, ex.size);
  }));

  const out = {};
  all.forEach((e) => {
    const k = key(e);
    const picked = new Set([k]);
    const list = [];
    const take = (kind, cands) => {
      let n = 0;
      for (const c of cands) {
        if (n >= CAPS[kind]) break;
        const t = c.t || c;
        if (!t || picked.has(key(t))) continue;
        picked.add(key(t));
        list.push(c.n ? { t, kind, n: c.n } : { t, kind });
        n++;
      }
    };
    // 2D/3D twins.
    const ed = dimStem(e.name);
    take("variant", ed ? all.filter((t) => { const td = dimStem(t.name); return td && td.stem === ed.stem && td.dim !== ed.dim; }) : []);
    // Translations claim their models before the family does (shown last).
    const tr = [];
    if (translations) {
      ((translations.models || {})[e.name] || []).forEach((x) => tr.push(...(byName.get(x.other) || [])));
      const own = (translations.translations || {})[e.name];
      if (own) tr.push(...(byName.get(own.source) || []), ...(byName.get(own.target) || []));
    }
    take("translates", tr);
    // Family: per curated family its closest sets first (same dimension first), families
    // interleaved, then tiled shape variants. Spec neighbours only for small spec sections.
    const fams = familyOf.get(k) || [];
    const sameDim = (t) => { const td = dimStem(t.name); return !ed || !td || td.dim === ed.dim; };
    const perFam = fams.map((f) => {
      const near = (f.sets || []).filter((x) => x.some((m) => resolve(m) === e)).flat();
      const ms = [...new Set([...near, ...f.members])].map(resolve).filter((t) => t !== e);
      return [...ms.filter(sameDim), ...ms.filter((t) => !sameDim(t))];
    });
    const famCands = [];
    for (let i = 0; perFam.some((l) => i < l.length); i++) perFam.forEach((l) => { if (i < l.length) famCands.push(l[i]); });
    famCands.push(...all.filter((t) => t.group === e.group && t !== e && shapeStem(t.name) === shapeStem(e.name)));
    take("family", famCands);
    const small = e.section && !NO_NEARBY.has(e.section) && (peers.get(groupOf(e)) || []).length <= SMALL_GROUP;
    if (small && !fams.length) {
      take("nearby", (peers.get(groupOf(e)) || []).filter((t) => t !== e)
        .sort((a, b) => Math.abs(a.order - e.order) - Math.abs(b.order - e.order) || b.order - a.order));
    }
    // Often connected in the example materials.
    const conn = [...(often.get(k) || new Map()).entries()]
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([o, n]) => ({ t: byKey.get(o), n }));
    take("often", conn);
    take("usedwith", USED_WITH.filter((p) => p.includes(e.name)).map((p) => resolve(p[0] === e.name ? p[1] : p[0])));
    if (list.length) {
      const ORDER = ["variant", "family", "nearby", "often", "usedwith", "translates"];
      list.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
      out[k] = list.map(({ t, kind, n }) => {
        const r = { lib: t.lib, group: t.group, name: t.name, kind };
        const line = lineFor(t);
        if (line) r.line = line;
        if (curated.has(key(t))) r.curated = 1;
        if (n) r.n = n;
        return r;
      });
    }
  });
  return out;
}
