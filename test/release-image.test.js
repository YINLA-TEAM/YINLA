const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const { hash } = require("../scripts/generate-release-notes");
const { registry, revisionTag, validateImage, validateReceipt, seal, promote, createDraft } = require("../scripts/release-image");
const { buildVersion } = require("../src/utils/buildVersion");

const plan = { releaseSha: "f".repeat(40), version: "1.2.3", notes: "Fixture" };
const env = { DOCKERHUB_USERNAME: "owner", DOCKERHUB_TOKEN: "fixture" };
const config = "sha256:" + "b".repeat(64);
const bytes = JSON.stringify({ config: { digest: config } });
const image = { config, digest: "sha256:" + hash(bytes) };
const tag = revisionTag(plan, "12", "1");
const receipt = { ...image, name: "owner/yinla", tag, previous: "absent", archive: "a".repeat(64), run: "12", attempt: "1" };

test("require exact platform, build metadata and same run provenance across retries", () => {
  const labels = { "org.opencontainers.image.version": plan.version, "org.opencontainers.image.revision": plan.releaseSha };
  const inspected = { Os: "linux", Architecture: "amd64", Id: config,
    Config: { Labels: labels, Env: ["YINLA_REVISION=" + plan.releaseSha] } };
  assert.equal(validateImage(inspected, plan), config);
  assert.throws(() => validateImage(inspected, { ...plan, version: "1.2.4" }));
  assert.throws(() => validateImage(inspected, { ...plan, releaseSha: "e".repeat(40) }));
  assert.throws(() => validateImage({ ...inspected, Architecture: "arm64" }, plan));
  assert.equal(validateReceipt(plan, receipt, "owner"), receipt);
  for (const key of Object.keys(receipt)) assert.throws(() => validateReceipt(plan, { ...receipt, [key]: "" }, "owner"));
  assert.equal(buildVersion(plan.releaseSha), "v" + require("../package.json").version + " (ffffffffffff)");
  assert.match(buildVersion("invalid"), /\(local\)/);
});

test("Registry checks response bytes, redirects, unknown manifests and verified PUT digest", async () => {
  const calls = [];
  const manifest = await registry(env, true, async (url, options) => {
    assert.equal(options.redirect, "error");
    calls.push([String(url), options.method]);
    if (calls.length === 1) return Response.json({ token: "session" });
    if (url.endsWith("missing")) return Response.json({ errors: [{ code: "MANIFEST_UNKNOWN" }] }, { status: 404 });
    assert.equal(options.headers.Authorization, "Bearer session");
    return new Response(url.endsWith("changed") ? "{}" : bytes, {
      headers: { "docker-content-digest": image.digest, "content-type": "application/vnd.oci.image.manifest.v1+json" },
    });
  });
  const manifestData = await manifest(tag);
  assert.equal(manifestData.config, config);
  assert.equal(await manifest("missing"), null);
  await manifest(plan.version, manifestData);
  assert.equal(calls.at(-1)[1], "PUT");
  await assert.rejects(manifest("changed"), /Corrupt/);
  await assert.rejects(manifest("../outside"));
});

test("retry partial registry writes without overwriting immutable tags or moved latest", async () => {
  const stored = new Map();
  let failed = false;
  let pushes = 0;
  const manifest = async (name, data) => {
    if (data && !failed) {
      failed = true;
      throw new Error("offline");
    }
    if (data) stored.set(name, data);
    return stored.get(name);
  };
  const sealImages = () => seal(manifest, () => { pushes++; stored.set(tag, image); }, tag, plan.version, config);
  await assert.rejects(sealImages(), /offline/);
  assert.equal(await sealImages(), image.digest);
  assert.equal(await sealImages(), image.digest);
  assert.equal(pushes, 1);
  assert.equal(stored.has("latest"), false);
  stored.set("latest", { digest: config });
  await assert.rejects(promote(plan, receipt, manifest), /moved/);
  stored.set(plan.version, { config: "different" });
  await assert.rejects(sealImages(), /different/);
  await assert.rejects(promote(plan, receipt, manifest), /missing/);
  stored.set(plan.version, { config, digest: "different" });
  await assert.rejects(sealImages(), /collision/);
});

