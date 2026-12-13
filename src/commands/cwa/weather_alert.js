const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require("discord.js");
const { parseWeatherAlerts, fetchWeatherAlerts } = require("../../utils/weatherAlert");
const { weatherDelivery } = require("../../services/weatherAlertDelivery");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("weather_alert")
    .setNameLocalizations({
      "zh-TW": "天氣警報",
    })
    .setDescription("檢視 天氣警報"),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    let replied = false;
    async function send(message) {
      if (replied) return interaction.followUp({ ...message, flags: MessageFlags.Ephemeral });
      replied = true;
      await interaction.editReply(message);
    }
    let feed;
    try {
      feed = parseWeatherAlerts(await fetchWeatherAlerts());
    } catch (error) {
      void interaction.client?.sendErrorLog?.(error, interaction);
      return send({
        embeds: [
          new EmbedBuilder().setColor("Red").setTitle("發生錯誤")
            .setDescription("無法獲取天氣警報資料，請稍後再試。"),
        ],
      });
    }
    if (!feed.alerts.size) {
      return send({
        embeds: [new EmbedBuilder().setColor("Green").setTitle("目前沒有任何天氣警報")],
      });
    }

    let enabled = false;
    if (interaction.guild) {
      try {
        const weatherAlertChannelSchema = require("../../Model/weatherAlertChannel");
        const subscription = await weatherAlertChannelSchema.findOne({ Guild: interaction.guild.id });
        enabled = subscription?.AiSummaryEnabled === true;
      } catch (error) {
        void interaction.client?.sendErrorLog?.(error, interaction);
        console.warn("[weather] Settings unavailable, using official alerts");
      }
    }

    const deliver = weatherDelivery(interaction.client, "/weather_alert");
    for (const alert of feed.alerts.values()) {
      await deliver(alert, enabled, send);
    }
    if (feed.incomplete) {
      await send({ content: "部分警特報資料無法讀取，請以中央氣象署公告為準。" });
    }
  },
};
