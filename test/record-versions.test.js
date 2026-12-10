import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Ajv from 'ajv/dist/2020.js';
import formats from 'ajv-formats';

// get_verdict_record returns a record exactly as it was signed: version 1 before 2026-12-05, version 2 since.
// 0.1.1 accepted only version 1; both must pass, and a record that is neither must not.
const contract = JSON.parse(fs.readFileSync(new URL('../contracts/api.v1.openapi.json', import.meta.url)));
const read = name => JSON.parse(fs.readFileSync(new URL(name, import.meta.url)));

test('get_verdict_record accepts verdict records of both versions and refuses a mix of them', async () => {
  const { tools } = await (await import('../scripts/schema-model.js')).buildSchemas(contract);
  const ajv = new Ajv({ strict: false, allErrors: true });
  formats(ajv);
  const check = ajv.compile(tools.find(t => t.name === 'get_verdict_record').outputSchema);
  const v2 = read('../contracts/examples/verdict-record-envelope.json');
  // As published before 2026-12-05. The API adds status.previous_record_url to every envelope, null when there is
  // no previous record.
  const v1 = read('./fixtures/verdict-record-envelope-v1.json');
  v1.status.previous_record_url = null;
  assert.deepEqual([v2.record.v, v1.record.v], [2, 1]);
  assert.ok(check(v2), JSON.stringify(check.errors));
  assert.ok(check(v1), JSON.stringify(check.errors));
  const mixed = structuredClone(v1);
  mixed.record.chain_seq = 1;
  assert.equal(check(mixed), false);
});
