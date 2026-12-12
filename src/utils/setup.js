const { PermissionFlagsBits: P, ChannelType, MessageFlags } = require("discord.js");

async function authorize(interaction, channel, removing) {
  const { guild, memberPermissions } = interaction;
  const reject = async (content) => {
    await interaction.reply({ content, flags: MessageFlags.Ephemeral });
    return false;
  };
  if (!guild || !memberPermissions?.has(P.Administrator)) {
    return reject("只有此伺服器的管理員可以變更設定。");
  }
  if (removing) return true;
  const me = guild.members.me;
  if (!me || channel?.guildId !== guild.id || channel.type !== ChannelType.GuildText ||
      !channel.permissionsFor(me)?.has([P.ViewChannel, P.SendMessages, P.EmbedLinks])) {
    return reject("請選擇此伺服器中機器人可以檢視、傳送訊息與嵌入連結的文字頻道。");
  }
  return true;
}

function assignable(guild, role) {
  const me = guild.members.me;
  return Boolean(me?.permissions.has(P.ManageRoles) && role?.guild?.id === guild.id &&
    !role.managed && role.id !== guild.id && me.roles.highest.comparePositionTo(role) > 0 &&
    !role.permissions.has(P.Administrator));
}
// A single scheduler instance owns writes. Reject overlapping changes while
// leaving the existing collections and indexes untouched.
const updating = new Set();
function withGuildLock(execute) {
  return async (interaction) => {
    const id = interaction.guild?.id;
    if (!id) return interaction.reply({ content: "請在伺服器中使用此指令。", flags: MessageFlags.Ephemeral });
    if (updating.has(id)) {
      return interaction.reply({ content: "設定更新中，請稍後再試。", flags: MessageFlags.Ephemeral });
    }
    updating.add(id);
    try {
      return await execute(interaction);
    } finally {
      updating.delete(id);
    }
  };
}

module.exports = { authorize, assignable, withGuildLock };
