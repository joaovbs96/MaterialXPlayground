// js/docs/rich-text.jsx rendered with a minimal stand-in React (no DOM):
// links whose text is a code span, code spans and port-name words.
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

// Function components are called inline; contexts read the current value.
function loadRichText() {
  const src = fs.readFileSync(path.join(ROOT, 'js', 'docs', 'rich-text.jsx'), 'utf8');
  const code = Babel.transform(src, { presets: ['react'] }).code;
  const React = {
    Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    memo: (fn) => fn,
    createContext: (value) => ({ value, Provider: 'provider' }),
    useContext: (ctx) => ctx.value,
    useState: (v) => [v, () => {}],
    useEffect: () => {},
  };
  const window = {};
  vm.runInNewContext(code, { React, window, setInterval, clearInterval, CustomEvent: class {} });
  return window;
}

const W = loadRichText();
const render = (node) => {
  if (node == null || node === false) return [];
  if (Array.isArray(node)) return node.flatMap(render);
  if (typeof node !== 'object') return [{ tag: 'text', text: String(node) }];
  if (typeof node.type === 'function') return render(node.type({ ...node.props, children: node.children }));
  const kids = render(node.children);
  if (node.type === 'fragment' || node.type === 'span') return kids;
  return [{ tag: node.type, href: node.props.href, text: kids.map((k) => k.text).join(''), kids }];
};
const textOf = (parts) => parts.map((p) => p.text).join('');

test('a link whose text is a code span renders as one link with code inside', () => {
  const out = render(W.MathText({ text: 'see the [`displacement`](https://example.com/spec#d) input' }));
  assert.equal(textOf(out), 'see the displacement input');
  const link = out.find((p) => p.tag === 'a');
  assert.ok(link, 'renders a link');
  assert.equal(link.href, 'https://example.com/spec#d');
  assert.deepEqual(link.kids.map((k) => k.tag), ['code']);
  assert.ok(!textOf(out).includes(']('), 'no raw markdown left');
});

test('mixed link text and plain code spans', () => {
  const out = render(W.MathText({ text: 'a [`mix` node](https://example.com/x) and `y`' }));
  assert.equal(textOf(out), 'a mix node and y');
  const link = out.find((p) => p.tag === 'a');
  assert.equal(link.text, 'mix node');
  assert.equal(out.filter((p) => p.tag === 'code').length, 1, 'the trailing code span is code');
});

test('port-name words are styled only when the context provides them', () => {
  const words = W.codeWordsRegExp(['base_color', 'in1']);
  assert.equal(render(W.MathText({ text: 'base_color and in1' })).filter((p) => p.tag === 'code').length, 0);
  const prev = W.DocsCodeWords.value;
  W.DocsCodeWords.value = words;
  try {
    const out = render(W.MathText({ text: 'set base_color, not my_base_color or in10, then in1.' }));
    assert.deepEqual(out.filter((p) => p.tag === 'code').map((p) => p.text), ['base_color', 'in1']);
  } finally {
    W.DocsCodeWords.value = prev;
  }
});

test('port-name words match as the lookbehind pattern matched them', () => {
  const names = ['base_color', 'base', 'in1', 'color'];
  const esc = names.slice().sort((a, b) => b.length - a.length);
  const OLD = new RegExp('(?<![A-Za-z0-9_])(' + esc.join('|') + ')(?![A-Za-z0-9_])');
  const words = W.codeWordsRegExp(names);
  const texts = ['base_color', 'base_color and in1.', 'my_base_color, base_colors, 2in1, in10, xin1', 'base base_color color',
    '(in1)[base]-color', 'in1in1 in1', ''];
  for (const t of texts) assert.deepEqual([...W.splitCodeWords(t, words)], t.split(OLD), t);
});
