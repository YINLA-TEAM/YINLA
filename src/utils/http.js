const axios = require("axios");

const MAX_BYTES = 4 * 1024 * 1024;
const api = axios.create({
  timeout: 8000, maxContentLength: MAX_BYTES, maxBodyLength: MAX_BYTES,
  maxRedirects: 0,
});
api.interceptors.request.use((config) => {
  const timeout = AbortSignal.timeout(10000);
  config.signal = config.signal ? AbortSignal.any([config.signal, timeout]) : timeout;
  return config;
});

// Limit decoded bytes, including bodies without a Content-Length.
async function request(url, options = {}, maxBytes = MAX_BYTES, timeoutMs = 8000) {
  const deadline = AbortSignal.timeout(timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  const res = await fetch(url, { ...options, redirect: "error", signal });
  if (!res.ok || !res.body) {
    await res.body?.cancel();
    const error = new Error("Provider request failed");
    error.status = res.status;
    error.retryAfter = res.headers.get("retry-after");
    throw error;
  }
  let total = 0;
  const chunks = [];
  for await (const part of res.body) {
    total += part.length;
    if (total > maxBytes) throw new RangeError("Provider body too large");
    chunks.push(part);
  }
  const data = Buffer.concat(chunks).toString("utf8");
  return { text: () => data, json: () => JSON.parse(data) };
}

module.exports = { api, request };
