// electron/main/update-check.js: version compare, frequency, response
// validation, the update session's request allow rule and the fetch guards
// (timeout, size cap, redirect), against a fake net.request.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const U = require('../../electron/main/update-check.js');

const DAY = 24 * 60 * 60 * 1000;

test('calendar versions compare numerically, not as strings', () => {
  assert.equal(U.isNewerRelease('2026.12.0', '2026.9.1'), true);
  assert.equal(U.isNewerRelease('2026.9.1', '2026.12.0'), false);
  assert.equal(U.isNewerRelease('2027.1.0', '2026.12.9'), true);
  assert.equal(U.isNewerRelease('2026.12.10', '2026.12.9'), true);
  assert.equal(U.isNewerRelease('2026.12.5', '2026.12.5'), false);
  assert.equal(U.isNewerRelease('v2026.12.6', 'v2026.12.5'), true);
});

test('dev builds see only stable releases newer than their base', () => {
  assert.equal(U.isNewerRelease('2026.12.5', '2026.12.5-dev.17'), false);
  assert.equal(U.isNewerRelease('2026.12.6', '2026.12.5-dev.17'), true);
  assert.equal(U.isNewerRelease('2026.12.4', '2026.12.5-dev.1'), false);
  assert.equal(U.isNewerRelease('2026.12.6-dev.1', '2026.12.5'), false);
});

test('unparsable versions never count as newer', () => {
  for (const bad of ['', 'latest', '2026.12', '2026.12.5-rc.1', '2026.12.5.1', null, 42]) {
    assert.equal(U.isNewerRelease(bad, '2026.12.5'), false);
    assert.equal(U.isNewerRelease('2027.1.0', bad), false);
  }
});

test('frequency: never is never due, launch always, daily and weekly by elapsed time', () => {
  const now = 1_800_000_000_000;
  assert.equal(U.isCheckDue('never', null, now), false);
  assert.equal(U.isCheckDue('never', now - 365 * DAY, now), false);
  assert.equal(U.isCheckDue('launch', now - 1000, now), true);
  assert.equal(U.isCheckDue('daily', null, now), true);
  assert.equal(U.isCheckDue('daily', now - DAY + 1000, now), false);
  assert.equal(U.isCheckDue('daily', now - DAY, now), true);
  assert.equal(U.isCheckDue('weekly', now - 6 * DAY, now), false);
  assert.equal(U.isCheckDue('weekly', now - 7 * DAY, now), true);
  assert.equal(U.isCheckDue('daily', now + DAY, now), true, 'a last check in the future is due');
  assert.equal(U.isCheckDue('bogus', now - 2 * DAY, now), true, 'unknown frequency reads as daily');
  assert.equal(U.normalizeFrequency(undefined), 'daily');
  assert.equal(U.normalizeFrequency('weekly'), 'weekly');
});

test('"Never" stops automatic checks only: a manual check is its own consent', () => {
  assert.equal(U.shouldRunCheck('never', false), false);
  assert.equal(U.shouldRunCheck('never', true), true);
  assert.equal(U.shouldRunCheck('daily', false), true);
  assert.equal(U.shouldRunCheck('launch', true), true);
  assert.equal(U.shouldRunCheck('bogus', false), true, 'unknown frequency reads as daily');
  assert.equal(U.shouldRunCheck('never', 'yes'), true, 'any truthy manual flag');
});

test('stored state is sanitized and notices show once per version, never when skipped', () => {
  const s = U.sanitizeUpdateState({ frequency: 'x', lastCheckedAt: 'yesterday', lastNotifiedVersion: '2026.12.6', skippedVersion: '<script>', lastResult: { status: 'pwned' } });
  assert.deepEqual(s, { frequency: 'daily', lastCheckedAt: null, lastResult: null, lastNotifiedVersion: '2026.12.6', skippedVersion: null });
  assert.equal(U.shouldNotify(s, '2026.12.6', false), false);
  assert.equal(U.shouldNotify(s, '2026.12.6', true), true);
  assert.equal(U.shouldNotify(s, '2026.12.7', false), true);
  assert.equal(U.shouldNotify({ ...s, skippedVersion: '2026.12.7' }, '2026.12.7', true), false);
  assert.equal(U.shouldNotify(s, 'not-a-version', true), false);
});

test('release response validation is strict', () => {
  const ok = { tag_name: 'v2026.12.6', draft: false, prerelease: false, html_url: 'https://evil.example/' };
  assert.deepEqual(U.validateRelease(ok), { ok: true, version: '2026.12.6', url: 'https://github.com/joaovbs96/MaterialXPlayground/releases/tag/v2026.12.6' });
  const bad = [
    null, [], 'v2026.12.6', {},
    { ...ok, prerelease: true }, { ...ok, draft: true }, { ...ok, draft: undefined },
    { ...ok, tag_name: '2026.12.6' }, { ...ok, tag_name: 'v2026.12.6-dev.3' }, { ...ok, tag_name: 'v2026.12.6 ' },
    { ...ok, tag_name: 42 }, { ...ok, tag_name: 'v2026.12.6/../../x' },
  ];
  for (const b of bad) assert.equal(U.validateRelease(b).ok, false, JSON.stringify(b));
});

