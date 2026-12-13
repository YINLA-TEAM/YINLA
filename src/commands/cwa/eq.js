const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { fetchEarthquake, buildEarthquakeMessage } = require("../../services/earthquakeReport");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("earthquake_report")
    .setNameLocalizations({
      "zh-TW": "地震報告",
    })
    .setDescription("檢視 地震報告")
    .addStringOption((option) =>
      option
        .setName("type")
        .setNameLocalizations({
          "zh-TW": "類型",
        })
        .setDescription("有編號 or 無編號")
        .setRequired(true)
        .addChoices(
          { name: "有編號", value: "有編號" },
          { name: "無編號", value: "無編號" }
        )
    ),

  async execute(interaction) {
    await interaction.deferReply({
      withResponse: true,
      flags: MessageFlags.Ephemeral,
    });
    let message;
    try {
      const dataset = interaction.options.getString("type") === "無編號" ? "E-A0016-001" : "E-A0015-001";
      message = buildEarthquakeMessage(await fetchEarthquake(dataset));
    } catch (error) {
      void interaction.client?.sendErrorLog?.(error, interaction);
      message = { content: "發生錯誤，請稍後再試。" };
    }
    await interaction.editReply(message);
  },
};
