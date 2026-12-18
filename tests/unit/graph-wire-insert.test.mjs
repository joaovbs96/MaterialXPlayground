import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const file = path.join(root, 'js', 'graph', 'wire-insert.js');
const boxFile = path.join(root, 'js', 'graph', 'box-select.js');
const appSrc = fs.readFileSync(path.join(root, 'js', 'graph-app.jsx'), 'utf8');
const shellSrc = fs.readFileSync(path.join(root, 'js', 'shell.jsx'), 'utf8');

// box-select.js shares the context: the editor feeds its path samples to wireInsertHit.
const api = (() => {
  const ctx = {};
  vm.runInNewContext(fs.readFileSync(boxFile, 'utf8') + '\n' + fs.readFileSync(file, 'utf8')
    + '\nthis.api = { wireInsertEligible, wireInsertInputs, wireInsertPlan, wireInsertHit, boxSelSamplePath };', ctx, { filename: file });
  return ctx.api;
})();
const { wireInsertEligible, wireInsertInputs, wireInsertPlan, wireInsertHit, boxSelSamplePath } = api;
const plain = (v) => JSON.parse(JSON.stringify(v));

// Cards and port types as the editor's flow holds them; valid() mirrors isValidConnection's type rule.
const card = (id, inputs, outputs, extra = {}) => ({ id, data: Object.assign({ allInputs: inputs, inputs, outputs }, extra) });
const ports = (n) => ({ inputs: n.data.allInputs, outputs: n.data.outputs });
const flowOf = (nodes) => {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const typeOf = (id, handle, isSource) => {
    const n = byId.get(id);
    if (!n) return '';
    const nm = String(handle || '').replace(isSource ? /^out:/ : /^in:/, '');
    const p = (isSource ? n.data.outputs : n.data.allInputs).find((x) => x.name === nm);
    return (p && p.type) || '';
  };
  const valid = (c) => {
    if (!c || c.source === c.target || c.target.indexOf('i:') === 0) return false;
    const ts = typeOf(c.source, c.sourceHandle, true), td = typeOf(c.target, c.targetHandle, false);
    return !ts || !td || ts === td;
  };
  return { typeOf, valid };
};
const edge = (source, out, target, inp) => ({ id: source + '.' + out + '>' + target + '.' + inp, source, sourceHandle: 'out:' + out, target, targetHandle: 'in:' + inp });

const C1 = card('n:c1', [{ name: 'value', type: 'color3' }], [{ name: 'out', type: 'color3' }]);
const M1 = card('n:m1', [{ name: 'in1', type: 'color3' }, { name: 'in2', type: 'color3' }], [{ name: 'out', type: 'color3' }]);
const WIRE = edge('n:c1', 'out', 'n:m1', 'in1');

test('only a node or instance nodegraph card with no wire at all qualifies', () => {
  const x = card('n:x', [{ name: 'in', type: 'color3' }], [{ name: 'out', type: 'color3' }]);
  assert.equal(wireInsertEligible(x, [WIRE]), true);
  assert.equal(wireInsertEligible(C1, [WIRE]), false, 'feeds a wire');
  assert.equal(wireInsertEligible(M1, [WIRE]), false, 'fed by a wire');
  assert.equal(wireInsertEligible(card('g:ng', x.data.inputs, x.data.outputs), []), true);
  assert.equal(wireInsertEligible(card('g:ng', x.data.inputs, x.data.outputs, { functional: true }), []), false);
  assert.equal(wireInsertEligible(card('n:d', x.data.inputs, x.data.outputs, { kind: 'nodedef' }), []), false);
  for (const id of ['i:pin', 'o:out', 'b:box', 'x:n:x']) assert.equal(wireInsertEligible(card(id, x.data.inputs, x.data.outputs), []), false, id);
  assert.equal(wireInsertEligible(card('n:k', [], [{ name: 'out', type: 'color3' }]), []), false, 'no input');
  assert.equal(wireInsertEligible(card('n:k', [{ name: 'in', type: 'color3' }], []), []), false, 'no output');
  assert.equal(wireInsertEligible(null, []), false);
});

