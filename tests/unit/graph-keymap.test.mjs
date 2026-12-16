import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const file = path.join(root, 'js', 'graph', 'keymap.js');
const appSrc = fs.readFileSync(path.join(root, 'js', 'graph-app.jsx'), 'utf8');
const shellSrc = fs.readFileSync(path.join(root, 'js', 'shell.jsx'), 'utf8');
const cmdBlock = (() => {
  const i = appSrc.indexOf('keyCommandsRef.current = {');
  return i < 0 ? '' : appSrc.slice(i, appSrc.indexOf('\n            };', i));
})();

// Minimal DOM stand-ins for the focus guard.
class FakeNode {
  constructor(tag, parent = null) { this.tagName = tag; this.parent = parent; this.isContentEditable = false; }
  contains(other) { for (let n = other; n; n = n.parent) if (n === this) return true; return false; }
}
const body = new FakeNode('BODY');

const api = (() => {
  const ctx = { Node: FakeNode, document: { body } };
  vm.runInNewContext(fs.readFileSync(file, 'utf8')
    + '\nthis.api = { GRAPH_KEYMAP, GRAPH_KEY_GROUPS, graphKeyMatch, graphStageFocus, graphKeysLabel, graphMenuKeys, graphHelpSections, graphModLabel };', ctx, { filename: file });
  return ctx.api;
})();
const { GRAPH_KEYMAP, GRAPH_KEY_GROUPS, graphKeyMatch, graphStageFocus, graphKeysLabel, graphMenuKeys, graphHelpSections, graphModLabel } = api;
const HOSTS = ['web', 'vscode', 'electron'];
const dispatched = GRAPH_KEYMAP.filter((r) => r.cmd);
const ev = (key, m = {}) => ({ key, ctrlKey: !!m.ctrl, metaKey: !!m.meta, shiftKey: !!m.shift, altKey: !!m.alt, target: body });
const hit = (key, m, host = 'web') => { const r = graphKeyMatch(ev(key, m), host); return r ? r.id : null; };

test('row ids are unique and every row has a known group and a description', () => {
  const ids = new Set();
  const groups = new Set(GRAPH_KEY_GROUPS.map((g) => g.id));
  for (const r of GRAPH_KEYMAP) {
    assert.ok(!ids.has(r.id), 'duplicate id ' + r.id);
    ids.add(r.id);
    assert.ok(groups.has(r.group), r.id + ' group ' + r.group);
    assert.ok(r.desc && r.desc.length > 3, r.id + ' desc');
    assert.ok(!!r.keys !== !!r.gesture, r.id + ' needs exactly one of keys or gesture');
    assert.ok(!/\u2014/.test(r.desc + (r.gesture || '')), r.id + ' uses an em-dash');
    if (r.hosts) r.hosts.forEach((h) => assert.ok(HOSTS.includes(h), r.id + ' host ' + h));
  }
});

test('dispatched rows have a prevent rule and a command the app defines and the loader loads', () => {
  assert.match(shellSrc, /'js\/graph\/keymap\.js'/);
  for (const r of dispatched) {
    assert.ok(['always', 'ready', 'handled', 'never'].includes(r.prevent), r.id + ' prevent');
    assert.ok(r.keys && r.keys.length, r.id + ' keys');
    assert.match(cmdBlock, new RegExp('\\n\\s+' + r.cmd + ': '), r.id + ' command ' + r.cmd + ' missing from keyCommandsRef');
  }
});

// The preventDefault mode per row guards browser defaults (Backspace navigation, Ctrl+G find, Tab focus,
// native copy and paste); it must match the old per-key handlers.
test('each dispatched row keeps its preventDefault mode', () => {
  const expected = {
    toggleList: 'always', autoLayout: 'always', goUp: 'always', group: 'always', ungroup: 'always',
    bdAdd: 'always', bdRemove: 'always', undo: 'always', redo: 'always',
    addNode: 'ready', frameSel: 'ready', fitAll: 'ready', bdRename: 'ready', find: 'ready',
    toggleThumbs: 'handled', duplicate: 'handled', delete: 'handled',
    copy: 'never', paste: 'never',
  };
  assert.deepEqual(Object.fromEntries(dispatched.map((r) => [r.id, r.prevent])), expected);
  // 'ready' commands are { ready, run } objects in the app's command map.
  for (const r of dispatched.filter((x) => x.prevent === 'ready')) {
    assert.match(cmdBlock, new RegExp('\\n\\s+' + r.cmd + ': \\{\\s*\\n?\\s*ready: '), r.cmd + ' is not a { ready, run } command');
  }
});

