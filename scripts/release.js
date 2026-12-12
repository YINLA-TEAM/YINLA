#!/usr/bin/env node
const fs = require("node:fs");
const { check, sha, git } = require("./commit-policy");
const { repo, url, hash, planRange, selectBase, tagSha, releaseFiles, releaseTitle } = require("./generate-release-notes");

const branchPrefix = "release/yinla-";
const bot = "github-actions[bot]";
const marker = "<!-- yinla-release-pr -->";

function github(token, fetchFn = fetch) {
  async function request(path, method = "GET", body, optional = false) {
    const response = await fetchFn("https://api.github.com/repos/" + repo + "/" + path, {
      method, redirect: "error", signal: AbortSignal.timeout(20000),
      headers: { Accept: "application/vnd.github+json", "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: body && JSON.stringify(body),
    });
    if (optional && response.status === 404) return null;
    check(response.ok, "GitHub request failed (HTTP " + response.status + ")");
    return response.json();
  }
  async function list(path) {
    const all = [];
    for (let page = 1; page <= 100; page++) {
      const rows = await request(path + (path.includes("?") ? "&" : "?") + "per_page=100&page=" + page);
      check(Array.isArray(rows), "Expected GitHub collection");
      all.push(...rows);
      if (rows.length < 100) return all;
    }
    throw new Error("Incomplete GitHub inventory");
  }
  async function fresh(id) {
    check((await request("commits/main")).sha === sha(id), "Stale main SHA");
  }
  return { request, list, fresh };
}

async function inventory(api) {
  const [releases, tags, latest] = await Promise.all([
    api.list("releases"), api.list("tags"), api.request("releases/latest"),
  ]);
  return { releases, tags, latest: latest.tag_name };
}

function calculate(target, { releases, tags, latest }) {
  const names = tags.map(t => t.name);
  const previous = selectBase(releases, names, latest);
  check(tagSha(previous) === tags.find(t => t.name === previous).commit.sha, "Remote and checked-out tag differ");
  return planRange(previous, target, { releases, tags: names });
}

function proposal(plan) {
  const migrations = plan.changes.filter(c => c.migration).map(c => "- " + c.sha + " " + c.migration);
  return {
    title: releaseTitle(plan.version, plan.previous),
    body: [marker, "Base " + plan.previous + " (" + plan.base + ")", "Verified source " + plan.source,
      "Highest impact " + plan.impact + " → " + plan.version + (plan.milestone ? " (major milestone)" : ""),
      plan.bootstrapReview ? "First release decision required. Review release/bootstrap.json." : "",
      plan.migrationReview ? "Migration approval required\n\n" + migrations.join("\n") : "No migration declared.",
      "[Verification](" + url + "/commit/" + plan.source + "/checks) · [Staging and rollback](" +
        url + "/blob/" + plan.source + "/docs/maintenance/operations.md)",
      "Review all entries and risks. Approve CI on the PR head. Publication requires separate approval.",
      plan.notes].filter(Boolean).join("\n\n"),
  };
}

function owned(pr) {
  return pr.user.login === bot && pr.head.repo?.full_name === repo &&
    pr.head.ref.startsWith(branchPrefix) && pr.body?.startsWith(marker);
}

async function preparePR(api, plan) {
  if (!plan.version || plan.releaseSha) return "skip";
  const source = sha(plan.source);
  const branch = branchPrefix + source;
  const proposalData = proposal(plan);
  check(proposalData.body.length < 64000, "Release PR body too long");
  const files = releaseFiles(plan);
  const pulls = (await api.list("pulls?state=open&base=main")).filter(pr =>
    pr.head.ref.startsWith(branchPrefix) || pr.body?.startsWith(marker));
  check(pulls.length <= 1 && pulls.every(owned), "Duplicate or unowned release PR");
  const current = pulls[0];
  await api.fresh(source);
  const existing = await api.request("git/ref/heads/" + branch, "GET", undefined, true);
  let commit;
  if (existing) {
    commit = await api.request("git/commits/" + sha(existing.object.sha));
    check(commit.parents.length === 1 && commit.parents[0].sha === source && commit.message === proposalData.title,
      "Unexpected release branch history");
  }
  const parent = await api.request("git/commits/" + source);
  const tree = await api.request("git/trees", "POST", {
    base_tree: parent.tree.sha,
    tree: Object.entries(files).map(([path, content]) => ({ path, mode: "100644", type: "blob", content })),
  });
  if (commit) check(commit.tree.sha === tree.sha, "Release branch content changed");
  else {
    check(current?.head.ref !== branch, "Missing release branch");
    commit = await api.request("git/commits", "POST", { message: proposalData.title, tree: tree.sha, parents: [source] });
    await api.fresh(source);
    await api.request("git/refs", "POST", { ref: "refs/heads/" + branch, sha: sha(commit.sha) });
  }
  await api.fresh(source);
  if (current?.head.ref === branch) {
    check(current.head.sha === commit.sha, "PR head changed");
    if (current.title === proposalData.title && current.body === proposalData.body) return "unchanged";
    check(current.draft, "Return the Release PR to draft before updating");
    await api.request("pulls/" + current.number, "PATCH", proposalData);
    return "updated";
  }
  if (current) {
    check(current.draft, "Stale Release PR is under review. Return it to draft first");
    await api.request("pulls/" + current.number, "PATCH", { state: "closed" });
  }
  await api.fresh(source);
  await api.request("pulls", "POST", { ...proposalData, head: branch, base: "main", draft: true });
  return "created";
}

async function reviewed(api, plan) {
  const id = sha(plan.releaseSha);
  const pulls = (await api.list("commits/" + id + "/pulls")).filter(pr =>
    owned(pr) && pr.base.ref === "main" && pr.merged_at && pr.merge_commit_sha === id &&
    pr.head.ref === branchPrefix + plan.source && pr.title === releaseTitle(plan.version, plan.previous));
  check(pulls.length === 1, "Missing unique merged Release PR");
  const pr = pulls[0];
  check(pr.body.replaceAll("\r\n", "\n") === proposal(plan).body, "Release PR description changed");
  const reviews = await api.list("pulls/" + pr.number + "/reviews");
  const states = new Map();
  for (const review of reviews) {
    if (review.commit_id === pr.head.sha && review.user.type === "User" &&
      ["OWNER", "MEMBER", "COLLABORATOR"].includes(review.author_association) &&
      ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(review.state)) {
      // Never let a later or undated approval retroactively authorize a merge.
      if (review.state === "APPROVED" && !(Date.parse(review.submitted_at) <= Date.parse(pr.merged_at))) continue;
      states.set(review.user.login, review.state);
    }
  }
  const verdicts = [...states.values()];
  check(verdicts.includes("APPROVED") && !verdicts.includes("CHANGES_REQUESTED"), "Missing current human approval");
  const grants = await Promise.all([...states].filter(([, state]) => state === "APPROVED")
    .map(([login]) => api.request("collaborators/" + encodeURIComponent(login) + "/permission")));
  check(grants.some(grant => ["admin", "maintain", "write"].includes(grant.permission)), "No maintainer approval");
  const detail = await api.request("git/commits/" + sha(pr.head.sha));
  check(detail.tree.sha === git("rev-parse", id + "^{tree}").trim() &&
    detail.parents.length === 1 && detail.parents[0].sha === plan.source, "Reviewed release tree or source changed");
}

function trust(env, modes) {
  check(env.GITHUB_REPOSITORY === repo && env.GITHUB_REF === "refs/heads/main" &&
    env.GITHUB_EVENT_NAME === "push" && env.GH_TOKEN && modes.includes(env.RELEASE_MODE), "Unauthorized release context");
  return sha(env.GITHUB_SHA);
}

async function run(command, args, env = process.env) {
  const api = github(env.GH_TOKEN);
  if (command === "preview") {
    check(args.length === 1 || (args.length === 3 && args[1] === "--inventory"),
      "Use npm run release:plan -- TARGET_SHA [--inventory FILE]");
    const target = sha(args[0]);
    const catalog = args.length === 3 ? JSON.parse(fs.readFileSync(args[2], "utf8")) : await inventory(api);
    const plan = calculate(target, catalog);
    console.log(JSON.stringify(plan, null, 2));
    return;
  }
  check(args.length === 0, "Protected jobs require live inventory");
  const id = trust(env, command === "plan" ? ["dry-run", "draft", "stable"] : ["draft", "stable"]);
  await api.fresh(id);
  const plan = calculate(id, await inventory(api));
  const fingerprint = hash(JSON.stringify(plan));
  if (command === "plan") {
    const action = !plan.version ? "skip" : plan.releaseSha ? "stage" : "prepare";
    fs.appendFileSync(env.GITHUB_OUTPUT, "action=" + action + "\nfingerprint=" + fingerprint + "\n");
    fs.appendFileSync(env.GITHUB_STEP_SUMMARY, plan.version ? proposal(plan).body : "No release required");
    return;
  }
  check(plan.version && env.PLAN_HASH === fingerprint, "Release plan changed after verification");
  if (command === "prepare") return preparePR(api, plan);
  check(plan.releaseSha === id, "A merged release intent is required");
  await reviewed(api, plan);
  const { stage, createDraft } = require("./release-image");
  if (command === "stage") return stage(api, plan, env);
  if (command === "draft") return createDraft(api, plan, env);
  throw new Error("Unknown release operation");
}

if (require.main === module) {
  run(process.argv[2], process.argv.slice(3)).catch(error => {
    console.error("Release stopped: %s", error instanceof TypeError ? "Invalid response or transport failure" : error.message);
    process.exitCode = 1;
  });
}

module.exports = { github, inventory, calculate, proposal, preparePR, reviewed, trust, run };
