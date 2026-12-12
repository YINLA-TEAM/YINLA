module.exports = {
  name: "interactionCreate",
  async execute(interaction, client) {
    if (!interaction.isCommand() || !client.commands.has(interaction.commandName)) return;
    const channel = client.channels.cache.get(process.env.logs_channel);
    if (channel) await channel.send({
      content: `[YINLA] ${interaction.commandName}`, allowedMentions: { parse: [] },
    });
  },
};
