const { REST, Routes } = require("discord.js");
const { commands } = require("../../registry.json");

module.exports = (client) => {
  client.loadCommands = () => {
    for (const file of commands) {
      const command = require(`../../commands/${file}`);
      const body = command.data.toJSON();
      if (!body.name || client.commands.has(body.name) || typeof command.execute !== "function") {
        throw new Error("Invalid or duplicate command");
      }
      client.commands.set(body.name, command);
      client.commandArray.push(body);
    }
    if (!client.commandArray.length) throw new Error("Empty command registry");
  };

  client.registerCommands = async (env) => {
    const rest = new REST({ version: "10", timeout: 10000, retries: 1 }).setToken(env.token);
    await rest.put(Routes.applicationCommands(env.botId), { body: client.commandArray });
  };
};