test("create draft from the original verification attempt only, even after a job retry", async t => {
  t.mock.method(global, "fetch", async request => request instanceof URL ? Response.json({ token: "fixture" }) :
    new Response(bytes, { headers: { "docker-content-digest": image.digest,
      "content-type": "application/vnd.docker.distribution.manifest.v2+json" } }));
  const api = { fresh: async id => assert.equal(id, plan.releaseSha), request: async (path, method, payload) => {
    assert.equal(method, "POST");
    assert.equal(path, "releases");
    return payload;
  } };
  const input = { ...env, IMAGE_RECEIPT: JSON.stringify(receipt), IMAGE_HASH: receipt.archive,
    GITHUB_RUN_ID: receipt.run, GITHUB_RUN_ATTEMPT: "2", IMAGE_ATTEMPT: "1" };
  const draft = await createDraft(api, plan, input);
  assert.ok(draft.draft && !draft.prerelease);
  assert.equal(draft.target_commitish, plan.releaseSha);
  assert.ok(draft.body.includes(receipt.digest));
  await assert.rejects(createDraft(api, plan, { ...input, IMAGE_HASH: "0".repeat(64) }), /Unrelated/);
  await assert.rejects(createDraft(api, plan, { ...input, GITHUB_RUN_ID: "3" }), /Unrelated/);
});

test("execute the actual CI aggregate against missing, extra, skipped, cancelled and failed jobs", () => {
  const ci = fs.readFileSync(".github/workflows/ci.yml", "utf8");
  const expression = ci.split("Require each expected result")[1].split("jq -e '")[1].split("' <<<")[0];
  const jobs = ["quality", "dependencies", "codeql", "workflows", "image"];
  const verdict = results => spawnSync("jq", ["-e", expression], { input: JSON.stringify(results) }).status;
  const results = Object.fromEntries(jobs.map(job => [job, { result: "success" }]));
  assert.equal(verdict(results), 0);
  for (const job of jobs) {
    for (const status of ["skipped", "cancelled", "failure", null]) {
      assert.equal(verdict({ ...results, [job]: { result: status } }), 1);
    }
    assert.equal(verdict({ ...results, [job]: undefined }), 1);
  }
  assert.equal(verdict({ ...results, extra: { result: "success" } }), 1);
});

test("keep untrusted CI read only and explicitly call announcement after protected stable promotion", () => {
  const [ci, main, stable] = ["ci", "main", "release-announcement"].map(name =>
    fs.readFileSync(".github/workflows/" + name + ".yml", "utf8"));
  assert.doesNotMatch(ci, /secrets\.|pull_request_target|: write/);
  assert.match(ci, /pull_request\.head\.sha \|\| github\.sha/);
  assert.match(ci, /needs: \[quality, dependencies, codeql, workflows, image\]/);
  assert.match(ci, /if: \x24\{\{ always\(\) \}\}/);
  assert.match(ci, /--severity HIGH,CRITICAL/);
  assert.match(main, /needs\.verify\.result == 'success'/);
  assert.match(main, /YINLA_RELEASE_MODE \|\| 'dry-run'/);
  assert.doesNotMatch(main, /:latest|LITELLM|RELEASE_AI|publish-release/);
  assert.match(ci, /YINLA_HISTORY_HEAD: .*pull_request\.head\.sha \|\| github\.sha.*\n +run: npm run coverage/);
  const guard = 'test "$(git rev-parse HEAD)" = "$GITHUB_SHA"';
  const jobs = stable.split("uses: actions/checkout@").slice(1);
  assert.equal(jobs.length, 3);
  for (const job of jobs) {
    assert.ok(job.indexOf(guard) > job.indexOf("ref: refs/heads/main") && job.includes("ref: refs/heads/main"));
    assert.ok(job.indexOf(guard) < job.indexOf("uses: actions/setup-node@"));
  }
  const check = sha => spawnSync("bash", ["-c", guard], { env: { ...process.env, GITHUB_SHA: sha } }).status;
  assert.equal(check(spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim()), 0);
  assert.equal(check("0".repeat(40)), 1);
  assert.match(stable, /workflow_dispatch:/);
  assert.match(stable, /needs: publish[\s\S]+needs: promote[\s\S]+node scripts\/publish-release.js announce/);
  assert.match(stable, /YINLA_RELEASE_MODE == 'stable'/);
  for (const workflow of [main, stable]) assert.match(workflow, /concurrency:[\s\S]+cancel-in-progress: false/);
  for (const workflow of [ci, main, stable]) {
    for (const line of workflow.split("\n").filter(l => l.includes("uses:") && !l.includes("uses: ./"))) {
      assert.match(line, /@[a-f0-9]{40} /);
    }
  }
});

