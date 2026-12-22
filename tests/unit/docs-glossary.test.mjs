// js/docs/glossary.js: every term is complete, matches its own spellings,
// and (when the offline spec snapshot is vendored) cites real spec sections.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'docs', 'glossary.js'), 'utf8'), { window });
const G = window.MtlxDocsGlossary;
const SPEC_DIR = path.join(ROOT, 'vendor', 'materialx', 'documents', 'Specification');

test('every term has a label, definition and citation', () => {
  assert.ok(G.TERMS.length >= 15);
  for (const t of G.TERMS) {
    assert.ok(t.id && t.label && t.def && t.cite, t.id);
    assert.ok(!/—/.test(t.def + t.cite), `${t.id} has an em dash`);
  }
});

test('prose matching finds the spellings and skips other senses', () => {
  const ids = (text) => text.split(G.PROSE_RE).filter((p, i) => i % 2).map((p) => (G.termFor(p) || {}).id);
  assert.deepEqual(Array.from(ids('A BSDF over EDFs and a VDF')), ['bsdf', 'edf', 'vdf']);
  assert.deepEqual(Array.from(ids('UI range [0, 1], soft [0, 2]')), ['uirange', 'uisoft']);
  assert.deepEqual(Array.from(ids('the working color space, a nodedef version')), ['colorspace', 'version']);
  assert.deepEqual(Array.from(ids('`index` is a uniform, non-varying value')), ['uniform']);
  assert.deepEqual(Array.from(ids('zero produces uniform scattering')), []);
  assert.deepEqual(Array.from(ids('one implementation per target')), [], 'label-only terms never match prose');
});

test('cited sections exist in the spec', { skip: !fs.existsSync(SPEC_DIR) && 'vendor/materialx not present' }, () => {
  const docs = { Specification: 'MaterialX.Specification.md', 'PBR Spec': 'MaterialX.PBRSpec.md' };
  const headings = {};
  for (const [k, f] of Object.entries(docs)) {
    headings[k] = new Set(fs.readFileSync(path.join(SPEC_DIR, f), 'utf8').split('\n').filter((l) => /^#+ /.test(l)).map((l) => l.replace(/^#+ /, '').trim()));
  }
  for (const t of G.TERMS) {
    let doc = null;
    for (const part of t.cite.split(/;\s*/)) {
      const m = /^(Specification|PBR Spec), (.+)$/.exec(part);
      if (m) doc = m[1];
      const section = m ? m[2] : part;
      assert.ok(doc && headings[doc].has(section), `${t.id}: "${section}" is not a ${doc} heading`);
    }
  }
});
