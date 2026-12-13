const {
  ContainerBuilder,
  MessageFlags,
  TextDisplayBuilder,
  SeparatorSpacingSize,
} = require("discord.js");
const { translate, TranslationError } = require("../services/translation");

const messages = {
  empty: ["請提供要翻譯的文字。", "请提供要翻译的文字。", "Enter text to translate."],
  long: ["一次最多可翻譯 500 字。", "一次最多可翻译 500 字。", "Translate up to 500 characters at a time."],
  unsupported: ["請選擇支援的語言。", "请选择支持的语言。", "Select a supported language."],
  limited: ["翻譯服務已達流量上限，請稍後再試。", "翻译服务已达流量上限，请稍后再试。", "Translation rate limit reached. Please try again later."],
  busy: ["翻譯服務忙碌中，請稍後再試。", "翻译服务繁忙，请稍后再试。", "Translation is busy. Please try again later."],
  timeout: ["翻譯逾時，請稍後再試。", "翻译超时，请稍后再试。", "Translation timed out. Please try again later."],
  blocked: ["翻譯服務拒絕請求，請通知管理員。", "翻译服务拒绝请求，请通知管理员。", "The translation provider denied access. Please notify an administrator."],
  invalid: ["翻譯結果無法讀取，請稍後再試。", "无法读取翻译结果，请稍后再试。", "Could not read the translation. Please try again later."],
  unavailable: ["翻譯服務暫時無法使用，請稍後再試。", "翻译服务暂时无法使用，请稍后再试。", "Translation is unavailable. Please try again later."],
};

function display(label, text) {
  // Allow 1,000 units for escaped source, 2,700 for translated text and
  // 300 for labels and fences within Discord's 4,000-unit message budget.
  let safe = text.replaceAll("`", "`\u200b").replaceAll("@", "@\u200b");
  if (safe.length > 2700) safe = safe.slice(0, 2699).toWellFormed() + "…";
  return new TextDisplayBuilder().setContent("**" + label + "**\n```\n" + safe + "\n```");
}

function render(original, translated) {
  const header = new TextDisplayBuilder().setContent(
    "## <:tranlate:1035826480904679424> 翻譯｜TRANSLATE\n翻譯不一定完全正確，僅供參考。每次最多可翻譯 500 字。"
  );
  const container = new ContainerBuilder().setId(1).addTextDisplayComponents(header);
  const append = (item) => container
    .addSeparatorComponents((separator) => separator.setSpacing(SeparatorSpacingSize.Small))
    .addTextDisplayComponents(item);
  if (original) append(display("原始訊息", original));
  append(display("翻譯訊息", translated));
  return { components: [container], flags: MessageFlags.IsComponentsV2 };
}

async function replyWithTranslation(interaction, text, target, showOriginal, service = translate) {
  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  } catch {
    throw new Error("Translation acknowledgement failed");
  }
  let payload;
  try {
    const translated = await service(text, target);
    payload = render(showOriginal && text, translated);
  } catch (error) {
    const kind = error instanceof TranslationError && Object.hasOwn(messages, error.kind)
      ? error.kind
      : "unavailable";
    if (!["empty", "long", "unsupported"].includes(kind)) {
      console.warn("translation", kind);
      void interaction.client?.sendErrorLog?.(error, interaction);
    }
    const locale = interaction.locale;
    const index = locale === "zh-CN" ? 1 : locale?.startsWith("en") ? 2 : 0;
    payload = { content: messages[kind][index] };
  }
  try {
    await interaction.editReply({ ...payload, allowedMentions: { parse: [] } });
  } catch {
    // Discord REST errors can contain the request body and webhook token.
    throw new Error("Translation reply failed");
  }
}

module.exports = { replyWithTranslation };
