const { EmbedBuilder, RESTJSONErrorCodes } = require("discord.js");
const welcomeSchema = require("../../Model/welcome");
const { Signale } = require("signale");

module.exports = {
  name: "guildMemberAdd",
  async execute(member, client) {
    const logger = new Signale({
      scope: "GMADD",
    });

    let data;
    try {
      data = await welcomeSchema.findOne({ Guild: member.guild.id });
    } catch (err) {
      return client.sendErrorLog(err, null, "guildMemberAdd (welcomeSchema)");
    }
    if (!data) return;

    const { guild } = member;
    const welcomeChannel = member.guild.channels.cache.get(data.Channel);
    if (!welcomeChannel) return;

    const welcomeEmbed = new EmbedBuilder()
      .setTitle(
        "<a:_rabbit:1009019327317553223>歡迎新成員加入<a:_rabbit:1009019327317553223>"
      )
      .setDescription(data.Msg?.trim().slice(0, 4096).toWellFormed() || "歡迎加入伺服器！")
      .setColor(`Random`)
      .setThumbnail(member.user.displayAvatarURL())
      .addFields(
        {
          name: `🔰｜創立帳號時間`,
          value: `**__<t:${parseInt(
            member.user.createdTimestamp / 1000
          )}>__ (<t:${parseInt(member.user.createdTimestamp / 1000)}:R>)**`,
        },
        {
          name: `👥｜加入伺服時間`,
          value: `**__<t:${parseInt(
            member.joinedTimestamp / 1000
          )}>__ (<t:${parseInt(member.joinedTimestamp / 1000)}:R>)**`,
        },
        {
          name: "👥伺服人數",
          value: `\`${guild.memberCount}\``,
        }
      )
      .setTimestamp(Date.now())
      .setFooter({
        iconURL: client.user.displayAvatarURL(),
        text: `YINLA`,
      });

    try {
      await welcomeChannel.send({
        content: `<@${member.user.id}>`,
        embeds: [welcomeEmbed],
        allowedMentions: { users: [member.user.id], parse: [] },
      });
    } catch (err) {
      client.sendErrorLog(err, null, "guildMemberAdd (welcomeChannel.send)");
    }

    if (!data.Role) {
      logger.info("此伺服器未設定自動身分組");
    } else {
      try {
        // The welcome send can outlive the configuration that authorized this role.
        if (!await welcomeSchema.exists({
          _id: data._id, Guild: guild.id, Channel: data.Channel, Role: data.Role,
        })) return;
        const role = guild.roles.cache.get(data.Role);
        if (!require("../../utils/setup").assignable(guild, role)) {
          logger.warn("無法安全指派自動身分組，請檢查設定");
          return;
        }
        await member.roles.add(role);
      } catch (err) {
        if (err.code === RESTJSONErrorCodes.UnknownRole) {
          logger.warn("自動身分組已不存在");
          data.Role = null;
          await data
            .save()
            .catch((e) =>
              client.sendErrorLog(e, null, "guildMemberAdd (清除失效身分組)")
            );
        } else {
          client.sendErrorLog(err, null, "guildMemberAdd (roles.add)");
        }
      }
    }
  },
};
