// electron/main/desktop-settings.js: the Settings dialog's patch validation,
// stored-settings defaults, the GPU switch rule, last-session entries and the
// folder names main may open.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const S = require('../../electron/main/desktop-settings.js');

const ABS = path.resolve('some', 'dir', 'mat.mtlx');

test('a patch keeps only known keys with valid values', () => {
  const clean = S.sanitizePatch({
    documentOpenView: 'viewer', openInNewWindow: false, showStartScreen: true, restoreSession: true,
    recentLimit: 12, showRecentInSystem: false, interfaceZoom: 120, safeMode: true, highPerformanceGpu: true, updateFrequency: 'never',
    theme: 'dark', __proto__: { safeMode: false }, evil: 'x',
  });
  assert.deepEqual(clean, {
    documentOpenView: 'viewer', openInNewWindow: false, showStartScreen: true, restoreSession: true,
    recentLimit: 12, showRecentInSystem: false, interfaceZoom: 120, safeMode: true, highPerformanceGpu: true, updateFrequency: 'never',
  });
});

test('wrong types and values are dropped, not coerced', () => {
  assert.deepEqual(S.sanitizePatch({ documentOpenView: 'docs', openInNewWindow: 'true', safeMode: 1, updateFrequency: 'hourly', recentLimit: '5' }), {});
  assert.deepEqual(S.sanitizePatch({ interfaceZoom: NaN, recentLimit: Infinity }), {});
  for (const bad of [null, undefined, 'x', 42, ['safeMode']]) assert.deepEqual(S.sanitizePatch(bad), {});
});

test('numbers are clamped to their range and zoom snaps to its step', () => {
  assert.equal(S.sanitizePatch({ recentLimit: 0 }).recentLimit, S.RECENT_LIMIT_MIN);
  assert.equal(S.sanitizePatch({ recentLimit: 999 }).recentLimit, S.RECENT_LIMIT_MAX);
  assert.equal(S.sanitizePatch({ recentLimit: 7.4 }).recentLimit, 7);
  assert.equal(S.sanitizePatch({ interfaceZoom: 10 }).interfaceZoom, 90);
  assert.equal(S.sanitizePatch({ interfaceZoom: 400 }).interfaceZoom, 150);
  assert.equal(S.sanitizePatch({ interfaceZoom: 114 }).interfaceZoom, 110);
  assert.equal(S.sanitizePatch({ interfaceZoom: 116 }).interfaceZoom, 120);
  assert.equal(S.normalizeZoom(undefined), 100);
});

test('stored settings fill every key, malformed ones read as defaults', () => {
  assert.deepEqual(S.sanitizeStored(null), S.DEFAULTS);
  assert.deepEqual(S.sanitizeStored('junk'), S.DEFAULTS);
  const s = S.sanitizeStored({ safeMode: 'yes', recentLimit: 3, documentOpenView: 'viewer' });
  assert.equal(s.safeMode, false);
  assert.equal(s.recentLimit, 3);
  assert.equal(s.documentOpenView, 'viewer');
  assert.ok(Object.isFrozen(S.DEFAULTS));
});

test('the high-performance GPU switch needs the setting, a supported platform and no safe mode', () => {
  assert.equal(S.highPerformanceGpuActive({ highPerformanceGpu: true }, 'win32', false), true);
  assert.equal(S.highPerformanceGpuActive({ highPerformanceGpu: true }, 'darwin', false), true);
  assert.equal(S.highPerformanceGpuActive({ highPerformanceGpu: true }, 'linux', false), false);
  assert.equal(S.highPerformanceGpuActive({ highPerformanceGpu: true }, 'win32', true), false);
  assert.equal(S.highPerformanceGpuActive({ highPerformanceGpu: 'true' }, 'win32', false), false);
  assert.equal(S.highPerformanceGpuActive(null, 'win32', false), false);
});

test('last-session entries: absolute paths and known routes only, capped', () => {
  const list = S.sanitizeSession([
    { route: 'graph', path: ABS, kind: 'mtlx' },
    { route: 'scene', path: ABS, kind: 'scene' },
    { route: 'viewer', path: 'relative/mat.mtlx', kind: 'mtlx' },
    { route: 'gallery', path: null },
    { route: 'home', path: null },
    { route: 'graph', path: ABS + '\0.exe' },
    'junk', null,
  ]);
  assert.deepEqual(list, [
    { route: 'graph', path: ABS, kind: 'mtlx' },
    { route: 'scene', path: ABS, kind: 'scene' },
    { route: 'viewer', path: null, kind: null },
    { route: 'home', path: null, kind: null },
    { route: 'graph', path: null, kind: null },
  ]);
  const many = Array.from({ length: 20 }, () => ({ route: 'graph', path: null }));
  assert.equal(S.sanitizeSession(many).length, S.SESSION_MAX_WINDOWS);
  assert.deepEqual(S.sanitizeSession('x'), []);
});

test('window routes come from the app URL hash', () => {
  assert.equal(S.routeFromUrl('app://playground/index.html#!graph'), 'graph');
  assert.equal(S.routeFromUrl('app://playground/index.html#!scene?x=1'), 'scene');
  assert.equal(S.routeFromUrl('app://playground/index.html#/stdlib/math/add'), null);
  assert.equal(S.routeFromUrl('app://playground/index.html#!gallery'), null);
  assert.equal(S.routeFromUrl(undefined), null);
});

test('only the logs and settings folders can be named', () => {
  assert.equal(S.appFolderKey('logs'), 'logs');
  assert.equal(S.appFolderKey('settings'), 'userData');
  for (const bad of ['userData', 'home', '../', 'toString', '__proto__', '', null, {}]) assert.equal(S.appFolderKey(bad), null);
});
