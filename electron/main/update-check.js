// update-check.js: "is a newer release out?" for the desktop app. Notifies only:
// it never downloads or runs anything. Pure apart from the injected request
// function, so tests/unit/electron-update-check.test.mjs runs it without Electron.
'use strict';

const REPO = 'joaovbs96/MaterialXPlayground';
const API_URL = 'https://api.github.com/repos/' + REPO + '/releases/latest';
const RELEASES_PREFIX = 'https://github.com/' + REPO + '/releases/';
const USER_AGENT = 'MaterialX-Playground-Desktop';
const TIMEOUT_MS = 10000;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;

// In-memory session no window uses; its own blocker admits only API_URL, and
// only while a check is in flight. The default session's blocker is untouched.
const UPDATE_PARTITION = 'mtlx-update-check';

function isAllowedUpdateRequest(details, inFlight) {
    return !!inFlight && !!details && details.method === 'GET' && details.url === API_URL;
}

const FREQUENCIES = ['launch', 'daily', 'weekly', 'never'];
const DEFAULT_FREQUENCY = 'daily';

// Calendar versions from release tags: YYYY.M.patch, plus the -dev.N suffix
// resolve-version.mjs adds for builds past a tag. Anything else is rejected.
const VERSION_RE = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:-dev\.(\d{1,9}))?$/;
const STABLE_TAG_RE = /^v\d{1,6}\.\d{1,6}\.\d{1,6}$/;

function parseVersion(value) {
    if (typeof value !== 'string' || value.length > 40) return null;
    const m = VERSION_RE.exec(value.trim());
    if (!m) return null;
    return { core: [Number(m[1]), Number(m[2]), Number(m[3])], dev: m[4] === undefined ? null : Number(m[4]) };
}

// Numeric per component (2026.9.1 < 2026.12.0); the -dev.N suffix is ignored here.
function compareCore(a, b) {
    for (let i = 0; i < 3; i++) {
        if (a.core[i] !== b.core[i]) return a.core[i] < b.core[i] ? -1 : 1;
    }
    return 0;
}

// A dev build X.Y.Z-dev.N already contains release X.Y.Z (git describe counts
// commits past that tag), so only a strictly newer stable core counts.
function isNewerRelease(latest, current) {
    const l = parseVersion(latest);
    const c = parseVersion(current);
    if (!l || !c || l.dev !== null) return false;
    return compareCore(l, c) > 0;
}

function versionString(parsed) {
    return parsed.core.join('.');
}

// The only page ever opened: built from a validated version, never from the response.
function releaseUrlFor(version) {
    const p = parseVersion(version);
    if (!p || p.dev !== null) return null;
    return RELEASES_PREFIX + 'tag/v' + versionString(p);
}

function isAllowedReleaseUrl(url) {
    if (typeof url !== 'string' || !url.startsWith(RELEASES_PREFIX)) return false;
    let u;
    try { u = new URL(url); } catch (e) { return false; }
    return u.protocol === 'https:' && u.host === 'github.com' && !u.username && !u.password
        && u.href === url && u.pathname.startsWith('/' + REPO + '/releases/') && !/\/\.\.?(\/|$)/.test(u.pathname);
}

// Strict shape check of GET /releases/latest: a published, non-prerelease stable tag.
function validateRelease(json) {
    if (!json || typeof json !== 'object' || Array.isArray(json)) return { ok: false, reason: 'unexpected response from GitHub' };
    if (json.draft !== false || json.prerelease !== false) return { ok: false, reason: 'latest release is not a stable release' };
    if (typeof json.tag_name !== 'string' || !STABLE_TAG_RE.test(json.tag_name)) return { ok: false, reason: 'latest release has an unexpected tag' };
    const version = versionString(parseVersion(json.tag_name));
    return { ok: true, version, url: releaseUrlFor(version) };
}

function normalizeFrequency(value) {
    return FREQUENCIES.includes(value) ? value : DEFAULT_FREQUENCY;
}

// Whether a launch-time check should run now. A last check in the future
// (clock moved back) counts as due, so a bad clock cannot stall checks.
function isCheckDue(frequency, lastCheckedAt, now) {
    const freq = normalizeFrequency(frequency);
    if (freq === 'never') return false;
    if (freq === 'launch') return true;
    if (typeof lastCheckedAt !== 'number' || !Number.isFinite(lastCheckedAt) || lastCheckedAt > now) return true;
    return now - lastCheckedAt >= (freq === 'weekly' ? 7 * DAY_MS : DAY_MS);
}

// Whether a check may send its request: a manual one always (the click is the
// consent, even with "Never"), an automatic one unless the frequency is "Never".
function shouldRunCheck(frequency, manual) {
    return !!manual || normalizeFrequency(frequency) !== 'never';
}