test('inputs follow nodedef order, unknown order last, and uniform inputs drop out', () => {
  const list = wireInsertInputs([
    { name: 'b', defIndex: 1 }, { name: 'extra' }, { name: 'a', defIndex: 0 }, { name: 'u', defIndex: 2, uniform: true }, { name: 'c', defIndex: 3 },
  ]);
  assert.deepEqual(plain(list).map((p) => p.name), ['a', 'b', 'c', 'extra']);
});

test('the splice feeds the first compatible input and output, output into the old target first', () => {
  const mix = card('n:mix', [
    { name: 'mix', type: 'float', defIndex: 2 }, { name: 'bg', type: 'color3', defIndex: 1 }, { name: 'fg', type: 'color3', defIndex: 0 },
  ], [{ name: 'out', type: 'color3' }]);
  const { typeOf, valid } = flowOf([C1, M1, mix]);
  const plan = plain(wireInsertPlan(WIRE, ports(mix), 'n:mix', valid, typeOf));
  assert.equal(plan.input, 'fg');
  assert.equal(plan.output, 'out');
  assert.deepEqual(plan.connections, [
    { source: 'n:mix', sourceHandle: 'out:out', target: 'n:m1', targetHandle: 'in:in1' },
    { source: 'n:c1', sourceHandle: 'out:out', target: 'n:mix', targetHandle: 'in:fg' },
  ]);
});

test('no splice without a matching input and a matching output', () => {
  const conv = card('n:conv', [{ name: 'in', type: 'color3' }], [{ name: 'out', type: 'float' }]);
  const fl = card('n:fl', [{ name: 'in', type: 'float' }], [{ name: 'out', type: 'color3' }]);
  const uni = card('n:uni', [{ name: 'in', type: 'color3', uniform: true }], [{ name: 'out', type: 'color3' }]);
  const { typeOf, valid } = flowOf([C1, M1, conv, fl, uni]);
  assert.equal(wireInsertPlan(WIRE, ports(conv), 'n:conv', valid, typeOf), null, 'output type differs');
  assert.equal(wireInsertPlan(WIRE, ports(fl), 'n:fl', valid, typeOf), null, 'input type differs');
  assert.equal(wireInsertPlan(WIRE, ports(uni), 'n:uni', valid, typeOf), null, 'only a uniform input');
  assert.equal(wireInsertPlan(WIRE, ports(M1), 'n:m1', valid, typeOf), null, 'a wire of the card itself');
  assert.equal(wireInsertPlan(WIRE, ports(conv), 'n:conv', () => false, typeOf), null, 'valid() vetoes');
});

test('an exact type beats an unresolved one, and a multi-output card picks its matching output', () => {
  const sep = card('n:sep', [{ name: 'any', type: '', defIndex: 0 }, { name: 'in', type: 'color3', defIndex: 1 }],
    [{ name: 'outr', type: 'float' }, { name: 'outc', type: 'color3' }]);
  const { typeOf, valid } = flowOf([C1, M1, sep]);
  const plan = wireInsertPlan(WIRE, ports(sep), 'n:sep', valid, typeOf);
  assert.equal(plan.input, 'in');
  assert.equal(plan.output, 'outc');
  const wild = card('n:wild', [{ name: 'any', type: '' }], [{ name: 'out', type: '' }]);
  const f2 = flowOf([C1, M1, wild]);
  const p2 = wireInsertPlan(WIRE, ports(wild), 'n:wild', f2.valid, f2.typeOf);
  assert.equal(p2.input, 'any');
  assert.equal(p2.output, 'out');
});

