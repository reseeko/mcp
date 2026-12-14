import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createHash } from 'node:crypto';
import Ajv from 'ajv/dist/2020.js';
import formats from 'ajv-formats';
import { buildSchemas } from '../scripts/schema-model.js';
export const contract = JSON.parse(fs.readFileSync(new URL('../contracts/api.v1.openapi.json', import.meta.url)));
export const schemas = buildSchemas(contract);
export const ajv = new Ajv({ strict: false, allErrors: true }); formats(ajv);
const defs = JSON.parse(JSON.stringify(contract.components.schemas).replaceAll('#/components/schemas/', '#/$defs/'));
ajv.addSchema({ $id: 'contract', $defs: defs });
export function validate(name, value) {
  const check = ajv.compile({ $ref: `contract#/$defs/${name}` });
  assert.equal(check(value), true, JSON.stringify(check.errors));
  return value;
}
export function fixture(name, schema) {
  return validate(schema, JSON.parse(fs.readFileSync(new URL(`../contracts/examples/${name}.json`, import.meta.url))));
}
export const id = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
export const config = baseUrl => ({ baseUrl, apiKey: 'rsko_local_test_not_a_credential', httpTimeoutMs: 15000, version: '0.2.1' });
export function detail(state = 'pending', changes = {}) {
  const body = fixture('claim-detail', 'ClaimDetail');
  Object.assign(body.gate, { state, retry_after_seconds: state === 'pending' ? 1 : null, reason: state === 'unverifiable' ? 'deadline_elapsed' : null }, changes);
  return validate('ClaimDetail', body);
}
export async function fake(t, steps) {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    const index = calls.length;
    const call = { method: req.method, url: req.url, headers: req.headers, closed: false };
    calls.push(call);
    res.on('close', () => { call.closed = true; });
    let raw = ''; for await (const part of req) raw += part;
    call.body = raw ? JSON.parse(raw) : undefined;
    const step = steps[Math.min(index, steps.length - 1)];
    if (step.destroy) { res.destroy(); return; }
    if (step.stall === 'headers') return;
    res.writeHead(step.status ?? 200, { 'content-type': 'application/json', ...(step.public ? {} : { 'reseeko-schema': '1' }), ...step.headers });
    if (step.stall === 'body') { res.write('{'); return; }
    res.end(step.raw ?? JSON.stringify(step.body));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { calls, url: `http://127.0.0.1:${server.address().port}` };
}
export function assertResult(name, result) {
  const check = ajv.compile(schemas.tools.find(t => t.name === name).outputSchema);
  assert.equal(check(result.structuredContent), true, JSON.stringify(check.errors));
  assert.equal(result.content[0].type, 'text');
  assert.ok(result.content[0].text.split('\n').length <= 3);
}
// Credential-shaped fixtures are assembled at run time from fixed seeds: no source
// file contains a string a secret scanner would report, and every run uses the same values.
const B62 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export function pseudo(seed, length, alphabet = B62) {
  let out = ''; let block = createHash('sha256').update(seed).digest();
  while (out.length < length) { for (const b of block) if (out.length < length) out += alphabet[b % alphabet.length]; block = createHash('sha256').update(block).digest(); }
  return out;
}
// Keyed by the label the server reports for each shape (src/redact.ts).
export const credentials = {
  'a Reseeko API key': ['rsko', pseudo('reseeko', 64)].join('_'),
  'a Stripe key': ['sk', 'live', pseudo('stripe', 24)].join('_'),
  'a Stripe webhook secret': ['whsec', pseudo('webhook', 32)].join('_'),
  'a Stripe client secret': ['pi', pseudo('intent', 24), 'secret', pseudo('client', 25)].join('_'),
  'an Anthropic API key': ['sk', 'ant', 'api03', pseudo('anthropic', 40)].join('-'),
  'an API key': ['sk', pseudo('generic', 32, '0123456789abcdef')].join('-'),
  'a Google API key': 'AIza' + pseudo('google', 35),
  'an AWS access key': 'AKIA' + pseudo('aws', 16, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'),
  'a GitHub token': ['ghp', pseudo('github', 36)].join('_'),
  'an npm token': ['npm', pseudo('npm', 36)].join('_'),
  'a Slack token': ['xoxb', pseudo('slack-a', 12, '0123456789'), pseudo('slack-b', 24)].join('-'),
  'a JSON Web Token': ['eyJ' + pseudo('jwt-h', 20), 'eyJ' + pseudo('jwt-p', 40), pseudo('jwt-s', 43)].join('.'),
  'a private key': ['-----BEGIN', 'PRIVATE KEY-----'].join(' '),
};
// Random-looking tokens with no known prefix: masked in free text, never a reason to refuse input.
export const bareTokens = [pseudo('hex', 40, '0123456789abcdef'), pseudo('b62', 40), pseudo('b36', 40, 'abcdefghijklmnopqrstuvwxyz0123456789'), pseudo('b32', 40, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'), pseudo('b64url', 43, B62 + '-_')];
// Things a title legitimately carries: none of them is a credential.
export const identifiers = ['7f3a9c2e-1b4d-4e5f-8a9b-0c1d2e3f4a5b', 'pi_' + pseudo('pi', 24), 'cs_test_' + pseudo('cs', 58), id, 'customer-onboarding-payment-verification-2026', 'order_2026_12_13_refund_request_number_42', 'ACME-INV-2026-000123-REFUND-APPROVED-BY-FIN', 'PaymentConfirmationForOrder20261213Batch7', '1234567890'.repeat(4), 'https://reseeko.com/v/' + id];
