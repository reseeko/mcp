import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { fake, config, schemas, detail, id, assertResult } from './helpers.js';
const load = () => import('../dist/tools.js');
async function run(t, steps, budget, options = {}) {
  const f = await fake(t, steps); const { createTools } = await load();
  const handler = createTools({ ...config(f.url), ...options.config }, schemas);
  const before = performance.now();
  const result = await handler.call('wait_for_verdict', { verification_id: id, max_wait_seconds: budget }, options.context);
  const elapsed = (performance.now() - before) / 1000;
  assertResult('wait_for_verdict', result);
  if (!result.isError) assert.ok(Math.abs(result.structuredContent.waited_seconds - elapsed) < 0.15);
  return { result, f, elapsed };
}
for (const state of ['verified','contradicted','unverifiable']) {
  test(`wait terminal ${state} immediate`, async t => {
    const body = detail(state); const { result, f } = await run(t, [{ body }], 1);
    assert.equal(result.isError, false); assert.deepEqual(result.structuredContent.gate, body.gate);
    assert.equal(result.structuredContent.polls, 1); assert.equal(f.calls.length, 1);
  });
}
test('remaining below five expires early with actual elapsed pending detail', async t => {
  const body = detail(); const { result, f, elapsed } = await run(t, [{ body }], 1);
  assert.equal(result.isError, false); assert.equal(result.structuredContent.polls, 1); assert.equal(f.calls.length, 1); assert.ok(elapsed < 1);
  const raw = result.structuredContent.waited_seconds;
  const formatted = raw.toFixed(3).replace(/\.?0+$/, '');
  assert.notEqual(raw, Number(formatted), 'structured waited_seconds retains raw measurement, not display precision');
  assert.equal(result.content[0].text, `Still pending after ${formatted} s. Do not report this action as done. Check again in 1 s (deadline ${body.gate.deadline_at}).`);
});
for (const retry of [undefined, 'garbage', '2', '9999999999999999999999999999999999', '120']) {
  test(`429 delay ${retry} cannot shorten floor or exceed budget`, async t => {
    const { result, f } = await run(t, [{ status: 429, public: true, raw: '', headers: retry === undefined ? {} : { 'retry-after': retry } }], 1);
    assert.equal(result.isError, true); assert.equal(result.structuredContent.error.kind, 'rate_limited'); assert.equal(f.calls.length, 1);
    assert.equal(result.structuredContent.error.retry_after_seconds, retry === '2' ? 2 : retry === '120' ? 120 : null);
  });
}
for (const stall of ['headers','body']) {
  test(`first ${stall} stalled: overall deadline, no invented detail`, async t => {
    const { result, f, elapsed } = await run(t, [{ stall }], 1);
    assert.equal(result.isError, true); assert.equal(result.structuredContent.error.kind, 'timeout');
    assert.equal(result.structuredContent.error.message, 'No claim detail was received within the wait budget.'); assert.equal(f.calls.length, 1); assert.ok(elapsed >= 0.9 && elapsed < 2);
  });
}
test('per-request timeout without detail keeps distinct message', async t => {
  const { result } = await run(t, [{ stall: 'headers' }], 1, { config: { httpTimeoutMs: 50 } });
  assert.equal(result.structuredContent.error.kind, 'timeout'); assert.equal(result.structuredContent.error.message, 'The API request timed out.');
});
test('later request timeout retains validated pending detail on expiry', async t => {
  const body = detail(); const { result, f } = await run(t, [{ body }, { stall: 'headers' }], 6, { config: { httpTimeoutMs: 100 } });
  assert.equal(result.isError, false); assert.deepEqual(result.structuredContent.gate, body.gate); assert.equal(result.structuredContent.polls, 2); assert.equal(f.calls.length, 2);
});
test('later body stalled to overall deadline preserves pending', async t => {
  const { result, f, elapsed } = await run(t, [{ body: detail() }, { stall: 'body' }], 6);
  assert.equal(result.isError, false); assert.equal(f.calls.length, 2); assert.ok(elapsed >= 5.9 && elapsed < 7);
});
for (const latest429 of [true, false]) {
  test(`latest completed response precedence, latest429=${latest429}`, async t => {
    const pending = { body: detail() }; const limited = { status: 429, raw: '', public: true, headers: { 'retry-after': '1' } };
    const { result, f } = await run(t, latest429 ? [pending, limited] : [limited, pending], 6);
    assert.equal(f.calls.length, 2); assert.equal(result.isError, latest429);
    if (latest429) assert.equal(result.structuredContent.error.kind, 'rate_limited'); else assert.equal(result.structuredContent.gate.state, 'pending');
  });
}
for (const token of [undefined, 'progress', 0]) {
  test(`fast API replies: five-second minimum and strictly increasing token-gated progress ${token}`, async t => {
    const progress = []; const { result, f, elapsed } = await run(t, [{ body: detail() }, { body: detail() }, { body: detail('verified') }], 11, { context: { progressToken: token, progress: async p => { progress.push(p); } } });
    assert.equal(result.structuredContent.gate.state, 'verified'); assert.equal(result.structuredContent.polls, 3); assert.equal(f.calls.length, 3); assert.ok(elapsed >= 10 && elapsed < 11);
    if (token === undefined) assert.deepEqual(progress, []); else { assert.deepEqual(progress.map(p => p.progress), [1,2]); for (const p of progress) { assert.equal(p.total, 3); assert.equal(p.progressToken, token); assert.match(p.message, /^Not verified yet\./); } }
  });
}
for (const phase of ['fetch','sleep']) {
  test(`cancellation aborts ${phase} and no later progress or poll`, async t => {
    const f = await fake(t, phase === 'fetch' ? [{ stall: 'headers' }] : [{ body: detail() }]); const { createTools } = await load();
    const c = new AbortController(); const progress = []; const handler = createTools(config(f.url), schemas);
    const promise = handler.call('wait_for_verdict', { verification_id: id, max_wait_seconds: 11 }, { signal: c.signal, progressToken: 'p', progress: async p => { progress.push(p); } });
    const observed = promise.catch(e => e);
    for (let i = 0; i < 200 && (f.calls.length === 0 || (phase === 'sleep' && progress.length === 0)); i++) await sleep(5);
    assert.equal(f.calls.length, 1); c.abort(new Error('test cancellation')); assert.equal((await observed).message, 'test cancellation');
    const n = progress.length; await sleep(100); assert.equal(progress.length, n); assert.equal(f.calls.length, 1);
    if (phase === 'fetch') assert.ok(f.calls[0].closed);
  });
}
test('wait invalid input returns structured error', async t => {
  const f = await fake(t, [{ body: detail() }]); const { createTools } = await load();
  const result = await createTools(config(f.url), schemas).call('wait_for_verdict', { verification_id: id, max_wait_seconds: 601 });
  assertResult('wait_for_verdict', result); assert.equal(result.structuredContent.error.kind, 'invalid_input'); assert.equal(f.calls.length, 0);
});
