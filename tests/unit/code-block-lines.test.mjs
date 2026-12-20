// js/shared/code-block.jsx's splitHighlightedLines: highlight.js HTML split
// into self-contained per-line HTML (spans closed and reopened at newlines).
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
const hljs = require(path.join(ROOT, 'vendor', 'highlightjs', 'highlight.min.js'));
const window = {};
vm.runInNewContext(Babel.transform(fs.readFileSync(path.join(ROOT, 'js', 'shared', 'code-block.jsx'), 'utf8'), { presets: ['react'] }).code, { window, React: {} });
const { splitHighlightedLines } = window;

test('a span crossing lines is closed and reopened', () => {
  assert.deepEqual(Array.from(splitHighlightedLines('a<span class="c">/* x\ny */</span>b')),
    ['a<span class="c">/* x</span>', '<span class="c">y */</span>b']);
});

test('every line of real highlight.js output is balanced', () => {
  const src = fs.readFileSync(path.join(ROOT, 'libraries', 'stdlib', 'genglsl', 'mx_noise2d_float.glsl'), 'utf8').replace(/\r\n/g, '\n').replace(/\n$/, '');
  const lines = splitHighlightedLines(hljs.highlight('/* multi\nline */\n' + src, { language: 'c' }).value);
  assert.equal(lines.length, src.split('\n').length + 2);
  for (const l of lines) {
    assert.equal((l.match(/<span/g) || []).length, (l.match(/<\/span>/g) || []).length, l);
  }
});
