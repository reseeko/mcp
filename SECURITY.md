# Security

## Reporting a vulnerability

If you believe you have found a security issue in this package or in the Reseeko service, write to **support@reseeko.com** with the steps to reproduce it. Please do not open a public issue for security reports.

We acknowledge reports within two business days, keep you informed while we fix the issue, and will not pursue researchers who act in good faith, avoid accessing other customers' data and give us reasonable time to respond.

The service-wide statement of what Reseeko holds, how it is protected and what it does not claim is published at <https://reseeko.com/security>.

## What this package does and does not do

- **Three runtime dependencies**, all pinned through the lockfile: the official MCP SDK, `ajv` and `ajv-formats`. Node's built-in `fetch` is used for HTTP.
- **Configuration comes only from environment variables** (`RESEEKO_API_KEY`, optional `RESEEKO_BASE_URL` and `RESEEKO_HTTP_TIMEOUT_MS`). The package reads no files other than its own bundled schemas and writes none.
- **One outbound origin.** Requests go to `RESEEKO_BASE_URL`, which must be an HTTPS origin (plain HTTP is accepted for loopback addresses only, for local tests). Public verdict-record requests never carry the API key.
- **The key never reaches stdout or stderr.** stdout is reserved for the MCP protocol; startup diagnostics on stderr do not include credential values.
- **No local verdict logic.** The server relays the API's gate without reinterpreting it; `get_verdict_record` returns the signed envelope and the independent verifier invocation rather than verifying locally.

## Supported versions

Only the latest published version receives fixes. Releases are published from GitHub Actions with an npm provenance attestation, so you can check that a version on npm was built from this repository at a given commit: `npm view @reseeko/mcp dist.attestations`.
