const codes = new Set([
  "AI_CONFIG", "AI_AUTH", "AI_DENIED", "AI_MODEL", "AI_TIMEOUT", "AI_RATE_LIMIT",
  "AI_REQUEST", "AI_PROVIDER", "AI_TRUNCATED", "AI_MALFORMED", "AI_CACHE_READ", "AI_CACHE_WRITE",
]);

// Never attach an Axios error, provider message, request, response or filesystem path.
class WeatherAiError extends Error {
  constructor(code, status) {
    super("Weather summary unavailable");
    this.code = codes.has(code) ? code : "AI_PROVIDER";
    if (Number.isInteger(status) && status >= 100 && status < 600) this.status = status;
    Object.freeze(this);
  }
}

function providerFailure(error) {
  const status = error?.response?.status;
  const detail = error?.response?.data?.error;
  if (status === 401) return new WeatherAiError("AI_AUTH", status);
  if (status === 403) return new WeatherAiError("AI_DENIED", status);
  if (status === 429) return new WeatherAiError("AI_RATE_LIMIT", status);
  if (status === 408 || status === 504 || ["ECONNABORTED", "ERR_CANCELED", "ETIMEDOUT"].includes(error?.code)
      || error?.name === "TimeoutError") return new WeatherAiError("AI_TIMEOUT", status);
  if (detail?.param === "model" || detail?.code === "model_not_found" ||
      (typeof detail?.message === "string" && /invalid model|model .*not found|model does not exist/i.test(detail.message))) {
    return new WeatherAiError("AI_MODEL", status);
  }
  return new WeatherAiError(status >= 300 && status < 500 ? "AI_REQUEST" : "AI_PROVIDER", status);
}

module.exports = { WeatherAiError, providerFailure };
