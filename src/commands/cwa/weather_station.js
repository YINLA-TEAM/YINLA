const {
  EmbedBuilder,
  SlashCommandBuilder,
  MessageFlags,
} = require("discord.js");
const { api: axios } = require("../../utils/http");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("weather_station")
    .setNameLocalizations({
      "zh-TW": "氣象站",
    })
    .setDescription(
      "檢視 氣象站相關資訊(此為實驗功能，僅能檢視 台中龍井 的觀測站)"
    ),

  async execute(interaction) {
    await interaction.deferReply({
      withResponse: true,
      flags: MessageFlags.Ephemeral,
    });
    const wtResult = await axios.get(
      `https://opendata.cwa.gov.tw/api/v1/rest/datastore/O-A0001-001?Authorization=${encodeURIComponent(process.env.cwa_key)}&StationId=C0F9R0`
    );
    const { records } = wtResult.data;

    const station = records?.Station?.[0];
    if (!station?.WeatherElement || !station.GeoInfo) return interaction.editReply("目前無測站資料。");
    const locaName =
      station.GeoInfo.CountyName + " " + station.GeoInfo.TownName;
    const weather = station.WeatherElement;
    const display = (value) => String(value ?? "").trim() || "未提供";
    const wtStatus = display(weather.Weather);
    const airTemp = display(weather.AirTemperature);
    const relHumid = display(weather.RelativeHumidity);
    const airPressure = display(weather.AirPressure);
    const highTemp = display(weather.DailyExtreme?.DailyHigh?.TemperatureInfo?.AirTemperature);
    const lowTemp = display(weather.DailyExtreme?.DailyLow?.TemperatureInfo?.AirTemperature);

    const wtEmbed = new EmbedBuilder()
      .setAuthor({
        name: "氣象站資訊",
      })
      .setColor("Blue")
      .setTitle(locaName)
      .addFields([
        {
          name: "天氣狀態",
          value: wtStatus,
          inline: true,
        },
        {
          name: "濕度",
          value: `\`${relHumid}\``,
          inline: true,
        },
        {
          name: "氣壓",
          value: `\`${airPressure}\``,
          inline: true,
        },
        {
          name: "當前氣溫",
          value: `\`${airTemp}\``,
          inline: true,
        },
        {
          name: "最高溫",
          value: `\`${highTemp}\``,
          inline: true,
        },
        {
          name: "最低溫",
          value: `\`${lowTemp}\``,
          inline: true,
        },
      ])
      .setFooter({
        text: `交通部中央氣象署 提供`,
        iconURL:
          "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a9/ROC_Central_Weather_Bureau.svg/1920px-ROC_Central_Weather_Bureau.svg.png",
      });

    await interaction.editReply({
      embeds: [wtEmbed],
      flags: MessageFlags.Ephemeral,
    });
  },
};
