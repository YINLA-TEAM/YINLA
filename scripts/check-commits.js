#!/usr/bin/env node
const { readFileSync } = require("node:fs");
const { check, git, range, readCommit, parseCommit } = require("./commit-policy");
const { bootstrap, planRange, hash, metadata } = require("./generate-release-notes");
const legacy = require("../release/bootstrap.json");

function checkRange(base, head) {
  const ids = range(base, head);
  let offset = 0;
  // The first integration can include the reviewed 8 commits already in PR #8.
  if (legacy.commits.slice(0, -1).some(row => row.sha === base) || base === legacy.base) {
    const prefix = range(legacy.base, head);
    bootstrap(prefix);
    offset = legacy.commits.length - (prefix.length - ids.length);
  }
  const commits = ids.slice(offset).map(readCommit);
  if (commits.some(c => c.title.startsWith("chore(release): prepare "))) {
    check(ids.length === 1, "A Release PR must contain exactly one generated commit");
    const previous = commits[0].title.split(" from ")[1];
    check(planRange(previous, head).releaseSha === head, "Invalid release commit");
  } else if (commits.length) {
    const start = ids[offset - 1] || base;
    check(metadata(start).version === metadata(head).version, "Version changes belong in a Release PR");
    const changelog = git("ls-tree", start, "--", "CHANGELOG.md");
    if (!changelog && git("ls-tree", head, "--", "CHANGELOG.md")) {
      check(hash(git("show", head + ":CHANGELOG.md")) === "3cf38088f927e5013c957b7a11f9afa696d11cc3cedbaebd14dab78081ea8569",
        "Unexpected initial changelog");
    }
    if (changelog) check(git("ls-tree", head, "--", "CHANGELOG.md") === changelog, "Only the release generator may change CHANGELOG.md");
  }
  return ids.length;
}

function main(args) {
  const [mode, first, second] = args;
  if (mode === "--file" && args.length === 2) {
    parseCommit(readFileSync(first, "utf8").replace(/^#.*$/gm, ""));
  } else if (mode === "--range" && args.length === 3) {
    console.log("Validated %d commits", checkRange(first, second));
  } else throw new Error("Use --file COMMIT_EDITMSG or --range BASE_SHA HEAD_SHA");
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error("Commit gate failed: %s. See commit.md", error.message);
    process.exitCode = 1;
  }
}
module.exports = { checkRange, main };
