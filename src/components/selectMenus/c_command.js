const { EmbedBuilder, MessageFlags } = require("discord.js");

module.exports = {
  data: {
    name: `common`,
  },
  async execute(interaction, client) {
    const embed1 = new EmbedBuilder()
      .setTitle(`🔎｜DC相關資訊查詢功能`)
      .setAuthor({
        name: `YINLA`,
        iconURL: client.user.displayAvatarURL(),
      })
      .setDescription(`請輸入以下指令`)
      .addFields([
        {
          name: `\`/server-info\``,
          value: `> 查詢伺服器資訊`,
        },
        {
          name: `\`/user-info\``,
          value: `> 查詢個人簡介`,
        },
      ]);

    const embed2 = new EmbedBuilder()
      .setTitle(`🤖️｜機器人相關`)
      .setAuthor({
        name: `YINLA`,
        iconURL: client.user.displayAvatarURL(),
      })
      .setDescription(`請輸入以下指令`)
      .addFields([
        {
          name: `\`/bot-info\``,
          value: `> 查詢機器人狀態`,
        },
      ]);

    const embed3 = new EmbedBuilder()
      .setTitle(`📨｜邀請機器人`)
      .setAuthor({
        name: `YINLA`,
        iconURL: client.user.displayAvatarURL(),
      })
      .setDescription(`使用 \`/邀請我\` 取得邀請連結，將機器人加入你的伺服器`);

    const embed4 = new EmbedBuilder()
      .setTitle(`📋｜回報問題`)
      .setAuthor({
        name: `YINLA`,
        iconURL: client.user.displayAvatarURL(),
      })
      .setDescription(
        `使用 \`/回報問題\` 開啟表單，送交機器人維護者。請勿填寫私人訊息、密碼或金鑰。`
      );

    if (interaction.values?.[0] === "search") {
      return interaction.reply({
        embeds: [embed1],
        flags: MessageFlags.Ephemeral,
      });
    }
    if (interaction.values?.[0] === "bot") {
      return interaction.reply({
        embeds: [embed2],
        flags: MessageFlags.Ephemeral,
      });
    }
    if (interaction.values?.[0] === "invite") {
      return interaction.reply({
        embeds: [embed3],
        flags: MessageFlags.Ephemeral,
      });
    }
    if (interaction.values?.[0] === "report") {
      return interaction.reply({
        embeds: [embed4],
        flags: MessageFlags.Ephemeral,
      });
    }
    return interaction.reply({
      content: "此選項已失效，請重新使用 `/help`。",
      flags: MessageFlags.Ephemeral,
    });
  },
};
