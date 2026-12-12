const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { parseCommit, git, range } = require("../scripts/commit-policy");
const { checkRange, main } = require("../scripts/check-commits");
const { decide, selectBase, validateVersion, planRange, bootstrap, renderReleaseNotes, releaseFiles,
  releaseTitle, repo, url, hash, tagSha } = require("../scripts/generate-release-notes");
const { preparePR, proposal, calculate, github, trust, reviewed, run } = require("../scripts/release");
const { releaseBody, revisionTag } = require("../scripts/release-image");
const { publish, reconcile, verifySeal } = require("../scripts/publish-release");
const legacy = require("../release/bootstrap.json");

const pair = category => category + "(zh-Hant): 修正測試資料\n" + category + "(en-US): Fix fixture data";
const fix = "fix(api): handle empty data\n\n" + pair("Fix");
const migration = "BREAKING CHANGE: Migrate existing settings before startup\n" + pair("Breaking");
const published = tag_name => ({ tag_name, prerelease: false, draft: false, published_at: "2026-01-01T00:00:00Z" });

test("pair by category and order, including repeated entries and CRLF", () => {
  const text = fix + "\n" + pair("Security") + "\n" + pair("Fix");
  assert.deepEqual(parseCommit(text.replaceAll("\n", "\r\n")).entries.map(e => e.category), ["Fix", "Security", "Fix"]);
  for (const type of ["docs", "test", "ci", "style", "refactor", "build", "chore"]) {
    assert.equal(parseCommit(type + ": check this").impact, "none");
  }
  assert.equal(parseCommit("feat: add a command\n\n" + pair("New")).impact, "minor");
  assert.equal(parseCommit("security: restrict access\n\n" + pair("Security")).impact, "patch");
  assert.equal(parseCommit("perf: bound work\n\n" + pair("Optimization")).impact, "patch");
  assert.equal(parseCommit("chore(deps): update dependencies\n\nRelease: patch\n" + pair("Security")).impact, "patch");
  assert.equal(parseCommit("revert: remove feature\n\nRevert-Reason: Incompatible settings\nRelease: none").impact, "none");
  for (const bang of ["!", ""]) assert.equal(parseCommit("fix(config)" + bang + ": replace setup\n\n" + migration).impact, "breaking");
});

test("reject invalid subjects, downgrade attempts, conflicting categories and malformed metadata", () => {
  for (const input of ["", "misc: change data", "fix: fix this.", "chore(API): change", "docs: 說明",
    "chore: check\n\nBREAKING  CHANGE: Migrate keys", "chore: check\n\nBREAKING_CHANGE: Migrate keys",
    "chore: " + "x".repeat(66), "feat: add command", "fix: fix data", "fix: update\n" + pair("Fix"),
    "fix: update\n\nRelease: none\n" + pair("Fix"), "feat: add\n\nRelease: patch\n" + pair("New"),
    "fix!: migrate\n\n" + pair("Breaking"), "fix!: migrate\n\nRelease: patch\n" + migration,
    "fix: change\n\nBREAKING CHANGE: ", "revert: remove\n\nRelease: none", "revert: remove\n\nRevert-Reason: unstable",
    "chore: check\n\nRelease: none\nRelease: none", "docs: check\n\nRelease: major", "build: check\n\nrelease: minor",
    "docs: check\n\n" + pair("Fix"), "fix: test\n\n" + pair("New"), "feat: test\n\n" + pair("Fix"),
    "fix: change\n\nFix(zh-Hant): 修正錯誤", fix.replace("en-US", "en-us"), fix.replace("zh-Hant", "zh-TW"),
    fix.replace("Fix(en-US)", "New(en-US)"), fix.replace("Fix fixture data", "修正測試資料"),
    fix.replace("修正測試資料", "Fix fixture data"), fix + "\nOther(en-US): text", fix + "\nRelease : none",
    "security: change\n\n" + pair("Fix"), "docs: test\n\nFix(en-US): text", "docs: test\n\nBREAKING-CHANGE: bad"]) {
    assert.throws(() => parseCommit(input), { name: "Error" }, input);
  }
});

