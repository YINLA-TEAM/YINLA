const { MessageFlags } = require("discord.js");

function handlerFor(interaction, client) {
  if (interaction.isChatInputCommand() || interaction.isContextMenuCommand() || interaction.isAutocomplete()) {
    return client.commands.get(interaction.commandName);
  }
  const handlers = interaction.isButton() ? client.buttons
    : interaction.isStringSelectMenu() ? client.selectMenus
      : interaction.isModalSubmit() ? client.modals : null;
  const id = interaction.customId;
  if (handlers && id) return handlers.get(id) ?? handlers.get(id.split(":")[0]);
}

async function replyError(interaction) {
  if (interaction.isAutocomplete()) {
    if (!interaction.responded) await interaction.respond([]);
    return;
  }
  const payload = {
    content: "發生錯誤，請稍後再試或向管理員回報。",
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  };
  if (interaction.replied) await interaction.followUp(payload);
  else if (interaction.deferred) {
    await interaction.editReply({ content: payload.content, embeds: [], components: [] });
  } else await interaction.reply(payload);
}

module.exports = {
  name: "interactionCreate",
  async execute(interaction, client) {
    const handler = handlerFor(interaction, client);
    if (!handler) return; // A command-specific collector may own this component.
    try {
      if (interaction.isAutocomplete()) await handler.autocomplete(interaction, client);
      else await handler.execute(interaction, client);
    } catch (error) {
      try {
        await replyError(interaction);
      } finally {
        await client.sendErrorLog(error, interaction);
      }
    }
  },
};
