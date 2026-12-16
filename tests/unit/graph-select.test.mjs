import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const file = path.join(root, 'js', 'graph', 'graph-select.js');

const api = (() => {
  const ctx = {};
  vm.runInNewContext(fs.readFileSync(file, 'utf8') + '\nthis.api = { graphWalk, graphHasChain, graphChainSelection };', ctx, { filename: file });
  return ctx.api;
})();
const { graphHasChain } = api;
const graphWalk = (...a) => Array.from(api.graphWalk(...a));
const graphChainSelection = (...a) => Array.from(api.graphChainSelection(...a));

const w = (source, target) => ({ source, target });
// a -> b -> d -> f, a -> c -> d, e -> c, d -> g (diamond with a side input)
const E = [w('n:a', 'n:b'), w('n:b', 'n:d'), w('n:a', 'n:c'), w('n:c', 'n:d'), w('n:e', 'n:c'), w('n:d', 'n:f'), w('n:d', 'n:g')];
const sorted = (l) => [...l].sort();

test('upstream and downstream follow the wires, keep the seeds and skip siblings', () => {
  assert.deepEqual(sorted(graphWalk(E, ['n:d'], 'up')), ['n:a', 'n:b', 'n:c', 'n:d', 'n:e']);
  assert.deepEqual(sorted(graphWalk(E, ['n:d'], 'down')), ['n:d', 'n:f', 'n:g']);
  assert.deepEqual(sorted(graphWalk(E, ['n:c'], 'down')), ['n:c', 'n:d', 'n:f', 'n:g']);
  assert.deepEqual(graphWalk(E, ['n:a'], 'up'), ['n:a']);
  assert.deepEqual(graphWalk(E, ['n:f'], 'down'), ['n:f']);
});

test('seeds come first and several seeds merge', () => {
  const r = graphWalk(E, ['n:f', 'n:g'], 'up');
  assert.deepEqual(r.slice(0, 2), ['n:f', 'n:g']);
  assert.deepEqual(sorted(r), ['n:a', 'n:b', 'n:c', 'n:d', 'n:e', 'n:f', 'n:g']);
  assert.equal(new Set(r).size, r.length);
});

test('cycles, self wires and duplicate edges terminate', () => {
  const cyc = [w('n:a', 'n:b'), w('n:b', 'n:a'), w('n:a', 'n:a'), w('n:a', 'n:b')];
  assert.deepEqual(sorted(graphWalk(cyc, ['n:a'], 'up')), ['n:a', 'n:b']);
  assert.deepEqual(sorted(graphWalk(cyc, ['n:a'], 'down')), ['n:a', 'n:b']);
});

test('a nodegraph card is walked through but its inside is not part of the scope', () => {
  const root = [w('n:tex', 'g:ng'), w('g:ng', 'n:ss'), w('n:ss', 'n:mat')];
  assert.deepEqual(sorted(graphWalk(root, ['g:ng'], 'up')), ['g:ng', 'n:tex']);
  assert.deepEqual(sorted(graphWalk(root, ['g:ng'], 'down')), ['g:ng', 'n:mat', 'n:ss']);
  // Inside a nodegraph the interface pseudo cards end the chain.
  const inside = [w('i:in1', 'n:x'), w('n:x', 'n:y'), w('n:y', 'o:out')];
  assert.deepEqual(sorted(graphWalk(inside, ['n:y'], 'up')), ['i:in1', 'n:x', 'n:y']);
  assert.deepEqual(sorted(graphWalk(inside, ['n:x'], 'down')), ['n:x', 'n:y', 'o:out']);
});

test('known ids restrict the walk and drop wires to cards outside the scope', () => {
  const known = new Set(['n:a', 'n:b', 'n:d']);
  assert.deepEqual(sorted(graphWalk(E, ['n:d'], 'up', known)), ['n:a', 'n:b', 'n:d']);
  assert.deepEqual(graphWalk(E, ['b:backdrop'], 'up', known), []);
});

test('hidden cards are walked through but not selected, add keeps the current selection', () => {
  const chain = [w('n:a', 'n:h'), w('n:h', 'n:z')];
  const hidden = new Set(['n:h']);
  assert.deepEqual(sorted(graphChainSelection(chain, ['n:z'], 'up', { hidden })), ['n:a', 'n:z']);
  assert.deepEqual(graphChainSelection(chain, ['n:z'], 'up', { add: true, current: ['n:q', 'n:z'], hidden }), ['n:q', 'n:z', 'n:a']);
  assert.deepEqual(graphChainSelection(chain, ['n:a'], 'down', { current: ['n:q'] }), ['n:a', 'n:h', 'n:z']);
});

test('graphHasChain reports a wire in the asked direction only', () => {
  assert.equal(graphHasChain(E, 'n:a', 'up'), false);
  assert.equal(graphHasChain(E, 'n:a', 'down'), true);
  assert.equal(graphHasChain(E, 'n:f', 'down'), false);
  assert.equal(graphHasChain([w('n:a', 'n:a')], 'n:a', 'up'), false);
});
