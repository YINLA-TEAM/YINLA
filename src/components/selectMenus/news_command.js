const { EmbedBuilder, MessageFlags } = require("discord.js");

module.exports = {
  data: {
    name: `news`,
  },
  async execute(interaction, client) {
    const embed1 = new EmbedBuilder()
      .setTitle(`💰｜中油油價`)
      .setAuthor({
        name: `YINLA`,
        iconURL: client.user.displayAvatarURL(),
      })
      .setDescription(
        `利用\`/設定中油油價推播\`指令來設定**推播頻道**並推播**中油油價資訊**\n(推送時間為每周日中午12:10)`
      );

    const embed2 = new EmbedBuilder()
      .setTitle(`🏚️｜地震報告`)
      .setAuthor({
        name: `YINLA`,
        iconURL: client.user.displayAvatarURL(),
      })
      .setDescription(
        `利用\`/設定地震報告推播\`指令來設定**推播頻道**並推播**地震報告**`
      );

    const embed3 = new EmbedBuilder()
      .setTitle(`👋｜歡迎訊息`)
      .setAuthor({
        name: `YINLA`,
        iconURL: client.user.displayAvatarURL(),
      })
      .setDescription(
        `利用\`/設定歡迎訊息\`指令來設定**歡迎頻道**，當有新成員加入時會自動發送**歡迎訊息**`
      );

    if (interaction.values?.[0] === `news_weather`) {
      return interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setTitle("🚨｜天氣警特報推播")
            .setDescription("使用 `/設定天氣警特報推播` 指定頻道。可選擇附加 AI 摘要，請以中央氣象署原文為準。"),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }
    if (interaction.values?.[0] === `news_oilPrice`) {
      return interaction.reply({
        embeds: [embed1],
        flags: MessageFlags.Ephemeral,
      });
    }
    if (interaction.values?.[0] === `news_eq`) {
      return interaction.reply({
        embeds: [embed2],
        flags: MessageFlags.Ephemeral,
      });
    }
    if (interaction.values?.[0] === `news_welcome`) {
      return interaction.reply({
        embeds: [embed3],
        flags: MessageFlags.Ephemeral,
      });
    }
    return interaction.reply({
      content: "此選項已失效，請重新使用 `/help`。",
      flags: MessageFlags.Ephemeral,
    });
  },
};
