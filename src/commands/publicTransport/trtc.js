const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require("discord.js");
const { request } = require("../../utils/http");
const { parseFragment, findAll, attr, text } = require("../../utils/html");

const base = "https://web.metro.taipei/pages2026/WebAbnormal";

const lines = new Map([
  ["文湖線", "BR"], ["淡水信義線", "R"], ["松山新店線", "G"],
  ["中和新蘆線", "O"], ["板南線", "BL"], ["環狀線", "Y"],
]);

function parseStatus(html) {
  const page = parseFragment(html);
  const current = findAll(page, ".realstatusdetail__item");
  const legacy = !current.length;
  const seen = new Set();
  const routes = (legacy ? findAll(page, ".route") : current).map((node) => {
    const name = text(findAll(node, legacy ? ".routetitle" : ".realstatusdetail__line")[0]);
    const tag = legacy ? text(findAll(node, ".routebox")[0]) : lines.get(name);
    const icons = findAll(findAll(node, legacy ? ".statusimg" : ".realstatus__img")[0], "img");
    const status = attr(icons[0], "title")?.trim();
    if (!name || !tag || !status || seen.has(name) || icons.length !== 1) throw new Error("Incomplete metro status");
    seen.add(name);
    const label = status.startsWith(name) ? status.slice(name.length) : status;
    if (!label || label.length > 100) throw new Error("Incomplete metro status");
    const icon = new Map([
      ["目前正常營運", "🟢"], ["目前非營運時間", "⚪️"], ["系統異常", "🟠"],
    ]).get(label) ?? "🟡";
    return `**${tag}** - **${name}**：${icon} ${label}`;
  });
  if (!routes.length) throw new Error("Missing metro routes");
  if (!legacy && seen.size !== lines.size) throw new Error("Incomplete metro status");
  const notice = legacy ? findAll(findAll(page, "#abgne_marquee")[0], "marquee")[0]
    : findAll(page, ".realstatus__desc")[0];
  const announcement = text(notice) || "目前沒有公告事項";
  if (announcement.length > 2500) throw new Error("Oversized metro announcement");
  const href = legacy ? attr(findAll(notice, "a")[0], "href")
    : attr(findAll(findAll(page, ".abnormalpic")[0], "img")[0], "src");
  let image;
  if (href && URL.canParse(href, base)) {
    const url = new URL(href, base);
    if (url.protocol === "https:" && url.hostname.endsWith(".metro.taipei") &&
        !url.username && !url.password && !url.port) image = url.href;
  }
  return { description: routes.join("\n") + "\n```" + announcement.replaceAll("`", "ˋ") + "```", image };
}

module.exports = {
  parseStatus,
  data: new SlashCommandBuilder()
    .setName('mrt-trtc')
    .setNameLocalizations({
      "zh-TW": "臺北捷運營運狀況"
    })
    .setDescription("查詢臺北捷運營運狀況"),

  async execute(interaction) {
    await interaction.deferReply({
      withResponse: true,
      flags: MessageFlags.Ephemeral,
    });

    const data = parseStatus((await request(base)).text());
    const routeEmbed = new EmbedBuilder()
      .setAuthor({
        name: "臺北捷運",
        url: "https://www.metro.taipei/Default.aspx",
      })
      .setThumbnail('https://upload.wikimedia.org/wikipedia/commons/thumb/e/e5/Taipei_mrt_logo.svg/2473px-Taipei_mrt_logo.svg.png')
      .setTitle("目前營運狀態")
      .setDescription(data.description)
      .setColor("Blue")
      .setFooter({ text: "資料來源 臺北大眾捷運股份有限公司" });
    if (data.image) routeEmbed.setImage(data.image);

    await interaction.editReply({
      embeds: [routeEmbed], allowedMentions: { parse: [] },
    });
  }
}
