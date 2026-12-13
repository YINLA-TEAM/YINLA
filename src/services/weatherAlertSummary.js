const axios = require("axios");
const { WeatherAiError, providerFailure } = require("./weatherAlertAiError");
const AI_TIMEOUT_MS = 20000;

function getWeatherAlertAiModel() {
  return (process.env.LITELLM_MODEL ?? process.env.WEATHER_ALERT_AI_MODEL)?.trim();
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
 * 設定或生成失敗時只回報安全的錯誤類別。
 *
 * @param {object} alert
 * @returns {Promise<string | null>}
 */
async function summarizeWeatherAlert(alert, post = axios.post, signal = AbortSignal.timeout(AI_TIMEOUT_MS)) {
  const apiKey = process.env.LITELLM_API_KEY;
  const baseURL = getLiteLLMProxyBaseUrl();
  const model = getWeatherAlertAiModel();
  if (!apiKey?.trim() || !baseURL || !model) throw new WeatherAiError("AI_CONFIG");
  if (!alert.content || alert.content.length > 4096) return null;

  let response;
  try {
    response = await post(
      `${baseURL}/chat/completions`,
      {
        model,
        messages: [
          {
            role: "system",
            content:
              "你是臺灣中央氣象署警特報助理。用臺灣繁體中文直接寫一句約 50 字的中性摘要，僅列原文的時段、區域與天氣重點，勿逐一列舉縣市，最多 100 字；不要臆測、不要給防災指令、不要使用 Markdown、不要重複警特報類型。",
          },
          {
            role: "user",
            content: JSON.stringify(alert),
          },
        ],
        temperature: 0.2,
        max_tokens: 4096,
      },
      {
        headers: { Authorization: `Bearer ${apiKey}` },
        timeout: AI_TIMEOUT_MS,
        signal,
        maxRedirects: 0,
        maxContentLength: 64 * 1024,
      }
    );
  } catch (error) {
    throw providerFailure(error);
  }

  const choices = response?.data?.choices;
  const choice = Array.isArray(choices) ? choices[0] : null;
  if (choice?.finish_reason === "length") throw new WeatherAiError("AI_TRUNCATED", response.status);
  const content = choice?.message?.content;
  // Do not assemble a partial answer by silently dropping unknown or non-text parts.
  if (Array.isArray(content) && content.some(part => typeof part !== "string" &&
      (typeof part?.text !== "string" || (part.type != null && part.type !== "text")))) {
    throw new WeatherAiError("AI_MALFORMED", response.status);
  }
  const summary = getTextContent(content);
  if (!isValidSummary(summary) || choice?.finish_reason !== "stop") {
    throw new WeatherAiError("AI_MALFORMED", response?.status);
  }

  return summary;
}

function isValidSummary(value) {
  return typeof value === "string" && /\p{Script=Han}/u.test(value) &&
    value.length <= 200 && Array.from(value).length <= 100 && !/[@<>`*_~[\]\r\n]|https?:/i.test(value);
}

module.exports = {
  AI_TIMEOUT_MS,
  isValidSummary,
  getLiteLLMProxyBaseUrl,
  getTextContent,
  getWeatherAlertAiModel,
  summarizeWeatherAlert,
};
