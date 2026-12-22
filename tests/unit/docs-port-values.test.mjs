// js/docs/port-values.js: the wording of valid values and defaults in the port tables.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
const window = {};
for (const file of ['number-format.js', 'port-values.js']) vm.runInNewContext(read('js', 'docs', file), { window });
const V = window.MtlxDocsPortValues;

// One string per port: "hard | soft limit x", channels separated by "; ".
const words = (text, type) => {
  const v = V.readValidValues(text, type);
  if (!v) return v;
  if (v.kind === 'list') return 'list: ' + v.items.join(' / ');
  if (v.kind === 'text') return 'text: ' + v.text;
  return v.lines.map((l) => (l.channel ? l.channel + ' ' : '') + [l.hard, l.soft && 'soft limit ' + l.soft].filter(Boolean).join(' | ')).join('; ')
    + (v.perChannel ? ' per channel' : '');
};
const check = (cases) => { for (const [text, want, type] of cases) assert.equal(words(text, type || 'float'), want, text); };

test('closed ranges', () => check([
  ['[0, 1]', '0 to 1'], ['[-1, 1]', '-1 to 1'], ['[-one, one]', '-1 to 1'], ['[0, 2π]', '0 to 2π'],
  ['UI range [0.0, 1.0]', '0 to 1'], ['UI range [0, 6.283185]', '0 to 6.283'], ['UI range [0.25, 10.50]', '0.25 to 10.5'],
  ['UI range [100, 360]', '100 to 360'], ['[0.99951, 1]', '0.9995 to 1'],
]));

test('one-sided ranges', () => check([
  ['[0, ∞)', '0 or more'], ['[zero, +inf)', '0 or more'], ['UI min 0.0', '0 or more'],
  ['(-inf, 1]', '1 or less'], ['UI max 1.0', '1 or less'],
]));

test('exclusive bounds stay exclusive', () => check([
  ['(zero, +inf)', 'more than 0'], ['(-∞, 1)', 'less than 1'], ['(0, 1)', 'more than 0, less than 1'],
  ['(0, 1]', 'more than 0, up to 1'], ['[0, 1)', '0 or more, less than 1'],
]));

test('soft limits, alone and after a hard limit', () => check([
  ['soft [1.0, 3.0]', 'soft limit 1 to 3'], ['soft min 0', 'soft limit 0 or more'], ['soft max 10', 'soft limit 10 or less'],
  ['UI min 0.0, soft [1.0, 3.0]', '0 or more | soft limit 1 to 3'],
  ['UI range [0.0, 1.0], soft [0.0, 0.25]', '0 to 1 | soft limit 0 to 0.25'],
  // A single soft bound: the slider starts at the hard limit.
  ['UI min 0.0, soft max 100.0', '0 or more | soft limit 0 to 100'],
]));

test('per channel, shared and differing', () => check([
  ['UI range [0, 1] per channel', '0 to 1 per channel', 'color3'],
  ['[0, 1]', '0 to 1 per channel', 'color3'], ['[0, 1]', '0 to 1 per channel', 'colorN, vectorN'], ['[0, 1]', '0 to 1', 'float, color3'],
  ['UI min 0, soft max 1 per channel', '0 or more | soft limit 0 to 1 per channel', 'color3'],
  ['UI range [(0, 0, 0), (1, 1, 1)]', '0 to 1 per channel', 'vector3'],
  ['UI range [(0, 0, 0), (1, 2, 1)]', 'R 0 to 1; G 0 to 2; B 0 to 1', 'color3'],
  ['UI min (0, 1), soft max 5', 'X 0 or more | soft limit 0 to 5; Y 1 or more | soft limit 1 to 5', 'vector2'],
]));

test('enumerations and their default', () => {
  check([
    ['constant,clamp,periodic,mirror', 'list: constant / clamp / periodic / mirror'],
    ['0 (Distance), 1 (Solid)', 'list: 0 (Distance) / 1 (Solid)'], ['ggx', 'list: ggx'],
    ['Diffusion Burley,Diffusion Burley (mean free path)', 'list: Diffusion Burley / Diffusion Burley (mean free path)'],
  ]);
  assert.ok(V.isDefaultItem('periodic', 'periodic') && V.isDefaultItem('1 (Solid)', '1'));
  assert.ok(!V.isDefaultItem('0 (Distance)', '1') && !V.isDefaultItem('clamp', ''));
});

test('unparsed text stays exactly as written', () => {
  check([['in2 != 0', 'text: in2 != 0'], ['any positive value', 'text: any positive value'],
    ['zero, or a positive number', 'text: zero, or a positive number'], ['UI min 0, clamped', 'text: UI min 0, clamped'], ['[0, 1', 'text: [0, 1']]);
  assert.equal(V.readValidValues('', 'float'), null);
});

test('defaults: tuples on one line, matrices by name, the full value kept when shortened', () => {
  const d = (t) => { const r = V.readDefault(t); return [r.kind, r.text, r.title]; };
  assert.deepEqual(d('1,1,1'), ['tuple', '1, 1, 1', undefined]);
  assert.deepEqual(d('0.2722287, 0.5, 1.0'), ['tuple', '0.272, 0.5, 1.0', '0.2722287, 0.5, 1.0']);
  assert.deepEqual(d('1.0,0.0,0.0, 0.0,1.0,0.0, 0.0,0.0,1.0'), ['words', 'identity', '1.0, 0.0, 0.0\n0.0, 1.0, 0.0\n0.0, 0.0, 1.0']);
  assert.equal(d(new Array(16).fill('0.0').join(', '))[1], 'all zeros');
  assert.deepEqual([...V.readDefault('1,2,3,4,5,6,7,8,9').rows], ['1, 2, 3', '4, 5, 6', '7, 8, 9']);
  assert.deepEqual(d('Nworld'), ['text', 'Nworld', undefined]);
  assert.equal(V.readDefault(''), null);
});

test('every generated value reads as a range or a list, except the known prose', () => {
  const unparsed = new Set();
  let count = 0;
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (typeof node.accepted_values === 'string' && node.accepted_values.trim()) {
      count++;
      const v = V.readValidValues(node.accepted_values, node.type);
      if (v.kind === 'text') unparsed.add(v.text);
    }
    Object.values(node).forEach(walk);
  };
  walk(JSON.parse(read('js', 'gen', 'nodelib.json')));
  walk(JSON.parse(read('js', 'gen', 'nodelib-index.json')));
  assert.ok(count > 300);
  assert.deepEqual([...unparsed], ['in2 != 0']);
});