function cleanVersion(value) {
    const p = parseVersion(value);
    return p && p.dev === null ? versionString(p) : null;
}

const RESULT_STATUSES = ['up-to-date', 'available', 'error'];

// Stored settings to a safe state object; anything malformed is dropped.
function sanitizeUpdateState(stored) {
    const s = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
    const r = s.lastResult && typeof s.lastResult === 'object' ? s.lastResult : null;
    const lastResult = r && RESULT_STATUSES.includes(r.status) ? {
        status: r.status,
        latest: cleanVersion(r.latest),
        reason: typeof r.reason === 'string' ? r.reason.slice(0, 200) : null,
    } : null;
    return {
        frequency: normalizeFrequency(s.frequency),
        lastCheckedAt: typeof s.lastCheckedAt === 'number' && Number.isFinite(s.lastCheckedAt) ? s.lastCheckedAt : null,
        lastResult,
        lastNotifiedVersion: cleanVersion(s.lastNotifiedVersion),
        skippedVersion: cleanVersion(s.skippedVersion),
    };
}

// Automatic notices: once per version, never for a skipped one. A manual
// check (force) shows it again unless that version was skipped.
function shouldNotify(state, version, force) {
    if (!cleanVersion(version)) return false;
    if (state.skippedVersion === version) return false;
    return !!force || state.lastNotifiedVersion !== version;
}

// GET the latest release through `request` (Electron's net.request shape:
// on('response'|'error'), abort(), end()). Resolves a result, never rejects.
function fetchLatestRelease(request, currentVersion, opts) {
    const timeoutMs = (opts && opts.timeoutMs) || TIMEOUT_MS;
    const maxBytes = (opts && opts.maxBytes) || MAX_RESPONSE_BYTES;
    if (!parseVersion(currentVersion)) return Promise.resolve({ status: 'error', reason: 'this build has no release version to compare' });
    return new Promise((resolve) => {
        let settled = false;
        let req = null;
        const finish = (result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(result);
        };
        const fail = (reason) => finish({ status: 'error', reason });
        const timer = setTimeout(() => {
            fail('timed out after ' + Math.round(timeoutMs / 1000) + ' s');
            try { if (req) req.abort(); } catch (e) { /* already gone */ }
        }, timeoutMs);
        try {
            req = request({
                method: 'GET', url: API_URL, redirect: 'manual', credentials: 'omit', useSessionCookies: false, cache: 'no-store',
            });
            req.setHeader('User-Agent', USER_AGENT);
            req.setHeader('Accept', 'application/vnd.github+json');
            req.setHeader('X-GitHub-Api-Version', '2022-11-28');
            req.on('error', (e) => fail(e && e.message ? e.message : 'network error'));
            // Never followed: a redirect is refused and reported.
            req.on('redirect', () => {
                fail('GitHub redirected the request, refused');
                try { req.abort(); } catch (e) { /* ignore */ }
            });
            req.on('response', (res) => {
                const code = res.statusCode;
                if (code !== 200) {
                    try { req.abort(); } catch (e) { /* ignore */ }
                    if (code === 404) fail('no published release found');
                    else if (code === 403 || code === 429) fail('GitHub rate limit reached, try again later');
                    else fail('GitHub answered HTTP ' + code);
                    return;
                }
                const chunks = [];
                let size = 0;
                res.on('data', (chunk) => {
                    size += chunk.length;
                    if (size > maxBytes) {
                        fail('response too large');
                        try { req.abort(); } catch (e) { /* ignore */ }
                        return;
                    }
                    chunks.push(chunk);
                });
                res.on('error', (e) => fail(e && e.message ? e.message : 'network error'));
                res.on('end', () => {
                    if (settled) return;
                    let json;
                    try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) {
                        fail('unexpected response from GitHub');
                        return;
                    }
                    const v = validateRelease(json);
                    if (!v.ok) { fail(v.reason); return; }
                    finish(isNewerRelease(v.version, currentVersion)
                        ? { status: 'available', latest: v.version, url: v.url }
                        : { status: 'up-to-date', latest: v.version });
                });
            });
            req.end();
        } catch (e) {
            fail(e && e.message ? e.message : 'request failed');
        }
    });
}

module.exports = {
    API_URL, UPDATE_PARTITION, isAllowedUpdateRequest, RELEASES_PREFIX, USER_AGENT, TIMEOUT_MS, MAX_RESPONSE_BYTES, FREQUENCIES, DEFAULT_FREQUENCY,
    parseVersion, isNewerRelease, releaseUrlFor, isAllowedReleaseUrl, validateRelease,
    normalizeFrequency, isCheckDue, shouldRunCheck, sanitizeUpdateState, shouldNotify, fetchLatestRelease,
};
