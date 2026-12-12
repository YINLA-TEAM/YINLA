const { buildVersion } = require("../../utils/buildVersion");
const {
  SlashCommandBuilder,
  EmbedBuilder,
  MessageFlags,
} = require("discord.js");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("bot-info")
    .setNameLocalizations({
      "zh-TW": "機器人資訊",
    })
    .setDescription("查看機器人狀態"),

  async execute(interaction, client) {
    function msToHMS(ms) {
      let seconds = ms / 1000;
      const hours = parseInt(seconds / 3600);
      seconds = seconds % 3600;
      const minutes = parseInt(seconds / 60);
      seconds = seconds % 60;
      return `${hours}:${minutes}:${~~seconds}`;
    }

    const acknowledgment = await interaction.deferReply({
      withResponse: true,
      flags: MessageFlags.Ephemeral,
    });

    const botInfoEmbed = new EmbedBuilder()
      .setAuthor({
        name: `YINLA ${buildVersion()}`,
      })
      .setTitle("機器人狀態")
      .setThumbnail(client.user.displayAvatarURL())
      .setColor("Random")
      .addFields([
        {
          name: `開機時間`,
          value: msToHMS(client.uptime),
          inline: true,
        },
        {
          name: `WebSocket 延遲`,
          value: `${client.ws.ping} ms`,
          inline: true,
        },
        {
          name: `機器人延遲`,
          value: `${(acknowledgment?.resource?.message?.createdTimestamp ?? Date.now()) -
            interaction.createdTimestamp
            } ms`,
          inline: true,
        },
        {
          name: `使用者數量`,
          value: `${client.guilds.cache.reduce(
            (total, guild) => total + guild.memberCount,
            0,
          )} 人`,
          inline: true,
        },
        {
          name: `伺服器數量`,
          value: `${client.guilds.cache.size} 個`,
          inline: true,
        },
      ]);
    await interaction.editReply({
      embeds: [botInfoEmbed],
    });
  },
};
