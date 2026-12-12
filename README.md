# @reseeko/mcp

MCP server that lets an AI agent verify that a Stripe payment or refund it reports really happened. The agent submits the claim; Reseeko reads the Stripe account with a read-only restricted key, repeats the read at different times, and returns a verdict (Verified, Pending, Contradicted or Inconclusive) with evidence and a signed, offline-verifiable verdict record. Only `verified` means done. Works with Claude Desktop, Claude Code, Cursor and any MCP client over stdio.

Published: `@reseeko/mcp` is on npm (https://www.npmjs.com/package/@reseeko/mcp) and listed in the MCP Registry as `io.github.reseeko/mcp`. Customer-facing setup lives at https://reseeko.com/docs#mcp. Releases from 0.1.1 on are published from GitHub Actions with an npm provenance attestation (`npm view @reseeko/mcp dist.attestations`); see [SECURITY.md](SECURITY.md) for vulnerability reports and what the package does and does not do.

See it work: a two-minute film of a real session with the published package, recorded against the live service on 11 December 2026, with captions and a transcript: https://reseeko.com/videos#mcp.

Reseeko exposes the same REST API gate through four stdio tools:

- `verify_claim`: submit one claim with a literal idempotency key. Acceptance is not verification; this response has no gate.
- `get_verdict`: read the current API gate without interpreting the verification status locally.
- `wait_for_verdict`: poll immediately, then at least five seconds apart, within a bounded, cancellable wait. Default 120 seconds; maximum 600 seconds. Pending budget exhaustion is not a tool error.
- `get_verdict_record`: retrieve the public historical envelope. This is not a current gate, and the MCP package performs no local cryptographic verification. Its text provides the independent PHP verifier invocation.

Only `state == "verified"` authorizes treating the action as done. Any other state, an absent gate, or an unparseable response means not done.

## Try it on Glama

[![@reseeko/mcp MCP server](https://glama.ai/mcp/servers/reseeko/mcp/badges/score.svg)](https://glama.ai/mcp/servers/reseeko/mcp)

The listing at <https://glama.ai/mcp/servers/reseeko/mcp> shows the four tools and the listing's quality score, and lets you test the server online with the [MCP Inspector](https://glama.ai/mcp/inspector) before installing it; set `RESEEKO_API_KEY` in the inspector's environment, because the server refuses to start without it.

## Environment

Node.js 22 or newer is required.

| Variable | Meaning |
|---|---|
| `RESEEKO_API_KEY` | Required, starts with `rsko_`, at most 256 bytes. This startup check is not authentication; the API establishes authentication. Obtain the key in Settings → API & Zapier. |
| `RESEEKO_BASE_URL` | Defaults to `https://reseeko.com`. HTTPS origin only, except loopback HTTP (`127.0.0.1`, `localhost`, `[::1]`) for local testing. No URL credentials, path, query or fragment. |
| `RESEEKO_HTTP_TIMEOUT_MS` | Per-request header-and-body timeout. Default 15000; positive integer up to 2147483647. |

Public `/v/*` requests never carry the key. Both HTTP helpers request JSON. stdout is reserved for MCP; startup diagnostics go to stderr without credential values.

## Client launch examples

Claude Desktop `claude_desktop_config.json`, and Cursor `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "reseeko": {
      "command": "npx",
      "args": ["-y", "@reseeko/mcp"],
      "env": {
        "RESEEKO_API_KEY": "rsko_REPLACE_FROM_SETTINGS",
        "RESEEKO_BASE_URL": "https://reseeko.com"
      }
    }
  }
}
```

Claude Code:

```sh
claude mcp add reseeko --env RESEEKO_API_KEY=rsko_REPLACE_FROM_SETTINGS -- npx -y @reseeko/mcp
```

Replace the placeholder locally; do not commit keys. Structurally tested fixtures are in `examples/`; these checks do not claim that the three desktop clients were launched.

**Client timeouts must exceed the requested wait budget.** SDK integration callers use both `timeout` and `maxTotalTimeout` equal to `(max_wait_seconds + 5) * 1000` milliseconds. Do not rely on progress notifications resetting client timeouts. Supply `_meta.progressToken` to receive progress. Cancellation aborts fetch/body reads or sleeps, with no subsequent result or progress. The tested SDK 1.32.2 negotiated protocol 2025-11-25; no newer protocol conformance is claimed.

## Deliberate submission subset

`verify_claim` accepts only `action_type`, `title`, optional `connection_id`, required `idempotency_key`, and `expectations`. Keys are passed through without trimming or normalization; `drv1_` is reserved. Title is 1–200 characters and keys 1–128 characters.

Payment/refund expectations require `currency` and nonnegative integer `amount_minor`. Optional fields are `provider_object_id`, `customer_ref`, and `charge`; only refunds accept `payment_intent`. The contract descriptions explain that `customer_ref` is ignored for refunds; `payment_intent` selects their list filter when charge is absent, and both associations constrain matching. Email requires `to` and `subject`, with optional `from` and `provider_message_id`.

Legacy `expected`/`amount_cents` aliases, metadata fields, and unknown properties are deliberately excluded. Amounts are claim inputs, not attested output. The server adds no verdict logic or historical-to-current gate mapping.

## Development and owner publication

From the repository's `mcp/` directory:

```sh
npm ci
npm test
npm pack
npm audit
```

`npm test` builds first, runs all source controls, packs the package, installs the actual archive in a fresh scratch directory, then initializes a real SDK stdio client, lists tools before calls, and exercises all four tools and wait-loop branches. It checks every raw stdout frame, outgoing headers, output-schema unions, progress and cancellation. The fake API uses canonical contract examples and contract-validated state variants; deliberately malformed responses exercise rejection. This is contract integration, not live Laravel end-to-end testing. Runtime schemas are bundled in `dist/`; the installed package has no source or contracts directory.

The scratch installation is offline: its lockfile is derived from this repository's lockfile (the packed tarball plus every runtime dependency at its locked version), so `npm ci --offline` needs only the tarballs the repository's own `npm ci` already cached and resolves identically on a cold CI runner. No external API is contacted by tests; loopback HTTP is intentional. `npm test` refreshes pack metadata, scratch smoke and negotiated-protocol wire evidence under `evidence/`. To capture the complete test transcript, run `npm test > evidence/npm-test.log 2>&1` and check its exit status. Registry metadata is checked against the pinned schema and its recorded SHA-256; launch fixtures are structural tests, not live desktop-client tests.

Version 0.1.0 was published on 2026-11-28 by hand following this procedure. From 0.1.1 on, a release is a tag: set the same version in `package.json`, `package-lock.json`, `server.json` (both fields) and `src/config.ts`, add a CHANGELOG entry, commit, then push an annotated tag `x.y.z`. `.github/workflows/publish.yml` checks that the tag equals the committed version, runs the full gate, publishes to npm with a provenance attestation through Trusted Publishing, waits until the registry serves the version, and then lists it in the MCP Registry through `mcp-publisher login github-oidc` and `mcp-publisher publish`. No publishing token is stored anywhere. See `ops/mcp-publish.md` in the repository for the release prerequisites.
