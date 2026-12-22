// usedInExamples in js/docs/used-in.jsx: the node page's "Used in" materials,
// limited to the sidebar entry's own signatures.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const Babel = require(path.join(ROOT, 'vendor', 'babel', 'babel.min.js'));

const window = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'shared', 'node-uses.js'), 'utf8'), { window, URLSearchParams });
const code = Babel.transform(fs.readFileSync(path.join(ROOT, 'js', 'docs', 'used-in.jsx'), 'utf8'), { presets: ['react'] }).code;
vm.runInNewContext(code, { window, React: {} });
const usedInExamples = (...a) => JSON.parse(JSON.stringify(window.usedInExamples(...a)));

const uses = {
  materials: [
    { name: 'A', family: 'F', docPath: 'resources/Materials/Examples/F/a.mtlx' },
    { name: 'B', family: 'F', docPath: 'materials/b.mtlx' },
  ],
  uses: { mix: { ND_mix_float: [[0, 'n1']], ND_mix_bsdf: [[1, 'n2']] } },
};
const homeWith = (lib, group, nds) => ({ nodes: { mix: { homes: { [lib]: { [group]: { sigGroups: [{ versions: nds.map((name) => ({ name })) }] } } } } } });

test('a home keeps only its own used signatures', () => {
  const r = usedInExamples(uses, homeWith('pbrlib', 'pbr', ['ND_mix_bsdf']), 'pbrlib', 'pbr', 'mix');
  assert.deepEqual(r.items.map((i) => i.label), ['B']);
  assert.equal(r.href, '#!gallery?node=mix&nd=ND_mix_bsdf');
});

test('a home with no used signature shows nothing instead of every match', () => {
  const r = usedInExamples(uses, homeWith('pbrlib', 'pbr', ['ND_mix_edf']), 'pbrlib', 'pbr', 'mix');
  assert.deepEqual(r, { items: [], href: null });
});

test('no home lists every material using the node', () => {
  const r = usedInExamples(uses, { nodes: {} }, 'stdlib', 'compositing', 'mix');
  assert.deepEqual(r.items.map((i) => i.label), ['A', 'B']);
  assert.equal(r.items[0].path, 'F/a.mtlx');
});
