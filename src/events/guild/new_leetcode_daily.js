const { connection } = require("mongoose");
const { request } = require("../../utils/http");
const { scheduleNotification } = require("../../services/notificationJob");
const {
  ThumbnailBuilder,
  TextDisplayBuilder,
  SectionBuilder,
  ContainerBuilder,
  SeparatorSpacingSize,
  MessageFlags,
  ButtonBuilder,
  ButtonStyle,
  ActionRowBuilder,
  Colors,
} = require("discord.js");
const html2md = require("html-to-md");

async function fetchLeetCodeDaily(signal) {
  const response = await request("https://alfa-leetcode-api.onrender.com/daily", { signal });
  const data = response.json();
  if (!/^https:\/\/leetcode\.com\/problems\/[a-z0-9-]+\/?$/.test(data?.questionLink) ||
      typeof data.question !== "string" || !data.question.trim() || data.question.length > 65536 ||
      typeof data.questionTitle !== "string" || data.questionTitle.length > 256 ||
      !/^\d+$/.test(data.questionFrontendId) || !/^\d{4}-\d{2}-\d{2}$/.test(data.date)) {
    throw new Error("Invalid LeetCode response");
  }
  data.questionLink = data.questionLink.replace(/\/?$/, "/");
  return data;
}

const difficulty_color = (difficulty) => {
  if (difficulty === "Easy") return Colors.Green;
  else if (difficulty === "Medium") return Colors.Yellow;
  else if (difficulty === "Hard") return Colors.Red;
  else return Colors.Default;
};

module.exports = {
  name: "clientReady",
  once: true,
  fetchLeetCodeDaily,
  execute(client) {
    if (!process.env.leetcode_channel) return;
    return scheduleNotification(client, {
      name: "LEECD", cronTime: "10 8 * * *",
      async run(signal) {
        const channelId = process.env.leetcode_channel;
        const leetcode_channel = client.channels.cache.get(channelId);
        if (!leetcode_channel) return;
        const date = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Taipei" });
        const today = date.replaceAll("-", "/");
        const receipts = connection.collection("leetcodeDeliveries");
        const destination = { _id: channelId };
        const last = await receipts.findOne(destination, { maxTimeMS: 5000 });
        if (last?.date === date) return;

        const data = await fetchLeetCodeDaily(signal);
        if (data.date !== date) throw new Error("Unexpected LeetCode date");

        const leetcode_logo = new ThumbnailBuilder().setURL(
          "https://upload.wikimedia.org/wikipedia/commons/1/19/LeetCode_logo_black.png"
        );

        const leetcode_title = new TextDisplayBuilder().setContent(
          [
            `**${today} LeetCode Daily**`,
            `# [[${data.questionFrontendId}] ${data.questionTitle}](${data.questionLink}description/?envType=daily-question&envId=${data.date})`,
          ].join("\n")
        );

        const leetcode_header = new SectionBuilder()
          .setThumbnailAccessory(leetcode_logo)
          .addTextDisplayComponents(leetcode_title);

        const leetcode_description = new TextDisplayBuilder().setContent(
          `${html2md(data.question)
            .replace(/<sub>(.*?)<\/sub>/g, "_$1")
            .replace(/<sup>(.*?)<\/sup>/g, "^$1").slice(0, 3000).toWellFormed()}`
        );

        const leetcode_footer = new TextDisplayBuilder().setContent(
          `-# 此為測試功能，如果有誤請回報`
        );

        const leetcode_questionButton = new ButtonBuilder()
          .setLabel("Question")
          .setStyle(ButtonStyle.Link)
          .setURL(
            `${data.questionLink}description/?envType=daily-question&envId=${data.date}`
          );

        const leetcode_questionRow = new ActionRowBuilder().addComponents(
          leetcode_questionButton
        );

        const leetcode_container = new ContainerBuilder()
            .setId(1)
            .setSpoiler(false)
            .setAccentColor(difficulty_color(data.difficulty))
            .addSectionComponents(leetcode_header)
            .addSeparatorComponents((separator) =>
              separator.setSpacing(SeparatorSpacingSize.Small)
            )
            .addTextDisplayComponents(leetcode_description)
            .addActionRowComponents(leetcode_questionRow)
            .addTextDisplayComponents(leetcode_footer);

        signal.throwIfAborted();
        await leetcode_channel.send({
          components: [leetcode_container],
          flags: [MessageFlags.IsComponentsV2, MessageFlags.SuppressNotifications],
          allowedMentions: { parse: [] },
        });
        // Finish the acknowledgement even if shutdown started during the send.
        await receipts.updateOne(destination, { $set: { date } }, { upsert: true });
      },
    });
  },
};
