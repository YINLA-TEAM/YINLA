const { withGuildLock, authorize } = require("../../utils/setup");
const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  ChannelType,
  MessageFlags,
} = require("discord.js");
const cpcSchema = require("../../Model/cpcChannel");

module.exports = {
  data: new SlashCommandBuilder()
    .setName(`setup-cpcchannel`)
    .setNameLocalizations({
      "zh-TW": "設定中油油價推播",
    })
    .setDescription("設定 中油油價推播頻道(一個伺服器限一個頻道)")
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

    const cpcChannel = options.getChannel("channel");

    const action = options.getString("setup-remove");
    if (!await authorize(interaction, cpcChannel, action === "移除")) return;
    if (!["建立", "移除"].includes(action)) throw new Error("Invalid settings action");
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const data = await cpcSchema.findOne({ Guild: interaction.guild.id });

    if (!data && action === "建立") {
      await cpcSchema.create({
        Guild: interaction.guild.id,
        Channel: cpcChannel.id,
      });
      const success_create_cpc_msg = new EmbedBuilder()
        .setTitle(`✅ 成功設定 **中油油價推播**`)
        .setDescription(`中油的油價推播會在每週日的中午12點後推送`)
        .setColor(`Green`);

      await interaction.editReply({
        embeds: [success_create_cpc_msg],
      });
    } else if (action === "建立") {
      const err_create_cpc_msg = new EmbedBuilder()
        .setTitle(`❌ 請確認是否有設定過推播頻道`)
        .setColor(`Red`);

      await interaction.editReply({
        embeds: [err_create_cpc_msg],
      });
    } else if (action === "移除") {
      await cpcSchema.deleteMany({
        Guild: interaction.guild.id,
      });
      const rm_cpc_msg = new EmbedBuilder()
        .setTitle(`✅ 成功移除 **中油油價推播**`)
        .setColor(`Green`);

      await interaction.editReply({
        embeds: [rm_cpc_msg],
      });
    }
  }),
};
