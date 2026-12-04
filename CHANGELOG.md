# Changelog

## 0.1.1 — 2026-12-04

- First release published from GitHub Actions with an npm provenance attestation; the MCP Registry listing is updated by the same workflow through OIDC.
- Added SECURITY.md (disclosure address, what the package does and does not do) and a CI workflow that runs the full gate on every push.
- Lockfile: `cross-spawn` (a dependency of the MCP SDK) moved from 7.0.6 to 7.1.2 so `npm audit` is clean.
- The packed-tarball test installs from a lockfile derived from the repository's, so it resolves identically on a cold CI runner instead of depending on registry metadata cached by earlier local installs.
- No change to the four tools, their schemas or the API contract.

## 0.1.0 — 2026-11-28

- Initial release: `verify_claim`, `get_verdict`, `wait_for_verdict`, `get_verdict_record` over stdio.
