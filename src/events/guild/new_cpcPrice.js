const cpcSchema = require("../../Model/cpcChannel");
const { fetchCPCOilPrice, buildCPCMessage } = require("../../services/cpcPrice");
const { scheduleNotification, deliverLatest } = require("../../services/notificationJob");

module.exports = {
  name: "clientReady",
  once: true,
  execute(client) {
    return scheduleNotification(client, {
      name: "CPC_P",
      cronTime: "0 10 12 * * 0",
      async run(signal) {
        const oil = await fetchCPCOilPrice(signal);
        await deliverLatest(client, cpcSchema, signal, "priceUpdateDate", oil.PriceUpdate, buildCPCMessage(oil));
      },
    });
  },
};
