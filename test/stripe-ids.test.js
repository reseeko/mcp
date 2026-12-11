import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Ajv from 'ajv/dist/2020.js';
import formats from 'ajv-formats';

// The server checks a claim against its copy of the contract before sending it, so it must take the Stripe ids
// the API takes (a payment's py_ Charge, made by a bank debit or a bank transfer; a refund's pyr_ Refund of such a
// payment and its py_ charge association, accepted since the API release of 2026-12-11) and refuse what the API
// refuses (near misses, a bare prefix, a trailing newline, a refund id as a charge association).
const contract = JSON.parse(fs.readFileSync(new URL('../contracts/api.v1.openapi.json', import.meta.url)));
const claim = (action_type, extra) => ({ action_type, title: 'Bank payment', idempotency_key: 'bank-ids', expectations: { currency: 'USD', amount_minor: 2500, ...extra } });

test('verify_claim takes the ids of bank payments and their refunds and refuses ids the API refuses', async () => {
  const { tools } = await (await import('../scripts/schema-model.js')).buildSchemas(contract);
  const ajv = new Ajv({ strict: false, allErrors: true });
  formats(ajv);
  const check = ajv.compile(tools.find(t => t.name === 'verify_claim').inputSchema);
  const cases = [
    ['payment', { provider_object_id: 'py_3UktDMD99tts6rG91spYNaSQ' }, true],
    ['payment', { provider_object_id: 'pi_3UktDMD99tts6rG91RZmWKhH' }, true],
    ['payment', { provider_object_id: 'ch_3UktDHD99tts6rG9023P192D' }, true],
    ['refund', { provider_object_id: 're_1Fixture' }, true],
    ['refund', { provider_object_id: 're_1Fixture', charge: 'ch_3UktDHD99tts6rG9023P192D' }, true],
    ['refund', { provider_object_id: 'pyr_1UlIVQD99tts6rG96Bc77W0S' }, true],
    ['refund', { provider_object_id: 'pyr_1UlIVQD99tts6rG96Bc77W0S', charge: 'py_3UlIV3D99tts6rG91a9DJPkG' }, true],
    ['refund', { provider_object_id: 're_1Fixture', charge: 'py_3UktDPD99tts6rG90L5JnARD' }, true],
    ['refund', { provider_object_id: 'pyrx_1Fixture' }, false],
    ['refund', { provider_object_id: 'pyr_' }, false],
    ['refund', { provider_object_id: 'pyr_1Fixture\n' }, false],
    ['refund', { provider_object_id: 're_1Fixture', charge: 'pyr_1Fixture' }, false],
    ['payment', { provider_object_id: 'pyx_1Fixture' }, false],
    ['payment', { provider_object_id: 'py_' }, false],
    ['payment', { provider_object_id: 'py_1Fixture\n' }, false],
  ];
  for (const [action, extra, expected] of cases) {
    assert.equal(check(claim(action, extra)), expected, JSON.stringify({ action, extra, errors: check.errors }));
  }
});
