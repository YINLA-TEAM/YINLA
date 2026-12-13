const { context, deliver } = require("../../utils/operationalLogs");

module.exports = {
  name: "interactionCreate",
  async execute(interaction, client) {
    if (!interaction.isCommand() || !client.commands.has(interaction.commandName)) return;
    await deliver(client, context(client, interaction));
  },
};
