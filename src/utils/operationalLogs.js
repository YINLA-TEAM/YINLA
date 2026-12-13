const { resolve, sep } = require("node:path");
const { ChannelType, DiscordAPIError, EmbedBuilder, PermissionFlagsBits } = require("discord.js");
const { buildVersion } = require("./buildVersion");
const { WeatherAiError } = require("../services/weatherAlertAiError");
const registry = require("../registry.json");

const root = resolve(__dirname, "..") + sep;
const files = new Set([
  ...Object.entries(registry).flatMap(([group, paths]) => paths.map(path => group + "/" + path)),
  "services/cpcPrice.js", "services/earthquakeReport.js", "services/translation.js",
  "services/notificationJob.js", "services/weatherAlertDelivery.js", "utils/weatherAlert.js",
  "utils/http.js", "utils/translationReply.js", "utils/setup.js", "scripts/fetchRestroomData.js",
  "types/cpblFetch.js", "types/cpblStats.js", "runtime.js",
]);
const codes = new Set([
  "CWA_KEY_MISSING", "CWA_REDIRECT", "CWA_FORECAST",
  "ECONNRESET", "ECONNREFUSED", "EAI_AGAIN", "ENOTFOUND", "ETIMEDOUT", "ECONNABORTED",
  "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "UND_ERR_SOCKET",
  "ERR_BAD_REQUEST", "ERR_BAD_RESPONSE", "ERR_CANCELED", "EACCES", "EROFS", "ENOSPC",
  10003, 10008, 10062, 40060, 50001, 50013, 50035,
]);
const translationKinds = new Set(["invalid", "limited", "blocked", "timeout", "busy", "unavailable"]);
const types = new Set(["AxiosError", "DiscordAPIError", "MongoServerError", "MongoNetworkError",
  "MongoServerSelectionError", "AbortError", "TimeoutError", "SyntaxError", "TypeError", "RangeError"]);
const sources = new Set(["WEAA_AI", "weather_alert_ai", "interactionCreate", "guildMemberAdd", "clientReady", "error", "gateway",
  "CPC_P", "E-A0015-001", "E-A0016-001", "WEAA", "RESTR", "LEECD", "delivery", "mongo"]);

function frames(error) {
  // Emit only local allowlisted module locations. Never copy a message, function or absolute path.
  const stack = error?.stack;
  if (typeof stack !== "string") return [];
  const result = [];
  for (const line of stack.slice(0, 8192).split("\n").slice(1)) {
    if (!/^\s+at /.test(line)) continue;
    const index = line.lastIndexOf(root);
    if (index < 0) continue;
    const match = /^([^:]+\.js):(\d{1,6}):(\d{1,5})\)?$/.exec(line.slice(index + root.length));
    if (match && files.has(match[1])) result.push(match[1] + ":" + match[2] + ":" + match[3]);
    if (result.length === 4) break;
  }
  return result;
}

function diagnostics(error, source) {
  if (error instanceof WeatherAiError) {
    return {
      source: sources.has(source) ? source : "event",
      type: "WeatherAiError", code: error.code, http: String(error.status ?? "—"), frames: [],
    };
  }
  const kind = translationKinds.has(error?.kind) ? error.kind : undefined;
  const name = error instanceof DiscordAPIError ? "DiscordAPIError" : error?.name;
  const status = error?.status ?? error?.response?.status;
  const code = [error?.code, error?.cause?.code].find(value => codes.has(value));
  return {
    source: sources.has(source) ? source : "event",
    type: kind ? "TranslationError" : types.has(name) ? name : "Error",
    code: String(kind ?? code ?? "—"),
    http: Number.isInteger(status) && status >= 100 && status < 600 ? String(status) : "—",
    frames: frames(error),
  };
}

function id(value) {
  return typeof value === "string" && /^\d{17,20}$/.test(value) ? value : "";
}

function guildName(name) {
  if (typeof name !== "string" || /:\/\/|[\w-]{24,}|(?:token|password|secret)\s*[:=]/i.test(name)) return "—";
  return name.replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/[@<>`*_~|[\]\\]/g, " ").trim().slice(0, 100) || "—";
}

function context(client, interaction) {
  const name = interaction?.commandName;
  return {
    command: client.commands?.has(name) ? name : "",
    commandId: id(interaction?.commandId),
    user: id(interaction?.user?.id),
    channel: id(interaction?.channelId ?? interaction?.channel?.id),
    guild: id(interaction?.guildId ?? interaction?.guild?.id),
    guildName: guildName(interaction?.guild?.name),
    interaction: id(interaction?.id),
  };
}

function embedFor(ctx, error) {
  const embed = new EmbedBuilder().setColor(error ? "Red" : "Blue")
    .setTitle(error ? "⚠️ | Error Logs" : "📜 | Command Logs")
    .setFooter({ text: "YINLA " + buildVersion() }).setTimestamp();
  function add(name, value) {
    embed.addFields({ name, value, inline: true });
  }
  if (ctx.user) add("User", "<@" + ctx.user + ">\n" + ctx.user);
  if (ctx.command) {
    const label = ctx.commandId && /^[a-z0-9_-]+$/.test(ctx.command)
      ? "</" + ctx.command + ":" + ctx.commandId + ">" : ctx.command;
    add("Command", label + "\n" + (ctx.commandId || "—"));
  }
  if (ctx.channel) add("Channel", "<#" + ctx.channel + ">\n" + ctx.channel);
  if (ctx.guild || ctx.user) add("Guild", ctx.guild ? ctx.guildName + "\n" + ctx.guild : "DM / Unknown");
  if (ctx.interaction) add("Interaction", ctx.interaction);
  if (error) {
    add("Source", error.source);
    add("Error", error.type);
    add("Code", error.code);
    add("HTTP", error.http);
    if (error.frames.length) embed.addFields({ name: "Stack", value: error.frames.join("\n") });
  }
  return embed;
}

async function deliver(client, ctx, error) {
  const channelId = (error && process.env.error_channel) || process.env.logs_channel;
  if (!channelId) return false;
  try {
    const channel = client.channels.cache.get(channelId);
    const everyone = channel?.guild?.roles?.everyone;
    if (channel?.type !== ChannelType.GuildText || !everyone ||
        channel.permissionsFor(everyone)?.has(PermissionFlagsBits.ViewChannel) !== false) {
      throw new Error("Restricted channel required");
    }
    await channel.send({
      embeds: [embedFor(ctx, error)], allowedMentions: { parse: [], repliedUser: false },
    });
    return true;
  } catch {
    console.error("[YINLA] Operational log channel unavailable or unrestricted");
    return false;
  }
}

module.exports = { context, deliver, diagnostics };
