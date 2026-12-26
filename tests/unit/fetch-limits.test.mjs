// js/shared/fetch-limits.js: byte cap, timeout and header-dimension checks
// for the embed's fetched inputs, against a fake fetch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const FL = require('../../js/shared/fetch-limits.js');

const streamOf = (chunks) => new ReadableStream({
  start(ctrl) { chunks.forEach((c) => ctrl.enqueue(c)); ctrl.close(); },
});

test('off by default: a plain fetch, no limits', async () => {
  assert.equal(FL.current(), null);
  globalThis.fetch = async () => new Response(new Uint8Array(10), { headers: { 'content-length': '10' } });
  const r = await FL.fetch('https://x.test/a.mtlx');
  assert.equal((await r.arrayBuffer()).byteLength, 10);
});

test('enable keeps defaults for invalid overrides', () => {
  const l = FL.enable({ maxFileBytes: -1, timeoutMs: NaN, bogus: 5 });
  assert.equal(l.maxFileBytes, FL.DEFAULTS.maxFileBytes);
  assert.equal(l.timeoutMs, FL.DEFAULTS.timeoutMs);
  assert.equal('bogus' in l, false);
});

test('Content-Length over the cap rejects before reading the body', async () => {
  FL.enable({ maxFileBytes: 100 });
  globalThis.fetch = async () => new Response(new Uint8Array(10), { headers: { 'content-length': '5000' } });
  await assert.rejects(FL.fetch('https://x.test/big.png'), (e) => e.mtlxLimit && /file size limit/.test(e.message));
});

test('a body over the cap without Content-Length fails while streaming', async () => {
  FL.enable({ maxFileBytes: 100 });
  globalThis.fetch = async () => new Response(streamOf([new Uint8Array(60), new Uint8Array(60)]));
  const r = await FL.fetch('https://x.test/stream.bin');
  assert.equal(r.ok, true);
  await assert.rejects(r.arrayBuffer(), (e) => e.mtlxLimit);
});

test('a body under the cap passes through with status and type', async () => {
  FL.enable({ maxFileBytes: 100 });
  globalThis.fetch = async () => new Response(streamOf([new Uint8Array(40)]), { status: 200, headers: { 'content-type': 'image/png' } });
  const r = await FL.fetch('https://x.test/ok.png');
  const blob = await r.blob();
  assert.equal(blob.size, 40);
  assert.equal(blob.type, 'image/png');
});

test('onBytes sees every chunk and can stop the download', async () => {
  FL.enable({});
  let seen = 0;
  globalThis.fetch = async () => new Response(streamOf([new Uint8Array(30), new Uint8Array(30)]));
  const r = await FL.fetch('https://x.test/a', { onBytes: (n) => { seen += n; if (seen > 40) throw Object.assign(new Error('total'), { mtlxLimit: true }); } });
  await assert.rejects(r.arrayBuffer(), (e) => e.mtlxLimit);
});

test('a fetch slower than the timeout is aborted', async () => {
  FL.enable({ timeoutMs: 30 });
  globalThis.fetch = (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  });
  await assert.rejects(FL.fetch('https://x.test/slow.exr'), (e) => e.mtlxLimit && /Timed out/.test(e.message));
});

test('image dimensions over the limit are rejected before decoding', async () => {
  FL.enable({ maxImageDim: 1000 });
  globalThis.MtlxThreeMaterial = { readImageDimensions: async () => ({ width: 4000, height: 10 }) };
  await assert.rejects(FL.checkImageDims(new Blob([new Uint8Array(8)]), 'big.exr'), (e) => e.mtlxLimit && /4000x10/.test(e.message));
  globalThis.MtlxThreeMaterial = { readImageDimensions: async () => ({ width: 1000, height: 1000 }) };
  await FL.checkImageDims(new Blob([new Uint8Array(8)]), 'ok.exr');
  globalThis.MtlxThreeMaterial = { readImageDimensions: async () => null };
  await FL.checkImageDims(new Blob([new Uint8Array(8)]), 'unknown.bin');
});

test('TGA dimensions come from its own header', async () => {
  FL.enable({ maxImageDim: 1000 });
  const tga = new Uint8Array(18);
  tga[12] = 0x10; tga[13] = 0x27; // width 10000, little-endian
  tga[14] = 0x01;
  await assert.rejects(FL.checkImageDims(new Blob([tga]), 'tex/big.tga'), (e) => e.mtlxLimit && /10000x1/.test(e.message));
});