test("never interpolate commit text or markup into release notes", () => {
  for (const text of ["@everyone", "<script>", "[click](url)", "https://example.test", "www.example", "a\u202eb",
    "\u0000", "\u200d", "**bold**", "&#64;", "x".repeat(241), "\x60rm\x60", "\u2028", "  "]) {
    assert.throws(() => parseCommit(fix.replace("Fix fixture data", text)));
  }
  const changes = [{ ...parseCommit(fix), sha: legacy.activation }];
  const notes = renderReleaseNotes(changes, "0.28.0", legacy.activation);
  assert.ok(notes.indexOf("修正測試資料") < notes.indexOf("<summary>English"));
  assert.ok(notes.includes("/commit/" + legacy.activation) && notes.includes("/compare/0.28.0..." + legacy.activation));
  assert.throws(() => renderReleaseNotes(changes, "0.28.0", "-h"));
});

test("choose a single highest impact and require an explicit, exact major milestone", () => {
  const next = (previous, levels, milestone) => decide(previous, levels.map(impact => ({ impact })), milestone).version;
  assert.equal(next("0.9.9", ["none", "none"]), null);
  assert.equal(next("0.9.9", ["patch", "patch"]), "0.9.10");
  assert.equal(next("0.9.9", ["minor", "patch", "minor"]), "0.10.0");
  assert.equal(next("0.9.9", ["minor", "breaking"]), "0.10.0");
  assert.equal(next("1.9.9", ["breaking", "minor"]), "2.0.0");
  assert.equal(next("0.9.9", ["breaking"], "1.0.0"), "1.0.0");
  assert.equal(next("2.9.9", ["patch"], "3.0.0"), "3.0.0");
  assert.throws(() => next("0.9.9", ["patch"], "2.0.0"));
  assert.throws(() => next("0.9.9", [], "1.0.0"));
  assert.throws(() => next("0.9.9", ["major"]));
  for (const version of ["00.28.1", "0.28.01", "0.28.1\n", "0.28.1-beta", "0.28.1+meta", "1.0.9999999999999999"]) {
    assert.throws(() => validateVersion(version));
  }
});

test("reconcile releases and tags including drafts, prereleases and inconsistent latest", () => {
  const releases = [published("0.9.0"), published("0.10.0"), { ...published("0.11.0"), prerelease: true },
    { ...published("0.12.0"), draft: true }, published("v1.0.0")];
  const tags = ["0.9.0", "0.10.0", "0.11.0", "v1.0.0"];
  assert.equal(selectBase(releases, tags, "0.10.0"), "0.10.0");
  assert.throws(() => selectBase(releases, tags, "0.9.0"));
  assert.throws(() => selectBase(releases, [...tags, "0.12.0"], "0.10.0"));
  assert.throws(() => selectBase([], tags, "0.10.0"));
  assert.throws(() => selectBase(releases, ["0.9.0"], "0.10.0"));
});

test("historical prefix is complete, ordered, traceable and cannot be extended", () => {
  // The checked-out PR merge tree has a different first parent from the reviewed head.
  const head = process.env.YINLA_HISTORY_HEAD || git("rev-parse", "HEAD").trim();
  const ids = range(legacy.base, head).slice(0, 13);
  assert.equal(ids.length, 13);
  assert.ok(git("diff", "--name-status", "0.27.1", "0.28.0").includes("A\tsrc/services/weatherAlertSummary.js"));
  const plan = planRange("0.28.0", ids.at(-1), { tags: ["0.28.0"] });
  assert.throws(() => planRange("0.28.0", ids.at(-1), { tags: ["0.28.0", "0.29.0"] }), /already exists/);
  assert.equal(plan.version, "0.29.0");
  assert.equal(plan.current, "0.28.1");
  assert.equal(plan.changes[3].impact, "none");
  assert.equal(plan.changes.filter(c => c.impact === "breaking").length, 2);
  assert.equal(checkRange(ids[4], ids[12]), 8);
  assert.throws(() => bootstrap(ids.slice(0, -1)));
  assert.throws(() => bootstrap([ids[1], ...ids.slice(1)]));
  assert.throws(() => bootstrap(ids, { ...legacy, commits: [...legacy.commits, legacy.commits[0]] }));
  assert.throws(() => planRange("0.28.0", ids[12], { releases: [{ tag_name: "0.29.0" }] }));
  assert.throws(() => calculate(ids[12], { releases: [published("0.28.0")], latest: "0.28.0",
    tags: [{ name: "0.28.0", commit: { sha: ids[3] } }] }));
});

