import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fake, schemas, detail, fixture, id, assertResult } from './helpers.js';
async function client(t, url) {
  const wire = []; let stderr = '';
  const transport = new StdioClientTransport({ command: process.execPath, args: [new URL('./server-child.js', import.meta.url).pathname], env: { RESEEKO_BASE_URL: url }, stderr: 'pipe' });
  const start = transport.start.bind(transport);
  transport.start = async () => { await start(); const receive = transport.onmessage; transport.onmessage = m => { wire.push(m); receive(m); }; };
  const c = new Client({ name: 'reseeko-contract-test', version: '1.0.0' });
  t.after(() => c.close());
  await c.connect(transport); transport.stderr.on('data', b => { stderr += b; });
  const list = await c.listTools(); // Always discover outputSchema before tools/call.
  assert.deepEqual(list.tools.map(t => t.name), schemas.tools.map(t => t.name));
  return { c, wire, getStderr: () => stderr };
}
test('real SDK lists typed unions first, accepts success/error and unknown-tool wire error', async t => {
  const f = await fake(t, [{ body: detail('verified') }]); const { c, wire, getStderr } = await client(t, f.url);
  const result = await c.callTool({ name: 'get_verdict', arguments: { verification_id: id } });
  assertResult('get_verdict', result); assert.equal(result.isError, false);
  const error = await c.callTool({ name: 'get_verdict', arguments: { verification_id: 'bad' } });
  assertResult('get_verdict', error); assert.equal(error.isError, true);
  await assert.rejects(c.callTool({ name: 'missing', arguments: {} }), { code: -32602 });
  assert.ok(wire.some(m => m.error?.code === -32602 && !Object.hasOwn(m, 'result')));
  const initialize = wire.find(m => m.result?.protocolVersion); assert.equal(initialize.result.protocolVersion, '2025-11-25');
  assert.equal(getStderr(), ''); console.log(`Negotiated protocol: ${initialize.result.protocolVersion}`);
  console.log(JSON.stringify({ sourceFixtureInitializeResponse: initialize, unknownToolResponse: wire.find(m => m.error?.code === -32602) }));
});
for (const name of ['verify_claim','get_verdict_record','wait_for_verdict']) {
  test(`SDK output union accepts ${name} result`, async t => {
    const body = name === 'verify_claim' ? fixture('claim-created','ClaimProjection') : name === 'get_verdict_record' ? fixture('verdict-record-envelope','VerdictRecordEnvelope') : detail('verified');
    const f = await fake(t, [{ body, status: name === 'verify_claim' ? 201 : 200, public: name === 'get_verdict_record' }]); const { c } = await client(t, f.url);
    const args = name === 'verify_claim' ? { action_type: 'payment', title: 'Test', idempotency_key: 'literal ', expectations: { amount_minor: 0, currency: 'USD' } } : name === 'get_verdict_record' ? { verdict_record_id: id } : { verification_id: id, max_wait_seconds: 1 };
    const result = await c.callTool({ name, arguments: args }, undefined, { timeout: 6000, maxTotalTimeout: 6000 });
    assertResult(name, result); assert.equal(result.isError, false);
  });
}
for (const phase of ['fetch','sleep']) {
  test(`SDK cancellation during ${phase}: no result on wire, no later notification`, async t => {
    const f = await fake(t, phase === 'fetch' ? [{ stall: 'headers' }] : [{ body: detail() }]); const { c, wire } = await client(t, f.url);
    const controller = new AbortController(); const progress = [];
    const promise = c.callTool({ name: 'wait_for_verdict', arguments: { verification_id: id, max_wait_seconds: 6 }, _meta: { progressToken: 'token' } }, undefined, { signal: controller.signal, timeout: 11000, maxTotalTimeout: 11000, onprogress: p => progress.push(p) }).catch(e => e);
    for (let i = 0; i < 400 && (!f.calls.length || (phase === 'sleep' && !progress.length)); i++) await sleep(5);
    assert.equal(f.calls.length, 1); controller.abort(); await promise;
    const count = wire.length; await sleep(200); assert.equal(wire.length, count); assert.equal(f.calls.length, 1);
    assert.equal(wire.some(m => m.result?.content), false);
    if (phase === 'fetch') assert.ok(f.calls[0].closed);
  });
}
