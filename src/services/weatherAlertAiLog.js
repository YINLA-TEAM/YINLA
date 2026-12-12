const { EmbedBuilder } = require("discord.js");

// Log only the public alert and summary. Never identify subscriber guilds or channels.
function buildWeatherAlertAiLogEmbed({ alert, summary, source }) {
  return new EmbedBuilder()
    .setColor("Blurple")
    .setTitle("🤖 天氣警特報 AI 摘要紀錄")
    .addFields(
      { name: "來源", value: source, inline: true },
      {
        name: "警特報類型與影響區域",
        value: `${alert.type}\n${alert.locations.join("、") || "未提供"}`.slice(0, 1024),
      },
      { name: "CWA 原始內容", value: (alert.content || "未提供").slice(0, 1024) },
      { name: "AI 摘要", value: summary.slice(0, 1024) }
    )
    .setTimestamp();
}

async function logWeatherAlertAiSummary(client, payload) {
  if (payload.cacheHit) return true;
  const logChannelId = process.env.log_channel || process.env.logs_channel;
  if (!logChannelId) return false;
  const channel = await client.channels.fetch(logChannelId);
  if (!channel?.isTextBased()) return false;
  await channel.send({
    embeds: [buildWeatherAlertAiLogEmbed(payload)],
    allowedMentions: { parse: [] },
  });
  return true;
}

module.exports = { buildWeatherAlertAiLogEmbed, logWeatherAlertAiSummary };
