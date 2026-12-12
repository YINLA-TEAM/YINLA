const { version } = require("../../package.json");

function buildVersion(revision = process.env.YINLA_REVISION) {
  const source = /^[a-f0-9]{40}$/.test(revision) ? revision.slice(0, 12) : "local";
  return "v" + version + " (" + source + ")";
}

module.exports = { buildVersion };
