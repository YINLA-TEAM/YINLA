const { RESTJSONErrorCodes } = require("discord.js");
const { getOrCreateWeatherAlertSummary } = require("./weatherAlertSummaryCache");
const { isValidSummary } = require("./weatherAlertSummary");
const { logWeatherAlertAiSummary } = require("./weatherAlertAiLog");
const { buildWeatherAlertMessages, parseWeatherAlerts } = require("../utils/weatherAlert");
const { forEachSubscription } = require("./notificationJob");

// Share failed attempts too, so one outage cannot trigger a request per guild.
function weatherDelivery(client, source, {
  summarize = getOrCreateWeatherAlertSummary,
  log = logWeatherAlertAiSummary,
} = {}) {
  const requests = new Map();
  const logged = new Set();
  return async function deliver(alert, enabled, send) {
    if (enabled && !requests.has(alert)) {
      const request = Promise.resolve().then(() => summarize(alert)).catch(() => {
        console.warn("[weather] AI unavailable, using official alert");
        return null;
      });
      requests.set(alert, request);
    }
    const result = enabled ? await requests.get(alert) : null;
    const summary = isValidSummary(result?.summary) ? result.summary : null;
    for (const message of buildWeatherAlertMessages(alert, summary)) {
      await send(message);
    }
    if (summary && !result.cacheHit && !logged.has(alert)) {
      logged.add(alert);
      try {
        await log(client, { alert, summary, source });
      } catch {
        console.warn("[weather] AI log failed");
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
    let changed = confirmed.size !== previous.length;
    for (const [key, alert] of alerts) {
      if (confirmed.has(key)) continue;
      signal.throwIfAborted();
      try {
        await deliver(alert, row.AiSummaryEnabled === true, target.send);
      } catch (error) {
        // Only an explicit payload rejection is specific to this alert.
        if (error?.code !== RESTJSONErrorCodes.InvalidFormBodyOrContentType) throw error;
        console.warn("[weather] Alert payload rejected, leaving it unconfirmed");
        continue;
      }
      confirmed.add(key);
      // A failed send of a later alert must not replay completed ones.
      await target.save({ LastAlertSignatures: [...confirmed] });
      changed = false;
    }
    // Only a valid feed may retire stale signatures (including all-clear).
    if (changed) await target.save({ LastAlertSignatures: [...confirmed] });
  });
}

module.exports = { pushWeatherAlerts, weatherDelivery };
