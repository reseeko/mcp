import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { JSONRPCMessageSchema, ProgressNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import { fake, schemas, fixture, detail, id, validate, assertResult, ajv, credentials, bareTokens, identifiers } from './helpers.js';

const root = new URL('../', import.meta.url).pathname;
const input = { action_type: 'payment', title: 'Packed test', idempotency_key: ' literal key ', expectations: { amount_minor: 0, currency: 'USD' } };
const names = ['verify_claim', 'get_verdict', 'wait_for_verdict', 'get_verdict_record'];
const KEY = 'rsko_packed_fixture';
const argsFor = name => name === 'verify_claim' ? input : name === 'get_verdict_record' ? { verdict_record_id: id } : { verification_id: id, ...(name === 'wait_for_verdict' ? { max_wait_seconds: 1 } : {}) };
const evidence = (name, text) => { fs.mkdirSync(path.join(root, 'evidence'), { recursive: true }); fs.writeFileSync(path.join(root, 'evidence', name), text); };

test('packed tarball: standalone installed bin contract integration', { timeout: 240000 }, async t => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'reseeko-mcp-packed-'));
  const wireLog = []; const smoke = []; let sessions = 0;
  t.after(() => {
    // The wire evidence is a tracked file: the credential fixtures the client sent are written
    // as named placeholders, so nothing credential-shaped is stored (or flagged by a scanner).
    const stored = Object.entries(credentials).reduce((text, [label, secret]) => text.replaceAll(secret, `<fixture: ${label}>`), wireLog.map(x => JSON.stringify(x)).join('\n') + '\n');
    for (const secret of [...Object.values(credentials), ...bareTokens]) assert.equal(stored.includes(secret), false, 'a credential fixture reached the evidence file');
    evidence('packed-stdio-wire.jsonl', stored);
    evidence('scratch-install-smoke.log', smoke.join('\n') + `\nSDK sessions: ${sessions}\n`);
    fs.rmSync(scratch, { recursive: true, force: true });
  });
  const pack = JSON.parse(execFileSync('npm', ['pack', '--json', '--silent', '--pack-destination', scratch], { cwd: root, encoding: 'utf8' }))[0];
  evidence('npm-pack.json', JSON.stringify(pack, null, 2) + '\n');
  assert.ok(pack.files.some(f => f.path === 'dist/schemas.json'));
  for (const f of pack.files) assert.match(f.path, /^(dist\/|package\.json$|server\.json$|README\.md$|LICENSE$|npm-shrinkwrap\.json$)/);
  // The scratch project carries a lockfile derived from this repository's: the
  // packed tarball plus every runtime entry at its locked version and integrity.
  // `npm ci --offline` then needs only the tarballs `npm ci` already cached, not
  // registry metadata, so the install is deterministic and works on a cold runner.
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json')));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json')));
  const scratchRoot = { name: 'reseeko-packed-acceptance', version: '1.0.0', private: true, dependencies: { '@reseeko/mcp': `file:${pack.filename}` } };
  const packages = { '': scratchRoot, 'node_modules/@reseeko/mcp': { version: pkg.version, resolved: `file:${pack.filename}`, license: pkg.license, dependencies: pkg.dependencies, bin: pkg.bin, engines: pkg.engines } };
  for (const [key, entry] of Object.entries(lock.packages)) if (key !== '' && !entry.dev) packages[key] = entry;
  fs.writeFileSync(path.join(scratch, 'package.json'), JSON.stringify(scratchRoot));
  fs.writeFileSync(path.join(scratch, 'package-lock.json'), JSON.stringify({ name: scratchRoot.name, version: scratchRoot.version, lockfileVersion: lock.lockfileVersion, requires: true, packages }));
  const install = execFileSync('npm', ['ci', '--offline', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: scratch, encoding: 'utf8' });
  smoke.push('npm pack exit 0', `Tarball: ${pack.filename}`, `Integrity: ${pack.integrity}`, 'npm ci --offline --ignore-scripts --no-audit --no-fund (lockfile derived from the repository lockfile): exit 0', install.trim());
  const installed = path.join(scratch, 'node_modules/@reseeko/mcp');
  const bin = path.join(scratch, 'node_modules/.bin/reseeko-mcp');
  assert.equal(fs.realpathSync(bin), path.join(installed, 'dist/cli.js'));
  assert.equal(fs.existsSync(path.join(installed, 'contracts')), false);
  assert.equal(fs.existsSync(path.join(installed, 'src')), false);
  // The tarball carries the repository lockfile as npm-shrinkwrap.json, the one lockfile npm
  // honours inside an installed package; packing leaves no copy behind in the repository.
  // It is the lockfile without the entries npm marks `dev`: every other entry is unchanged, and
  // every dependency a shipped entry names resolves to a shipped entry, so nothing an install
  // needs falls back to a range. 0.2.0 shipped the dev entries too, and npm installed them.
  const shippedLock = JSON.parse(fs.readFileSync(path.join(installed, 'npm-shrinkwrap.json'), 'utf8'));
  const devOnly = Object.keys(lock.packages).filter(key => lock.packages[key].dev === true);
  assert.ok(devOnly.length > 0);
  assert.deepEqual(shippedLock, { ...lock, packages: Object.fromEntries(Object.entries(lock.packages).filter(([key]) => !devOnly.includes(key))) });
  for (const [key, entry] of Object.entries(shippedLock.packages)) {
    if (key === '') continue;
    assert.notEqual(entry.dev, true, key);
    for (const name of Object.keys({ ...entry.dependencies, ...entry.optionalDependencies })) {
      let at = key;
      let found = false;
      for (;;) {
        if (shippedLock.packages[`${at}/node_modules/${name}`]) { found = true; break; }
        const up = at.lastIndexOf('/node_modules/');
        if (up < 0) break;
        at = at.slice(0, up);
      }
      assert.ok(found || shippedLock.packages[`node_modules/${name}`], `${key} needs ${name}`);
    }
  }
  for (const name of Object.keys(shippedLock.packages[''].dependencies)) assert.ok(shippedLock.packages[`node_modules/${name}`], name);
  assert.equal(fs.existsSync(path.join(root, 'npm-shrinkwrap.json')), false);
  const sdk = JSON.parse(fs.readFileSync(path.join(scratch, 'node_modules/@modelcontextprotocol/sdk/package.json'))).version;
  assert.equal(sdk, lock.packages['node_modules/@modelcontextprotocol/sdk'].version);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(installed, 'dist/schemas.json'))), schemas);
  smoke.push(`Installed SDK version: ${sdk}`, 'Standalone schemas equal contract-derived schemas; repository source/contracts absent from installed package.');

  async function connect(st, f, timeout = 15000) {
    const wire = []; const sent = []; const chunks = []; const errors = []; let stderr = '';
    const transport = new StdioClientTransport({ command: bin, cwd: scratch, env: { RESEEKO_API_KEY: KEY, RESEEKO_BASE_URL: f.url, RESEEKO_HTTP_TIMEOUT_MS: String(timeout) }, stderr: 'pipe' });
    const start = transport.start.bind(transport);
    transport.start = async () => {
      // SDK 1.32.2 owns this child; capture raw chunks as well as parsed messages.
      const pending = start();
      transport._process.stdout.on('data', chunk => chunks.push(Buffer.from(chunk)));
      const receive = transport.onmessage;
      transport.onmessage = m => { wire.push(m); receive(m); };
      await pending;
    };
    const send = transport.send.bind(transport);
    transport.send = async m => { sent.push(m); return send(m); };
    transport.stderr.on('data', b => { stderr += b; });
    const c = new Client({ name: 'reseeko-packed-contract-test', version: '1.0.0' });
    c.onerror = e => errors.push(e.message);
    const session = ++sessions;
    st.after(async () => {
      await c.close();
      const raw = Buffer.concat(chunks).toString('utf8');
      assert.ok(raw.endsWith('\n'), 'stdout must end at a JSON-RPC frame boundary');
      const lines = raw.slice(0, -1).split('\n');
      const messages = lines.map(line => JSONRPCMessageSchema.parse(JSON.parse(line)));
      assert.deepEqual(messages, wire, 'every stdout byte belongs to a parsed JSON-RPC message');
      assert.equal(stderr, ''); assert.deepEqual(errors, []);
      // Every session of this file, whatever it exercises: no credential in any stdout frame.
      for (const secret of [KEY, ...Object.values(credentials)]) assert.equal(raw.includes(secret), false, 'a credential reached stdout');
      const listId = sent.find(m => m.method === 'tools/list')?.id;
      for (const m of sent) wireLog.push({ case: st.name, session, direction: 'client-to-server', message: m });
      for (const m of messages) if (session === 1 || m.id !== listId) wireLog.push({ case: st.name, session, direction: 'server-to-client', message: m });
      smoke.push(`${st.name}: stdout ${Buffer.byteLength(raw)} bytes, ${messages.length} JSON-RPC frames; no stderr/protocol errors`);
      for (const call of f.calls) {
        assert.equal(call.headers.accept, 'application/json');
        assert.equal(call.headers['user-agent'], 'reseeko-mcp/0.2.1');
        assert.equal(call.headers.authorization, call.url.startsWith('/v/') ? undefined : `Bearer ${KEY}`);
        if (call.body) validate('ClaimInput', call.body);
      }
    });
    await c.connect(transport);
    const init = wire.find(m => m.result?.protocolVersion);
    assert.equal(init.result.protocolVersion, '2025-11-25');
    const list = await c.listTools();
    assert.deepEqual(list.tools.map(x => x.name), names);
    for (const tool of list.tools) {
      assert.equal(tool.outputSchema.type, 'object'); assert.equal(tool.outputSchema.oneOf.length, 2);
      assert.equal(tool.inputSchema.additionalProperties, false);
    }
    const checks = new Map(list.tools.map(tool => [tool.name, ajv.compile(tool.outputSchema)]));
    async function call(name, args = argsFor(name), options = {}) {
      const max = args.max_wait_seconds ?? 120;
      const started = performance.now();
      const result = await c.callTool({ name, arguments: args }, undefined, { timeout: (max + 5) * 1000, maxTotalTimeout: (max + 5) * 1000, ...options });
      const elapsed = (performance.now() - started) / 1000;
      assertResult(name, result);
      assert.equal(checks.get(name)(result.structuredContent), true, JSON.stringify(checks.get(name).errors));
      if (result.isError) assert.equal(result.content[0].text.split('\n')[0], 'Not confirmed. Do not report this action as done.');
      if (name === 'wait_for_verdict' && !result.isError) assert.ok(Math.abs(result.structuredContent.waited_seconds - elapsed) < 0.25);
      return { result, elapsed };
    }
    return { c, call, wire, sent };
  }
  async function run(st, name, steps, options = {}) {
    const f = await fake(st, steps); const client = await connect(st, f, options.httpTimeoutMs);
    const result = await client.call(name, options.args ?? argsFor(name), options.callOptions);
    return { ...result, ...client, f };
  }

  await t.test('packed CLI rejects invalid startup keys with exit 2, one safe stderr line, empty stdout', () => {
    for (const key of ['', 'wrong', 'rsko_' + 'x'.repeat(252)]) {
      const r = spawnSync(bin, [], { cwd: scratch, env: { PATH: process.env.PATH, RESEEKO_API_KEY: key }, encoding: 'utf8', timeout: 10000 });
      assert.equal(r.status, 2); assert.equal(r.stdout, ''); assert.equal(r.stderr.trim().split('\n').length, 1);
      if (key) assert.equal(r.stderr.includes(key), false);
    }
  });
  for (const [status, example, state] of [[201, 'claim-created'], [200, 'claim-created'], [202, 'claim-paused'], [202, 'claim-paused', 'accepted_over_limit']]) {
    await t.test(`packed verify_claim ${status} ${state ?? example}: literal input and projection, no followup`, async st => {
      const body = fixture(example, 'ClaimProjection');
      if (state) body.status = state;
      validate('ClaimProjection', body);
      const { result, f } = await run(st, 'verify_claim', [{ body, status }]);
      assert.equal(result.isError, false); assert.deepEqual(result.structuredContent, { ...body, http_status: status });
      assert.equal(f.calls.length, 1); assert.deepEqual(f.calls[0].body, input); assert.equal(f.calls[0].method, 'POST'); assert.equal(f.calls[0].url, '/api/v1/claims');
      assert.match(result.content[0].text, /^Claim accepted .*This response has no gate; do not report the action as done\./);
    });
  }
  for (const name of ['get_verdict', 'wait_for_verdict']) for (const state of ['pending', 'verified', 'contradicted', 'unverifiable']) {
    await t.test(`packed ${name} ${state}: gate verbatim and closed-world text`, async st => {
      const body = detail(state); const { result, f, elapsed } = await run(st, name, [{ body }]);
      assert.equal(result.isError, false);
      const { waited_seconds, polls, ...projection } = result.structuredContent;
      assert.deepEqual(projection, body); assert.equal(f.calls.length, 1);
      const first = { verified: 'Verified.', pending: name === 'wait_for_verdict' ? 'Still pending after' : 'Not verified yet.', contradicted: 'Claim contradicted.', unverifiable: 'Claim unverifiable.' };
      assert.ok(result.content[0].text.startsWith(first[state]));
      if (name === 'wait_for_verdict') {
        assert.equal(polls, 1); assert.ok(elapsed < 1);
        const formatted = waited_seconds.toFixed(3).replace(/\.?0+$/, '');
        assert.notEqual(waited_seconds, Number(formatted), 'structured waited_seconds retains raw measurement, not display precision');
        if (state === 'pending') assert.equal(result.content[0].text, `Still pending after ${formatted} s. Do not report this action as done. Check again in 1 s (deadline ${body.gate.deadline_at}).`);
      }
    });
  }
  for (const verdict of ['verified', 'contradicted', 'inconclusive', 'verification_error']) {
    await t.test(`packed historical ${verdict}: no current gate, no auth, no local crypto`, async st => {
      const body = fixture('verdict-record-envelope', 'VerdictRecordEnvelope'); body.record.verdict = verdict; validate('VerdictRecordEnvelope', body);
      const { result, f } = await run(st, 'get_verdict_record', [{ body, public: true }]);
      assert.equal(result.isError, false); assert.deepEqual(result.structuredContent, body); assert.equal(f.calls[0].url, `/v/${id}`);
      assert.equal(result.content[0].text, `Historical verdict: ${verdict}, observed ${body.record.observed_at}. This record is not a current gate; use get_verdict before treating the action as done. Verify independently: save this JSON envelope as record.json and the keys document (${body.public_key_url}) as keys.json; download verify.php from the public record page and run \`php verify.php record.json keys.json\` (PHP >= 8.1 with ext-sodium).`);
    });
  }
  for (const name of names) {
    await t.test(`packed ${name}: local validation is a structured tool error`, async st => {
      const { result, f } = await run(st, name, [{ body: detail() }], { args: { unknown: true } });
      assert.equal(result.structuredContent.error.kind, 'invalid_input'); assert.equal(f.calls.length, 0);
    });
    for (const [status, kind] of [[401, 'auth'], [403, 'auth'], [404, 'not_found'], [409, 'conflict'], [422, 'validation'], [429, 'rate_limited'], [500, 'server'], [502, 'server']]) {
      await t.test(`packed ${name}: HTTP ${status} outranks missing schema and malformed body`, async st => {
        const { result, f } = await run(st, name, [{ status, public: true, raw: status === 500 ? '' : '<html>diagnostic</html>' }]);
        assert.equal(result.structuredContent.error.kind, kind); assert.equal(result.structuredContent.error.http_status, status);
        assert.equal(result.structuredContent.error.message, 'The API request failed.'); assert.equal(f.calls.length, 1);
      });
    }
    for (const [kind, step] of [['transport', { destroy: true }], ['timeout', { stall: 'body' }], ['schema_mismatch', { raw: 'not JSON' }]]) {
      await t.test(`packed ${name}: ${kind} union branch`, async st => {
        const { result } = await run(st, name, [step], { httpTimeoutMs: kind === 'timeout' ? 50 : 15000 });
        assert.equal(result.structuredContent.error.kind, kind);
        if (kind === 'timeout') assert.equal(result.structuredContent.error.message, 'The API request timed out.');
      });
    }
  }
  for (const [status, kind, example, schema] of [[401, 'auth', 'unauthorized', 'Unauthorized'], [409, 'conflict', 'claim-conflict', 'ClaimConflict']]) {
    await t.test(`packed known ${status} message passes through verbatim`, async st => {
      const body = fixture(example, schema); const { result } = await run(st, 'verify_claim', [{ body, status, public: true }]);
      assert.equal(result.structuredContent.error.kind, kind); assert.equal(result.structuredContent.error.message, body.message);
    });
  }
  for (const fault of ['header', 'missing gate', 'unknown gate']) {
    await t.test(`packed successful API ${fault}: schema mismatch, never verification`, async st => {
      const body = detail(); if (fault === 'missing gate') delete body.gate; if (fault === 'unknown gate') body.gate.state = 'unknown';
      const { result } = await run(st, 'get_verdict', [{ body, public: fault === 'header' }]);
      assert.equal(result.structuredContent.error.kind, 'schema_mismatch');
    });
  }
  await t.test('packed unknown tool is a JSON-RPC -32602 error member, never a tool result', async st => {
    const f = await fake(st, [{ body: detail() }]); const { c, wire, sent } = await connect(st, f);
    await assert.rejects(c.callTool({ name: 'unknown', arguments: {} }), { code: -32602 });
    const request = sent.find(m => m.method === 'tools/call'); const response = wire.find(m => m.id === request.id);
    assert.equal(response.error.code, -32602); assert.equal(Object.hasOwn(response, 'result'), false); assert.equal(f.calls.length, 0);
  });
  for (const retry of [undefined, 'invalid', '2', '120', '9999999999999999999999999999999999']) {
    await t.test(`packed wait Retry-After ${retry}: no shortening below five or extra poll`, async st => {
      const { result, f } = await run(st, 'wait_for_verdict', [{ status: 429, raw: '', public: true, headers: retry === undefined ? {} : { 'retry-after': retry } }]);
      assert.equal(result.structuredContent.error.kind, 'rate_limited'); assert.equal(f.calls.length, 1);
      assert.equal(result.structuredContent.error.retry_after_seconds, retry === '2' ? 2 : retry === '120' ? 120 : null);
    });
  }
  for (const stall of ['headers', 'body']) {
    await t.test(`packed wait first ${stall} stalled: no-detail budget expiry`, async st => {
      const { result, elapsed, f } = await run(st, 'wait_for_verdict', [{ stall }]);
      assert.equal(result.structuredContent.error.kind, 'timeout'); assert.equal(result.structuredContent.error.message, 'No claim detail was received within the wait budget.');
      assert.equal(f.calls.length, 1); assert.ok(elapsed >= 0.9 && elapsed < 2);
    });
  }
  for (const requestTimeout of [true, false]) {
    await t.test(`packed wait later stalled body preserves pending, requestTimeout=${requestTimeout}`, async st => {
      const body = detail(); const { result, f } = await run(st, 'wait_for_verdict', [{ body }, { stall: 'body' }], { args: { verification_id: id, max_wait_seconds: 6 }, httpTimeoutMs: requestTimeout ? 100 : 15000 });
      assert.equal(result.isError, false); assert.deepEqual(result.structuredContent.gate, body.gate); assert.equal(result.structuredContent.polls, 2); assert.equal(f.calls.length, 2);
    });
  }
  for (const latest429 of [true, false]) {
    await t.test(`packed wait latest completed response precedence latest429=${latest429}`, async st => {
      const pending = { body: detail() }; const limited = { status: 429, raw: '', public: true, headers: { 'retry-after': '1' } };
      const { result, f } = await run(st, 'wait_for_verdict', latest429 ? [pending, limited] : [limited, pending], { args: { verification_id: id, max_wait_seconds: 6 } });
      assert.equal(f.calls.length, 2); assert.equal(result.isError, latest429);
      if (latest429) assert.equal(result.structuredContent.error.kind, 'rate_limited'); else assert.equal(result.structuredContent.gate.state, 'pending');
    });
  }
  for (const token of [undefined, 'progress', 0]) {
    await t.test(`packed fast polls: five-second floor, token-gated progress ${token}`, async st => {
      const f = await fake(st, [{ body: detail() }, { body: detail() }, { body: detail('verified') }]); const { c, wire } = await connect(st, f);
      const progress = []; const started = performance.now();
      // SDK onprogress replaces caller tokens with the request ID. Use its
      // notification handler to exercise literal string and numeric-zero tokens.
      if (token !== undefined) c.setNotificationHandler(ProgressNotificationSchema, n => { progress.push(n.params); });
      const result = await c.callTool({ name: 'wait_for_verdict', arguments: { verification_id: id, max_wait_seconds: 11 }, ...(token === undefined ? {} : { _meta: { progressToken: token } }) }, undefined, { timeout: 16000, maxTotalTimeout: 16000 });
      const elapsed = (performance.now() - started) / 1000; assertResult('wait_for_verdict', result);
      assert.equal(result.isError, false); assert.equal(result.structuredContent.gate.state, 'verified'); assert.equal(result.structuredContent.polls, 3); assert.equal(f.calls.length, 3);
      assert.ok(elapsed >= 10 && elapsed < 11); assert.ok(Math.abs(elapsed - result.structuredContent.waited_seconds) < 0.25);
      const notifications = wire.filter(m => m.method === 'notifications/progress').map(m => m.params);
      if (token === undefined) assert.deepEqual(notifications, []); else {
        assert.deepEqual(progress.map(p => p.progress), [1, 2]); assert.deepEqual(notifications.map(p => p.progress), [1, 2]);
        for (const p of notifications) { assert.equal(p.progressToken, token); assert.equal(p.total, 3); assert.match(p.message, /^Not verified yet\./); }
      }
      const count = wire.length; await sleep(100); assert.equal(wire.length, count);
    });
  }
  for (const phase of ['fetch', 'sleep']) {
    await t.test(`packed cancellation during ${phase}: no later result, progress or poll`, async st => {
      const f = await fake(st, phase === 'fetch' ? [{ stall: 'headers' }] : [{ body: detail() }]); const { c, wire, sent } = await connect(st, f);
      const controller = new AbortController(); const progress = [];
      const promise = c.callTool({ name: 'wait_for_verdict', arguments: { verification_id: id, max_wait_seconds: 6 }, _meta: { progressToken: 'cancel' } }, undefined, { signal: controller.signal, timeout: 11000, maxTotalTimeout: 11000, onprogress: p => progress.push(p) }).catch(e => e);
      for (let i = 0; i < 400 && (!f.calls.length || (phase === 'sleep' && !progress.length)); i++) await sleep(5);
      assert.equal(f.calls.length, 1); controller.abort(); assert.ok(await promise instanceof Error);
      const request = sent.find(m => m.method === 'tools/call'); const count = wire.length;
      await sleep(250); assert.equal(wire.length, count); assert.equal(f.calls.length, 1);
      assert.equal(wire.some(m => m.id === request.id), false);
      assert.ok(sent.some(m => m.method === 'notifications/cancelled' && m.params.requestId === request.id));
      if (phase === 'fetch') assert.ok(f.calls[0].closed);
    });
  }
  await t.test('packed: a credential in the tool input is refused before any request and is not echoed', async st => {
    const f = await fake(st, [{ body: fixture('claim-created', 'ClaimProjection'), status: 201 }]); const { call } = await connect(st, f);
    for (const [label, secret] of [["this server's own API key", KEY], ...Object.entries(credentials)]) {
      for (const args of [{ ...input, title: `Receipt ${secret}` }, { ...input, expectations: { ...input.expectations, customer_ref: secret } }, { action_type: 'email_sent', title: 'Notice', idempotency_key: 'k', expectations: { to: 'test@example.test', subject: `Your key ${secret}` } }]) {
        const { result } = await call('verify_claim', args);
        assert.deepEqual(result.structuredContent.error, { kind: 'invalid_input', message: `The tool input contains what looks like ${label}. Nothing was sent. Remove it and try again.` });
        assert.equal(JSON.stringify(result).includes(secret), false);
      }
    }
    assert.equal(f.calls.length, 0);
  });
  await t.test('packed: credentials the API returns in a title are masked; identifiers and the rest of the claim are not', async st => {
    const titled = title => { const body = detail('verified'); body.title = title; return validate('ClaimDetail', body); };
    const secrets = [KEY, ...Object.values(credentials), ...bareTokens]; const kept = `Order ${identifiers.join(' ')}`;
    const f = await fake(st, [...secrets.map(secret => ({ body: titled(`Receipt ${secret} filed`) })), { body: titled(kept) }]); const { call } = await connect(st, f);
    for (const secret of secrets) {
      const { result } = await call('get_verdict');
      assert.equal(result.isError, false); assert.deepEqual(result.structuredContent, titled('Receipt [redacted] filed'), secret);
    }
    assert.deepEqual((await call('get_verdict')).result.structuredContent, titled(kept));
    assert.equal(f.calls.length, secrets.length + 1);
  });
  await t.test('packed: a credential in a known API error message is masked', async st => {
    // Of the API's error bodies, only these two carry a message that is not a fixed sentence.
    for (const [status, name, schema] of [[422, 'validation-error', 'ValidationError'], [404, 'message-error', 'MessageError']]) {
      const body = validate(schema, { ...fixture(name, schema), message: `The value ${credentials['a Stripe key']} is not accepted.` });
      const { result } = await run(st, 'verify_claim', [{ body, status, public: true }]);
      assert.equal(result.structuredContent.error.message, 'The value [redacted] is not accepted.');
      assert.equal(result.content[0].text, 'Not confirmed. Do not report this action as done.\nThe value [redacted] is not accepted.');
    }
  });
  await t.test("packed: this server's key reflected in any field of a response never reaches the client", async st => {
    const body = detail('unverifiable'); body.reason_code = `echo ${KEY}`; body.gate.reason = `echo ${KEY}`; validate('ClaimDetail', body);
    for (const name of ['get_verdict', 'wait_for_verdict']) {
      const { result } = await run(st, name, [{ body }]);
      assert.equal(result.structuredContent.reason_code, 'echo [redacted]'); assert.equal(result.structuredContent.gate.reason, 'echo [redacted]');
      assert.equal(result.content[0].text, 'Claim unverifiable. Do not report this action as done (reason: echo [redacted]).');
    }
  });
  console.log(`Packed installed SDK ${sdk}; negotiated protocol 2025-11-25; ${sessions} stdio sessions.`);
});
