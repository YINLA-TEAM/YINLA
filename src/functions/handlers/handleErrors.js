// Never serialize an exception, a REST payload, an interaction or a Mongo URI.
const sources = new Set(["interactionCreate", "guildMemberAdd", "clientReady", "error", "gateway"]);

module.exports = (client) => {
  let nextReport = 0;
  client.sendErrorLog = async (error, interaction, source) => {
    const label = interaction ? "interactionCreate" : sources.has(source) ? source : "event";
    const category = Number.isInteger(error?.status) && error.status >= 400 && error.status < 600
      ? `HTTP ${error.status}` : "failure";
    const message = `[YINLA] ${label} ${category}`;
    console.error(message);
    const channelId = process.env.error_channel || process.env.logs_channel;
    if (!channelId || Date.now() < nextReport) return;
    nextReport = Date.now() + 30000;
    try {
      await client.channels.cache.get(channelId)?.send({
        content: message, allowedMentions: { parse: [] },
      });
    } catch {
      console.error("[YINLA] Error channel unavailable");
    }
  };
  client.on("error", (error) => client.sendErrorLog(error, null, "gateway"));
};
