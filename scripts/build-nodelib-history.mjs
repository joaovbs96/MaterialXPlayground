#!/usr/bin/env node
// scripts/build-nodelib-history.mjs: one-off fetch of every HISTORY_TAGS release's
// library .mtlx files into scripts/data/nodelib-history.json (npm run nodelib:history).
// Needs network, run only when a release is added; GITHUB_TOKEN optional.

import { writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MTLX_VERSIONS, DEFAULT_MTLX_VERSION } from "./lib/mtlx-versions.mjs";
import { summarizeFiles, gitBlobSha, codeHash, encodeHistory, serializeHistory, decodeHistory } from "./lib/nodelib-history.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_PATH = path.join(REPO_ROOT, "scripts", "data", "nodelib-history.json");
const REPO = "AcademySoftwareFoundation/MaterialX";

// Oldest first. 1.38.0 is where inputs replaced <parameter> elements and the
// library layout (stdlib/pbrlib/bxdf with nodegroups) became comparable to today's.
const HISTORY_TAGS = [
  "v1.38.0", "v1.38.1", "v1.38.2", "v1.38.3", "v1.38.4", "v1.38.5", "v1.38.6", "v1.38.7",
  "v1.38.8", "v1.38.9", "v1.38.10",
  "v1.39.0", "v1.39.1", "v1.39.2", "v1.39.3", "v1.39.4", "v1.39.5", "v1.39.6",
];

const headers = { "User-Agent": "materialx-playground-nodelib-history" };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

async function fetchText(url, attempts = 3) {
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { headers });
      if (res.ok) return await res.text();
      last = new Error(`HTTP ${res.status} for ${url}`);
      if (res.status === 403 || res.status === 404) break;
    } catch (e) {
      last = new Error(`${e.message} for ${url}`);
    }
    await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
  }
  throw last;
}

/** Every libraries/ blob at `tag` from the git tree API (one request per tag):
 * { mtlx: sorted .mtlx paths, blobs: Map(path -> git blob id) }. */
async function libraryFiles(tag) {
  const tree = JSON.parse(await fetchText(`https://api.github.com/repos/${REPO}/git/trees/${tag}?recursive=1`));
  if (tree.truncated) throw new Error(`git tree for ${tag} is truncated`);
  const blobs = new Map(tree.tree.filter((e) => e.type === "blob" && e.path.startsWith("libraries/")).map((e) => [e.path, e.sha]));
  const mtlx = [...blobs.keys()].filter((p) => p.endsWith(".mtlx")).sort();
  if (!mtlx.length) throw new Error(`no libraries/*.mtlx files at ${tag}`);
  return { mtlx, blobs };
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }));
  return out;
}

async function main() {
  const newest = HISTORY_TAGS[HISTORY_TAGS.length - 1];
  if (newest !== `v${DEFAULT_MTLX_VERSION}`) throw new Error(`HISTORY_TAGS ends at ${newest}, the default MaterialX version is ${DEFAULT_MTLX_VERSION}: add the new tag`);
  for (const v of MTLX_VERSIONS) if (!HISTORY_TAGS.includes(v.tag)) throw new Error(`HISTORY_TAGS lacks shipped version ${v.tag}`);

  const versions = [];
  const codeBySha = new Map();
  for (const tag of HISTORY_TAGS) {
    const { mtlx, blobs } = await libraryFiles(tag);
    const texts = await mapLimit(mtlx, 8, (f) => fetchText(`https://raw.githubusercontent.com/${REPO}/${tag}/${f}`));
    texts.forEach((t, i) => { if (gitBlobSha(t) !== blobs.get(mtlx[i])) throw new Error(`${tag}: ${mtlx[i]} does not match its tree blob id`); });
    // Source files hash by content; a blob id seen at an earlier tag is not fetched again.
    const others = [...blobs.keys()].filter((p) => !p.endsWith(".mtlx") && !codeBySha.has(blobs.get(p)));
    const otherTexts = await mapLimit(others, 8, (f) => fetchText(`https://raw.githubusercontent.com/${REPO}/${tag}/${f}`));
    others.forEach((f, i) => codeBySha.set(blobs.get(f), codeHash(otherTexts[i])));
    const code = new Map([...blobs].filter(([p]) => !p.endsWith(".mtlx")).map(([p, sha]) => [p, codeBySha.get(sha)]));
    const defs = summarizeFiles(mtlx.map((f, i) => ({ path: f, text: texts[i] })), code);
    const count = Object.keys(defs).length;
    if (count < 300) throw new Error(`${tag}: only ${count} nodedefs parsed, expected hundreds`);
    console.log(`${tag}: ${mtlx.length} mtlx of ${blobs.size} files, ${count} nodedefs`);
    versions.push({ version: tag.slice(1), tag, defs });
  }

  const encoded = encodeHistory(versions, `github.com/${REPO} libraries/ at each release tag`);
  const text = serializeHistory(encoded);
  // Round trip before writing: the committed text must decode to what was fetched.
  const back = decodeHistory(JSON.parse(text));
  versions.forEach((v, i) => {
    if (JSON.stringify(back[i].defs) !== JSON.stringify(v.defs)) throw new Error(`round trip mismatch at ${v.tag}`);
  });
  const tmp = OUT_PATH + ".tmp";
  await writeFile(tmp, text);
  await rename(tmp, OUT_PATH);
  console.log(`wrote ${path.relative(REPO_ROOT, OUT_PATH)}: ${Buffer.byteLength(text)} bytes, ${versions.length} versions`);
}

main().catch((e) => {
  console.error(`nodelib:history failed, nothing written: ${e.message}`);
  process.exit(1);
});
