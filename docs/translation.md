# Translation provider decision

Keep the existing Google web endpoint behind a single adapter for this maintenance candidate. Require an authorized network smoke test and a privacy and terms review before treating translation as production-ready. A failed or denied request ends with a private error. No secondary provider receives the text.

## Diagnosis and package review

[Version 2.0.1](https://github.com/iamtraction/google-translate/blob/v2.0.1/src/index.js) generated a legacy token and passed the body straight to the JSON parser. An HTML response reproduces the reported syntax error. The production exception alone cannot establish an HTTP status or whether the HTML originated at Google, a gateway, or a proxy.

[Version 3.0.0](https://github.com/iamtraction/google-translate/releases/tag/v3.0.0) removes that token. Its [source](https://github.com/iamtraction/google-translate/blob/v3.0.0/src/index.js) checks HTTP status and wraps JSON errors. It still assumes a particular nested array shape and forwards a dispatcher without an abort signal. The adapter checks the raw schema, distinguishes parse failures from genuine 502 responses, and destroys a dedicated [Undici client](https://github.com/nodejs/undici/blob/v8.10.0/docs/docs/api/Dispatcher.md#dispatcherdestroyerror-callback) on every exit. This uses a direct TLS connection to translate.google.com, as in v2. The dedicated dispatcher supersedes v3's automatic environment proxy selection. Sites requiring a proxy must verify an approved route before enabling use.

The [npm metadata](https://registry.npmjs.org/@iamtraction%2fgoogle-translate/3.0.0) identifies a CommonJS package with Node >=22.19.0, Undici ^8.10.0 and no install hooks. The 2026-08-05 tarball matched its SHA-512 integrity field. The registry signature over the package identity and integrity verified against [npm's published keys](https://registry.npmjs.org/-/npm/v1/keys) using key `SHA256:DhQ8wR5APBvFHLF/+Tc+AYvPOdTpcIDqOhxsBHRwC7U`. This check covers registry integrity only. The manifest and both runtime source files matched the v3.0.0 tag byte for byte. npm records Git commit `217407f982f0e2422612b7b3e71cb46e483af153`. Other Undici consumers retain their own semver ranges. All 25 slash values are allowlisted and normalized through the [provider table](https://github.com/iamtraction/google-translate/blob/v3.0.0/src/languages.js), including `zh-TW`, `zh-CN`, `iw` and `tl`.

## Operational contract

- Only an explicitly selected message or slash text goes to the provider. Preserve the original 500 UTF-16 code unit limit. Responses are ephemeral. The [Discord Components V2](https://docs.discord.com/developers/components/reference#text-display) presentation neutralizes mentions and code fences and truncates expanded translated output with an ellipsis within a 4,000-character total.
- Limit each process to four simultaneous translations, 128 KiB per upstream response and 4.5 seconds per attempt. Allow one retry after 250–499 ms jitter only for HTTP 502/503/504 or selected connection failures. Parsing errors, timeouts, policy denials and rate limits receive no retry. A 403 or 429 pauses the process for the indicated Retry-After interval or 60 seconds by default. Honor Retry-After on 503 as well. Multiple replicas would need shared throttling.
- Keep request text, translated output, provider bodies, request URLs and interaction tokens out of logs. Short messages appear in the upstream query string. Disable URL and payload capture in tracing and intermediaries. Ephemeral Discord visibility does not restrict upstream handling. Advise users against submitting secrets, sensitive material or messages they lack permission to share.

## Alternatives

| Provider | Benefits | Cost, privacy and decision |
| --- | --- | --- |
| Current unofficial web integration | Preserves the existing destination and user flow. Requires no new API key. | Undocumented interface with uncertain availability and retention. Review [Google terms](https://policies.google.com/terms) and [Discord policy](https://support-dev.discord.com/hc/en-us/articles/8563934450327-Discord-Developer-Policy) before rollout. Respect access restrictions. |
| Official API such as Google Cloud Translation | Documented HTTP contract, [quotas](https://docs.cloud.google.com/translate/quotas) and [data use commitments](https://docs.cloud.google.com/translate/data-usage). | Preferred replacement if reliability requirements justify [metered billing](https://cloud.google.com/translate/pricing). Requires explicit approval, scoped credentials, budget caps, jurisdiction review and updated notice. Cloud commitments apply to the official API only. |
| Existing LiteLLM weather summary proxy | Existing client conventions can be reused. | Discord content would enter a different processing chain. Verify model, retention, logging, token costs, language quality and prompt-injection controls before any proposal. Current permissions and credentials apply to the existing alert use case. No fallback enabled. |

## Verification

Run `node --test test/translation.test.js test/translation-commands.test.js` after installing reviewed dependencies. Fixtures use loopback HTTP and simulated Discord interactions.

For one optional, credential-free smoke test on an authorized network, run from the repository root. Use only this fixed public example. Do not reroute, automate repeated attempts or use user messages.

```sh
env -i PATH="$PATH" node - <<'NODE'
const { createTranslationService } = require("./src/services/translation");
createTranslationService({ retry: false })("Good morning", "zh-tw")
  .then((result) => {
    if (!/早/.test(result)) throw new Error("unexpected translation");
    console.log("Translation smoke passed");
  })
  .catch((error) => {
    console.error("Translation smoke failed", error.kind ?? "unexpected");
    process.exitCode = 1;
  });
NODE
```

Record only the timestamp, network environment, package lock revision and outcome. A single pass demonstrates one route and language pair. Verify all five commands, permissions and private visibility separately in a staging Discord guild.
