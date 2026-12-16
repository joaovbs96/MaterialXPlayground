import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const file = path.join(root, 'js', 'graph', 'clipboard.js');
const ctx = {};
vm.runInNewContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
const C = ctx.MtlxGraphClipboard;

test('accepts MaterialX documents with or without a prolog', () => {
  assert.ok(C.looksLikeMaterialX('<?xml version="1.0"?>\n<!-- hi -->\n<materialx version="1.39">\n</materialx>'));
  assert.ok(C.looksLikeMaterialX('<materialx version="1.39"/>'));
});

test('rejects other text, includes and oversize input', () => {
  assert.ok(!C.looksLikeMaterialX('hello'));
  assert.ok(!C.looksLikeMaterialX('<svg><materialx/></svg>'));
  assert.ok(!C.looksLikeMaterialX('<materialx><xi:include href="a.mtlx"/></materialx>'));
  assert.ok(!C.looksLikeMaterialX('<materialx>' + 'a'.repeat(C.MAX_PASTE_CHARS) + '</materialx>'));
  assert.ok(!C.looksLikeMaterialX(null));
});

test('editable targets', () => {
  assert.ok(C.isEditableTarget({ tagName: 'INPUT' }));
  assert.ok(C.isEditableTarget({ tagName: 'DIV', isContentEditable: true }));
  assert.ok(C.isEditableTarget({ tagName: 'SPAN', closest: () => ({}) }));
  assert.ok(!C.isEditableTarget({ tagName: 'DIV', closest: () => null }));
  assert.ok(!C.isEditableTarget(null));
});

test('gridPos wraps every four', () => {
  assert.deepEqual({ ...C.gridPos(5) }, { x: 240, y: 160 });
});
