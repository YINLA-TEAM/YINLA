const { setTimeout: delay } = require("node:timers/promises");
const { request } = require("../utils/http");

let retryAt = 0;
async function cpblFetch(url, { headers = {}, timeout = 8000 } = {}) {
  const endpoint = new URL(url);
  if (endpoint.origin !== "https://stats.cpbl.com.tw" || endpoint.username ||
      endpoint.password || !endpoint.pathname.startsWith("/api/proxy/v1/")) {
    throw new Error("Unexpected CPBL endpoint");
  }
  for (let attempt = 0; ; attempt++) {
    if (Date.now() < retryAt) throw new Error("CPBL rate limit");
    try {
      return await request(endpoint, { headers: { Accept: "application/json", ...headers } },
        4 * 1024 * 1024, timeout);
    } catch (err) {
      if (err.status === 429 || (err.status === 503 && err.retryAfter)) {
        const until = /^\d+$/.test(err.retryAfter)
          ? Date.now() + Number(err.retryAfter) * 1000 : Date.parse(err.retryAfter);
        const time = Number.isFinite(until) && until > Date.now() ? until : Date.now() + 60000;
        retryAt = Math.max(retryAt, time);
        throw err;
      }
      if (attempt || ![502, 503, 504].includes(err.status)) throw err;
      await delay(300 + Math.random() * 250);
    }
  }
}

const cache = new Map();
const pending = new Map();
async function cpblCached(key, ttl, producer) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value;
  if (pending.has(key)) return pending.get(key);
  if (pending.size >= 8) throw new Error("CPBL busy");
  const work = Promise.resolve().then(producer);
  pending.set(key, work);
  try {
    const value = await work;
    if (value != null && value !== false && !(value instanceof Error)) {
      if (cache.size >= 256) cache.delete(cache.keys().next().value);
      cache.set(key, { value, at: Date.now() });
    }
    return value;
  } finally {
    pending.delete(key);
  }
}

module.exports = { cpblFetch, cpblCached };
