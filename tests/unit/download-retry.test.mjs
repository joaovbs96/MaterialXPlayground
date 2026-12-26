// Retry behaviour of scripts/lib/download.mjs, against a fake fetch.
import assert from "node:assert/strict";
import test from "node:test";

import { downloadBuffer } from "../../scripts/lib/download.mjs";

const URL = "https://example.com/file";
const ok = (text) => new Response(text);
const failing = (status, statusText = "") => new Response("", { status, statusText });

/** Fake fetch answering with each step in turn; a thrown step is a dropped connection. */
function fakeFetch(steps) {
  const fake = async () => {
    const step = steps[Math.min(fake.calls++, steps.length - 1)];
    if (step instanceof Error) throw step;
    return step();
  };
  fake.calls = 0;
  return fake;
}

test("returns the bytes of a good download without retrying", async () => {
  const fetchImpl = fakeFetch([() => ok("data")]);
  assert.equal((await downloadBuffer(URL, { fetchImpl, delays: [0] })).toString(), "data");
  assert.equal(fetchImpl.calls, 1);
});

test("retries a busy server and a dropped connection", async () => {
  const fetchImpl = fakeFetch([() => failing(503), new TypeError("fetch failed"), () => failing(429), () => ok("data")]);
  assert.equal((await downloadBuffer(URL, { fetchImpl, delays: [0, 0, 0] })).toString(), "data");
  assert.equal(fetchImpl.calls, 4);
});

test("gives up after the last retry with the server's answer", async () => {
  const fetchImpl = fakeFetch([() => failing(503, "Busy")]);
  await assert.rejects(downloadBuffer(URL, { fetchImpl, delays: [0, 0] }), /failed to download https:\/\/example\.com\/file - HTTP 503 Busy/);
  assert.equal(fetchImpl.calls, 3);
});

test("fails at once when the file does not exist", async () => {
  const fetchImpl = fakeFetch([() => failing(404, "Not Found")]);
  await assert.rejects(downloadBuffer(URL, { fetchImpl, delays: [0, 0] }), /HTTP 404 Not Found/);
  assert.equal(fetchImpl.calls, 1);
});
