import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const file = path.join(root, 'js', 'graph', 'diagnostics.js');
const ctx = {};
vm.runInNewContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
const D = ctx.MtlxGraphDiagnostics;
const plain = (v) => JSON.parse(JSON.stringify(v));

// Minimal stand-in for MaterialX elements. `bad` is the validate message (omit for a valid element).
function el(category, name, type = '', attrs = {}, bad = '') {
  const e = {
    kids: [],
    getName: () => name,
    getCategory: () => category,
    getType: () => type,
    getAttribute: (k) => attrs[k] || '',
    getChildren: () => e.kids,
    getNodes: () => e.kids.filter((k) => !['nodegraph', 'nodedef', 'output', 'input', 'backdrop'].includes(k.getCategory())),
    getOutputs: () => e.kids.filter((k) => k.getCategory() === 'output'),
    validate: (h) => { if (bad) { h.message = bad; return false; } return true; },
    add: (...k) => { e.kids.push(...k); return e; },
  };
  return e;
}

test('validate messages are attributed to the node that reports them', () => {
  const line = 'Invalid port connection: <input name="in1" nodename="nope">';
  const graphLine = 'Invalid port connection: <input name="in1" nodename="ghost">';
  const ng = el('nodegraph', 'NG', '', {}, graphLine).add(el('add', 'a1', 'color3', {}, graphLine), el('output', 'out', 'color3'));
  const doc = el('document', '').add(el('multiply', 'm1', 'color3', {}, line), el('image', 'img', 'color3'), ng);
  const res = plain(D.attributeValidation(doc, [line, graphLine, 'Something global']));
  assert.deepEqual(res.map((i) => [i.scope, i.id, i.node, i.message]), [
    ['', 'n:m1', 'm1', line],
    ['NG', 'n:a1', 'a1', graphLine],
    ['', null, '', 'Something global'],
  ]);
  assert.ok(res.every((i) => i.severity === 'error' && i.source === 'validation'));
});

test('missing definitions skip transient nodes and resolved ones', () => {
  const doc = el('document', '').add(el('frobnicate', 'f1', 'color3'), el('add', 'ok', 'color3'), el('add', '__pv_x', 'color3'));
  const res = plain(D.missingDefinitions(doc, (n) => (n.getCategory() === 'add' ? {} : null)));
  assert.equal(res.length, 1);
  assert.deepEqual([res[0].id, res[0].severity, res[0].source], ['n:f1', 'error', 'definition']);
});

test('notes: unknown color space and mix weight outside 0 to 1', () => {
  const img = el('image', 'img', 'color3').add(el('input', 'file', 'filename', { colorspace: 'bogus' }));
  const mix = el('mix', 'm', 'color3').add(el('input', 'mix', 'float', { value: '1.5' }));
  const okMix = el('mix', 'm2', 'color3').add(el('input', 'mix', 'float', { value: '0.5' }));
  const wired = el('mix', 'm3', 'color3').add(el('input', 'mix', 'float', { value: '4', nodename: 'x' }));
  const doc = el('document', '', '', { colorspace: 'srgb_texture' }).add(img, mix, okMix, wired);
  const res = plain(D.notes(doc, ['srgb_texture', 'lin_rec709']));
  assert.deepEqual(res.map((i) => [i.source, i.id, i.severity]), [['colorspace', 'n:img', 'note'], ['mix', 'n:m', 'note']]);
});

test('target version flags missing nodedefs and newer color spaces', () => {
  const def = (n) => el('nodedef', n);
  const a = el('add', 'a', 'color3');
  const b = el('shiny', 'b', 'color3', { colorspace: 'lin_ap0_scene' });
  const doc = el('document', '').add(a, b);
  const names = new Set(['ND_add']);
  const resolve = (n) => def(n.getCategory() === 'add' ? 'ND_add' : 'ND_shiny');
  const res = plain(D.versionIssues(doc, { version: '1.39.4', names, resolve, since1396: new Set(['lin_ap0_scene']) }));
  assert.deepEqual(res.map((i) => i.message), ['Not available in MaterialX 1.39.4: node shiny', 'Not available in MaterialX 1.39.4: color space lin_ap0_scene']);
  const newer = plain(D.versionIssues(doc, { version: '1.39.6', names, resolve, since1396: new Set(['lin_ap0_scene']) }));
  assert.equal(newer.length, 1);
});

test('sorting, counts and per-card summaries', () => {
  const I = D.issue;
  const issues = [
    I('note', 'mix', '', 'n:z', 'z', 'n'),
    I('warning', 'texture', 'NG', 'n:b', 'b', 'w'),
    I('error', 'definition', 'NG', 'n:a', 'a', 'e2'),
    I('error', 'validation', '', 'n:a', 'a', 'e1'),
    I('error', 'validation', '', null, '', 'doc'),
  ];
  const sorted = plain(D.sortIssues(issues));
  assert.deepEqual(sorted.map((i) => i.message), ['doc', 'e1', 'e2', 'w', 'n']);
  assert.deepEqual(plain(D.counts(issues)), { errors: 3, warnings: 1, notes: 1 });
  const root = D.cardSummary(issues, '');
  assert.deepEqual([...root.keys()], ['n:a']);
  assert.deepEqual(plain(root.get('n:a')), { errors: 1, warnings: 0, first: 'e1' });
  assert.ok(!D.cardSummary(issues, '').has('n:z'));
  assert.deepEqual(plain(D.cardSummary(issues, 'NG').get('n:b')), { errors: 0, warnings: 1, first: 'w' });
});

test('preview error keeps the first line and drops the type prefix from the node name', () => {
  const i = plain(D.previewIssue('', 'n:img', '\n  Shader compile failed\nline 2'));
  assert.deepEqual([i.node, i.message, i.severity], ['img', 'Shader compile failed', 'error']);
});