test('an interface pin source and a nodegraph output target splice like any other wire', () => {
  const pin = card('i:base', [], [{ name: 'out', type: 'color3' }]);
  const out = card('o:out', [{ name: 'in', type: 'color3' }], []);
  const x = card('n:x', [{ name: 'in', type: 'color3' }], [{ name: 'out', type: 'color3' }]);
  const { typeOf, valid } = flowOf([pin, out, x]);
  const plan = plain(wireInsertPlan(edge('i:base', 'out', 'o:out', 'in'), ports(x), 'n:x', valid, typeOf));
  assert.deepEqual(plan.connections, [
    { source: 'n:x', sourceHandle: 'out:out', target: 'o:out', targetHandle: 'in:in' },
    { source: 'i:base', sourceHandle: 'out:out', target: 'n:x', targetHandle: 'in:in' },
  ]);
});

test('hit test: a crossing polyline reports its squared distance to the point, a miss reports -1', () => {
  const rect = { left: 10, top: 10, right: 20, bottom: 20 };
  // Both ends outside, the segment passes through the rect.
  assert.equal(wireInsertHit([0, 15, 30, 15], rect, { x: 15, y: 18 }), 9);
  assert.equal(wireInsertHit([0, 0, 30, 0], rect, { x: 15, y: 15 }), -1);
  // Diagonal that only clips a corner still counts; one that passes beside it does not.
  assert.ok(wireInsertHit([0, 21, 21, 0], rect, null) >= 0);
  assert.equal(wireInsertHit([0, 19, 19, 0], rect, null), -1);
  // Vertical and degenerate inputs.
  assert.ok(wireInsertHit([15, 0, 15, 40], rect, { x: 15, y: 15 }) === 0);
  assert.equal(wireInsertHit([15, 15], rect, { x: 15, y: 16 }), 1);
  assert.equal(wireInsertHit([], rect, null), -1);
  assert.equal(wireInsertHit([0, 15, 30, 15], null, null), -1);
});

test('hit test on sampled bezier wires picks the one nearest the cursor', () => {
  // Two horizontal-ish wires through one card; samples as the editor takes them (box-select.js).
  const line = (y0, y1) => {
    const len = Math.hypot(400, y1 - y0);
    return boxSelSamplePath(len, (d) => ({ x: (d / len) * 400, y: y0 + (d / len) * (y1 - y0) }));
  };
  const a = line(100, 120), b = line(160, 150);
  const rect = { left: 150, top: 80, right: 330, bottom: 200 };
  const nearA = { x: 200, y: 110 }, nearB = { x: 200, y: 158 };
  const pick = (p) => [['a', a], ['b', b]].map(([id, pts]) => [id, wireInsertHit(pts, rect, p)])
    .filter(([, d]) => d >= 0).sort((x, y) => x[1] - y[1])[0][0];
  assert.equal(pick(nearA), 'a');
  assert.equal(pick(nearB), 'b');
  assert.equal(wireInsertHit(a, { left: 150, top: 300, right: 330, bottom: 400 }, nearA), -1);
});

test('the editor wires the splice through onConnect, styles the highlight from a theme token and loads the helper', () => {
  assert.match(appSrc, /plan\.connections\.forEach\(\(c\) => onConnect\(c\)\)/);
  const rule = (appSrc.match(/\.mtlx-edge-insert [^}]*\}/) || [''])[0];
  assert.match(rule, /stroke: rgb\(var\(--mtlx-graph-edge-[a-z-]+\)\)/);
  assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b/);
  assert.match(rule, /^\.mtlx-edge-insert/);
  assert.ok(appSrc.indexOf("'.mtlx-graph-editor-canvas .react-flow__edge.mtlx-edge-insert") !== -1, 'rule is scoped to the editor canvas');
  const i = shellSrc.indexOf("'js/graph/wire-insert.js'");
  assert.ok(i !== -1 && i > shellSrc.indexOf("'js/graph/box-select.js'") && i < shellSrc.indexOf("app: 'js/graph-app.jsx'"));
});
