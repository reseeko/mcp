# Security

## Reporting a vulnerability

If you believe you have found a security issue in this package or in the Reseeko service, write to **support@reseeko.com** with the steps to reproduce it. Please do not open a public issue for security reports.

We acknowledge reports within two business days, keep you informed while we fix the issue, and will not pursue researchers who act in good faith, avoid accessing other customers' data and give us reasonable time to respond.

The service-wide statement of what Reseeko holds, how it is protected and what it does not claim is published at <https://reseeko.com/security>.

## What this package does and does not do

- **Three runtime dependencies**: the official MCP SDK, `ajv` and `ajv-formats`. Node's built-in `fetch` is used for HTTP. From 0.2.0 the package carries the repository's lockfile as `npm-shrinkwrap.json` (from 0.2.1 without its development-only entries), so an install resolves the exact versions, direct and transitive, that the release was tested with. The other side of that choice: a fix in a dependency reaches you through a new release of this package, not through your next install.
- **Configuration comes only from environment variables** (`RESEEKO_API_KEY`, optional `RESEEKO_BASE_URL` and `RESEEKO_HTTP_TIMEOUT_MS`). The package reads no files other than its own bundled schemas and writes none.
- **One outbound origin.** Requests go to `https://reseeko.com`. `RESEEKO_BASE_URL` accepts nothing else except a loopback address for local tests, so a launch configuration copied from an untrusted page cannot point the key at another host. Redirects are not followed. Public verdict-record requests never carry the API key.
- **The key never reaches stdout or stderr.** stdout is reserved for the MCP protocol. Every tool result and progress note leaves through one point that replaces the key wherever it appears, whatever the API returned; startup diagnostics on stderr do not include credential values. The packed-archive test checks every stdout frame of every session for it.
- **Credentials are refused on the way in and masked on the way out.** A tool input containing a known credential format is refused locally and nothing is sent. In API responses, the two free-text fields (a claim's `title`, an error's `message`) have known credential formats and bare random tokens of 32 characters or more replaced by `[redacted]`. The random-token pass is a heuristic: it misses short or dictionary-like secrets and can replace a long identifier that mixes letters and digits heavily. It reduces what reaches the model; it is not a guarantee.
- **No local verdict logic.** The server relays the API's gate without reinterpreting it; `get_verdict_record` returns the signed envelope and the independent verifier invocation rather than verifying locally.

## Supported versions

Only the latest published version receives fixes. Releases are published from GitHub Actions with an npm provenance attestation, so you can check that a version on npm was built from this repository at a given commit: `npm view @reseeko/mcp dist.attestations`. From 0.2.0 the job that holds the publishing identity installs no dependencies and runs no code from the repository: it publishes the archive that a separate job, without that identity, built and tested.
