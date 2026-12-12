const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const { check, sha } = require("./commit-policy");
const { hash, validateVersion } = require("./generate-release-notes");

function digest(value) {
  check(/^sha256:[a-f0-9]{64}$/.test(value), "Invalid manifest or image digest");
  return value;
}

function repository(owner) {
  check(typeof owner === "string" && /^[a-z0-9][a-z0-9_-]+$/.test(owner), "Invalid Docker Hub owner");
  return owner + "/yinla";
}

// Use exact registry bytes. Neither the docker-save hash nor the image config ID is the manifest digest.
async function registry(env, write, fetchFn = fetch) {
  const name = repository(env.DOCKERHUB_USERNAME);
  const auth = new URL("https://auth.docker.io/token");
  auth.searchParams.set("service", "registry.docker.io");
  auth.searchParams.set("scope", "repository:" + name + (write ? ":pull,push" : ":pull"));
  const headers = {};
  if (write) {
    check(env.DOCKERHUB_TOKEN, "Missing registry authorization");
    headers.Authorization = "Basic " + Buffer.from(env.DOCKERHUB_USERNAME + ":" + env.DOCKERHUB_TOKEN).toString("base64");
  }
  const response = await fetchFn(auth, { headers, redirect: "error", signal: AbortSignal.timeout(15000) });
  check(response.ok, "Registry authentication failed");
  const { token } = await response.json();
  check(token, "Missing registry session");
  const single = ["application/vnd.oci.image.manifest.v1+json", "application/vnd.docker.distribution.manifest.v2+json"];
  const accept = [...single,
    "application/vnd.oci.image.index.v1+json", "application/vnd.docker.distribution.manifest.list.v2+json"];
  async function request(tag, manifest, child = false) {
    if (child) digest(tag);
    else check(/^[a-z0-9][a-z0-9.-]{0,127}$/.test(tag), "Invalid image tag");
    const result = await fetchFn("https://registry-1.docker.io/v2/" + name + "/manifests/" + tag, {
      redirect: "error", signal: AbortSignal.timeout(20000), method: manifest ? "PUT" : "GET",
      headers: { Authorization: "Bearer " + token, Accept: accept.join(", "),
        ...(manifest ? { "Content-Type": manifest.type } : {}) }, body: manifest?.bytes,
    });
    if (!manifest && result.status === 404) {
      check((await result.json()).errors?.[0]?.code === "MANIFEST_UNKNOWN", "Unconfirmed registry absence");
      return null;
    }
    check(result.ok, "Manifest operation failed (HTTP " + result.status + ")");
    const id = digest(result.headers.get("docker-content-digest"));
    if (manifest) {
      check(manifest.digest === id, "Registry changed manifest");
      return;
    }
    const bytes = Buffer.from(await result.arrayBuffer());
    const type = result.headers.get("content-type");
    check(id === "sha256:" + hash(bytes) && accept.includes(type) && (!child || id === tag),
      "Corrupt registry manifest");
    const document = JSON.parse(bytes);
    if (single.includes(type)) return { bytes, type, digest: id, config: document.config?.digest };

    // BuildKit may attach provenance to an index. Keep its exact bytes for promotion.
    check(!child && Array.isArray(document.manifests), "Unexpected nested or invalid manifest index");
    const images = document.manifests.filter(m =>
      m.platform?.os === "linux" && m.platform.architecture === "amd64");
    const [image] = images;
    let config;
    if (images.length === 1 && document.manifests.every(m => m === image ||
      (m.platform?.os === "unknown" && m.platform.architecture === "unknown" &&
       m.annotations?.["vnd.docker.reference.type"] === "attestation-manifest" &&
       m.annotations["vnd.docker.reference.digest"] === image.digest))) {
      config = (await request(image.digest, undefined, true))?.config;
    }
    return { bytes, type, digest: id, config };
  }
  return request;
}

function revisionTag(plan, run, attempt) {
  check(/^[1-9]\d*$/.test(run) && /^[1-9]\d*$/.test(attempt), "Invalid verified run");
  return "sha-" + sha(plan.releaseSha) + "-" + run + "-" + attempt;
}

function validateImage(image, plan) {
  const labels = image.Config.Labels;
  check(image.Os === "linux" && image.Architecture === "amd64" &&
    labels["org.opencontainers.image.revision"] === sha(plan.releaseSha) &&
    labels["org.opencontainers.image.version"] === validateVersion(plan.version) &&
    image.Config.Env.includes("YINLA_REVISION=" + plan.releaseSha), "Wrong platform, version or revision");
  return digest(image.Id);
}

// Docker image inspect may identify the config, platform manifest or OCI index.
function archiveConfig(local, plan, read) {
  const entries = JSON.parse(read("manifest.json")).filter(row => row.RepoTags?.includes(local));
  check(entries.length === 1, "Missing or ambiguous verified image tag");
  const file = entries[0].Config;
  check(/^(?:blobs\/sha256\/[a-f0-9]{64}|[a-f0-9]{64}\.json)$/.test(file), "Invalid saved config path");
  const bytes = read(file);
  const key = hash(bytes);
  check(file === "blobs/sha256/" + key || file === key + ".json", "Saved config digest mismatch");
  const data = JSON.parse(bytes);
  return validateImage({ Os: data.os, Architecture: data.architecture, Config: data.config, Id: "sha256:" + key }, plan);
}

