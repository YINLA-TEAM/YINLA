const { request } = require("../../utils/http");
const {
  SlashCommandBuilder,
  EmbedBuilder,
  MessageFlags,
} = require("discord.js");

const fetchYouBikeAreaData = async (interaction) => {
  try {
    const res = await request("https://apis.youbike.com.tw/json/area-all.json", {}, 1024 * 1024, 2000);
    return res.json();
  } catch (err) {
    void interaction.client?.sendErrorLog?.(err, interaction);
    console.warn("取得行政區資料失敗");
    return [];
  }
};

const fetchYouBikeDistrictData = async (interaction) => {
  try {
    const res = await request(
      "https://apis.youbike.com.tw/json/station-min-yb2.json", {}, 12 * 1024 * 1024, 2000
    );
    return res.json();
  } catch (err) {
    void interaction.client?.sendErrorLog?.(err, interaction);
    console.warn("取得站點資料失敗");
    return [];
  }
};

const fetchYouBikeData = async (station_no, interaction) => {
  try {
    const res = await request("https://apis.youbike.com.tw/tw2/parkingInfo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ station_no: [`${station_no}`] }),
    });
    return res.json();
  } catch (err) {
    void interaction.client?.sendErrorLog?.(err, interaction);
    console.warn("取得即時車輛資料失敗");
    return null;
  }
};

const fetchYouBikeElectricBikeData = async (station_no, interaction) => {
  try {
    const res = await request(
      `https://apis.youbike.com.tw/api/front/bike/lists?station_no=${station_no}`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      }
    );
    return res.json();
  } catch (err) {
    void interaction.client?.sendErrorLog?.(err, interaction);
    console.warn("取得即時電動車資料失敗");
    return null;
  }
};

function catalog(load) {
  let pending, entries, expires = 0;
  return async (interaction) => {
    if (Date.now() < expires) return entries;
    if (!pending) {
      pending = load(interaction).then((items) => {
        if (Array.isArray(items) && items.length) {
          entries = items;
          expires = Date.now() + 300000;
        }
        return entries ?? [];
      }).finally(() => { pending = null; });
    }
    return pending;
  };
}
const areas = catalog(fetchYouBikeAreaData);
const stations = catalog(fetchYouBikeDistrictData);

