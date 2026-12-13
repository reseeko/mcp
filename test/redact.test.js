import test from 'node:test';
import assert from 'node:assert/strict';
import { credentials, bareTokens, identifiers, fixture, id } from './helpers.js';
const load = () => import('../dist/redact.js');
const own = 'rsko_local_test_not_a_credential';
const plain = ['Payment receipt', 'Refund for order 1042', 'This step reused a previous claim ID with DIFFERENT details.'];

for (const [label, secret] of Object.entries(credentials)) {
  test(`${label}: named in tool input wherever it sits, masked in free text`, async () => {
    const { credentialIn, mask, MASK } = await load();
    for (const text of [secret, `Receipt for ${secret}`, `key:\n${secret}\nend`, `"${secret}"`]) {
      assert.equal(credentialIn({ title: text }, own), label);
      assert.equal(credentialIn({ title: 'Receipt', expectations: { customer_ref: text, list: [{ deep: text }] } }, own), label);
      const masked = mask(text, own);
      assert.equal(masked.includes(secret), false); assert.ok(masked.includes(MASK));
    }
    assert.equal(mask(`Receipt for ${secret}, order 7`, own), `Receipt for ${MASK}, order 7`);
  });
}
test("this server's own key is refused in input and masked in free text, whatever its shape", async () => {
  const { credentialIn, mask, MASK } = await load();
  assert.equal(credentialIn({ title: `x ${own} y` }, own), "this server's own API key");
  assert.equal(credentialIn({ expectations: { subject: own } }, own), "this server's own API key");
  assert.equal(mask(`x ${own} y ${own}`, own), `x ${MASK} y ${MASK}`);
});
test('ordinary text and identifiers are neither refused nor masked', async () => {
  const { credentialIn, mask } = await load();
  for (const text of [...plain, ...identifiers, ...bareTokens]) assert.equal(credentialIn({ title: text, expectations: { customer_ref: text } }, own), null, text);
  for (const text of [...plain, ...identifiers, identifiers.join(' ')]) assert.equal(mask(text, own), text);
});
test('bare random tokens are masked in free text (heuristic pass)', async () => {
  const { mask, MASK } = await load();
  for (const token of bareTokens) assert.equal(mask(`Order ${token} paid`, own), `Order ${MASK} paid`, token);
});
test('only title and message are masked; signed and identifying fields are returned as they came', async () => {
  const { maskFreeText, MASK } = await load();
  const secret = credentials['a Stripe key']; const [hex, b62] = bareTokens;
  const body = { id, title: `T ${secret}`, reason_code: hex, gate: { reason: hex, verdict_record_url: `https://reseeko.com/v/${id}` }, nested: [{ message: `M ${hex}`, canonical_sha256: hex, signature: b62 }] };
  assert.deepEqual(maskFreeText(body, own), { ...body, title: `T ${MASK}`, nested: [{ ...body.nested[0], message: `M ${MASK}` }] });
  const envelope = fixture('verdict-record-envelope', 'VerdictRecordEnvelope');
  assert.deepEqual(maskFreeText(envelope, own), envelope);
});
test('withoutKey replaces this server\'s key in every string of a value and nothing else', async () => {
  const { withoutKey, MASK } = await load();
  const value = { content: [{ type: 'text', text: `a ${own} b` }], structuredContent: { id, n: 3, ok: true, none: null, gate: { reason: own, list: [`x${own}`, 'plain'] } }, isError: false };
  assert.deepEqual(withoutKey(value, own), { content: [{ type: 'text', text: `a ${MASK} b` }], structuredContent: { id, n: 3, ok: true, none: null, gate: { reason: MASK, list: [`x${MASK}`, 'plain'] } }, isError: false });
  assert.equal(JSON.stringify(withoutKey(value, own)).includes(own), false);
});
