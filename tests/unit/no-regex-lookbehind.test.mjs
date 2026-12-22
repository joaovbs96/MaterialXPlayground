// Regex lookbehind is a syntax error before Safari 16.4 and takes the whole file down there.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKIP = new Set(['gen', 'materialx', 'vendor']);

const appFiles = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return dir === path.join(ROOT, 'js') && SKIP.has(e.name) ? [] : appFiles(p);
  return /\.(js|jsx)$/.test(e.name) ? [p] : [];
});

test('app scripts use no regex lookbehind', () => {
  const hits = appFiles(path.join(ROOT, 'js')).filter((f) => /\(\?<[=!]/.test(fs.readFileSync(f, 'utf8')))
    .map((f) => path.relative(ROOT, f));
  assert.deepEqual(hits, []);
});