test("resolve one linux/amd64 manifest without replacing the attested index bytes", async () => {
  const child = { digest: image.digest, platform: { os: "linux", architecture: "amd64" } };
  const proof = { digest: "sha256:" + "a".repeat(64), platform: { os: "unknown", architecture: "unknown" },
    annotations: { "vnd.docker.reference.type": "attestation-manifest", "vnd.docker.reference.digest": child.digest } };
  const index = JSON.stringify({ manifests: [child, proof] });
  const root = "sha256:" + hash(index);
  let members;
  let wrongChild = false;
  const read = await registry(env, false, async url => {
    if (url instanceof URL) return Response.json({ token: "fixture" });
    const nested = url.endsWith("/" + child.digest);
    const payload = nested ? (wrongChild ? "{}" : bytes) : JSON.stringify({ manifests: members });
    return new Response(payload, { headers: { "docker-content-digest": "sha256:" + hash(payload),
      "content-type": "application/vnd.oci.image." + (nested ? "manifest" : "index") + ".v1+json" } });
  });
  members = [child, proof];
  const verified = await read(tag);
  assert.equal(verified.digest, root);
  assert.equal(verified.config, config);
  assert.equal(verified.bytes.toString(), index);
  assert.equal(await seal(read, assert.fail, tag, plan.version, config, root), root);
  await assert.rejects(seal(read, assert.fail, tag, plan.version, config, image.digest), /verified/);
  wrongChild = true;
  await assert.rejects(read(tag), /manifest/);
  wrongChild = false;
  for (members of [[child, child], [proof], [child, { ...proof, annotations: {} }]]) {
    await assert.rejects(seal(read, assert.fail, tag, plan.version, config), /different|verified/);
  }
});

test("derive the config digest from the exact saved tag, independently of the Docker image ID", () => {
  const { archiveConfig } = require("../scripts/release-image");
  const local = "yinla:" + plan.releaseSha;
  const raw = JSON.stringify({ os: "linux", architecture: "amd64", config: {
    Labels: { "org.opencontainers.image.version": plan.version, "org.opencontainers.image.revision": plan.releaseSha },
    Env: ["YINLA_REVISION=" + plan.releaseSha],
  } });
  for (const file of ["blobs/sha256/" + hash(raw), hash(raw) + ".json"]) {
    const rows = [{ RepoTags: [local], Config: file }];
    const read = path => Buffer.from(path === "manifest.json" ? JSON.stringify(rows) : raw);
    assert.equal(archiveConfig(local, plan, read), "sha256:" + hash(raw));
    assert.throws(() => archiveConfig("other", plan, read));
    assert.throws(() => archiveConfig(local, { ...plan, version: "1.2.4" }, read));
    rows[0].Config = "blobs/sha256/" + "0".repeat(64);
    assert.throws(() => archiveConfig(local, plan, read));
    rows[0].Config = "../config";
    assert.throws(() => archiveConfig(local, plan, read));
  }
});
