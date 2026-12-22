// js/docs/search-index.js against the committed node library data: tier
// order (name, port, description), match reasons, filters and snippets.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'docs', 'search-index.js'), 'utf8'), { window });
const S = window.MtlxDocsSearch;
const db = JSON.parse(fs.readFileSync(path.join(ROOT, 'js', 'gen', 'nodelib.json'), 'utf8'));
const gen = JSON.parse(fs.readFileSync(path.join(ROOT, 'js', 'gen', 'nodelib-index.json'), 'utf8'));
const index = S.buildIndex(db, gen);

test('index covers every sidebar entry', () => {
  let n = 0;
  Object.values(db).forEach((gs) => Object.values(gs).forEach((ns) => { n += Object.keys(ns).length; }));
  assert.equal(index.entries.length, n);
});

test('name matches rank above port matches, which rank above descriptions', () => {
  const r = S.search(index, 'roughness');
  const tiers = Array.from(r, (x) => x.tier);
  assert.deepEqual(tiers, [...tiers].sort((a, b) => a - b));
  assert.equal(r[0].reason.kind, 'name');
  const port = r.find((x) => x.name === 'dielectric_bsdf');
  assert.equal(port.tier, 1);
  assert.deepEqual([port.reason.kind, port.reason.port], ['port', 'roughness']);
});

test('description matches carry a snippet with the matched text', () => {
  const r = S.search(index, 'texture coordinate');
  assert.ok(r.length > 5);
  const place = r.find((x) => x.name === 'place2d');
  assert.equal(place.reason.kind, 'desc');
  assert.equal(place.reason.snippet.match.toLowerCase(), 'texture coordinate');
  assert.ok(r.some((x) => x.reason.kind === 'portdesc' && x.reason.port === 'texcoord'));
});

test('one letter matches names only, the accept filter narrows results', () => {
  assert.ok(S.search(index, 'x').every((x) => x.tier === 0));
  const pbr = S.search(index, 'mix', (e) => e.lib === 'pbrlib');
  assert.ok(pbr.length > 0 && pbr.every((x) => x.lib === 'pbrlib'));
});

test('plainText strips markdown the docs render', () => {
  assert.equal(S.plainText('See [the `file` input](https://x/y) and $x^2$[^1].'), 'See the file input and x^2.');
});

test('multi-word queries AND the words in any order, after phrase matches', () => {
  const r = S.search(index, 'coordinate texture');
  assert.ok(r.length > 0);
  assert.ok(r.every((x) => x.tier === 3 && x.reason.kind === 'words'));
  assert.ok(r.some((x) => x.name === 'place2d'));
  const phrase = S.search(index, 'texture coordinate');
  const firstWords = phrase.findIndex((x) => x.tier === 3);
  assert.ok(firstWords === -1 || phrase.slice(firstWords).every((x) => x.tier === 3));
  assert.equal(S.search(index, 'roughness zzzqqq').length, 0);
  const mixed = S.search(index, 'roughness dielectric');
  const hit = mixed.find((x) => x.name === 'dielectric_bsdf');
  assert.deepEqual(Array.from(hit.reason.where, (w) => w.in), ['port', 'name']);
});
