const weatherAlertChannelSchema = require("../../Model/weatherAlertChannel");
const { scheduleNotification } = require("../../services/notificationJob");
const { pushWeatherAlerts } = require("../../services/weatherAlertDelivery");
const { fetchWeatherAlerts } = require("../../utils/weatherAlert");

module.exports = {
  name: "clientReady",
  once: true,
  execute(client) {
    if (!process.env.cwa_key?.trim()) {
      console.warn("[CWA] No key configured. Earthquake and weather polls are disabled.");
      return;
    }
    return scheduleNotification(client, {
      name: "WEAA",
      cronTime: "*/15 * * * * *",
      async run(signal) {
        const rows = await fetchWeatherAlerts(signal);
        await pushWeatherAlerts(client, weatherAlertChannelSchema, signal, rows);
      },
    });
  },
};
