const { EmbedBuilder } = require("discord.js");
const axios = require("axios");

const CWA_WEATHER_ALERT_URL =
  "https://opendata.cwa.gov.tw/api/v1/rest/datastore/W-C0033-002";
const CWA_ICON_URL =
  "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a9/ROC_Central_Weather_Bureau.svg/1920px-ROC_Central_Weather_Bureau.svg.png";

function truncate(value, maxLength) {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength - 1)}…`;
}

async function fetchWeatherAlerts(signal) {
  const response = await axios.get(CWA_WEATHER_ALERT_URL, {
    params: { Authorization: process.env.cwa_key },
    signal: AbortSignal.any([AbortSignal.timeout(10000), ...(signal ? [signal] : [])]),
    maxRedirects: 0,
    maxContentLength: 2 * 1024 * 1024,
  });
  return readWeatherAlerts(response.data);
}

function readWeatherAlerts(data) {
  const rows = data?.records?.record;
  // An invalid response must not masquerade as a successful all-clear.
  if (!Array.isArray(rows) || rows.length > 100 || data.success === false || data.success === "false") {
    throw new Error("Invalid weather alert feed");
  }
  return rows;
}

function toUnixTimestamp(value) {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : Math.floor(time / 1000);
}

function normaliseWeatherAlert(record) {
  const info = record?.datasetInfo ?? {};
  const hazards = record?.hazardConditions?.hazards?.hazard;
  const locations = new Set();
  for (const hazard of Array.isArray(hazards) ? hazards : []) {
    const areas = hazard?.info?.affectedAreas?.location;
    for (const area of Array.isArray(areas) ? areas : []) {
      if (typeof area?.locationName === "string" && area.locationName.trim()) {
        locations.add(area.locationName);
      }
    }
  }
  const text = record?.contents?.content?.contentText;
  const content = typeof text === "string" ? text.trim() : "";
  const type = typeof info.datasetDescription === "string" && info.datasetDescription.trim();
  if ((!type && !content) || content.length > 32768 || (text != null && typeof text !== "string")) {
    throw new Error("Malformed weather alert");
  }
  const dateOrNull = (value) => typeof value === "string" && toUnixTimestamp(value) !== null
    ? value : null;
  return {
    type: type || "天氣警特報",
    issueTime: dateOrNull(info.issueTime),
    startTime: dateOrNull(info.validTime?.startTime),
    endTime: dateOrNull(info.validTime?.endTime),
    locations: [...locations],
    content,
  };
}

function parseWeatherAlerts(rows) {
  const alerts = new Map();
  let incomplete = false;
  for (const record of rows) {
    try {
      const alert = normaliseWeatherAlert(record);
      alerts.set(getWeatherAlertSignature(alert), alert);
    } catch {
      incomplete = true;
    }
  }
  if (incomplete && !alerts.size) throw new Error("Malformed weather alert feed");
  return { alerts, incomplete };
}

function getWeatherAlertSignature(alert) {
  return [
    alert.type,
    alert.issueTime,
    alert.startTime,
    alert.endTime,
    alert.locations.join(","),
    alert.content,
  ].join("|");
}

function buildWeatherAlertEmbed(alert, summary = null) {
  const startTimestamp = toUnixTimestamp(alert.startTime);
  const endTimestamp = toUnixTimestamp(alert.endTime);
  const issueDate = alert.issueTime ? new Date(alert.issueTime) : new Date();
  const official = alert.content || "中央氣象署未提供警報內容。";
  const description = summary
    ? `**AI 摘要**\n${summary}\n\n**中央氣象署原始內容**\n${official}`
    : official;

  const fields = [
    {
      name: "影響區域",
      value: alert.locations.length
        ? truncate(alert.locations.map((location) => `**${location}**`).join("、"), 1024)
        : "未提供",
    },
  ];
  if (startTimestamp) {
    fields.push({
      name: "開始時間",
      value: `<t:${startTimestamp}:F>\n__(<t:${startTimestamp}:R>)__`,
      inline: true,
    });
  }
  if (endTimestamp) {
    fields.push({
      name: "結束時間",
      value: `<t:${endTimestamp}:F>\n__(<t:${endTimestamp}:R>)__`,
      inline: true,
    });
  }

  return new EmbedBuilder()
    .setAuthor({
      name: "天氣警特報",
      iconURL:
        "https://cdn.discordapp.com/emojis/1134845181141725364.webp?size=96&quality=lossless",
    })
    .setTitle(truncate(alert.type, 256))
    .setColor("Red")
    .setDescription(description)
    .addFields(fields)
    .setFooter({ text: `交通部中央氣象署 • ${summary == null ? "CWA原始訊息" : `AI 摘要，僅供參考`}`, iconURL: CWA_ICON_URL })
    .setTimestamp(Number.isNaN(issueDate.getTime()) ? new Date() : issueDate);
}

function buildWeatherAlertMessages(alert, summary = null) {
  // Ensure summaries never displace official text. Keep UTF-16 pairs intact.
  if (typeof summary !== "string" || !summary.trim() || summary.length > 200) summary = null;
  let remaining = alert.content;
  const messages = [];
  do {
    // Reserve the first segment's summary space even on a provider outage.
    let size = messages.length === 0 ? 3800 : 4096;
    if (/[\uD800-\uDBFF]/.test(remaining.charAt(size - 1))) size--;
    const part = { ...alert, content: remaining.slice(0, size) };
    messages.push({ embeds: [buildWeatherAlertEmbed(part, summary)], allowedMentions: { parse: [] } });
    summary = null;
    remaining = remaining.slice(size);
  } while (remaining);
  return messages;
}

module.exports = {
  buildWeatherAlertMessages,
  readWeatherAlerts,
  parseWeatherAlerts,
  buildWeatherAlertEmbed,
  fetchWeatherAlerts,
  getWeatherAlertSignature,
  normaliseWeatherAlert,
};
