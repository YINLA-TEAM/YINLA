const { ContextMenuCommandBuilder, ApplicationCommandType } = require("discord.js");
const { replyWithTranslation } = require("../../utils/translationReply");

module.exports = {
  data: new ContextMenuCommandBuilder()
    .setName("Translate into Chinese")
    .setNameLocalizations({
      "zh-TW": "將訊息翻譯成中文",
      "zh-CN": "将讯息翻译成中文",
    })
    .setType(ApplicationCommandType.Message),

  async execute(interaction, client) {
    return replyWithTranslation(
      interaction,
      interaction.targetMessage?.content,
      "zh-tw",
      true,
      client?.translate
    );
  },
};