test('no two dispatched bindings can match the same event in the same host', () => {
  const overlap = (a, b) => a === 'any' || b === 'any' || !!a === !!b;
  const norm = (k) => (k.length === 1 ? k.toLowerCase() : k);
  const all = [];
  dispatched.forEach((r) => r.keys.forEach((b) => all.push({ r, b })));
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const x = all[i], y = all[j];
      if (x.r === y.r) continue;
      const hostsShared = HOSTS.some((h) => (!x.r.hosts || x.r.hosts.includes(h)) && (!y.r.hosts || y.r.hosts.includes(h)));
      const clash = hostsShared && norm(x.b.key) === norm(y.b.key)
        && overlap(x.b.mod, y.b.mod) && overlap(x.b.shift, y.b.shift) && overlap(x.b.alt, y.b.alt);
      assert.ok(!clash, x.r.id + ' and ' + y.r.id + ' share a binding');
    }
  }
});

test('no dispatched binding takes a reserved browser shortcut', () => {
  const reserved = new Set(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'w', 't', 'n', 'l', 'r', 'Tab']);
  for (const r of dispatched) {
    for (const b of r.keys) {
      const k = b.key.length === 1 ? b.key.toLowerCase() : b.key;
      assert.ok(!(b.mod && reserved.has(k)), r.id + ' binds Ctrl/Cmd+' + b.key);
    }
  }
});

// Parity with the per-key handlers this table replaced (see the WP0a report's table).
test('matching keeps the old modifier rules for every shortcut', () => {
  assert.equal(hit('Tab'), 'addNode');
  assert.equal(hit('Tab', { shift: true }), null);
  assert.equal(hit('Tab', { ctrl: true }), null);
  for (const m of [{}, { shift: true }, { ctrl: true }, { alt: true }, { meta: true }]) {
    assert.equal(hit('Delete', m), 'delete');
    assert.equal(hit('Backspace', m), 'goUp');
  }
  for (const [k, id] of [['f', 'frameSel'], ['v', 'toggleThumbs'], ['a', 'autoLayout'], ['l', 'toggleList'], ['F2', 'bdRename']]) {
    assert.equal(hit(k), id);
    if (k.length === 1) assert.equal(hit(k.toUpperCase()), id);
    for (const m of [{ shift: true }, { ctrl: true }, { alt: true }, { meta: true }]) assert.equal(hit(k, m), (k === 'v' || k === 'f') && (m.ctrl || m.meta) ? (k === 'v' ? 'paste' : 'find') : (k === 'f' && m.shift ? 'fitAll' : null), k + ' ' + JSON.stringify(m));
  }
  for (const m of [{ ctrl: true }, { meta: true }]) {
    assert.equal(hit('c', m), 'copy');
    assert.equal(hit('V', m), 'paste');
    assert.equal(hit('c', { ...m, shift: true }), null);
    assert.equal(hit('c', { ...m, alt: true }), null);
    assert.equal(hit('g', m), 'group');
    assert.equal(hit('G', { ...m, shift: true }), 'ungroup');
    assert.equal(hit('g', { ...m, alt: true }), null);
    assert.equal(hit('z', m), 'undo');
    assert.equal(hit('Z', { ...m, shift: true }), 'redo');
    assert.equal(hit('y', m), 'redo');
    assert.equal(hit('Y', { ...m, shift: true }), 'redo');
    assert.equal(hit('z', { ...m, alt: true }), null);
    assert.equal(hit('b', m), 'bdAdd');
    assert.equal(hit('B', { ...m, shift: true }), 'bdRemove');
    assert.equal(hit('b', { ...m, alt: true }), null);
  }
  assert.equal(hit('D', { shift: true }), 'duplicate');
  assert.equal(hit('d'), null);
  assert.equal(hit('D', { shift: true, ctrl: true }), null);
  // Ctrl/Cmd+F focuses the document search (the focus guard leaves it to the browser in fields); Shift+F fits all.
  assert.equal(hit('f', { ctrl: true }), 'find');
  assert.equal(hit('F', { meta: true }), 'find');
  assert.equal(hit('f', { ctrl: true, alt: true }), null);
  assert.equal(hit('F', { shift: true }), 'fitAll');
  assert.equal(hit('f', { shift: true }), 'fitAll');
  assert.equal(hit('F', { shift: true, ctrl: true }), null);
  assert.equal(hit('F', { shift: true, alt: true }), null);
  // Rows owned by hosts or other components never dispatch.
  assert.equal(hit('s', { ctrl: true }, 'vscode'), null);
  assert.equal(hit('Escape'), null);
  assert.equal(hit('Enter', { ctrl: true }), null);
});