async function seal(manifest, push, tag, version, config, expectedDigest) {
  const existing = await manifest(version);
  check(!existing || existing.config === config, "Version already points to different image");
  let immutable = await manifest(tag);
  if (!immutable) {
    await push();
    immutable = await manifest(tag);
  }
  check(immutable?.config === config && (!expectedDigest || immutable.digest === expectedDigest),
    "Revision image does not match verified config or manifest");
  if (!existing) await manifest(version, immutable);
  check((await manifest(version))?.digest === immutable.digest, "Version digest collision");
  return immutable.digest;
}

async function stage(api, plan, env) {
  const { GITHUB_RUN_ID: run, IMAGE_ATTEMPT: attempt, IMAGE_HASH: archive } = env;
  const tag = revisionTag(plan, run, attempt);
  const name = repository(env.DOCKERHUB_USERNAME);
  check(/^[0-9a-f]{64}$/.test(archive) && env.IMAGE_NAME === "image-" + plan.releaseSha + "-" + attempt,
    "Invalid same-run image receipt");
  const local = "yinla:" + plan.releaseSha;
  const docker = (args, input) => execFileSync("docker", args, {
    input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"],
    env: { PATH: env.PATH, HOME: env.HOME, DOCKER_CONFIG: env.DOCKER_CONFIG },
  });
  const loaded = validateImage(JSON.parse(docker(["image", "inspect", local]))[0], plan);
  const config = archiveConfig(local, plan, file => execFileSync("tar",
    ["-xOf", env.RUNNER_TEMP + "/verified/image.tar", file], { maxBuffer: 4 * 1024 * 1024 }));
  const manifest = await registry(env, true);
  const previous = (await manifest("latest"))?.digest || "absent";
  await api.fresh(plan.releaseSha);
  const id = await seal(manifest, () => {
    docker(["login", "--username", env.DOCKERHUB_USERNAME, "--password-stdin"], env.DOCKERHUB_TOKEN);
    docker(["tag", local, name + ":" + tag]);
    docker(["push", name + ":" + tag]);
  }, tag, plan.version, config, loaded === config ? undefined : loaded);
  const receipt = { name, tag, run, attempt, archive, config, digest: id, previous };
  const text = JSON.stringify(receipt);
  fs.writeFileSync(env.RUNNER_TEMP + "/receipt.json", text);
  fs.appendFileSync(env.GITHUB_OUTPUT, "seal=" + hash(text) + "\n");
  fs.appendFileSync(env.GITHUB_OUTPUT, "receipt=" + JSON.stringify(receipt) + "\n");
  fs.appendFileSync(env.GITHUB_STEP_SUMMARY, JSON.stringify(receipt) + "\n");
}

function validateReceipt(plan, receipt, owner) {
  check(receipt.name === repository(owner) && receipt.tag === revisionTag(plan, receipt.run, receipt.attempt) &&
    /^[0-9a-f]{64}$/.test(receipt.archive) && digest(receipt.digest) && digest(receipt.config) &&
    (receipt.previous === "absent" || digest(receipt.previous)), "Invalid release receipt");
  return receipt;
}

async function verifyRegistry(plan, receipt, manifest) {
  const immutable = await manifest(receipt.tag);
  const version = await manifest(plan.version);
  check(immutable?.config === receipt.config && immutable.digest === receipt.digest &&
    version?.digest === receipt.digest, "Required immutable images missing or changed");
  return immutable;
}

async function promote(plan, receipt, manifest) {
  const immutable = await verifyRegistry(plan, receipt, manifest);
  const current = (await manifest("latest"))?.digest || "absent";
  if (current === receipt.digest) return "unchanged";
  check(current === receipt.previous, "Latest moved since staging. Reconcile before promotion");
  await manifest("latest", immutable);
  check((await manifest("latest"))?.digest === receipt.digest, "Promotion not confirmed");
  return "promoted";
}

function releaseBody(plan, receipt) {
  return plan.notes + "\n\n[Verified release commit](https://github.com/YINLA-TEAM/YINLA/commit/" + sha(plan.releaseSha) +
    ")\n\n<!-- yinla-image " + JSON.stringify(receipt) + " -->";
}

async function createDraft(api, plan, env) {
  const receipt = validateReceipt(plan, JSON.parse(env.IMAGE_RECEIPT), env.DOCKERHUB_USERNAME);
  check(receipt.run === env.GITHUB_RUN_ID && receipt.attempt === env.IMAGE_ATTEMPT &&
    receipt.archive === env.IMAGE_HASH, "Unrelated verification receipt");
  await verifyRegistry(plan, receipt, await registry(env, false));
  await api.fresh(plan.releaseSha);
  return api.request("releases", "POST", {
    tag_name: plan.version, target_commitish: plan.releaseSha, draft: true, prerelease: false,
    name: "YINLA v" + plan.version, body: releaseBody(plan, receipt),
  });
}

module.exports = { registry, archiveConfig, validateImage, validateReceipt, revisionTag, stage, seal, createDraft, releaseBody, verifyRegistry, promote };
