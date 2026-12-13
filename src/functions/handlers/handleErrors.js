const { context, deliver, diagnostics } = require("../../utils/operationalLogs");

module.exports = (client) => {
  const recent = new Map();
  client.sendErrorLog = async (error, interaction, source) => {
    try {
      const ctx = context(client, interaction);
      const info = diagnostics(error, source ?? (interaction ? "interactionCreate" : undefined));
      console.error("[YINLA]", info.source, info.type, info.code, info.http);
      if (!process.env.error_channel) return;

      const key = JSON.stringify([ctx.command, ctx.guild, ctx.channel, info]);
      const now = Date.now();
      if (recent.get(key) > now) return;
      if (recent.size >= 256) recent.delete(recent.keys().next().value);
      const until = now + 30000;
      recent.set(key, until);
      if (!await deliver(client, ctx, info) && recent.get(key) === until) recent.delete(key);
    } catch {
      console.error("[YINLA] Error logging failed");
    }
  };
  client.on("error", (error) => client.sendErrorLog(error, null, "gateway"));
};
