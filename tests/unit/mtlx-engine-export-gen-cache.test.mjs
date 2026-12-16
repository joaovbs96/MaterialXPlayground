import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function loadGetExportGen() {
  const source = fs.readFileSync(path.join(root, 'js', 'mtlx-engine.js'), 'utf8');
  const start = source.indexOf('const EXPORT_GEN_CACHE =');
  const end = source.indexOf('const generateTargetSourcesUnlocked =', start);
  assert.ok(start >= 0 && end > start, 'export generator cache source is present');
  const context = {};
  vm.runInNewContext(source.slice(start, end) + '\nthis.getExportGen = getExportGen;', context, { filename: 'mtlx-engine.js' });
  return context.getExportGen;
}

// A stand-in WASM instance: counts generators built and tags them with its version.
function fakeMx(version) {
  const mx = { built: 0, version };
  mx.EsslShaderGenerator = { create: () => { mx.built++; return { version }; } };
  mx.GenContext = function GenContext(gen) { this.gen = gen; this.getOptions = () => ({}); };
  mx.loadStandardLibraries = () => null;
  return mx;
}

const target = { key: 'essl', label: 'GLSL ES', className: 'EsslShaderGenerator' };

test('export generators are cached per target within one MaterialX instance', () => {
  const getExportGen = loadGetExportGen();
  const mx = fakeMx('1.39.6');
  const first = getExportGen(mx, target);
  assert.equal(getExportGen(mx, target), first);
  assert.equal(mx.built, 1);
});

test('switching MaterialX version never reuses the other instance\'s generator', () => {
  const getExportGen = loadGetExportGen();
  const a = fakeMx('1.39.6');
  const b = fakeMx('1.39.5');
  const fromA = getExportGen(a, target);
  const fromB = getExportGen(b, target);
  assert.notEqual(fromB, fromA);
  assert.equal(fromB.gen.version, '1.39.5');
  assert.equal(getExportGen(a, target), fromA, 'switching back reuses the first instance\'s entry');
  assert.equal(a.built + b.built, 2);
});
