const { createHash } = require("crypto");
const fs = require("node:fs/promises");
const path = require("path");
const {
  getWeatherAlertAiModel,
  getLiteLLMProxyBaseUrl,
  summarizeWeatherAlert,
  isValidSummary,
} = require("./weatherAlertSummary");
const { getWeatherAlertSignature } = require("../utils/weatherAlert");

const { WeatherAiError } = require("./weatherAlertAiError");
const failedUntil = new Map();
const MAX_ENTRIES = 256;
let providerBlockedUntil = 0;
const inFlightSummaries = new Map();
const DEFAULT_CACHE_PATH = path.resolve(
  __dirname,
  "../data/weatherAlertSummaries.json"
);
let cacheData = null;
let cacheLoadPromise = null;
let writeQueue = Promise.resolve();

function getCachePath() {
  const configuredPath = process.env.WEATHER_ALERT_AI_CACHE_PATH;
  return configuredPath
    ? path.resolve(process.cwd(), configuredPath)
    : DEFAULT_CACHE_PATH;
}

async function loadCache() {
  if (cacheData) return cacheData;
  if (cacheLoadPromise) return cacheLoadPromise;

  cacheLoadPromise = (async () => {
    try {
      if ((await fs.stat(getCachePath())).size > 2 * 1024 * 1024) {
        throw new Error("AI cache exceeds limit");
      }
      const parsed = JSON.parse(await fs.readFile(getCachePath(), "utf8"));
      if ((parsed?.version != null && parsed.version !== 1) || !parsed?.summaries ||
          typeof parsed.summaries !== "object" || Array.isArray(parsed.summaries)) {
        throw new WeatherAiError("AI_CACHE_READ");
      }
      cacheData = Object.fromEntries(Object.entries(parsed.summaries).slice(-MAX_ENTRIES));
    } catch (error) {
      if (error.code !== "ENOENT") {
        throw new WeatherAiError("AI_CACHE_READ");
      }
      cacheData = {};
    }
    return cacheData;
  })().finally(() => { cacheLoadPromise = null; });
  return cacheLoadPromise;
}

async function saveCache() {
  const cachePath = getCachePath();
  const tempPath = `${cachePath}.${process.pid}.tmp`;
  const write = writeQueue.then(async () => {
    await fs.mkdir(path.dirname(cachePath), { recursive: true });
    await fs.writeFile(
      tempPath,
      `${JSON.stringify({ version: 1, summaries: cacheData }, null, 2)}\n`,
      "utf8"
    );
    await fs.rename(tempPath, cachePath);
  });
  writeQueue = write.catch(() => {});
  return write;
}

function getWeatherAlertCacheKey(alert) {
  const model = getWeatherAlertAiModel();
  const cacheVersion = process.env.WEATHER_ALERT_AI_CACHE_VERSION ?? "1";
  const signature = `${cacheVersion}|${model}|${getWeatherAlertSignature(alert)}`;
  return {
    cacheVersion,
    key: createHash("sha256").update(signature).digest("hex"),
    model,
  };
}

async function getOrCreateWeatherAlertSummary(alert, signal) {
  const { cacheVersion, key, model } = getWeatherAlertCacheKey(alert);
  if (!model || !getLiteLLMProxyBaseUrl() || !process.env.LITELLM_API_KEY?.trim()) {
    return { summary: null, cacheHit: false, failure: new WeatherAiError("AI_CONFIG") };
  }
  const cache = await loadCache();
  const cached = cache[key];
  if (isValidSummary(cached?.summary)) {
    return { summary: cached.summary, cacheHit: true };
  }

  const pending = inFlightSummaries.get(key);
  if (pending) {
    return { summary: (await pending).summary, cacheHit: true };
  }

  if (signal?.aborted || inFlightSummaries.size >= 2 ||
      failedUntil.get(key) > Date.now() || providerBlockedUntil > Date.now()) {
    return { summary: null, cacheHit: false };
  }
  const generation = (async () => {
    let summary;
    try {
      summary = await summarizeWeatherAlert(alert, undefined, signal);
    } catch (error) {
      // Across manual queries and polls, never retry automatically or once per guild.
      const until = Date.now() + 60000;
      failedUntil.delete(key);
      if (failedUntil.size >= MAX_ENTRIES) failedUntil.delete(failedUntil.keys().next().value);
      failedUntil.set(key, until);
      if (["AI_AUTH", "AI_DENIED", "AI_MODEL", "AI_RATE_LIMIT"].includes(error.code)) {
        providerBlockedUntil = until;
      }
      throw error;
    }
    if (!summary) return { summary: null, cacheHit: false };

    const keys = Object.keys(cache);
    for (const old of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES + 1))) delete cache[old];
    cache[key] = {
      summary,
      model,
      cacheVersion,
      createdAt: new Date().toISOString(),
    };
    try {
      await saveCache();
    } catch {
      // Keep the validated entry in the same bounded cache even on a read-only volume.
      return { summary, cacheHit: false, failure: new WeatherAiError("AI_CACHE_WRITE") };
    }
    return { summary, cacheHit: false };
  })();

  inFlightSummaries.set(key, generation);
  try {
    return await generation;
  } finally {
    inFlightSummaries.delete(key);
  }
}

module.exports = { getOrCreateWeatherAlertSummary, getWeatherAlertCacheKey };
