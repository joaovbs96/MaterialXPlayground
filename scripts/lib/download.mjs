// scripts/lib/download.mjs
//
// Shared download for the vendor scripts: retries busy servers and dropped
// connections; any other HTTP error fails at once.

const RETRY_DELAYS_MS = [2000, 5000, 15000];

function isTemporary(status) {
  return status === 408 || status === 429 || status >= 500;
}

/** Downloads `url` into a Buffer. `delays` holds the wait before each retry. */
export async function downloadBuffer(url, { delays = RETRY_DELAYS_MS, fetchImpl = fetch } = {}) {
  for (let attempt = 0; ; attempt++) {
    let reason;
    let cause;
    let temporary = true;
    try {
      const res = await fetchImpl(url);
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      reason = `HTTP ${res.status} ${res.statusText}`;
      temporary = isTemporary(res.status);
    } catch (err) {
      cause = err;
      reason = err.cause?.message || err.message;
    }
    if (!temporary || attempt >= delays.length) {
      throw new Error(`failed to download ${url} - ${reason}`, { cause });
    }
    console.warn(`download of ${url} failed (${reason}), trying again in ${delays[attempt] / 1000} s`);
    await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
  }
}
