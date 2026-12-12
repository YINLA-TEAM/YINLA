const { ContextMenuCommandBuilder, ApplicationCommandType } = require("discord.js");
const { replyWithTranslation } = require("../../utils/translationReply");

module.exports = {
  data: new ContextMenuCommandBuilder()
    .setName("Translate into English")
    .setNameLocalizations({
      "zh-TW": "將訊息翻譯成英文",
      "zh-CN": "将讯息翻译成英文",
    })
    .setType(ApplicationCommandType.Message),

  async execute(interaction, client) {
    return replyWithTranslation(
      interaction,
      interaction.targetMessage?.content,
      "en",
      true,
      client?.translate
    );
  },
};
