const { Signale } = require("signale");

const logger = new Signale({
  scope: "MONDB",
});

module.exports = {
  name: "error",
  execute(error, client) {
    void client.sendErrorLog(error, null, "mongo");
    logger.error("連線錯誤");
  },
};
