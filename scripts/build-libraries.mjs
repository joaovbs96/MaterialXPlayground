#!/usr/bin/env node
// scripts/build-libraries.mjs
//
// Regenerates the root libraries/ mirror (VS Code completions, Insert Node,
// build-nodelib's counts, unit tests) from the default MaterialX version's
// shipped JsMaterialXGenShader.data, so the mirror always matches the
// runtime. The file table comes from the loader's loadPackage() metadata.
// Usage: node scripts/build-libraries.mjs [--check]

import { readFile, writeFile, mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_MTLX_VERSION } from "./lib/mtlx-versions.mjs";

const __filename = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(__filename), "..");
const OUT_DIR = path.join(REPO_ROOT, "libraries");
const PACKAGE_PREFIX = "/libraries/";
// Upstream build files inside the package that the mirror leaves out.
const SKIP_NAMES = new Set(["CMakeLists.txt"]);

let cliValues;
try {
  ({ values: cliValues } = parseArgs({
    args: process.argv.slice(2),
    options: { check: { type: "boolean" } },
    strict: true,
  }));
} catch (err) {
  console.error(`error: ${err.message}`);
  process.exit(1);
}
const CHECK_MODE = !!cliValues.check;

function fail(message) {
  console.error(`[libraries] ${message}`);
  process.exit(1);
}

/** Returns [{ rel, bytes }] for every mirrored file in the packed .data. */
async function readPackage() {
  const versionDir = path.join(REPO_ROOT, "js", "materialx", DEFAULT_MTLX_VERSION);
  const loader = await readFile(path.join(versionDir, "JsMaterialXGenShader.js"), "utf8");
  const data = await readFile(path.join(versionDir, "JsMaterialXGenShader.data"));
  const sizeMatch = loader.match(/remote_package_size:(\d+)/);
  if (!sizeMatch || Number(sizeMatch[1]) !== data.length) {
    fail(`JsMaterialXGenShader.data is ${data.length} bytes, the loader expects ${sizeMatch ? sizeMatch[1] : "an unknown size"} (CRLF-smudged checkout?)`);
  }
  const entries = [];
  for (const m of loader.matchAll(/\{filename:"([^"]+)",start:(\d+),end:(\d+)\}/g)) {
    const [, name, start, end] = m;
    if (!name.startsWith(PACKAGE_PREFIX)) fail(`unexpected package path ${name}`);
    const rel = name.slice(PACKAGE_PREFIX.length);
    if (rel.split("/").some((part) => part === "" || part === "." || part === "..")) fail(`unsafe package path ${name}`);
    if (SKIP_NAMES.has(path.posix.basename(rel))) continue;
    entries.push({ rel, bytes: data.subarray(Number(start), Number(end)) });
  }
  if (entries.length === 0) fail("no files found in the loader's loadPackage() metadata");
  return entries;
}

async function listFiles(dir, base = "") {
  let dirents;
  try {
    dirents = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
  const out = [];
  for (const d of dirents) {
    const rel = base ? `${base}/${d.name}` : d.name;
    if (d.isDirectory()) out.push(...(await listFiles(path.join(dir, d.name), rel)));
    else out.push(rel);
  }
  return out;
}

async function main() {
  const entries = await readPackage();
  const wanted = new Set(entries.map((e) => e.rel));
  const extra = (await listFiles(OUT_DIR)).filter((rel) => !wanted.has(rel)).sort();

  if (CHECK_MODE) {
    const problems = extra.map((rel) => `libraries/${rel} is not in the shipped package`);
    for (const { rel, bytes } of entries) {
      let disk = null;
      try {
        disk = await readFile(path.join(OUT_DIR, rel));
      } catch {}
      if (!disk) problems.push(`libraries/${rel} is missing`);
      else if (!disk.equals(bytes)) problems.push(`libraries/${rel} differs from the shipped package`);
    }
    if (problems.length > 0) {
      fail([`mirror is stale vs MaterialX ${DEFAULT_MTLX_VERSION} (run npm run build:libraries):`, ...problems.slice(0, 40).map((p) => `  - ${p}`), problems.length > 40 ? `  ... ${problems.length - 40} more` : ""].filter(Boolean).join("\n"));
    }
    console.log(`[libraries] libraries/ matches MaterialX ${DEFAULT_MTLX_VERSION} (${entries.length} files)`);
    return;
  }

  for (const rel of extra) await rm(path.join(OUT_DIR, rel));
  for (const { rel, bytes } of entries) {
    const target = path.join(OUT_DIR, rel);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, bytes);
  }
  console.log(`[libraries] wrote ${entries.length} files from MaterialX ${DEFAULT_MTLX_VERSION}, removed ${extra.length} stale`);
}

await main();
