const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require("discord.js");
const axios = require("axios");
const { scheduleNotification, deliverLatest } = require("./notificationJob");

const REPORT_COLORS = new Map([
  ["綠色", "Green"], ["黃色", "Yellow"], ["橙色", "Orange"], ["紅色", "Red"],
]);

async function fetchEarthquake(dataset, signal) {
  if (!["E-A0015-001", "E-A0016-001"].includes(dataset)) {
    throw new Error("Unknown earthquake feed");
  }
  const response = await axios.get(
    `https://opendata.cwa.gov.tw/api/v1/rest/datastore/${dataset}`,
    {
      params: { Authorization: process.env.cwa_key },
      maxRedirects: 0,
      maxContentLength: 4 * 1024 * 1024,
      signal: AbortSignal.any([AbortSignal.timeout(10000), ...(signal ? [signal] : [])]),
    }
  );
  const records = response.data?.records?.Earthquake;
  if (!Array.isArray(records) || !records[0]) throw new Error("Missing earthquake report");
  return records[0];
}

function depthLabel(value) {
  if (value <= 30) return ["🔴", "極淺層"];
  if (value <= 70) return ["🟠", "淺層"];
  if (value <= 300) return ["🟡", "中層"];
  return ["🟢", "深層"];
}

function magnitudeLabel(value) {
  if (value < 2) return ["⚪", "極微"];
  if (value < 4) return ["⚪", "微小"];
  if (value < 5) return ["🟢", "輕微"];
  if (value < 6) return ["🟡", "中強"];
  if (value < 7) return ["🔴", "強烈"];
  if (value < 8) return ["🟣", "重大"];
  return ["🟤", "極大"];
}

function buildEarthquakeMessage(report) {
  const info = report?.EarthquakeInfo;
  const number = String(report?.EarthquakeNo);
  const magnitude = info?.EarthquakeMagnitude?.MagnitudeValue;
  const depth = info?.FocalDepth;
  const location = info?.Epicenter?.Location;
  const origin = info?.OriginTime;
  if (!/^\d{1,10}$/.test(number) ||
      !/^\d{1,2}(\.\d{1,2})?$/.test(String(magnitude)) ||
      !/^\d{1,4}(\.\d{1,3})?$/.test(String(depth)) ||
      typeof location !== "string" || !location.trim() || location.length > 1024 ||
      typeof origin !== "string" || typeof report.ReportContent !== "string" ||
      !report.ReportContent.trim() || report.ReportContent.length > 4096) {
    throw new Error("Invalid earthquake report");
  }

  // CWA also publishes local times without an offset. Never use the host timezone.
  const local = origin.trim().replace(" ", "T");
  const time = new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(local) ? local : local + "+08:00");
  if (!Number.isFinite(time.getTime())) throw new Error("Invalid earthquake time");
  const timestamp = Math.floor(time.getTime() / 1000);
  const code = new Date(time.getTime() + 8 * 3600_000).toISOString().slice(0, 19).replace(/\D/g, "");
  const small = Number(number) % 1000 === 0;
  const imageId = (small ? "L" + code : code.slice(4, 12)) +
    Math.round(Number(magnitude) * 10) + (small ? "" : number.slice(3));
  const image = `https://www.cwa.gov.tw/Data/earthquake/img/EC${imageId}_H.png`;
  const page = `https://www.cwa.gov.tw/V8/C/E/EQ/EQ${number}-${code.slice(4, 8)}-${code.slice(8)}.html`;
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setEmoji("📰").setLabel("地震報告").setStyle(ButtonStyle.Link).setURL(page)
  );
  const web = typeof report.Web === "string" && report.Web.length <= 512
    ? URL.parse(report.Web) : null;
  if (web && web.href.length <= 512 && web.protocol === "https:" && !web.username && !web.password &&
      !web.port && (web.hostname === "cwa.gov.tw" || web.hostname.endsWith(".cwa.gov.tw"))) {
    buttons.addComponents(
      new ButtonBuilder().setEmoji("📡").setLabel("地震測報中心").setStyle(ButtonStyle.Link).setURL(web.href)
    );
  }

  const [depthIcon, depthText] = depthLabel(depth);
  const [magnitudeIcon, magnitudeText] = magnitudeLabel(magnitude);
  const embed = new EmbedBuilder()
    .setAuthor({ name: "地震報告", iconURL: "https://i.imgur.com/SPU2Os0.png" })
    .setDescription(report.ReportContent)
    .setColor(REPORT_COLORS.get(report.ReportColor) ?? "Grey")
    // Direct reference: image availability must never delay the official text
    // or cause a previous event's attachment to appear in this report.
    .setImage(image)
    .addFields(
      { name: "編號", value: small ? "無（小區域有感地震）" : number, inline: true },
      { name: "發生時間", value: `<t:${timestamp}:D>\n<t:${timestamp}:T>\n__(<t:${timestamp}:R>)__`, inline: true },
      { name: "震央", value: location, inline: true },
      { name: "規模", value: `\`${magnitudeIcon}\` 芮氏 **${magnitude}**\n  \`(${magnitudeText})\``, inline: true },
      { name: "深度", value: `\`${depthIcon}\` **${depth}** 公里\n  \`(${depthText})\``, inline: true }
    )
    .setFooter({
      text: "交通部中央氣象署",
      iconURL: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a9/ROC_Central_Weather_Bureau.svg/1920px-ROC_Central_Weather_Bureau.svg.png",
    })
    .setTimestamp(time);

  const areas = report.Intensity?.ShakingArea;
  for (const area of Array.isArray(areas) ? areas : []) {
    if (!area || area.InfoStatus) continue;
    const { AreaDesc: name, CountyName: value } = area;
    if (typeof name !== "string" || !name.trim() || name.length > 256 ||
        typeof value !== "string" || !value.trim() || value.length > 1024) continue;
    if (embed.data.fields.length >= 24 || embed.length + name.length + value.length > 5950) {
      embed.addFields({ name: "其他地區震度", value: "請參閱中央氣象署地震報告" });
      break;
    }
    embed.addFields({ name, value });
  }

  return { embeds: [embed], components: [buttons], allowedMentions: { parse: [] } };
}

function earthquakeJob(dataset, field) {
  return {
    name: "clientReady",
    once: true,
    execute(client) {
      if (!process.env.cwa_key?.trim()) return;
      const model = require("../Model/eqChannel");
      return scheduleNotification(client, {
        name: dataset,
        cronTime: "*/15 * * * * *",
        async run(signal) {
          const report = await fetchEarthquake(dataset, signal);
          const message = buildEarthquakeMessage(report);
          await deliverLatest(client, model, signal, field, report.ReportContent, message);
        },
      });
    },
  };
}

module.exports = { earthquakeJob, fetchEarthquake, buildEarthquakeMessage };
