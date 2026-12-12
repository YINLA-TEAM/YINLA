#!/usr/bin/env node

const { validateVersion, url: project } = require("./generate-release-notes");

const ANNOUNCEMENT_MARKER = "<!-- yinla-discord-announced -->";
const PENDING_MARKER = "<!-- yinla-discord-pending -->";
const MAX_ATTEMPTS = 3;
const MAX_RETRY_DELAY_MS = 30_000;

async function request(fetchFn, url, options) {
  try {
    return await fetchFn(url, { ...options, signal: AbortSignal.timeout(15_000), redirect: "error" });
  } catch {
    throw new Error("Release 公告請求失敗或逾時");
  }
}

function validateWebhookUrl(value) {
  const url = URL.parse(value);
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash ||
      !/^(?:(?:ptb|canary)\.)?discord(?:app)?\.com$/.test(url.hostname) ||
      !/^\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w.-]+$/.test(url.pathname)) {
    throw new Error("請設定有效的 Discord Webhook HTTPS URL");
  }
  return url;
}

function isEligibleRelease(release) {
  return Boolean(release && release.draft === false && release.prerelease === false && release.published_at);
}

function removeAnnouncementMarker(body = "") {
  return body.replaceAll(ANNOUNCEMENT_MARKER, "").trim();
}

function buildDescription(release) {
  const version = validateVersion(release.tag_name);
  const url = project + "/releases/tag/" + version;
  if (url !== release.html_url) throw new Error("Unexpected release URL");
  const warning = release.body?.includes("### 不相容變更") ? "包含不相容變更，升級前請先閱讀遷移說明。" : "";
  return "YINLA v" + version + " 已發布。" + warning + "\n\n[閱讀完整 Release](" + url + ")";
}

function buildAnnouncementPayload(release) {
  const name = `YINLA v${release.tag_name}`;
  const embed = {
    author: { name: "YINLA 更新通知" },
    title: name,
    url: release.html_url,
    description: buildDescription(release),
    color: 0x5865f2,
    footer: { text: `版本 ${release.tag_name}` },
  };
  if (release.published_at && !Number.isNaN(Date.parse(release.published_at))) {
    embed.timestamp = new Date(release.published_at).toISOString();
  }

  return {
    username: "YINLA 更新通知",
    allowed_mentions: { parse: [] },
    embeds: [embed],
  };
}

function getRetryDelay(response, payload) {
  const headerValue = Number(response.headers?.get?.("retry-after"));
  if (Number.isFinite(headerValue) && headerValue > 0) return Math.ceil(headerValue * 1000);
  const bodyValue = Number(payload?.retry_after);
  if (Number.isFinite(bodyValue) && bodyValue > 0) return Math.ceil(bodyValue * 1000);
  return 1000;
}

function sleep(milliseconds) {
  return new Promise((resolve) => { setTimeout(resolve, milliseconds); });
}

async function sendDiscordWebhook(payload, {
  webhookUrl,
  fetchFn = fetch,
  sleepFn = sleep,
} = {}) {
  const url = validateWebhookUrl(webhookUrl);
  url.searchParams.set("wait", "true");

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const response = await request(fetchFn, url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (response.ok) {
      const message = await response.json().catch(() => null);
      if (response.status !== 200 || typeof message?.id !== "string" || !/^[1-9]\d{16,19}$/.test(message.id)) {
        throw new Error("Delivery uncertain. Missing Discord message receipt");
      }
      return response;
    }

    let errorPayload = null;
    try {
      errorPayload = await response.json();
    } catch {
      // Discord 可能回傳沒有 JSON body 的暫時性錯誤。
    }
    const retryable = response.status === 429;
    if (!retryable || attempt === MAX_ATTEMPTS) {
      throw new Error(`Discord Webhook 發送失敗（HTTP ${response.status}）`);
    }
    const delay = getRetryDelay(response, errorPayload);
    if (delay > MAX_RETRY_DELAY_MS) {
      throw new Error("Discord Webhook 限流時間過長，請稍後重試");
    }
    await sleepFn(delay);
  }
}

async function mark(release, marker, {
  repository,
  token,
  fetchFn = fetch,
} = {}) {
  if (!repository || !/^[\w-]+\/[\w.-]+$/.test(repository)) {
    throw new Error("GITHUB_REPOSITORY 格式無效");
  }
  if (!token) throw new Error("未設定 GITHUB_TOKEN");
  const current = await getCurrentRelease(release.id, { repository, token, fetchFn });
  if (!isEligibleRelease(current) || current.id !== release.id || current.tag_name !== release.tag_name) {
    throw new Error("Release 已變更，請手動確認公告狀態");
  }
  if (current.body !== release.body || current.html_url !== release.html_url) {
    throw new Error("Release changed. Reconcile announcement before retry");
  }
  const body = removeAnnouncementMarker(current.body ?? "").replaceAll(PENDING_MARKER, "").trim();
  const updatedBody = body + (body ? "\n\n" : "") + marker;
  const response = await request(
    fetchFn,
    `https://api.github.com/repos/${repository}/releases/${release.id}`,
    {
      method: "PATCH",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({ body: updatedBody }),
    }
  );
  if (!response.ok) {
    throw new Error(`無法寫入 Discord 發送標記（GitHub HTTP ${response.status}）`);
  }
  const updated = await response.json();
  if (updated.id !== release.id || updated.body !== updatedBody) throw new Error("Unconfirmed delivery marker");
  return updated;
}

async function getCurrentRelease(releaseId, {
  repository,
  token,
  fetchFn = fetch,
} = {}) {
  if (!Number.isInteger(releaseId) || releaseId <= 0) {
    throw new Error("GitHub Release ID 無效");
  }
  if (!repository || !/^[\w-]+\/[\w.-]+$/.test(repository)) {
    throw new Error("GITHUB_REPOSITORY 格式無效");
  }
  if (!token) throw new Error("未設定 GITHUB_TOKEN");
  const response = await request(
    fetchFn,
    `https://api.github.com/repos/${repository}/releases/${releaseId}`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
    }
  );
  if (!response.ok) {
    throw new Error(`無法取得目前 Release 狀態（GitHub HTTP ${response.status}）`);
  }
  try {
    return await response.json();
  } catch {
    throw new Error("GitHub 回傳的 Release 格式無效");
  }
}

async function announceRelease(release, options) {
  if (!isEligibleRelease(release)) return { skipped: "not-a-published-stable-release" };
  if ((release.body ?? "").includes(ANNOUNCEMENT_MARKER)) {
    return { skipped: "already-announced" };
  }

  if ((release.body ?? "").includes(PENDING_MARKER)) throw new Error("Delivery uncertain. Reconcile Discord before retry");
  const payload = buildAnnouncementPayload(release);
  validateWebhookUrl(options.webhookUrl);
  const pending = await mark(release, PENDING_MARKER, options);
  await sendDiscordWebhook(payload, options);
  await mark(pending, ANNOUNCEMENT_MARKER, options);
  return { announced: true };
}

module.exports = {
  ANNOUNCEMENT_MARKER,
  announceRelease,
  buildAnnouncementPayload,
  buildDescription,
  getCurrentRelease,
  isEligibleRelease,
  PENDING_MARKER,
  removeAnnouncementMarker,
  sendDiscordWebhook,
  validateWebhookUrl,
};
