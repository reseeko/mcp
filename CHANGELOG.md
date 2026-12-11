# Changelog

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
