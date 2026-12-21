#!/usr/bin/env node
// scripts/build-nodelib-history.mjs: one-off fetch of every HISTORY_TAGS release's
// library .mtlx files into scripts/data/nodelib-history.json (npm run nodelib:history).
// Needs network, run only when a release is added. Uses GITHUB_TOKEN or `gh auth token`
// for the GitHub API (commit and PR attribution of each change); never at runtime.

import { writeFile, rename } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MTLX_VERSIONS, DEFAULT_MTLX_VERSION } from "./lib/mtlx-versions.mjs";
import { summarizeFiles, gitBlobSha, codeHash, encodeHistory, serializeHistory, decodeHistory, diffHistory, changeKey, changePath, changeNeedle } from "./lib/nodelib-history.mjs";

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
const ghToken = () => { try { return execFileSync("gh", ["auth", "token"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } };
const TOKEN = process.env.GITHUB_TOKEN || ghToken();
if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;
else console.warn("nodelib:history: no GITHUB_TOKEN and no `gh auth token`; the GitHub API allows 60 unauthenticated requests per hour, so attribution will likely stop at the rate limit");

async function fetchText(url, attempts = 3) {
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { headers });
      if (res.ok) return await res.text();
      last = new Error(`HTTP ${res.status} for ${url}`);
      if ((res.status === 403 || res.status === 429) && res.headers.get("x-ratelimit-remaining") === "0") {
        throw new Error(`GitHub API rate limit reached (resets ${new Date(1000 * Number(res.headers.get("x-ratelimit-reset"))).toISOString()}); set GITHUB_TOKEN or run \`gh auth login\``);
      }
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

// A changed source line that is more than a comment or whitespace.
const codeLine = (l) => l.replace(/\/\/.*$/, "").replace(/\/\*.*?\*\//g, "").replace(/^\s*\*.*$/, "").replace(/^\s*\/\*.*$/, "").trim() !== "";
const api = async (p) => JSON.parse(await fetchText(`https://api.github.com/repos/${REPO}/${p}`));

/** Commit ids reachable from `head` but not from `base`. */
async function rangeShas(base, head) {
  const out = new Set();
  for (let page = 1; ; page++) {
    const j = await api(`compare/${base}...${head}?per_page=100&page=${page}`);
    j.commits.forEach((c) => out.add(c.sha));
    if (j.commits.length < 100 || out.size >= j.total_commits) return out;
  }
}

/** Commits in `range` that touched `file` (newest first), from its path history at `head`. */
async function pathCommits(file, head, range) {
  const out = [];
  for (let page = 1; page < 10; page++) {
    const list = await api(`commits?sha=${head}&path=${encodeURIComponent(file)}&per_page=100&page=${page}`);
    const inRange = list.filter((c) => range.has(c.sha));
    out.push(...inRange);
    if (list.length < 100 || inRange.length < list.length) break;
  }
  return out;
}

// Upstream squash merges end their title with "(#1234)"; merge commits say "Merge pull request #1234".
const prOf = (message) => { const m = /\(#(\d+)\)\s*$/m.exec(message.split("\n")[0]) || /^Merge pull request #(\d+)/.exec(message); return m ? Number(m[1]) : null; };

/** { commits: { sha7: [pr, title] }, attrib: { changeKey: [sha7...] } } for every change item. */
async function attribute(versions) {
  const diff = diffHistory(versions);
  const tagOf = new Map(versions.map((v) => [v.version, v.tag]));
  const order = versions.map((v) => v.version);
  const jobs = new Map();
  Object.keys(diff.nodes).forEach((node) => (diff.nodes[node].changes || []).forEach(([version, items, files]) => items.forEach((it) => {
    const file = changePath(it, files);
    if (!file) return;
    if (!jobs.has(version)) jobs.set(version, []);
    jobs.get(version).push({ key: changeKey(version, node, it), node, it, file });
  })));
  const commits = {}, attrib = {}, details = new Map();
  const detail = async (sha) => { if (!details.has(sha)) details.set(sha, await api(`commits/${sha}`)); return details.get(sha); };
  const counts = { one: 0, several: 0, none: 0 };
  for (const version of order) {
    const list = jobs.get(version);
    if (!list) continue;
    const tag = tagOf.get(version), prev = tagOf.get(order[order.indexOf(version) - 1]);
    const range = await rangeShas(prev, tag);
    const byFile = new Map();
    for (const file of new Set(list.map((j) => j.file))) byFile.set(file, await pathCommits(file, tag, range));
    for (const { key, node, it, file } of list) {
      let cands = byFile.get(file);
      const needle = changeNeedle(it, node);
      if (cands.length > 1 && needle) {
        const hits = [];
        for (const c of cands) {
          const f = ((await detail(c.sha)).files || []).find((x) => x.filename === file || x.previous_filename === file);
          if (!f) continue;
          const lines = (f.patch || "").split("\n");
          const ok = needle.status ? f.status === needle.status
            : needle.code ? lines.some((l) => (l[0] === "+" || l[0] === "-") && !/^[+-]{3}/.test(l) && codeLine(l.slice(1)))
            : needle.plus ? lines.some((l) => l[0] === "+" && l.includes(needle.plus))
              : needle.minus ? lines.some((l) => l[0] === "-" && l.includes(needle.minus))
                : lines.some((l) => (l[0] === "+" || l[0] === "-") && l.includes(needle.any));
          if (ok || !f.patch) hits.push(c);
        }
        if (hits.length) cands = hits;
      }
      counts[cands.length === 0 ? "none" : cands.length === 1 ? "one" : "several"]++;
      if (!cands.length) continue;
      attrib[key] = cands.map((c) => c.sha.slice(0, 7));
      cands.forEach((c) => { commits[c.sha.slice(0, 7)] = [prOf(c.commit.message), c.commit.message.split("\n")[0].slice(0, 120)]; });
    }
    console.log(`attribution ${tag}: ${list.length} items over ${byFile.size} files, ${range.size} commits in range`);
  }
  console.log(`attribution: ${counts.one} items to one commit, ${counts.several} to several, ${counts.none} to none`);
  return { commits, attrib };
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

  const provenance = await attribute(versions);
  const encoded = encodeHistory(versions, `github.com/${REPO} libraries/ at each release tag`, provenance);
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
