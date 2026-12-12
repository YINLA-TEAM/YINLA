const { Signale } = require("signale");

const logger = new Signale({
  scope: "MONDB",
});

module.exports = {
  name: "error",
  execute() {
    logger.error("連線錯誤");
  },
};
