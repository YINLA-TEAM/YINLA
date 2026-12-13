const { RESTJSONErrorCodes } = require("discord.js");
const summaryCache = require("./weatherAlertSummaryCache");
const { WeatherAiError } = require("./weatherAlertAiError");
const { AI_TIMEOUT_MS, isValidSummary } = require("./weatherAlertSummary");
const { logWeatherAlertAiSummary } = require("./weatherAlertAiLog");
const { buildWeatherAlertMessages, parseWeatherAlerts } = require("../utils/weatherAlert");
const { forEachSubscription } = require("./notificationJob");

// Share failed attempts too, so one outage cannot trigger a request per guild.
function weatherDelivery(client, source, {
  summarize = summaryCache.getOrCreateWeatherAlertSummary,
  log = logWeatherAlertAiSummary,
  deadline,
} = {}) {
  const requests = new Map();
  const logged = new Set();
  const errorSource = source === "/weather_alert" ? "weather_alert_ai" : "WEAA_AI";
  function report(error) {
    const safe = error instanceof WeatherAiError ? error : new WeatherAiError("AI_PROVIDER");
    console.warn("[weather]", safe.code, safe.status ?? "—");
    void Promise.resolve().then(() => client?.sendErrorLog?.(safe, null, errorSource))
      .catch(() => console.warn("[weather] AI error log failed"));
  }

  // Bound the entire batch, including disk I/O and providers that ignore cancellation.
  let expired;
  async function requestSummary(alert) {
    deadline ??= AbortSignal.timeout(AI_TIMEOUT_MS);
    if (deadline.aborted) return null;
    expired ??= new Promise((resolve) => {
      deadline.addEventListener("abort", () => resolve(null), { once: true });
    });
    try {
      const result = await Promise.race([summarize(alert, deadline), expired]);
      if (deadline.aborted) throw new WeatherAiError("AI_TIMEOUT");
      if (result?.failure) report(result.failure);
      return result;
    } catch (error) {
      report(error);
      return null;
    }
  }

  return async function deliver(alert, enabled, send, start = 0) {
    // The optional summary belongs only to the first segment.
    enabled = enabled && start === 0;
    if (enabled && !requests.has(alert)) {
      requests.set(alert, requestSummary(alert));
    }
    const result = enabled ? await requests.get(alert) : null;
    const summary = isValidSummary(result?.summary) ? result.summary : null;
    const messages = buildWeatherAlertMessages(alert, summary);
    // An out-of-range cursor cannot prove completion. Prefer replay to silent loss.
    if (start >= messages.length) start = 0;
    for (let index = start; index < messages.length; index++) {
      await send(messages[index], index, messages.length);
      if (index === 0 && summary && !result.cacheHit && !logged.has(alert)) {
        logged.add(alert);
        // Best effort only. Neither a slow log nor a synchronous throw may stall delivery.
        void Promise.resolve()
          .then(() => log(client, { alert, summary, source }))
          .catch(() => console.warn("[weather] AI log failed"));
      }
    }
  };
}

async function pushWeatherAlerts(client, model, signal, rows, options) {
  const { alerts, incomplete } = parseWeatherAlerts(rows);
  if (incomplete) console.warn("[weather] Partial feed, preserving earlier checkpoints");
  const deliver = weatherDelivery(client, "排程推播", options);

  await forEachSubscription(client, model, signal, async (row, target) => {
    const previous = row.LastAlertSignatures ?? [];
    const confirmed = new Set(previous.filter((key) => incomplete || alerts.has(key)));
    const saved = row.AlertSegments ?? [];
    const pending = new Map();
    for (const { signature, nextSegment } of saved) {
      if (!confirmed.has(signature) && (incomplete || alerts.has(signature)) &&
          Number.isSafeInteger(nextSegment) && nextSegment > 0) {
        pending.set(signature, nextSegment);
      }
    }

    // Promote the final segment and remove its cursor in the same document write.
    const save = () => target.save({
      LastAlertSignatures: [...confirmed],
      AlertSegments: Array.from(pending, ([signature, nextSegment]) => ({ signature, nextSegment })),
    });
    if (confirmed.size !== previous.length || pending.size !== saved.length) await save();

    for (const [key, alert] of alerts) {
      if (confirmed.has(key)) continue;
      signal.throwIfAborted();
      try {
        await deliver(alert, row.AiSummaryEnabled === true, async (message, index, count) => {
          await target.send(message);
          if (index + 1 === count) {
            confirmed.add(key);
            pending.delete(key);
          } else {
            pending.set(key, index + 1);
          }
          await save();
        }, pending.get(key) ?? 0);
      } catch (error) {
        // Only an explicit payload rejection is specific to this alert.
        if (error?.code !== RESTJSONErrorCodes.InvalidFormBodyOrContentType) throw error;
        console.warn("[weather] Alert payload rejected, leaving it unconfirmed");
      }
    }
  }, ["AiSummaryEnabled", "DeliveryVersion"], "WEAA");
}

module.exports = { pushWeatherAlerts, weatherDelivery };
