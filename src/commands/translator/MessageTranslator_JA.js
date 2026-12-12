const { ContextMenuCommandBuilder, ApplicationCommandType } = require("discord.js");
const { replyWithTranslation } = require("../../utils/translationReply");

module.exports = {
  data: new ContextMenuCommandBuilder()
    .setName("Translate into Japanese")
    .setNameLocalizations({
      "zh-TW": "將訊息翻譯成日文",
      "zh-CN": "将讯息翻译成日文",
    })
    .setType(ApplicationCommandType.Message),

  async execute(interaction, client) {
    return replyWithTranslation(
      interaction,
      interaction.targetMessage?.content,
      "ja",
      true,
      client?.translate
    );
  },
};