test("GitHub pagination, redirect refusal, stale main and untrusted contexts fail closed", async () => {
  const api = github("fixture", async (url, options) => {
    assert.equal(options.redirect, "error");
    if (url.endsWith("/commits/main")) return Response.json({ sha: legacy.base });
    if (url.includes("page=2")) return Response.json([1]);
    if (url.includes("/tags?")) return Response.json(Array(100).fill(1));
    return new Response("", { status: 404 });
  });
  assert.equal((await api.list("tags")).length, 101);
  await assert.rejects(api.fresh(legacy.activation));
  await api.fresh(legacy.base);
  await assert.rejects(api.request("missing"));
  assert.equal(await api.request("missing", "GET", undefined, true), null);
  const env = { GITHUB_SHA: legacy.base, GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/main",
    GITHUB_REPOSITORY: repo, RELEASE_MODE: "draft", GH_TOKEN: "fixture" };
  assert.equal(trust(env, ["draft"]), legacy.base);
  for (const key of Object.keys(env)) assert.throws(() => trust({ ...env, [key]: "" }, ["draft"]));
  await assert.rejects(publish("publish", env));
});

function fixture(t) {
  const cwd = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "yinla-history-"));
  t.after(() => {
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  process.chdir(dir);
  git("init", "--quiet", "-b", "main");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("config", "core.hooksPath", "/dev/null");
  const version = "1.2.3";
  const pkg = { name: "yinla", version };
  const lock = { ...pkg, packages: { "": pkg, example: { version: "5.0.0" } } };
  fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
  fs.writeFileSync("package-lock.json", JSON.stringify(lock, null, 2) + "\n");
  fs.writeFileSync("CHANGELOG.md", "# Changelog\n\n<!-- generated by YINLA release tooling -->\n\n## 1.2.3\n\nHistorical\n");
  const commit = title => {
    git("add", "--", ".");
    git("commit", "-q", "--allow-empty", "-m", title);
    return git("rev-parse", "HEAD").trim();
  };
  const base = commit("chore: initialize fixture");
  git("tag", "-a", version, "-m", "Base");
  const source = commit(fix);
  return { base, source, commit, version };
}

test("validate message files, literal SHAs, shallow histories, bad commits, divergence and merge commits", t => {
  const { base, source, commit, version } = fixture(t);
  assert.equal(tagSha(version), base);
  assert.equal(checkRange(base, source), 1);
  fs.writeFileSync("message", fix + "\n# ignored comment\n");
  main(["--file", "message"]);
  assert.throws(() => main(["--file"]));
  assert.throws(() => range(base, "-h"));
  assert.throws(() => range(base, "f".repeat(40)));
  assert.throws(() => range(base, base));
  assert.throws(() => range(source, base));
  const invalid = commit("fix: undocumented");
  assert.throws(() => checkRange(base, invalid), new RegExp(invalid));
  const merged = git("commit-tree", "HEAD^{tree}", "-p", source, "-p", invalid, "-m", "chore: merge").trim();
  assert.throws(() => range(source, merged));
  fs.writeFileSync(".git/shallow", base + "\n");
  assert.throws(() => range(base, source), /complete history/);
});

function generated(plan, commit) {
  const files = releaseFiles(plan);
  assert.equal(JSON.parse(files["package-lock.json"]).packages.example.version, "5.0.0");
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(name, content);
  return commit(releaseTitle(plan.version, plan.previous));
}

test("release intent is exact, is not recursive, and rejects changes to the candidate", t => {
  const { source, commit, version } = fixture(t);
  const plan = planRange(version, source);
  assert.equal(plan.version, "1.2.4");
  const target = generated(plan, commit);
  assert.equal(checkRange(source, target), 1);
  assert.equal(planRange(version, target).releaseSha, target);
  assert.throws(() => planRange(version, target, { tags: ["1.2.4"] }));
  const later = commit("docs: add notes");
  assert.throws(() => planRange(version, later), /Stale/);
  git("tag", "1.2.4", target);
  assert.equal(planRange("1.2.4", later).version, null);
  fs.writeFileSync("unrelated", "not generated");
  assert.throws(() => checkRange(later, commit("chore(release): prepare 1.2.5 from 1.2.4")));
  assert.throws(() => checkRange(source, later));
});

test("offline preview replays the same catalog without granting publication authority", async t => {
  const { source, version, base } = fixture(t);
  fs.writeFileSync("inventory.json", JSON.stringify({ releases: [published(version)],
    tags: [{ name: version, commit: { sha: base } }], latest: version }));
  t.mock.method(global, "fetch", async () => { throw new Error("unexpected network"); });
  const output = t.mock.method(console, "log", () => {});
  const args = [source, "--inventory", "inventory.json"];
  await run("preview", args, {});
  assert.equal(JSON.parse(output.mock.calls[0].arguments[0]).version, "1.2.4");
  for (const command of ["plan", "prepare", "stage", "draft"]) {
    await assert.rejects(run(command, args, {}), /live inventory/);
  }
});

test("create once, update owned drafts and reject duplicates, changed branches and stale candidates", async t => {
  const { source, version } = fixture(t);
  const plan = planRange(version, source);
  const { title, body } = proposal(plan);
  const branch = "release/yinla-" + source;
  const pull = { title, body, user: { login: "github-actions[bot]" }, draft: true, number: 1,
    head: { ref: branch, sha: legacy.base, repo: { full_name: repo } } };
  let existing = null;
  let pulls = [];
  let tree = source;
  const api = {
    fresh: async id => assert.equal(id, source),
    list: async () => pulls,
    request: async (route, method, data) => {
      if (route.startsWith("git/ref/")) return existing;
      if (route === "git/commits/" + source) return { tree: { sha: source } };
      if (route === "git/trees") {
        assert.equal(data.tree.length, 3);
        return { sha: tree };
      }
      if (route.startsWith("git/commits")) return { sha: legacy.base, parents: [{ sha: source }], tree: { sha: source }, message: title };
      if (route === "git/refs") existing = { object: { sha: data.sha } };
      if (route === "pulls") {
        assert.equal(data.draft, true);
        pulls = [pull];
      }
    },
  };
  assert.equal(await preparePR(api, { ...plan, version: null }), "skip");
  assert.equal(await preparePR(api, { ...plan, releaseSha: legacy.base }), "skip");
  assert.equal(await preparePR(api, plan), "created");
  assert.equal(await preparePR(api, plan), "unchanged");
  pulls = [{ ...pull, title: "old" }];
  assert.equal(await preparePR(api, plan), "updated");
  pulls = [{ ...pull, head: { ...pull.head, ref: branch + "old" } }];
  assert.equal(await preparePR(api, plan), "created");
  pulls = [pull, pull];
  await assert.rejects(preparePR(api, plan), /Duplicate/);
  pulls = [pull];
  tree = legacy.activation;
  await assert.rejects(preparePR(api, plan), /content changed/);
  await assert.rejects(preparePR({ ...api, fresh: async () => { throw new Error("stale"); } }, plan), /stale/);
});

test("publish only the sealed, approved main intent, then promote and announce explicitly", async t => {
  const { version, source, commit, base } = fixture(t);
  const plan = planRange(version, source);
  const id = generated(plan, commit);
  plan.releaseSha = id;
  const receipt = { name: "fixture/yinla", tag: revisionTag(plan, "12", "1"), run: "12", attempt: "1",
    archive: "a".repeat(64), config: "sha256:" + "b".repeat(64), digest: "sha256:" + "c".repeat(64), previous: "absent" };
  const sealed = "receipt-" + hash(JSON.stringify(receipt));
  const release = { ...published(plan.version), id: 42, target_commitish: id, draft: true,
    name: "YINLA v" + plan.version, author: { login: "github-actions[bot]" }, body: releaseBody(plan, receipt),
    html_url: url + "/releases/tag/" + plan.version };
  const env = { GITHUB_SHA: id, RELEASE_ID: "42", RELEASE_MODE: "stable", GITHUB_REPOSITORY: repo, GH_TOKEN: "fixture",
    GITHUB_REF: "refs/heads/main", GITHUB_EVENT_NAME: "workflow_dispatch", DOCKERHUB_USERNAME: "fixture" };
  const catalog = { releases: [published(version), release], tags: [{ name: version, commit: { sha: base } }], latest: version };
  let approval = "APPROVED";
  let submitted = "2026-11-30T12:00:00Z";
  let body = proposal(plan).body;
  let expired = false;
  // A rebase can change the commit ID while retaining the reviewed tree and parent.
  const reviewedId = git("commit-tree", "HEAD^{tree}", "-p", source, "-m", "Reviewed fixture").trim();
  let count = 0;
  const api = {
    fresh: async target => assert.equal(target, id),
    list: async route => {
      if (route.endsWith("/reviews")) return [{ user: { type: "User", login: "reviewer" },
        author_association: "MEMBER", commit_id: reviewedId, submitted_at: submitted, state: approval }];
      if (route.endsWith("/pulls")) return [{ user: release.author, ...proposal(plan), body, base: { ref: "main" },
        merged_at: "2026-12-01", merge_commit_sha: id, number: 2,
        head: { repo: { full_name: repo }, ref: "release/yinla-" + source, sha: reviewedId } }];
      return catalog[route];
    },
    request: async (route, method) => {
      if (route === "releases/latest") return { tag_name: catalog.latest };
      if (route.startsWith("collaborators/")) return { permission: "write" };
      if (route === "git/commits/" + reviewedId) return { tree: { sha: git("rev-parse", "HEAD^{tree}").trim() }, parents: [{ sha: source }] };
      if (route === "actions/runs/12") return { event: "push", path: ".github/workflows/main.yml",
        head_branch: "main", head_sha: id, conclusion: "success", run_attempt: 2 };
      if (route.includes("/artifacts?")) return { total_count: 1, artifacts: [{ name: sealed, expired }] };
      if (route.startsWith("git/ref/")) return null;
      if (route.startsWith("commits/")) return { sha: id };
      assert.equal(route, "releases/42");
      if (method === "PATCH") {
        count++;
        release.draft = false;
        catalog.latest = plan.version;
        catalog.tags.push({ name: plan.version, commit: { sha: id } });
      }
      return { ...release };
    },
  };
  let latest = null;
  const connect = async () => async (tag, manifest) => {
    if (manifest) latest = manifest;
    return tag === "latest" ? latest : receipt;
  };
  const call = command => publish(command, env, api, connect, async () => "announced");
  assert.throws(() => reconcile({ ...release, body: release.body + "changed" }, catalog, id, "fixture"));
  await assert.rejects(verifySeal(api, id, { ...receipt, previous: receipt.config }), /sealed/);
  expired = true;
  await assert.rejects(call("publish"), /expired/);
  expired = false;
  for (const time of [undefined, "bad", "2026-12-02T00:00:00Z"]) {
    submitted = time;
    await assert.rejects(reviewed(api, plan), /approval/);
  }
  submitted = "2026-11-30T12:00:00Z";
  body = proposal(plan).body + " altered";
  await assert.rejects(reviewed(api, plan), /Release PR/);
  body = proposal(plan).body.replaceAll("\n", "\r\n");
  approval = "DISMISSED";
  await assert.rejects(reviewed(api, plan), /approval/);
  approval = "CHANGES_REQUESTED";
  await assert.rejects(reviewed(api, plan), /approval/);
  approval = "APPROVED";
  await assert.rejects(call("promote"), /Publication required/);
  assert.equal(await call("publish"), "published");
  assert.equal(await call("publish"), "already published");
  assert.equal(count, 1);
  await assert.rejects(call("announce"), /Promotion/);
  assert.equal(await call("promote"), "promoted");
  assert.equal(await call("promote"), "unchanged");
  assert.equal(await call("announce"), "announced");
  env.GITHUB_EVENT_NAME = "release";
  env.GITHUB_REF = "refs/tags/" + plan.version;
  assert.equal(await call("publish"), "already published");
  catalog.tags[1].commit.sha = base;
  await assert.rejects(call("promote"), /collision/);
});
