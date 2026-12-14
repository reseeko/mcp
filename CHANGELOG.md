# Changelog

## 0.2.1 — 2026-12-14

- **The shipped lockfile no longer carries development-only packages.** 0.2.0 put the repository lockfile into the archive whole, as `npm-shrinkwrap.json`. npm installs every entry of a dependency's lockfile, so each install of 0.2.0 also downloaded `typescript`, `@types/node` and `undici-types`, which only this repository's build uses and the server never loads. The shipped file now leaves out the entries npm marks `dev`; every other entry is unchanged (`scripts/shrinkwrap.js`, checked in `test/packed.test.js`).
- **Release workflow.** npm accepted 0.2.0 at once, listed it after five minutes and served the archive after about ten; the workflow waited five and stopped before the MCP Registry step. The wait now lasts up to twenty minutes and requires the archive itself, the publish step does not publish an archive npm already serves, and `registry.yml` lists a published version in the MCP Registry by hand.
- No change to the server's code, tools, schemas, transports or environment variables.

## 0.2.0 — 2026-12-14

A hardening release. Two behaviours change, which is why the minor version moves.

- **`RESEEKO_BASE_URL` accepts only `https://reseeko.com` or a loopback address.** Earlier versions accepted any HTTPS origin, so a launch configuration copied from an untrusted page could make the server send the API key to another host. A setup that pointed the server at another HTTPS host now fails at startup with `RESEEKO_BASE_URL must be https://reseeko.com or a loopback origin.`; no other host has ever served this API.
- **A tool input that contains a credential is refused.** Known formats (Reseeko, Stripe, Anthropic, `sk-` keys in the OpenAI style, Google, AWS, GitHub, npm and Slack keys and tokens, JSON Web Tokens, private-key blocks) and this server's own key are recognised anywhere in the input; the result is `invalid_input`, names the kind without repeating it, and nothing is sent. The `verify_claim` description says so.
- **Free text from the API is masked before it reaches the model.** In a claim's `title` and an error's `message`, the same formats and bare random tokens of 32 characters or more become `[redacted]` (`src/redact.ts`). The random-token pass is a heuristic with stated limits (README, "Credentials in claims"). Identifiers, timestamps, the gate and public verdict records are unchanged.
- **The server's own key is replaced in everything it emits**, at the one point every tool result and progress note passes. `test/packed.test.js` asserts that no credential fixture appears in any stdout frame of any session of the installed archive.
- **The package carries its lockfile.** The archive includes `npm-shrinkwrap.json`, a copy of the repository's `package-lock.json` made at pack time, so an install from the registry resolves the dependency versions the release was tested with. A fix in a dependency therefore arrives with a new release of this package.
- **Release workflow.** The archive is built, tested and packed by a job with no publishing identity; a second job, which installs nothing and checks out nothing, verifies its digest and publishes that file. `scripts/pack-release.js` refuses an archive that is not byte-identical to the one the tests drove. Actions are pinned to commits, dependencies are installed without install scripts, and CI rehearses the hand-off between the two jobs on every push.
- No change to the four tools' names, input and output schemas, transports or the other environment variables.

## 0.1.4 — 2026-12-12

- Each of the four tools now has a description of its own: what it does, when to call it and what it does not do. `verify_claim` submits one claim with a literal idempotency key and does not wait (acceptance is not verification); `get_verdict` reads the current gate once, without waiting or polling; `wait_for_verdict` polls within the bounded budget and returns a still-pending gate at budget end as a normal result; `get_verdict_record` fetches the public signed record, which is historical evidence and not a current gate. Every description still closes with the contract's gate rule, quoted unchanged from `Gate.description`. In 0.1.0 to 0.1.3 that one sentence was the whole description of all four tools, which Glama's Tool Definition Quality Score reported as "all four tools share the exact same description" (Disambiguation 2/5, overall C).
- The tool-specific text lives in `scripts/schema-model.js`, next to the input schemas it describes, and is bundled into `dist/schemas.json` at build time; the contract copy is untouched (it stays byte-identical to the API's). `test/schema.test.js` checks that the four descriptions match their source, differ from one another, name their own input fields and limits, and end with the contract's gate rule; it fails if they collapse to one text again.
- `verification_id`, `verdict_record_id` and `max_wait_seconds` carry descriptions (which identifier it is and where it comes from; the default and maximum wait). Validation is unchanged.
- No change to the tools' names, input or output validation, transports or environment variables; the server code is unchanged since 0.1.2 apart from its version string.

## 0.1.3 — 2026-12-11

- `verify_claim` accepts the `pyr_` Refund id of a bank payment's refund as `provider_object_id` and a `py_` Charge as a refund's `charge` association, as the API does from its release of 2026-12-11 (`test/stripe-ids.test.js`); 0.1.2 refuses both.
- Contract copy synced with the API (`MoneyExpectations` `provider_object_id` and `charge` patterns and descriptions).
- No change to the four tools' names, transports or environment variables; the server code is unchanged since 0.1.2 apart from its version string.

## 0.1.2 — 2026-12-10

- Fixes `get_verdict_record`, which in 0.1.1 answered `schema_mismatch` for every record read since 2026-12-05: the API added `status.previous_record_url` to every envelope (null when there is no previous record) and issues version 2 records (`chain_seq`, `prev_hash`, `claim_commitment`), and the 0.1.1 contract copy allowed neither. The contract now describes `VerdictRecord` as one of `VerdictRecordV2` and `VerdictRecordV1` (records are served exactly as they were signed), and `test/record-versions.test.js` reads both through the tool.
- `verify_claim` accepts the `py_` Charge id of a payment made by bank debit or bank transfer as `provider_object_id`, as the API does from its release of 2026-12-10; a `pyr_` refund id and a `py_` refund charge association are still refused, as the API refuses them (`test/stripe-ids.test.js`).
- Contract copy synced with the API (`MoneyExpectations` id patterns and descriptions; `ClaimDetail.reason_code` and `Gate.reason` descriptions; `MoneyExpectations.customer_ref` description).
- Package metadata: a description and keywords that say what the server is for, a README opening paragraph, and `server.json` gains `title`, `websiteUrl` and `repository` for the MCP Registry listing.
- No change to the four tools' names, transports or environment variables.

## 0.1.1 — 2026-12-04

- First release published from GitHub Actions with an npm provenance attestation; the MCP Registry listing is updated by the same workflow through OIDC.
- Added SECURITY.md (disclosure address, what the package does and does not do) and a CI workflow that runs the full gate on every push.
- Lockfile: `cross-spawn` (a dependency of the MCP SDK) moved from 7.0.6 to 7.1.2 so `npm audit` is clean.
- The packed-tarball test installs from a lockfile derived from the repository's, so it resolves identically on a cold CI runner instead of depending on registry metadata cached by earlier local installs.
- No change to the four tools, their schemas or the API contract.

## 0.1.0 — 2026-11-28

- Initial release: `verify_claim`, `get_verdict`, `wait_for_verdict`, `get_verdict_record` over stdio.