test('only exact github.com release pages of this repo may be opened', () => {
  assert.equal(U.isAllowedReleaseUrl('https://github.com/joaovbs96/MaterialXPlayground/releases/tag/v2026.12.6'), true);
  assert.equal(U.isAllowedReleaseUrl(U.releaseUrlFor('2026.12.6')), true);
  for (const bad of [
    'http://github.com/joaovbs96/MaterialXPlayground/releases/tag/v1.2.3',
    'https://github.com.evil.example/joaovbs96/MaterialXPlayground/releases/',
    'https://github.com/joaovbs96/MaterialXPlayground/releases/../../other/repo',
    'https://github.com/joaovbs96/MaterialXPlaygroundX/releases/',
    'https://user@github.com/joaovbs96/MaterialXPlayground/releases/',
    'https://github.com/joaovbs96/MaterialXPlayground/issues',
    'javascript:alert(1)', null,
  ]) assert.equal(U.isAllowedReleaseUrl(bad), false, String(bad));
  assert.equal(U.releaseUrlFor('2026.12.6-dev.2'), null);
  assert.equal(U.releaseUrlFor('../x'), null);
});

test('update session admits only GET of the exact API URL while a check is in flight', () => {
  const url = 'https://api.github.com/repos/joaovbs96/MaterialXPlayground/releases/latest';
  assert.equal(U.API_URL, url);
  assert.equal(U.isAllowedUpdateRequest({ method: 'GET', url }, true), true);
  assert.equal(U.isAllowedUpdateRequest({ method: 'GET', url }, false), false);
  for (const d of [
    { method: 'POST', url }, { method: 'GET', url: url + '?x=1' }, { method: 'GET', url: url.replace('https', 'http') },
    { method: 'GET', url: 'https://api.github.com/repos/joaovbs96/MaterialXPlayground/releases' },
    { method: 'GET', url: 'https://example.com/mtlx-smoke-probe' }, null,
  ]) assert.equal(U.isAllowedUpdateRequest(d, true), false, JSON.stringify(d));
});

// Fake net.request: `script(req)` drives events after end().
function fakeRequest(script, log = {}) {
  return (opts) => {
    const req = new EventEmitter();
    log.opts = opts;
    log.headers = {};
    req.setHeader = (k, v) => { log.headers[k] = v; };
    req.abort = () => { log.aborted = true; };
    req.end = () => setImmediate(() => script(req));
    return req;
  };
}
function respond(req, status, body) {
  const res = new EventEmitter();
  res.statusCode = status;
  req.emit('response', res);
  if (body !== undefined) res.emit('data', Buffer.from(body));
  res.emit('end');
}

test('fetch reports available and up to date, with a generic User-Agent and no redirects', async () => {
  const log = {};
  const body = JSON.stringify({ tag_name: 'v2026.12.6', draft: false, prerelease: false });
  const r = await U.fetchLatestRelease(fakeRequest((req) => respond(req, 200, body), log), '2026.12.5-dev.17');
  assert.deepEqual(r, { status: 'available', latest: '2026.12.6', url: 'https://github.com/joaovbs96/MaterialXPlayground/releases/tag/v2026.12.6' });
  assert.equal(log.opts.url, U.API_URL);
  assert.equal(log.opts.method, 'GET');
  assert.equal(log.opts.redirect, 'manual');
  assert.equal(log.opts.credentials, 'omit');
  assert.equal(log.headers['User-Agent'], 'MaterialX-Playground-Desktop');
  const same = await U.fetchLatestRelease(fakeRequest((req) => respond(req, 200, body)), '2026.12.6');
  assert.deepEqual(same, { status: 'up-to-date', latest: '2026.12.6' });
});

test('fetch fails with a reason on errors, redirects, bad JSON, size and time limits', async () => {
  const run = (script, opts) => U.fetchLatestRelease(fakeRequest(script), '2026.12.5', opts);
  assert.match((await run((req) => req.emit('error', new Error('net::ERR_INTERNET_DISCONNECTED')))).reason, /DISCONNECTED/);
  assert.match((await run((req) => req.emit('redirect', 302, 'GET', 'https://evil.example/'))).reason, /redirected/);
  assert.match((await run((req) => respond(req, 403, ''))).reason, /rate limit/);
  assert.match((await run((req) => respond(req, 404, ''))).reason, /no published release/);
  assert.match((await run((req) => respond(req, 500, ''))).reason, /HTTP 500/);
  assert.match((await run((req) => respond(req, 200, '{not json'))).reason, /unexpected response/);
  assert.match((await run((req) => respond(req, 200, 'x'.repeat(2000)), { maxBytes: 1000 })).reason, /too large/);
  assert.match((await run(() => {}, { timeoutMs: 30 })).reason, /timed out/);
  const noVersion = await U.fetchLatestRelease(() => { throw new Error('must not request'); }, 'unknown');
  assert.equal(noVersion.status, 'error');
});
