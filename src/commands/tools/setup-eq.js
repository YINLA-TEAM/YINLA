const { withGuildLock, authorize } = require("../../utils/setup");
const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  ChannelType,
  MessageFlags,
} = require("discord.js");
const eqSchema = require("../../Model/eqChannel");

module.exports = {
  data: new SlashCommandBuilder()
    .setName(`setup-eqchannel`)
    .setNameLocalizations({
      "zh-TW": "設定地震報告推播",
    })
    .setDescription("設定 地震報告推播頻道 (一個伺服器限一個頻道)")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addChannelOption((option) =>
      option
        .setName("channel")
        .setNameLocalizations({
          "zh-TW": "頻道",
        })
        .setDescription("選擇頻道推播 (如果要移除推播請任意填入一個頻道)")
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName("setup-remove")
        .setNameLocalizations({
          "zh-TW": "建立或移除",
        })
        .setDescription(
          "如果要建立在新的頻道，請先移除再建立(一個伺服器限一個頻道)"
        )
        .setRequired(true)
        .addChoices(
          { name: "建立", value: "建立" },
          { name: "移除", value: "移除" }
        )
    ),

  execute: withGuildLock(async (interaction) => {
    const { options } = interaction;

    const eqChannel = options.getChannel("channel");

    const action = options.getString("setup-remove");
    if (!await authorize(interaction, eqChannel, action === "移除")) return;
    if (!["建立", "移除"].includes(action)) throw new Error("Invalid settings action");
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const data = await eqSchema.findOne({ Guild: interaction.guild.id });

    if (!data && action === "建立") {
      await eqSchema.create({
        Guild: interaction.guild.id,
        Channel: eqChannel.id,
      });
      const success_create_eq_msg = new EmbedBuilder()
        .setTitle(`✅ 成功設定 **地震報告推播**`)
        .setColor(`Green`);

      await interaction.editReply({
        embeds: [success_create_eq_msg],
      });
    } else if (action === "建立") {
      const err_create_eq_msg = new EmbedBuilder()
        .setTitle(`❌ 請確認是否有設定過推播頻道`)
        .setColor(`Red`);

      await interaction.editReply({
        embeds: [err_create_eq_msg],
      });
    } else if (action === "移除") {
      await eqSchema.deleteMany({
        Guild: interaction.guild.id,
      });
      const rm_eq_msg = new EmbedBuilder()
        .setTitle(`✅ 成功移除推播頻道`)
        .setColor(`Green`);

      await interaction.editReply({
        embeds: [rm_eq_msg],
      });
    } else {
      const err_EQ = new EmbedBuilder()
        .setTitle(`⚠️ 發生錯誤`)
        .setColor(`Red`);

      await interaction.editReply({
        embeds: [err_EQ],
      });
    }
  }),
};