module.exports = {
  data: new SlashCommandBuilder()
    .setName("youbike")
    .setNameLocalizations({ "zh-TW": "公共自行車查詢" })
    .setDescription("提供 公共自行車 (YouBike 2.0) 即時車輛資訊")
    .addStringOption((option) =>
      option
        .setName("area")
        .setNameLocalizations({ "zh-TW": "行政區" })
        .setDescription("請選擇欲查詢的行政區")
        .setRequired(true)
        .setAutocomplete(true)
    )
    .addStringOption((option) =>
      option
        .setName("station")
        .setNameLocalizations({ "zh-TW": "站名" })
        .setDescription(
          "請輸入站名進行查詢，如果不確定站名，可以輸入部分關鍵字進行搜尋"
        )
        .setRequired(true)
        .setAutocomplete(true)
    ),

  async execute(interaction) {
    try {
      await interaction.deferReply({
        withResponse: true,
        flags: MessageFlags.Ephemeral,
      });

      let youBikeEmbedList = [];
      const areaID = interaction.options.getString("area");
      const stationID = interaction.options.getString("station");

      if (!/^\d{1,16}$/.test(stationID)) return interaction.editReply("請選擇有效的站點。");
      const [areaList, stationList, youBikeData] = await Promise.all([
        areas(interaction), stations(interaction), fetchYouBikeData(stationID, interaction),
      ]);
      if (!youBikeData || !youBikeData.retVal || !youBikeData.retVal.data) {
        return await interaction.editReply({
          content: "無法取得即時車輛資料，請稍後再試。",
          flags: MessageFlags.Ephemeral,
        });
      }

      const stationData = youBikeData.retVal.data.find(
        (station) => station.station_no === stationID
      );
      if (!stationData || !Number.isFinite(Number(stationData.lat)) || !Number.isFinite(Number(stationData.lng))) {
        return await interaction.editReply({
          content: "查無此站名，請確認後重新輸入。",
          flags: MessageFlags.Ephemeral,
        });
      }

      const areaInfo = areaList.find((area) => area.area_code === areaID) || {};
      const stationInfo =
        stationList.find((station) => station.station_no === stationID && station.area_code === areaID);
      if (!stationInfo) return interaction.editReply("請確認行政區和站點相符。");

      const areaName = areaInfo.area_name_tw || "未知行政區";
      const districtName = stationInfo.district_tw || "未知區域";
      const stationName = stationInfo.name_tw || "未知站名";

      const youBikeEmbed = new EmbedBuilder();

      if (stationData.status === 2) {
        youBikeEmbed
          .setColor("Red")
          .setAuthor({
            name: `YouBike ${areaName}`,
            url: "https://www.youbike.com.tw",
          })
          .setTitle(`[${districtName}] ${stationName}`)
          .setDescription(
            `# 暫停營運\n[點我前往 Google 地圖](https://www.google.com.tw/maps?q=${stationData.lat},${stationData.lng})`
          );

        youBikeEmbedList.push(youBikeEmbed);
      } else if (stationData.status === 1) {
        youBikeEmbed
          .setColor("Orange")
          .setAuthor({
            name: `YouBike ${areaName}`,
            url: "https://www.youbike.com.tw",
          })
          .setTitle(`[${districtName}] ${stationName}`)
          .setDescription(
            `地圖位置: [點我前往 Google 地圖](https://www.google.com.tw/maps?q=${stationData.lat},${stationData.lng})`
          )
          .addFields(
            {
              name: "可借車輛數(2.0/E)",
              value: `\`${stationData.available_spaces_detail?.yb2 ?? 0
                }\` / \`${stationData.available_spaces_detail?.eyb ?? 0}\` 輛`,
              inline: true,
            },
            {
              name: "可還空位數",
              value: `\`${stationData.empty_spaces ?? 0}\` 位`,
              inline: true,
            },
            {
              name: "總停車格數",
              value: `\`${stationData.parking_spaces ?? 0}\` 格`,
              inline: true,
            }
          );
        youBikeEmbedList.push(youBikeEmbed);

        if (stationData.available_spaces_detail?.eyb > 0) {
          try {
            const eBikeData = await fetchYouBikeElectricBikeData(stationID, interaction);
            if (!Array.isArray(eBikeData?.retVal) || !eBikeData.retVal.length) throw new Error("No battery data");
            const electricBikeEmbed = new EmbedBuilder()
              .setColor("Green")
              .setTitle("YouBike 2.0E 電量資訊")
              .setDescription(
                `${eBikeData.retVal.slice(0, 40)
                  .map(
                    (bike) =>
                      `__\`${bike.pillar_no}\`__ [\`${bike.bike_no}\`] 電量: \`${bike.battery_power}%\``
                  )
                  .join("\n")}`
              );
            youBikeEmbedList.push(electricBikeEmbed);
          } catch (err) {
            void interaction.client?.sendErrorLog?.(err, interaction);
            console.warn("取得電動車資料時發生錯誤");
          }
        }
      } else {
        youBikeEmbed
          .setColor("Grey")
          .setAuthor({ name: "YouBike", url: "https://www.youbike.com.tw" })
          .setTitle("發生意外狀況，無法取得站點資訊");

        youBikeEmbedList.push(youBikeEmbed);
      }

      if (!youBikeEmbedList.length) return interaction.editReply("目前沒有站點狀態。");
      await interaction.editReply({ embeds: youBikeEmbedList });
    } catch (err) {
      void interaction.client?.sendErrorLog?.(err, interaction);
      console.warn("執行指令時發生錯誤");
      await interaction.editReply({
        content: "發生錯誤，請稍後再試。",
        flags: MessageFlags.Ephemeral,
      });
    }
  },

  async autocomplete(interaction) {
    try {
      const focusedOption = interaction.options.getFocused(true);
      const focusedValue = focusedOption.value;
      const focusedName = focusedOption.name;

      if (focusedName === "area") {
        const youBikeAreaData = await areas(interaction);
        if (!youBikeAreaData.length) {
          await interaction.respond([
            { name: "行政區資料取得失敗", value: "error" },
          ]);
          return;
        }
        const filtered = youBikeAreaData
          .filter(
            (area) =>
              area.area_code &&
              area.area_name_tw &&
              area.area_code.toLowerCase().includes(focusedValue.toLowerCase())
          )
          .slice(0, 25);


        await interaction.respond(
          filtered.map((area) => ({
            name: area.area_name_tw,
            value: area.area_code,
          }))
        );
      } else if (focusedName === "station") {
        const areaID = interaction.options.getString("area");
        const youBikeDistrictData = await stations(interaction);
        if (!youBikeDistrictData.length) {
          await interaction.respond([
            { name: "站點資料取得失敗", value: "error" },
          ]);
          return;
        }
        const filtered = youBikeDistrictData
          .filter(
            (station) =>
              station.area_code &&
              station.name_tw &&
              station.area_code
                .toLowerCase()
                .includes(areaID?.toLowerCase() || "") &&
              station.name_tw.toLowerCase().includes(focusedValue.toLowerCase())
          )
          .slice(0, 25);


        await interaction.respond(
          filtered.map((station) => ({
            name: `[${station.district_tw}] ${station.name_tw}`,
            value: station.station_no,
          }))
        );
      }
    } catch (err) {
      void interaction.client?.sendErrorLog?.(err, interaction);
      console.warn("自動補全時發生錯誤");
      await interaction.respond([
        { name: "發生錯誤，請稍後再試", value: "error" },
      ]);
    }
  },
};
