// Keep links on the league's origin even if provider data contains Markdown.
function playerLink(name, account) {
  const label = String(name).replace(/[\r\n`[\]\\@]/g, " ").slice(0, 100);
  return account != null && /^[A-Za-z0-9_-]{1,80}$/.test(String(account))
    ? `[${label}](https://stats.cpbl.com.tw/players/${account})`
    : label;
}

function fixed(value, places) {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number.toFixed(places) : "—";
}

function gameTime(value, style = "") {
  if (typeof value !== "string") return "未提供";
  const time = value.replace(" ", "T");
  const parsed = Date.parse(/(Z|[+-]\d{2}:?\d{2})$/.test(time) ? time : time + "+08:00");
  return Number.isFinite(parsed) ? `<t:${Math.floor(parsed / 1000)}${style}>` : "未提供";
}

module.exports = { playerLink, fixed, gameTime };
