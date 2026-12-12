const axios = require("axios");

function getWeatherAlertAiModel() {
  return process.env.LITELLM_MODEL ?? process.env.WEATHER_ALERT_AI_MODEL;
}

function getLiteLLMProxyBaseUrl() {
  const baseURL =
    process.env.LITELLM_PROXY_URL ?? process.env.WEATHER_ALERT_AI_BASE_URL;
  if (!baseURL) return null;
  const url = URL.parse(baseURL);
  if (!url || url.search || url.hash || url.username || url.password) return null;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return null;
  return url.href.replace(/\/$/, "");
}

function getTextContent(content) {
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "string" ? part : typeof part?.text === "string" ? part.text : ""))
      .join("")
      .trim();
  }
  return "";
}

/**
 * 使用 LiteLLM Proxy 產生天氣警特報摘要。
 * 未完整設定 LiteLLM 時回傳 null，讓原始 CWA 警報照常推播。
 *
 * @param {object} alert
 * @returns {Promise<string | null>}
 */
async function summarizeWeatherAlert(alert, post = axios.post) {
  const apiKey = process.env.LITELLM_API_KEY;
  const baseURL = getLiteLLMProxyBaseUrl();
  const model = getWeatherAlertAiModel();
  if (!apiKey || !baseURL || !model || !alert.content || alert.content.length > 4096) return null;

  const response = await post(
    `${baseURL}/chat/completions`,
    {
      model,
      messages: [
        {
          role: "system",
          content:
            "你是臺灣中央氣象署警特報助理。直接輸出繁體中文臺灣用語中性摘要，限 100 字內，只整理提供內容；不要臆測、不要給防災指令、不要使用 Markdown、不要重複警特報類型。",
        },
        {
          role: "user",
          content: JSON.stringify(alert),
        },
      ],
      temperature: 0.2,
      max_tokens: 1024,
    },
    {
      headers: { Authorization: `Bearer ${apiKey}` },
      timeout: 8000,
      signal: AbortSignal.timeout(8000),
      maxRedirects: 0,
      maxContentLength: 64 * 1024,
    }
  );

  const choice = response.data?.choices?.[0];
  const summary = getTextContent(choice?.message?.content);
  if (!isValidSummary(summary) || (choice?.finish_reason && choice.finish_reason !== "stop")) {
    throw new Error("Invalid AI summary");
  }

  return summary;
}

function isValidSummary(value) {
  return typeof value === "string" && value.trim().length > 0 &&
    value.length <= 200 && Array.from(value).length <= 100 && !/[@<>`*_~[\]\r\n]|https?:/i.test(value);
}

module.exports = {
  isValidSummary,
  getLiteLLMProxyBaseUrl,
  getTextContent,
  getWeatherAlertAiModel,
  summarizeWeatherAlert,
};
