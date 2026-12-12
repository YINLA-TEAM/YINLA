const { connection } = require("mongoose");
const { events } = require("../../registry.json");

module.exports = (client) => {
  for (const file of events) {
    const emitter = file.startsWith("mongo/") ? connection : client;
    const event = require(`../../events/${file}`);
    if (!event.name || typeof event.execute !== "function") throw new Error("Invalid event");
    const handler = async (...args) => {
      if (client.stopping) return;
      try {
        await event.execute(...args, client);
      } catch (error) {
        await client.sendErrorLog(error, null, event.name);
      }
    };
    if (event.once) emitter.once(event.name, handler);
    else emitter.on(event.name, handler);
  }
};
