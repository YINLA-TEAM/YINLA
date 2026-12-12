const { withGuildLock, authorize, assignable } = require("../../utils/setup");
const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  ChannelType,
  MessageFlags,
} = require("discord.js");
const welcomeSchema = require("../../Model/welcome");

module.exports = {
  data: new SlashCommandBuilder()
    .setName(`setup-welcome`)
    .setNameLocalizations({
      "zh-TW": "設定歡迎訊息",
      "zh-CN": "设定欢迎讯息",
    })
    .setDescription(
      "設定歡迎頻道，如果要重新設定訊息內容請移除再建立(一個伺服器限一個頻道)"
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addChannelOption((option) =>
      option
        .setName("頻道")
        .setDescription("選擇頻道發送 (如果要移除推播請任意填入一個頻道)")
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
    )
    .addRoleOption((option) =>
      option
        .setName("加入應得的身分組")
        .setDescription("設定加入應得的身分組")
        .setRequired(false)
    )
    .addStringOption((option) =>
      option
        .setName("歡迎訊息")
        .setDescription("設定歡迎訊息")
        .setMaxLength(4096)
        .setRequired(false)
    ),

  execute: withGuildLock(async (interaction) => {
    const { options } = interaction;

    const welcomeChannel = options.getChannel("頻道");
    const welcomeMessage = options.getString("歡迎訊息");
    const roleId = options.getRole("加入應得的身分組");

    const action = options.getString("setup-remove");
    if (!await authorize(interaction, welcomeChannel, action === "移除")) return;
    if (!["建立", "移除"].includes(action)) throw new Error("Invalid settings action");
    if (action === "建立" && welcomeMessage?.length > 4096) {
      return interaction.reply({ content: "歡迎訊息最多 4,096 字。", flags: MessageFlags.Ephemeral });
    }
    if (action === "建立" && roleId && !assignable(interaction.guild, roleId)) {
      return interaction.reply({
        content: "無法設定此身分組。請確認權限、身分組順序及管理員限制。",
        flags: MessageFlags.Ephemeral,
      });
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const data = await welcomeSchema.findOne({ Guild: interaction.guild.id });

    if (!data && action === "建立") {
      await welcomeSchema.create({
        Guild: interaction.guild.id,
        Channel: welcomeChannel.id,
        Msg: welcomeMessage,
        Role: roleId ? roleId.id : null,
      });
      const success_create_welcome_msg = new EmbedBuilder()
        .setTitle(`✅ 成功建立 **歡迎訊息**`)
        .setColor(`Green`);

      await interaction.editReply({
        embeds: [success_create_welcome_msg],
      });
    } else if (action === "建立") {
      const err_create_welcome_msg = new EmbedBuilder()
        .setTitle(`❌ 請確認是否有設定過推播頻道`)
        .setColor(`Red`);

      await interaction.editReply({
        embeds: [err_create_welcome_msg],
      });
    } else if (action === "移除") {
      await welcomeSchema.deleteMany({
        Guild: interaction.guild.id,
      });
      const rm_welcome_msg = new EmbedBuilder()
        .setTitle(`✅ 成功移除 **歡迎訊息**`)
        .setColor(`Green`);

      await interaction.editReply({
        embeds: [rm_welcome_msg],
      });
    }
  }),
};
