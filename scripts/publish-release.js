const { check, sha, git } = require("./commit-policy");
const { hash, repo, compareVersions, validateVersion, url } = require("./generate-release-notes");
const { reviewed, inventory, calculate, github } = require("./release");
const { promote, verifyRegistry, registry, releaseBody, validateReceipt } = require("./release-image");
const { announceRelease, ANNOUNCEMENT_MARKER, PENDING_MARKER, isEligibleRelease } = require("./announce-release");

function reconcile(release, catalog, id, owner) {
  const version = validateVersion(release.tag_name);
  const stable = isEligibleRelease(release);
  check(release.target_commitish === sha(id) && release.prerelease === false &&
    release.name === "YINLA v" + version && release.author.login === "github-actions[bot]" &&
    catalog.releases.filter(r => r.tag_name === version).length === 1 &&
    catalog.releases.some(r => r.id === release.id && r.tag_name === version && r.draft === release.draft),
  "Release identity or state changed");
  const tag = catalog.tags.find(t => t.name === version);
  check(stable ? tag?.commit.sha === id && catalog.latest === version &&
    release.html_url === url + "/releases/tag/" + version : release.draft && !tag,
  "Stable version collision, stale release or mismatched tag");
  const releases = catalog.releases.filter(r => r.id !== release.id);
  const tags = catalog.tags.filter(t => t.name !== version);
  const previous = releases.filter(r => !r.draft && !r.prerelease && /^\d+\.\d+\.\d+$/.test(r.tag_name))
    .map(r => r.tag_name).sort(compareVersions).at(-1);
  const plan = calculate(id, { releases, tags, latest: stable ? previous : catalog.latest });
  check(plan.releaseSha === id && plan.version === version, "Recomputed release intent differs");
  const match = /<!-- yinla-image (\{[^\n]+\}) -->/.exec(release.body);
  check(match, "Missing image receipt");
  const receipt = validateReceipt(plan, JSON.parse(match[1]), owner);
  const expected = releaseBody(plan, receipt);
  check((stable ? ["", "\n\n" + PENDING_MARKER, "\n\n" + ANNOUNCEMENT_MARKER] : [])
    .some(suffix => release.body === expected + suffix) || release.body === expected, "Unreviewed release body");
  return { plan, receipt, stable };
}

async function verifySeal(api, id, receipt) {
  const path = "actions/runs/" + receipt.run;
  const run = await api.request(path);
  check(run.event === "push" && run.path === ".github/workflows/main.yml" && run.head_branch === "main" &&
    run.head_sha === id && run.conclusion === "success" && run.run_attempt >= Number(receipt.attempt),
  "Untrusted verification run");
  const name = "receipt-" + hash(JSON.stringify(receipt));
  const result = await api.request(path + "/artifacts?name=" + name);
  check(result.total_count === 1 && result.artifacts[0].name === name && result.artifacts[0].expired === false,
    "Missing or expired sealed receipt");
}

async function publish(command, env, api = github(env.GH_TOKEN), connect = registry, announce = announceRelease) {
  const id = sha(env.GITHUB_SHA);
  const releaseId = env.RELEASE_ID;
  check(env.RELEASE_MODE === "stable" && env.GITHUB_REPOSITORY === repo && env.GH_TOKEN &&
    /^[1-9]\d*$/.test(releaseId) && ["publish", "promote", "announce"].includes(command) &&
    git("rev-parse", "HEAD").trim() === id, "Unauthorized publication context");
  await api.fresh(id);
  const release = await api.request("releases/" + releaseId);
  check(String(release.id) === releaseId && (
    (env.GITHUB_EVENT_NAME === "workflow_dispatch" && env.GITHUB_REF === "refs/heads/main") ||
    (env.GITHUB_EVENT_NAME === "release" && env.GITHUB_REF === "refs/tags/" + release.tag_name && !release.draft)),
  "Untrusted ref or event");
  const { plan, receipt, stable } = reconcile(release, await inventory(api), id, env.DOCKERHUB_USERNAME);
  await reviewed(api, plan);
  await verifySeal(api, id, receipt);
  const manifest = await connect(env, command === "promote");
  await verifyRegistry(plan, receipt, manifest);
  await api.fresh(id);
  if (command === "publish") {
    if (stable) return "already published";
    const current = await api.request("releases/" + releaseId);
    check(current.draft && current.body === release.body && current.updated_at === release.updated_at &&
      current.tag_name === plan.version && current.target_commitish === id && current.name === release.name &&
      current.prerelease === false, "Draft changed before publication");
    check(!await api.request("git/ref/tags/" + plan.version, "GET", undefined, true), "Tag already exists");
    const updated = await api.request("releases/" + releaseId, "PATCH", { draft: false, make_latest: "true" });
    check(updated.id === release.id && isEligibleRelease(updated) && updated.tag_name === plan.version &&
      updated.body === release.body && (await api.request("commits/" + plan.version)).sha === id, "Unconfirmed publication");
    return "published";
  }
  check(stable, "Publication required before promotion");
  if (command === "promote") return promote(plan, receipt, manifest);
  check((await manifest("latest"))?.digest === receipt.digest, "Promotion must finish before announcement");
  return announce(release, { repository: repo, token: env.GH_TOKEN, webhookUrl: env.DISCORD_RELEASE_WEBHOOK_URL });
}

if (require.main === module) {
  publish(process.argv[2], process.env).then(result => console.log(result)).catch(() => {
    console.error("Publication stopped. Reconcile the release, registry and delivery marker per docs/ci-release.md");
    process.exitCode = 1;
  });
}
module.exports = { reconcile, publish, verifySeal };
