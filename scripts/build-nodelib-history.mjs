#!/usr/bin/env node
// scripts/build-nodelib-history.mjs: one-off fetch of the node library .mtlx
// files of every release in HISTORY_TAGS into js/gen/nodelib-history.json.
// Old tags never change: rerun (npm run nodelib:history) only when a release is added.
// Needs network; any failure exits non-zero before anything is written.
// Usage: node scripts/build-nodelib-history.mjs   (GITHUB_TOKEN optional, for API rate limits)

import { writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MTLX_VERSIONS, DEFAULT_MTLX_VERSION } from "./lib/mtlx-versions.mjs";
import { extractNodedefs, summarizeVersion, encodeHistory, serializeHistory, decodeHistory } from "./lib/nodelib-history.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_PATH = path.join(REPO_ROOT, "js", "gen", "nodelib-history.json");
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

/** libraries/**.mtlx paths at `tag`, from the git tree API (one request per tag). */
async function libraryFiles(tag) {
  const tree = JSON.parse(await fetchText(`https://api.github.com/repos/${REPO}/git/trees/${tag}?recursive=1`));
  if (tree.truncated) throw new Error(`git tree for ${tag} is truncated`);
  const files = tree.tree.filter((e) => e.type === "blob" && /^libraries\/.+\.mtlx$/.test(e.path)).map((e) => e.path).sort();
  if (!files.length) throw new Error(`no libraries/*.mtlx files at ${tag}`);
  return files;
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
  for (const tag of HISTORY_TAGS) {
    const files = await libraryFiles(tag);
    const texts = await mapLimit(files, 8, (f) => fetchText(`https://raw.githubusercontent.com/${REPO}/${tag}/${f}`));
    const raw = [];
    files.forEach((f, i) => extractNodedefs(texts[i], f).forEach((d) => raw.push(d)));
    const defs = summarizeVersion(raw);
    const count = Object.keys(defs).length;
    if (count < 300) throw new Error(`${tag}: only ${count} nodedefs parsed, expected hundreds`);
    console.log(`${tag}: ${files.length} files, ${count} nodedefs`);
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
