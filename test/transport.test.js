import test from 'node:test';
import assert from 'node:assert/strict';
import { fake, config, schemas, fixture, detail } from './helpers.js';
const load = () => import('../dist/transport.js');

for (const publicRoute of [false, true]) {
  test(`${publicRoute ? 'publicRequest' : 'apiRequest'} actual headers and validated body`, async t => {
    const body = publicRoute ? fixture('verdict-record-envelope', 'VerdictRecordEnvelope') : detail();
    const f = await fake(t, [{ body, public: publicRoute }]);
    const { createTransport } = await load();
    const transport = createTransport(config(f.url), schemas.api);
    const result = await (publicRoute ? transport.publicRequest('/v/test', 'VerdictRecordEnvelope') : transport.apiRequest('/api/v1/claims/test', 'ClaimDetail'));
    assert.deepEqual(result, { body, status: 200 });
    const h = f.calls[0].headers;
    assert.equal(h.accept, 'application/json');
    assert.equal(h['user-agent'], 'reseeko-mcp/0.1.1');
    assert.equal(h.authorization, publicRoute ? undefined : `Bearer ${config(f.url).apiKey}`);
    assert.equal(h['reseeko-schema'], publicRoute ? undefined : '1');
  });
}
for (const [status, kind, name, schema] of [[401,'auth','unauthorized','Unauthorized'],[404,'not_found','message-error','MessageError'],[409,'conflict','claim-conflict','ClaimConflict'],[422,'validation','validation-error','ValidationError'],[429,'rate_limited','throttled','Throttled'],[503,'server','unavailable','Unavailable']]) {
  test(`HTTP ${status}: validated known message verbatim, absent header`, async t => {
    const body = fixture(name, schema);
    const f = await fake(t, [{ status, public: true, body, headers: { 'retry-after': '7' } }]);
    const { createTransport } = await load();
    const result = await createTransport(config(f.url), schemas.api).apiRequest('/api/v1/claims', 'ClaimDetail');
    assert.equal(result.error.kind, kind); assert.equal(result.error.message, body.message); assert.equal(result.error.http_status, status);
    if (status === 429) assert.equal(result.error.retry_after_seconds, 7);
  });
}
for (const [status, kind] of [[401,'auth'],[403,'auth'],[429,'rate_limited'],[502,'server'],[500,'server']]) {
  test(`HTTP ${status} outranks missing header and invalid body`, async t => {
    const f = await fake(t, [{ status, public: true, raw: '<html>unsafe diagnostic</html>' }]);
    const { createTransport } = await load();
    const tr = createTransport(config(f.url), schemas.api);
    const result = await (status === 500 ? tr.publicRequest('/v/test','VerdictRecordEnvelope') : tr.apiRequest('/api/v1/claims', 'ClaimDetail'));
    assert.equal(result.error.kind, kind); assert.equal(result.error.http_status, status);
    assert.equal(result.error.message, 'The API request failed.');
  });
}
for (const step of [{ public: true, body: detail() }, { raw: 'not JSON' }, { body: { gate: { state: 'verified' } } }, { body: { ...detail(), gate: { ...detail().gate, state: 'unknown' } } }]) {
  test(`successful invalid response becomes schema mismatch: ${JSON.stringify(step).slice(0,60)}`, async t => {
    const f = await fake(t, [step]); const { createTransport } = await load();
    const result = await createTransport(config(f.url), schemas.api).apiRequest('/api/v1/claims', 'ClaimDetail');
    assert.equal(result.error.kind, 'schema_mismatch');
  });
}
for (const stall of ['headers', 'body']) {
  test(`request timeout includes ${stall}`, async t => {
    const f = await fake(t, [{ stall }]); const { createTransport } = await load();
    const result = await createTransport({ ...config(f.url), httpTimeoutMs: 40 }, schemas.api).apiRequest('/api/v1/claims', 'ClaimDetail');
    assert.equal(result.error.kind, 'timeout'); assert.equal(result.error.message, 'The API request timed out.');
  });
}
test('transport failure is safe and cancellation propagates', async t => {
  const f = await fake(t, [{ destroy: true }]); const { createTransport } = await load();
  const tr = createTransport(config(f.url), schemas.api);
  assert.deepEqual(await tr.apiRequest('/api/v1/claims', 'ClaimDetail'), { error: { kind: 'transport', message: 'The API request could not be completed.' } });
  const c = new AbortController(); c.abort();
  await assert.rejects(tr.apiRequest('/api/v1/claims', 'ClaimDetail', { signal: c.signal }));
});
test('Retry-After defensive parsing', async () => {
  const { retryAfter } = await load(); const now = Date.parse('2026-11-17T00:00:00Z');
  for (const value of [null, '', 'bad', '-1', '1.5', '1e2', '999999999999999999999999999999999999999999']) assert.equal(retryAfter(value, now), null);
  assert.equal(retryAfter('123', now), 123);
  assert.equal(retryAfter('Tue, 17 Nov 2026 00:00:10 GMT', now), 10);
  assert.equal(retryAfter('Mon, 16 Nov 2026 00:00:00 GMT', now), 0);
});
