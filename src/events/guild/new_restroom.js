const { readFile } = require("node:fs/promises");
const { scheduleNotification } = require("../../services/notificationJob");
const { updateRestroomData, DATA_PATH } = require("../../scripts/fetchRestroomData");

module.exports = {
  name: "clientReady",
  once: true,
  async execute(client) {
    if (!process.env.moenv_key) return;
    const job = scheduleNotification(client, {
      name: "RESTR", cronTime: "0 0 0 5 * *", run: updateRestroomData,
    });
    let last;
    try {
      last = Date.parse(JSON.parse(await readFile(DATA_PATH, "utf8")).lastUpdate);
    } catch {
      // A missing or broken cache is refreshed like an expired one.
    }
    if (!last || Date.now() - last > 15 * 86400000) await job.tick();
  },
};
