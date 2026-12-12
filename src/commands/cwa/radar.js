const {
  SlashCommandBuilder,
  EmbedBuilder,
  MessageFlags,
} = require("discord.js");
const { api: axios } = require("../../utils/http");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("radar")
    .setNameLocalizations({
      "zh-TW": "雷達回波",
    })
    .setDescription("即時的雷達回波圖"),

  async execute(interaction) {
    await interaction.deferReply({
      withResponse: true,
      flags: MessageFlags.Ephemeral,
    });

    const radarResult = await axios.get(
      `https://opendata.cwa.gov.tw/fileapi/v1/opendataapi/O-A0058-003?Authorization=${encodeURIComponent(process.env.cwa_key)}&format=JSON`
    );
    const { cwaopendata } = radarResult.data;

    const image = URL.parse(cwaopendata?.dataset?.resource?.ProductURL);
    if (image?.protocol !== "https:" || !image.hostname.endsWith(".cwa.gov.tw") ||
        image.username || image.password || image.port) throw new Error("Invalid radar source");
    image.searchParams.set("t", cwaopendata.dataset.DateTime);
    const radar_IMG = image.href;

    const radar_embed = new EmbedBuilder()
      .setColor("Random")
      .setTitle("雷達回波圖")
      .setFooter({
        text: "由 交通部中央氣象署 提供",
        iconURL:
          "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a9/ROC_Central_Weather_Bureau.svg/1920px-ROC_Central_Weather_Bureau.svg.png",
      })
      .setImage(radar_IMG);

    await interaction.editReply({
      embeds: [radar_embed],
    });
  },
};
