const { EmbedBuilder, MessageFlags } = require("discord.js");

function reportField(value, limit) {
  if (typeof value !== "string" || !value.trim() || value.length > limit) return null;
  // Preserve readable text without allowing the submitter to close the code fence.
  return "```\n" + value.trim().replaceAll("`", "ˋ") + "\n```";
}

module.exports = {
  data: { name: "report" },
  async execute(interaction, client) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const title = reportField(interaction.fields.getTextInputValue("report-title"), 100);
    const content = reportField(interaction.fields.getTextInputValue("report-content"), 1000);
    if (!title || !content) {
      return interaction.editReply("請提供問題標題（100 字以內）和內容（1,000 字以內）。");
    }

    const channelId = process.env.report_channel || process.env.logs_channel;
    const channel = channelId && client.channels.cache.get(channelId);
    if (!channel?.isTextBased?.() || !channel.guildId || typeof channel.send !== "function") {
      return interaction.editReply({
        embeds: [new EmbedBuilder().setTitle("❌ 問題回報功能尚未設定")
          .setDescription("找不到回報頻道，請聯絡機器人維護者。").setColor("Red")],
      });
    }

    const report = new EmbedBuilder()
      .setTitle("📋 收到新的問題回報")
      .setColor("Yellow")
      .addFields({ name: "問題標題", value: title }, { name: "問題內容", value: content })
      .setTimestamp();
    try {
      await channel.send({ embeds: [report], allowedMentions: { parse: [] } });
    } catch {
      return interaction.editReply("問題回報傳送失敗，請稍後再試。");
    }
    return interaction.editReply({
      embeds: [new EmbedBuilder().setTitle("✅ 已成功送出你的問題回報")
        .setDescription("感謝你的回饋，機器人維護者會盡快查看！").setColor("Green")],
    });
  },
};