test('the focus guard skips fields and anything outside the panel', () => {
  const panel = new FakeNode('DIV');
  const inner = new FakeNode('DIV', panel);
  const outside = new FakeNode('A');
  const at = (target) => ({ target });
  assert.equal(graphStageFocus(at(body), panel), true);
  assert.equal(graphStageFocus(at(inner), panel), true);
  assert.equal(graphStageFocus(at(outside), panel), false);
  assert.equal(graphStageFocus(at(body), null), true);
  assert.equal(graphStageFocus(at(inner), null), false);
  for (const tag of ['INPUT', 'TEXTAREA', 'SELECT']) assert.equal(graphStageFocus(at(new FakeNode(tag, panel)), panel), false, tag);
  const editable = new FakeNode('DIV', panel);
  editable.isContentEditable = true;
  assert.equal(graphStageFocus(at(editable), panel), false);
});

test('menu hints keep their old text on Windows and Linux and switch to Cmd on macOS', () => {
  const before = {
    save: 'Ctrl+S', saveAs: 'Ctrl+Shift+S', undo: 'Ctrl+Z', redo: 'Ctrl+Shift+Z', copy: 'Ctrl+C', paste: 'Ctrl+V',
    duplicate: 'Shift+D', autoLayout: 'A', group: 'Ctrl+G', ungroup: 'Ctrl+Shift+G', toggleList: 'L', toggleThumbs: 'V',
    bdAdd: 'Ctrl+B', bdRemove: 'Ctrl+Shift+B', delete: 'Del', bdRename: 'F2', bdDeleteAll: 'Shift+Del', addNode: 'Tab',
    frameSel: 'F', fitAll: 'Shift+F', goUp: 'Backspace', find: 'Ctrl+F',
  };
  for (const [id, text] of Object.entries(before)) {
    assert.equal(graphMenuKeys(id, { mac: false }), text, id);
    assert.equal(graphMenuKeys(id, { mac: true }), text.replace('Ctrl', 'Cmd'), id + ' mac');
  }
  assert.equal(graphMenuKeys('copy', { mac: false, both: true }), 'Ctrl/Cmd+C');
  assert.equal(graphMenuKeys('copy', { mac: true, both: true }), 'Cmd+C');
  assert.equal(graphMenuKeys('slxCompile', { mac: false }), 'Ctrl+Enter');
  assert.equal(graphModLabel({ mac: false, both: true }), 'Ctrl/Cmd');
  assert.equal(graphModLabel({ mac: true, both: true }), 'Cmd');
  assert.equal(graphModLabel({ mac: false }), 'Ctrl');
  for (const m of appSrc.matchAll(/graphMenuKeys\('([^']+)'/g)) assert.ok(graphMenuKeys(m[1], { mac: false }), 'menu id ' + m[1]);
});

test('help labels use platform names', () => {
  assert.equal(graphKeysLabel('redo', { mac: false }), 'Ctrl + Shift + Z or Ctrl + Y');
  assert.equal(graphKeysLabel('redo', { mac: true }), 'Cmd + Shift + Z or Cmd + Y');
  assert.equal(graphKeysLabel('modClick', { mac: true }), 'Cmd + Click');
  assert.equal(graphKeysLabel('slxSuggest', { mac: false }), 'Ctrl + Space');
  assert.equal(graphKeysLabel('escape', { mac: false }), 'Esc');
  const bdDrag = graphHelpSections({ host: 'web', mac: true }).find((s) => s.id === 'backdrop').rows.find((r) => r.id === 'bdDrag');
  assert.match(bdDrag.desc, /\(Option: the backdrop alone\)/);
});

test('help covers the rows the old dialog missed and fixes the selection text', () => {
  const rows = graphHelpSections({ host: 'web', mac: false }).flatMap((s) => s.rows);
  const by = (id) => rows.find((r) => r.id === id);
  assert.equal(by('duplicate').keys, 'Shift + D');
  assert.equal(by('toggleThumbs').keys, 'V');
  assert.equal(by('shiftDrag').keys, 'Shift + Drag a node');
  assert.ok(by('renameNode') && by('bdNote') && by('bdTitle') && by('bdMinimized'));
  assert.match(by('shiftClick').desc, /^Add/);
  assert.equal(by('modClick').keys, 'Ctrl + Click');
  assert.match(by('modClick').desc, /^Remove/);
});

test('help rows follow the host', () => {
  const ids = (host) => new Set(graphHelpSections({ host, mac: false }).flatMap((s) => s.rows.map((r) => r.id)));
  const web = ids('web'), vs = ids('vscode'), el = ids('electron');
  assert.ok(!web.has('save') && vs.has('save') && el.has('save'));
  assert.ok(!vs.has('saveAs') && el.has('saveAs'));
  assert.ok(web.has('dropFiles') && !vs.has('dropFiles') && el.has('dropFiles'));
  assert.ok(web.has('slxCompile') && !vs.has('slxCompile'));
  assert.ok(graphHelpSections({ host: 'vscode', mac: false }).every((s) => s.id !== 'slx'));
});
