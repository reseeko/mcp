import test from 'node:test';
import assert from 'node:assert/strict';
import { fake, config, schemas, fixture, detail, id, assertResult, credentials, bareTokens } from './helpers.js';
const load = () => import('../dist/tools.js');
const input = { action_type: 'payment', title: 'Test', idempotency_key: ' literal key ', expectations: { amount_minor: 0, currency: 'USD' } };
for (const [status, example] of [[201,'claim-created'],[200,'claim-created'],[202,'claim-paused']]) {
  test(`verify_claim ${status} preserves projection and literal idempotency, no followup`, async t => {
    const body = fixture(example, 'ClaimProjection'); const f = await fake(t, [{ status, body }]);
    const { createTools } = await load(); const handler = createTools(config(f.url), schemas);
    const result = await handler.call('verify_claim', input);
    assertResult('verify_claim', result); assert.equal(result.isError, false);
    assert.deepEqual(result.structuredContent, { ...body, http_status: status });
    assert.equal(result.content[0].text, `Claim accepted (${status}). This response has no gate; do not report the action as done. Use wait_for_verdict or get_verdict with verification_id ${body.verification_id}.`);
    assert.equal(f.calls.length, 1); assert.equal(f.calls[0].method, 'POST'); assert.equal(f.calls[0].url, '/api/v1/claims'); assert.deepEqual(f.calls[0].body, input);
  });
}
for (const state of ['pending','verified','contradicted','unverifiable']) {
  test(`get_verdict ${state}: gate, not status, controls exact sentence`, async t => {
    const body = detail(state); const f = await fake(t, [{ body }]); const { createTools } = await load();
    const result = await createTools(config(f.url), schemas).call('get_verdict', { verification_id: id });
    assertResult('get_verdict', result); assert.equal(result.isError, false); assert.deepEqual(result.structuredContent, body);
    const texts = { pending: `Not verified yet. Do not report this action as done. Check again in 1 s (deadline ${body.gate.deadline_at}).`, verified: 'Verified. The API gate authorizes treating this action as done. No verdict-record link was returned.', contradicted: 'Claim contradicted. Do not report this action as done.', unverifiable: 'Claim unverifiable. Do not report this action as done (reason: deadline_elapsed).' };
    assert.equal(result.content[0].text, texts[state]);
  });
}
test('verified link and changed-later note are conditional', async t => {
  const body = detail('verified', { verdict_record_url: 'https://reseeko.com/v/test', outcome_changed_later: true });
  const f = await fake(t, [{ body }]); const { createTools } = await load();
  const result = await createTools(config(f.url), schemas).call('get_verdict', { verification_id: id });
  assertResult('get_verdict', result);
  assert.equal(result.content[0].text, 'Verified. The API gate authorizes treating this action as done. Verdict record: https://reseeko.com/v/test. Note: the outcome changed later; read the latest verdict record.');
});
for (const verdict of ['verified','contradicted','inconclusive','verification_error']) {
  test(`public historical ${verdict} is not a current gate`, async t => {
    const body = fixture('verdict-record-envelope','VerdictRecordEnvelope'); body.record.verdict = verdict;
    const f = await fake(t, [{ body, public: true }]); const { createTools } = await load();
    const result = await createTools(config(f.url), schemas).call('get_verdict_record', { verdict_record_id: body.record.record_id });
    assertResult('get_verdict_record', result); assert.equal(result.isError, false); assert.deepEqual(result.structuredContent, body);
    assert.equal(result.content[0].text, `Historical verdict: ${verdict}, observed ${body.record.observed_at}. This record is not a current gate; use get_verdict before treating the action as done. Verify independently: save this JSON envelope as record.json and the keys document (${body.public_key_url}) as keys.json; download verify.php from the public record page and run \`php verify.php record.json keys.json\` (PHP >= 8.1 with ext-sodium).`);
    assert.equal(f.calls[0].url, `/v/${body.record.record_id}`); assert.equal(f.calls[0].headers.authorization, undefined);
  });
}
for (const tool of schemas.tools.filter(t => t.name !== 'wait_for_verdict')) {
  test(`${tool.name} structured local errors, no network`, async t => {
    const f = await fake(t, [{ body: detail() }]); const { createTools } = await load();
    const result = await createTools(config(f.url), schemas).call(tool.name, { unknown: true });
    assertResult(tool.name, result); assert.equal(result.isError, true); assert.equal(result.structuredContent.error.kind, 'invalid_input');
    assert.equal(result.content[0].text.split('\n')[0], 'Not confirmed. Do not report this action as done.'); assert.equal(f.calls.length, 0);
  });
}
test('unknown tool throws numeric protocol error rather than a tool result', async () => {
  const { createTools } = await load();
  await assert.rejects(createTools(config('http://127.0.0.1:1'), schemas).call('missing', {}), { code: -32602 });
});
for (const tool of ['verify_claim','get_verdict','get_verdict_record']) {
  for (const [status, kind] of [[401,'auth'],[404,'not_found'],[409,'conflict'],[422,'validation'],[429,'rate_limited'],[500,'server']]) {
    test(`${tool} HTTP ${status} structured closed error`, async t => {
      const f = await fake(t, [{ status, raw: '', public: true }]); const { createTools } = await load();
      const args = tool === 'verify_claim' ? input : tool === 'get_verdict' ? { verification_id: id } : { verdict_record_id: id };
      const result = await createTools(config(f.url), schemas).call(tool, args);
      assertResult(tool, result); assert.equal(result.isError, true); assert.equal(result.structuredContent.error.kind, kind);
      assert.equal(result.content[0].text.split('\n')[0], 'Not confirmed. Do not report this action as done.');
    });
  }
}
test('verify_claim refuses a credential in its input before any request and does not echo it', async t => {
  const f = await fake(t, [{ status: 201, body: fixture('claim-created', 'ClaimProjection') }]); const { createTools } = await load();
  const handler = createTools(config(f.url), schemas);
  for (const [label, secret] of [["this server's own API key", config(f.url).apiKey], ...Object.entries(credentials)]) {
    for (const args of [{ ...input, title: `Receipt ${secret}` }, { ...input, expectations: { ...input.expectations, customer_ref: secret } }]) {
      const result = await handler.call('verify_claim', args);
      assertResult('verify_claim', result); assert.equal(result.isError, true);
      assert.deepEqual(result.structuredContent.error, { kind: 'invalid_input', message: `The tool input contains what looks like ${label}. Nothing was sent. Remove it and try again.` });
      assert.equal(JSON.stringify(result).includes(secret), false);
    }
  }
  assert.equal(f.calls.length, 0);
});
test('a random-looking token with no known credential prefix is not a reason to refuse input', async t => {
  const body = fixture('claim-created', 'ClaimProjection'); const f = await fake(t, [{ status: 201, body }]); const { createTools } = await load();
  const handler = createTools(config(f.url), schemas);
  for (const token of bareTokens) assert.equal((await handler.call('verify_claim', { ...input, title: `Order ${token}` })).isError, false);
  assert.equal(f.calls.length, bareTokens.length);
});
