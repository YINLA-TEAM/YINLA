const fs = require("node:fs/promises");
const path = require("node:path");
const { api } = require("../utils/http");

const DATA_PATH = path.join(__dirname, "../data/restroom.json");

async function readPages(key, signal, get = api.get) {
  if (!key) throw new Error("Missing MOENV key");
  const records = [];
  const limit = 1000;
  for (let offset = 0; offset < 150000; offset += limit) {
    const { data } = await get("https://data.moenv.gov.tw/api/v2/fac_p_07", {
      params: { language: "zh", api_key: key, offset, limit }, signal,
    });
    const page = Array.isArray(data) ? data : data?.records;
    if (!Array.isArray(page) || page.length > limit ||
        !page.every((item) => typeof item?.name === "string" && typeof item.address === "string")) {
      throw new Error("Invalid restroom data");
    }
    records.push(...page);
    if (page.length < limit && records.length) return records;
    if (!page.length) break;
  }
  throw new Error("Empty or incomplete restroom data");
}

let pending;
function updateRestroomData(signal) {
  if (!pending) {
    const timeout = AbortSignal.timeout(90000);
    const deadline = signal ? AbortSignal.any([timeout, signal]) : timeout;
    pending = (async () => {
      const records = await readPages(process.env.moenv_key, deadline);
      await fs.mkdir(path.dirname(DATA_PATH), { recursive: true });
      const temp = DATA_PATH + "." + process.pid + ".tmp";
      await fs.writeFile(temp, JSON.stringify({ lastUpdate: new Date().toISOString(), records }));
      await fs.rename(temp, DATA_PATH);
      return records.length;
    })().finally(() => { pending = null; });
  }
  return pending;
}

if (require.main === module) {
  require("dotenv").config();
  updateRestroomData().catch(() => {
    console.error("取得公共廁所資料失敗");
    process.exitCode = 1;
  });
}

module.exports = { readPages, updateRestroomData, DATA_PATH };
