import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Ajv from 'ajv/dist/2020.js';
import formats from 'ajv-formats';

const contract = JSON.parse(fs.readFileSync(new URL('../contracts/api.v1.openapi.json', import.meta.url)));
const ajv = new Ajv({ strict: false, allErrors: true });
formats(ajv);
const defs = JSON.parse(JSON.stringify(contract.components.schemas).replaceAll('#/components/schemas/', '#/$defs/'));
const rest = ajv.compile({ $defs: defs, $ref: '#/$defs/ClaimInput' });
const model = await import('../scripts/schema-model.js');
const load = async () => model.buildSchemas(contract);
export const minimal = action_type => ({ action_type, title: 'Test claim', idempotency_key: ' literal key ', expectations: action_type === 'email_sent' ? { to: 'test@example.test', subject: '' } : { currency: 'USD', amount_minor: 0 } });

for (const action of ['payment', 'refund', 'email_sent']) {
  test(`closed ${action} subset preserves REST semantics, required fields and literal keys`, async () => {
    const { tools } = await load();
    const check = ajv.compile(tools[0].inputSchema);
    const valid = minimal(action);
    const cases = [[valid, true]];
    for (const k of ['action_type', 'title', 'idempotency_key', 'expectations']) { const x = structuredClone(valid); delete x[k]; cases.push([x, false]); }
    for (const k of Object.keys(valid.expectations)) { const x = structuredClone(valid); delete x.expectations[k]; cases.push([x, false]); }
    for (const k of ['expected', 'claimed_at', 'zap_meta', 'idempotency_reference', 'unknown']) cases.push([{ ...valid, [k]: 'extra' }, false]);
    cases.push([{ ...valid, expectations: { ...valid.expectations, payment_intent: 'pi_123' } }, action === 'refund']);
    cases.push([{ ...valid, expectations: { ...valid.expectations, amount_cents: 0 } }, false]);
    cases.push([{ ...valid, expectations: { ...valid.expectations, unknown: true } }, false]);
    for (const key of ['', 'drv1_forbidden', 'x'.repeat(129)]) cases.push([{ ...valid, idempotency_key: key }, false]);
    cases.push([{ ...valid, title: '' }, false], [{ ...valid, title: 'x'.repeat(201) }, false]);
    for (const [data, expected] of cases) {
      assert.equal(check(data), expected, JSON.stringify({ data, errors: check.errors }));
      if (expected) assert.equal(rest(data), true, JSON.stringify(rest.errors));
    }
    for (const connection_id of [null, '01ARZ3NDEKTSV4RRFFQ69G5FAV']) { const x = { ...valid, connection_id }; assert.ok(check(x)); assert.ok(rest(x)); }
  });
}
test('schemas copy contract descriptions, close output branches and resolve all refs', async () => {
  const { tools, api } = await load();
  assert.deepEqual(tools.map(t => t.name), ['verify_claim', 'get_verdict', 'wait_for_verdict', 'get_verdict_record']);
  for (const tool of tools) {
    assert.equal(tool.description, model.describe(tool.name, contract));
    assert.ok(tool.description.endsWith(' ' + contract.components.schemas.Gate.description), tool.name + ' must close with the contract gate rule');
    assert.equal(tool.inputSchema.type, 'object');
    assert.equal(tool.inputSchema.additionalProperties, false);
    assert.equal(tool.outputSchema.type, 'object');
    assert.equal(tool.outputSchema.additionalProperties, undefined);
    assert.equal(tool.outputSchema.oneOf.length, 2);
    for (const branch of tool.outputSchema.oneOf) assert.equal(branch.additionalProperties, false);
    ajv.compile(tool.inputSchema); ajv.compile(tool.outputSchema);
    assert.equal(JSON.stringify(tool).includes('"$ref"'), false);
  }
  const refund = tools[0].inputSchema.oneOf.find(b => b.properties.action_type.const === 'refund');
  for (const field of ['payment_intent', 'customer_ref', 'charge']) assert.deepEqual(refund.properties.expectations.properties[field], defs.MoneyExpectations.properties[field]);
  assert.deepEqual(api.ClaimProjection, contract.components.schemas.ClaimProjection);
  const original = JSON.parse(fs.readFileSync(new URL('../contracts/examples/claim-created.json', import.meta.url)));
  const augmented = { ...original, http_status: 201 };
  assert.equal(ajv.compile(api.ClaimProjection)(augmented), false);
  assert.equal(ajv.compile(tools[0].outputSchema)(augmented), true);
  assert.equal(ajv.compile(tools[0].outputSchema)({ ...augmented, unexpected: true }), false);
  assert.equal(ajv.compile(tools[0].outputSchema)({ ...augmented, error: { kind: 'timeout', message: 'Error' } }), false);
});
test('lookup identifiers and bounded wait input', async () => {
  const { tools } = await load();
  const id = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
  for (const tool of tools.slice(1)) {
    const check = ajv.compile(tool.inputSchema);
    const field = tool.name === 'get_verdict_record' ? 'verdict_record_id' : 'verification_id';
    assert.ok(check({ [field]: id }));
    assert.equal(check({ [field]: 'bad' }), false);
    assert.equal(check({ [field]: id, unknown: true }), false);
    assert.equal(check({}), false);
  }
  const check = ajv.compile(tools[2].inputSchema);
  for (const max_wait_seconds of [1, 120, 600]) assert.ok(check({ verification_id: id, max_wait_seconds }));
  for (const max_wait_seconds of [0, 601, '1']) assert.equal(check({ verification_id: id, max_wait_seconds }), false);
});
test('the four tool descriptions are distinct and each names its own role, inputs and limits', async () => {
  const { tools } = await load();
  const gate = contract.components.schemas.Gate.description;
  const descriptions = tools.map(t => t.description);
  assert.equal(new Set(descriptions).size, tools.length, 'tools must not share a description: ' + JSON.stringify(descriptions));
  const notes = tools.map(t => t.description.slice(0, -gate.length).trim());
  assert.equal(new Set(notes).size, tools.length, 'the tool-specific text must differ per tool');
  for (const note of notes) { assert.ok(note.length >= 40, 'tool-specific text is too short: ' + note); assert.notEqual(note, gate); }
  for (const [a, b] of descriptions.flatMap((x, i) => descriptions.slice(i + 1).map(y => [x, y]))) assert.equal(a.startsWith(b) || b.startsWith(a), false, 'one description must not merely extend another');
  const expected = {
    verify_claim: ['idempotency_key', 'not verification', 'no gate', 'verification_id', 'Does not wait'],
    get_verdict: ['verification_id', 'without waiting or polling', 'pending, verified, contradicted or unverifiable'],
    wait_for_verdict: ['verification_id', 'max_wait_seconds', 'waited_seconds', 'not an error', 'progressToken'],
    get_verdict_record: ['verdict_record_id', 'no API key', 'not a current gate', 'does not verify the signature'],
  };
  for (const tool of tools) {
    for (const phrase of expected[tool.name]) assert.ok(tool.description.includes(phrase), tool.name + ' description must mention: ' + phrase);
    for (const name of Object.keys(tool.inputSchema.properties).filter(p => !['action_type', 'title', 'connection_id', 'expectations'].includes(p))) assert.ok(tool.description.includes(name), tool.name + ' description must name its input ' + name);
  }
  const wait = tools[2].inputSchema.properties.max_wait_seconds;
  assert.ok(tools[2].description.includes(`defaults to ${wait.default} and is at most ${wait.maximum}`), 'wait limits in the description must be the schema limits');
  for (const tool of tools.slice(1)) for (const [name, property] of Object.entries(tool.inputSchema.properties)) assert.ok(property.description?.length > 0, tool.name + '.' + name + ' needs a description');
  for (const name of ['verification_id', 'verdict_record_id', 'max_wait_seconds']) assert.equal(JSON.stringify(tools.find(t => name in t.inputSchema.properties).inputSchema.properties[name]).includes('"description"'), true);
  const { properties: g, required: r } = tools[1].inputSchema; const { properties: w } = tools[2].inputSchema;
  assert.deepEqual({ ...g.verification_id, description: undefined }, { ...contract.components.schemas.ClaimDetail.properties.id, description: undefined }); assert.deepEqual(r, ['verification_id']); assert.equal(w.verification_id.description, g.verification_id.description);
});
