const {
  EmbedBuilder,
  SlashCommandBuilder,
  MessageFlags,
} = require("discord.js");
const { api: axios } = require("../../utils/http");

const cities = [
  { name: "台北市", value: "009" },
  { name: "新北市", value: "010" },
  { name: "基隆市", value: "011" },
  { name: "花蓮縣", value: "012" },
  { name: "宜蘭縣", value: "013" },
  { name: "金門縣", value: "014" },
  { name: "澎湖縣", value: "015" },
  { name: "台南市", value: "016" },
  { name: "高雄市", value: "017" },
  { name: "嘉義縣", value: "018" },
  { name: "嘉義市", value: "019" },
  { name: "苗栗縣", value: "020" },
  { name: "台中市", value: "021" },
  { name: "桃園市", value: "022" },
  { name: "新竹縣", value: "023" },
  { name: "新竹市", value: "024" },
  { name: "屏東縣", value: "025" },
  { name: "南投縣", value: "026" },
  { name: "臺東縣", value: "027" },
  { name: "彰化縣", value: "028" },
  { name: "雲林縣", value: "029" },
  { name: "連江縣", value: "030" },
];

function forecastError(code, status) {
  return Object.assign(new Error(code), { code, status });
}

async function fetchForecast(city) {
  const key = process.env.cwa_key?.trim();
  if (!key) throw forecastError("CWA_KEY_MISSING");

  const signal = AbortSignal.timeout(10000);
  const dataset = `F-C0032-${city.value}`;
  const response = await axios.get(
    `https://opendata.cwa.gov.tw/fileapi/v1/opendataapi/${dataset}?Authorization=${encodeURIComponent(key)}&downloadType=WEB&format=JSON`,
    { signal, validateStatus: status => status === 200 || status === 302 }
  );
  if (response.status !== 302) return response;

  // CWA redirects to a public JSON file. Never reuse the authenticated request.
  const file = `https://cwaopendata.s3.ap-northeast-1.amazonaws.com/Forecast/${dataset}.json`;
  if (response.headers?.location !== file) throw forecastError("CWA_REDIRECT", response.status);
  return axios.get(file, { signal, validateStatus: status => status === 200 });
}

function parseForecast({ data, status }, city) {
  const location = data?.cwaopendata?.Dataset?.Locations?.Location;
  const name = location?.LocationName;
  const paragraphs = location?.WeatherElement?.ElementValue?.WeatherDescription;
  if (typeof name !== "string" || name.replaceAll("台", "臺") !== city.name.replaceAll("台", "臺") ||
      !Array.isArray(paragraphs) || !paragraphs.length ||
      !paragraphs.every(text => typeof text === "string" && text.trim())) {
    throw forecastError("CWA_FORECAST", status);
  }
  const description = paragraphs.join("\n\n");
  if (description.length > 4096) throw forecastError("CWA_FORECAST", status);
  return { name, description };
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName("weather_tool")
    .setNameLocalizations({
      "zh-TW": "天氣小幫手",
    })
    .setDescription("小幫手會告訴你 今天天氣如何")
    .addStringOption((option) =>
      option
        .setName("city")
        .setNameLocalizations({
          "zh-TW": "縣市",
        })
        .setDescription("請選擇行政區 (由資料編號排序)")
        .setRequired(true)
        .addChoices(...cities)
    ),

  async execute(interaction) {
    await interaction.deferReply({
      withResponse: true,
      flags: MessageFlags.Ephemeral,
    });

    const value = interaction.options.getString("city");
    const city = cities.find(choice => choice.value === value);
    if (!city) throw new Error("Invalid area");
    const { name, description } = parseForecast(await fetchForecast(city), city);

    const wtEmbed = new EmbedBuilder()
      .setAuthor({
        name: "天氣小幫手",
      })
      .setColor("Random")
      .setTitle(name)
      .setDescription(description)
      .setFooter({
        text: `交通部中央氣象署 提供`,
        iconURL:
          "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a9/ROC_Central_Weather_Bureau.svg/1920px-ROC_Central_Weather_Bureau.svg.png",
      });

    await interaction.editReply({
      embeds: [wtEmbed],
    });
  },
};
