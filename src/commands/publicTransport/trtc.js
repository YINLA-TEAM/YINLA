const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require("discord.js");
const { request } = require("../../utils/http");
const { parseFragment, findAll, attr, text } = require("../../utils/html");

const base = "https://web.metro.taipei/c/servicerealstatus2023.asp";

function parseStatus(html) {
  const page = parseFragment(html);
  const routes = findAll(page, ".route").map((node) => {
    const name = text(findAll(node, ".routetitle")[0]);
    const tag = text(findAll(node, ".routebox")[0]);
    const status = attr(findAll(findAll(node, ".statusimg")[0], "img")[0], "title");
    if (!name || !tag || !status) throw new Error("Incomplete metro status");
    const label = status.startsWith(name) ? status.slice(name.length) : status;
    const icon = new Map([
      ["目前正常營運", "🟢"], ["目前非營運時間", "⚪️"], ["系統異常", "🟠"],
    ]).get(label) ?? "🟡";
    return `**${tag}** - **${name}**：${icon} ${label}`;
  });
  if (!routes.length) throw new Error("Missing metro routes");
  const marquee = findAll(findAll(page, "#abgne_marquee")[0], "marquee")[0];
  const announcement = text(marquee) || "目前沒有公告事項";
  const href = attr(findAll(marquee, "a")[0], "href");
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
      embeds: [routeEmbed]
    });
  }
}
