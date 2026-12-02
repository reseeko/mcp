import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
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
export const config = baseUrl => ({ baseUrl, apiKey: 'rsko_local_test_not_a_credential', httpTimeoutMs: 15000, version: '0.1.0' });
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
