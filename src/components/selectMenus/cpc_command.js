const { CPC_LOGO } = require("../../services/cpcPrice");
const { EmbedBuilder, MessageFlags } = require("discord.js");

module.exports = {
  data: {
    name: `cpc`,
  },
  async execute(interaction, client) {
    const embed1 = new EmbedBuilder()
      .setTitle(`💰｜中油油價`)
      .setAuthor({
        name: `YINLA`,
        iconURL: client.user.displayAvatarURL(),
      })
      .setThumbnail(CPC_LOGO)
      .setDescription(`查詢台灣中油公布的各類油品價格與實施日期。`);

    if (interaction.values?.[0] === `oilPrice`) {
      return interaction.reply({
        embeds: [embed1],
        flags: MessageFlags.Ephemeral,
      });
    }
    return interaction.reply({
      content: "此選項已失效，請重新使用 `/help`。",
      flags: MessageFlags.Ephemeral,
    });
  },
};
