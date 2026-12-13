const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { fetchCPCOilPrice, buildCPCMessage } = require("../../services/cpcPrice");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("cpc_oil")
    .setNameLocalizations({
      "zh-TW": "中油油價",
    })
    .setDescription("查詢 中油油價"),

  async execute(interaction) {
    await interaction.deferReply({
      withResponse: true,
      flags: MessageFlags.Ephemeral,
    });
    let message;
    try {
      message = buildCPCMessage(await fetchCPCOilPrice());
    } catch (error) {
      void interaction.client?.sendErrorLog?.(error, interaction);
      message = { content: "發生錯誤，請稍後再試。" };
    }
    await interaction.editReply(message);
  },
};
