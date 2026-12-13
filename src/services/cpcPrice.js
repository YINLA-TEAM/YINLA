const {
  ContainerBuilder,
  TextDisplayBuilder,
  MessageFlags,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  SeparatorSpacingSize,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Colors,
} = require("discord.js");
const { parseFragment, findAll, text } = require("../utils/html");
const axios = require("axios");

const CPC_LOGO = "https://ws.cpc.com.tw/001/Upload/OldFile/Files/Upload/1/relpic/9110/69272/135ca677-7684-45ac-960a-262635179346.png";

function parseMonthDayToUnix(value, now = Date.now()) {
  const match = value.match(/(\d{1,2})月(\d{1,2})日/);
  if (!match) throw new Error("Missing CPC update date");
  const [, month, day] = match.map(Number);
  const year = new Date(now + 8 * 3600_000).getUTCFullYear();
  const candidates = [year - 1, year, year + 1]
    .map((y) => new Date(Date.UTC(y, month - 1, day)))
    .filter((date) => date.getUTCMonth() === month - 1 && date.getUTCDate() === day)
    .map((date) => date.getTime() - 8 * 3600_000);
  if (!candidates.length) throw new Error("Invalid CPC update date");
  const closest = candidates.reduce((a, b) => Math.abs(a - now) < Math.abs(b - now) ? a : b);
  return Math.floor(closest / 1000);
}

async function fetchCPCOilPrice(signal) {
  const { data } = await axios.get(
    "https://www-siteapi.cpc.com.tw/1/CommonOilPriceAPI?handler=TodayOilPriceString",
    {
      maxRedirects: 0,
      maxContentLength: 128 * 1024,
      signal: AbortSignal.any([AbortSignal.timeout(10000), ...(signal ? [signal] : [])]),
    }
  );
  return parseCPCOilPrice(data);
}

function parseCPCOilPrice(data) {
  if (typeof data?.PriceUpdate !== "string" || data.PriceUpdate.length > 100 ||
      typeof data.UpOrDown_Html !== "string") {
    throw new Error("Invalid CPC response");
  }
  const root = parseFragment(data.UpOrDown_Html);
  const sys = findAll(root, ".sys")[0];
  const adjustment = findAll(root, ".rate")[0];
  const amount = adjustment && findAll(adjustment, "i")[0];
  const direction = sys ? text(sys) : "";
  const rate = amount ? text(amount) : "";
  if (!["調漲", "調降", "不調整"].includes(direction) ||
      (direction !== "不調整" && !/^[＋+－-]?[0-9]{1,3}(?:[.][0-9]{1,3})?元?$/.test(rate))) {
    throw new Error("Invalid CPC adjustment");
  }
  const prices = [1, 2, 3, 4, 5, 6].map((id) => {
    const value = data[`sPrice${id}`];
    return /^(?:[0-9]{1,4})(?:\.[0-9]{1,3})?$/.test(String(value)) ? value : "未提供";
  });
  if (prices.every((price) => price === "未提供")) throw new Error("Missing CPC prices");
  return { PriceUpdate: data.PriceUpdate, prices, direction, rate };
}

function buildCPCMessage(oil) {
  const { direction, rate, prices } = oil;
  const changed = direction === "調漲" || direction === "調降";
  const oil_color = changed ? (direction === "調漲" ? Colors.Red : Colors.Green) : Colors.Grey;
  const oil_title = changed ? `本週汽油價格${direction} ${rate}` : "本週汽油價格不調整";

  const oil_header = new TextDisplayBuilder().setContent(
    [
      `# ${oil_title}`,
      `-# 自 **<t:${parseMonthDayToUnix(
        oil.PriceUpdate
      )}>** 起實施，單位：元/公升`,
    ].join("\n")
  );

  const oil_msg = new TextDisplayBuilder().setContent(
    [
      `- **92無鉛**\n → __${prices[0]}__ 元`,
      `- **95無鉛**\n → __${prices[1]}__ 元`,
      `- **98無鉛**\n → __${prices[2]}__ 元`,
      `- **酒精汽油**\n → __${prices[3]}__ 元`,
      `- **超級柴油**\n → __${prices[4]}__ 元`,
      `- **液化石油氣**\n → __${prices[5]}__ 元`,
    ].join("\n")
  );

  const oil_footer = new TextDisplayBuilder().setContent(
    `-# 以上價格僅供參考，實際價格以中油官網為準・資料來源：台灣中油`
  );

  const cpc_logo = new MediaGalleryBuilder().addItems([
    new MediaGalleryItemBuilder().setURL(CPC_LOGO),
  ]);

  const cpc_url = new ActionRowBuilder().addComponents([
    new ButtonBuilder()
      .setLabel("台灣中油官網")
      .setStyle(ButtonStyle.Link)
      .setURL("https://www.cpc.com.tw/"),
    new ButtonBuilder()
      .setLabel("油價歷史資訊")
      .setStyle(ButtonStyle.Link)
      .setURL("https://www.cpc.com.tw/HistoryPrice/469"),
  ]);

  const oil_container = new ContainerBuilder()
    .setId(1)
    .setAccentColor(oil_color)
    .setSpoiler(false)
    .addMediaGalleryComponents(cpc_logo)
    .addTextDisplayComponents(oil_header)
    .addSeparatorComponents((separator) =>
      separator.setSpacing(SeparatorSpacingSize.Small)
    )
    .addTextDisplayComponents(oil_msg)
    .addSeparatorComponents((separator) =>
      separator.setSpacing(SeparatorSpacingSize.Small)
    )
    .addTextDisplayComponents(oil_footer)
    .addActionRowComponents(cpc_url);

  return {
    components: [oil_container],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] },
  };
}

module.exports = { CPC_LOGO, fetchCPCOilPrice, parseCPCOilPrice, parseMonthDayToUnix, buildCPCMessage };
