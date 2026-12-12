const {
  SlashCommandBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
} = require("discord.js");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("report")
    .setNameLocalizations({
      "zh-TW": "回報問題",
    })
    .setDescription("回報問題給機器人維護者。請勿填寫個資、密碼或金鑰。"),

  async execute(interaction) {
    const modal = new ModalBuilder()
      .setCustomId("report")
      .setTitle("📋 回報問題給機器人維護者");

    const titleInput = new TextInputBuilder()
      .setCustomId("report-title")
      .setLabel("問題標題")
      .setPlaceholder("請簡短描述你遇到的問題")
      .setStyle(TextInputStyle.Short)
      .setMaxLength(100)
      .setRequired(true);

    const contentInput = new TextInputBuilder()
      .setCustomId("report-content")
      .setLabel("問題內容")
      .setPlaceholder("請描述重現步驟，勿填入私人訊息、個資、密碼或金鑰。")
      .setStyle(TextInputStyle.Paragraph)
      .setMaxLength(1000)
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder().addComponents(titleInput),
      new ActionRowBuilder().addComponents(contentInput)
    );

    await interaction.showModal(modal);
  },
};
