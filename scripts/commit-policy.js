const { execFileSync } = require("node:child_process");

const categories = ["New", "Optimization", "Fix", "Security", "Breaking"];
const impacts = ["none", "patch", "minor", "breaking"];
const defaults = {
  feat: "minor", fix: "patch", perf: "patch", security: "patch",
  docs: "none", test: "none", ci: "none", style: "none",
  refactor: "none", build: "none", chore: "none", revert: null,
};

function check(condition, reason) {
  if (!condition) throw new Error(reason);
}

function validateText(text, language) {
  check(typeof text === "string" && text === text.trim() && text.length >= 2 && text.length <= 240 &&
    !/[\p{C}\p{Zl}\p{Zp}@<>[\]{}\\|*_~^#&\x60]|(?:\w+:\/\/|www\.|[a-z\d-]+\.[a-z]{2,}\b)/iu.test(text),
  "Use 2–240 characters of plain text without markup, URLs, controls or mentions");
  if (language === "zh-Hant") check(/\p{Script=Han}/u.test(text), "Expected Traditional Chinese text");
  if (language === "en-US") check(/[A-Za-z]/.test(text) && !/\p{Script=Han}/u.test(text), "Expected English text");
}

function validateEntries(impact, entries) {
  check(impacts.includes(impact) && Array.isArray(entries) && entries.length <= 20, "Invalid impact or entry count");
  check((impact === "none") === (entries.length === 0), "Release impact and bilingual entries disagree");
  const has = category => entries.some(item => item.category === category);
  check(has("Breaking") === (impact === "breaking"), "Breaking requires breaking impact and a bilingual Breaking pair");
  check(!has("New") || ["minor", "breaking"].includes(impact), "New needs at least minor impact");
  for (const item of entries) {
    check(Object.keys(item).length === 3 && categories.includes(item.category), "Unknown entry field or category");
    for (const lang of ["zh-Hant", "en-US"]) validateText(item[lang], lang);
  }
}

// Only a canonical metadata block can affect a release. Never print untrusted input in diagnostics.
function parseCommit(input) {
  check(typeof input === "string" && Buffer.byteLength(input) <= 16384, "Commit message too large");
  const lines = input.replaceAll("\r\n", "\n").replace(/\n+$/, "").split("\n");
  check(lines.every(line => !/[\p{C}\p{Zl}\p{Zp}]/u.test(line)), "Control or invisible character in commit");
  const title = lines.shift();
  const match = /^([a-z]+)(?:\(([a-z0-9]+(?:[._/-][a-z0-9]+)*)\))?(!)?: ([a-zA-Z][ -~]*)$/.exec(title);
  check(match && Object.hasOwn(defaults, match[1]) && title.length <= 72 && !/[. ]$/.test(title),
    "Expected type(scope): imperative English subject, ASCII, <=72 characters, no trailing period");
  const [, type, scope, bang] = match;
  check(!lines.length || lines.shift() === "", "Separate the subject from the body with a blank line");
  const fields = new Map();
  const entries = [];
  let pending;
  let block = false;
  for (const line of lines) {
    if (!line) continue;
    const field = /^(Release|BREAKING CHANGE|Revert-Reason): (.+)$/.exec(line);
    const entry = /^(New|Optimization|Fix|Security|Breaking)\((zh-Hant|en-US)\): (.+)$/.exec(line);
    if (field) {
      check(!fields.has(field[1]) && !pending, "Duplicate or misplaced trailer");
      fields.set(field[1], field[2]);
    } else if (entry) {
      const [, category, lang, text] = entry;
      if (lang === "zh-Hant") {
        check(!pending, "Missing en-US translation");
        pending = { category, [lang]: text };
      } else {
        check(pending?.category === category, "Pair each category in order, zh-Hant then en-US");
        entries.push({ ...pending, [lang]: text });
        pending = null;
      }
    } else {
      check(!block && !/^\s*(?:release\s*[:：=]|revert.reason\s*[:：=]|breaking(?:[ _-]+change)?\s*[:：=(（]|(?:new|optimization|fix|security)\s*[:(（]|[\w-]+\s*\([^)]*\)\s*[:：])/i.test(line),
        "Malformed release metadata or unexpected text after metadata");
      continue;
    }
    block = true;
  }
  check(!pending, "Missing en-US translation");
  const explicit = fields.get("Release");
  const migration = fields.get("BREAKING CHANGE");
  const reason = fields.get("Revert-Reason");
  if (type === "revert") {
    check((explicit || migration) && reason, "Reverts need Release and Revert-Reason");
    validateText(reason);
  } else check(!reason, "Revert-Reason is only valid for revert");
  if (explicit) check(impacts.slice(0, 3).includes(explicit) &&
    impacts.indexOf(explicit) >= impacts.indexOf(defaults[type]), "Invalid or downgraded Release trailer");
  check(!bang || migration, "Explain the migration in BREAKING CHANGE");
  if (migration) {
    check(!explicit, "Release cannot override breaking changes");
    validateText(migration, "en-US");
  }
  const impact = migration ? "breaking" : explicit || defaults[type];
  validateEntries(impact, entries);
  const expected = { feat: "New", fix: "Fix", perf: "Optimization", security: "Security" }[type];
  if (expected && !migration) check(entries.some(item => item.category === expected), "Missing " + expected + " pair");
  return { title, type, scope, impact, entries, migration };
}

function git(...args) {
  return execFileSync("git", ["--no-replace-objects", ...args], {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 16 * 1024 * 1024,
  });
}

function sha(value) {
  check(typeof value === "string" && /^[0-9a-f]{40}$/.test(value), "Expected a full lowercase commit SHA");
  return value;
}

function range(base, head) {
  check(git("rev-parse", "--is-shallow-repository").trim() === "false", "Fetch complete history and tags");
  for (const id of [base, head]) check(git("cat-file", "-t", sha(id)).trim() === "commit", "Expected commit object");
  const rows = git("rev-list", "--reverse", "--parents", base + ".." + head).trim().split("\n");
  let parent = base;
  check(base !== head, "Empty commit range");
  return rows.map(row => {
    const [id, previous, other] = row.split(" ");
    check(previous === parent && !other, "Require a linear range on the current base, no merges or divergence");
    parent = sha(id);
    return id;
  });
}

function readCommit(id) {
  try {
    return { sha: sha(id), ...parseCommit(git("show", "-s", "--format=%B", id)) };
  } catch (error) {
    throw new Error(sha(id) + ": " + error.message);
  }
}

module.exports = { categories, impacts, check, validateEntries, parseCommit, git, sha, range, readCommit };
