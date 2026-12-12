const { EmbedBuilder, MessageFlags } = require("discord.js");

module.exports = {
  data: {
    name: `application`,
  },
  async execute(interaction, client) {
    const embed1 = new EmbedBuilder()
      .setTitle(`😎｜取得大頭貼`)
      .setAuthor({
        name: `YINLA`,
        iconURL: client.user.displayAvatarURL(),
      })
      .setDescription(
        `對使用者點擊 **右鍵(手機則長按)** 並點擊 應用程式 \n選取 \`取得大頭貼\`，結果只有你看得到。`
      );

    const embed2 = new EmbedBuilder()
      .setTitle(`🌐｜將訊息翻譯成 中/日/英/韓文`)
      .setAuthor({
        name: `YINLA`,
        iconURL: client.user.displayAvatarURL(),
      })
      .setDescription(
        `對**訊息**按右鍵（手機長按），在「應用程式」中選擇翻譯語言。文字會傳送到外部翻譯服務，請勿輸入敏感資料。結果只有你看得到。`
      );

    const embed3 = new EmbedBuilder()
      .setTitle(`🌐｜翻譯指令`)
      .setAuthor({
        name: `YINLA`,
        iconURL: client.user.displayAvatarURL(),
      })
      .setDescription(
        `使用 \`/翻譯\` 指令並選擇語言與輸入文字，即可將文字翻譯成指定語言。文字會傳送到外部翻譯服務，請勿輸入敏感資料。結果只有你看得到。`
      );

    if (interaction.values?.[0] === `avatar`) {
      return interaction.reply({
        embeds: [embed1],
        flags: MessageFlags.Ephemeral,
      });
    }
    if (interaction.values?.[0] === `translator`) {
      return interaction.reply({
        embeds: [embed2],
        flags: MessageFlags.Ephemeral,
      });
    }
    if (interaction.values?.[0] === `translator_cmd`) {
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
