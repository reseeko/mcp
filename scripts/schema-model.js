// Build standalone schemas from the frozen OpenAPI source, not a second API model.
//
// Tool descriptions: the contract carries the gate rule (Gate.description), which
// closes every description unchanged. What each tool does on its own is package
// behaviour (src/tools.ts, src/wait.ts), so its text lives here, next to the
// input schema it describes, and is bundled into dist/schemas.json at build time.
const wait = { type: 'number', minimum: 1, maximum: 600, default: 120 };
export const toolNotes = {
  verify_claim: 'Submit one claim that an action happened (action_type payment, refund or email_sent) for Reseeko to verify independently against the provider. idempotency_key is required and literal (not trimmed or normalized; the drv1_ prefix is reserved): the same key with the same details replays the existing claim (HTTP 200), with different details it is refused as a conflict (409). Acceptance (HTTP 200, 201 or 202) is not verification: this response has no gate, only the verification_id to pass to wait_for_verdict or get_verdict. Does not wait for a verdict. Input that contains a credential-shaped string (an API key or token) is refused locally and nothing is sent.',
  get_verdict: 'Read the current gate of one claim by verification_id in a single request, without waiting or polling. Returns the claim detail with gate.state (pending, verified, contradicted or unverifiable), gate.reason, retry_after_seconds and deadline_at while pending, verdict_record_id and verdict_record_url once a verdict record exists, and outcome_changed_later. The server interprets nothing locally; the gate is the API\'s. Use it to check a claim submitted earlier, or after a wait_for_verdict budget ended while the gate was still pending.',
  wait_for_verdict: `Poll the gate of one claim by verification_id until gate.state leaves pending or the wait budget ends, then return the latest claim detail plus waited_seconds and polls. The first read is immediate; later reads follow the API's retry_after_seconds and are at least 5 seconds apart. max_wait_seconds defaults to ${wait.default} and is at most ${wait.maximum}; the MCP client's request timeout must exceed it. A gate still pending when the budget ends is a normal result, not an error: the action is not done, so call again later or use get_verdict. Progress notifications are sent when the request carries a progressToken; cancelling the request stops the wait.`,
  get_verdict_record: 'Fetch the public, signed verdict record for a verdict_record_id (the gate\'s verdict_record_id from get_verdict or wait_for_verdict, once it is not null). The request carries no API key. Returns the envelope: the record exactly as it was signed (verdict, observed_at and, in version 2 records, chain_seq, prev_hash and claim_commitment), canonical_sha256, canonical_url, the Ed25519 signature, public_key_url, issued_at and the unsigned status (key state, superseded_by, previous_record_url). This is historical evidence of a past verdict, not a current gate: call get_verdict before treating the action as done. The server does not verify the signature; the text result gives the offline verification steps.',
};
export const describe = (name, contract) => `${toolNotes[name]} ${contract.components.schemas.Gate.description}`;
export function buildSchemas(contract) {
  const schemas = contract.components.schemas;
  const resolve = value => {
    if (Array.isArray(value)) return value.map(resolve);
    if (!value || typeof value !== 'object') return value;
    if (value.$ref) {
      const { $ref, ...rest } = value;
      if (!$ref.startsWith('#/components/schemas/')) throw new Error('Non-local schema reference');
      return { ...resolve(schemas[$ref.split('/').pop()]), ...resolve(rest) };
    }
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v)]));
  };
  const pick = (properties, names) => Object.fromEntries(names.map(name => [name, structuredClone(properties[name])]));
  const closed = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
  const claim = schemas.ClaimInput;
  const input = closed(pick(claim.properties, ['action_type', 'title', 'connection_id', 'idempotency_key', 'expectations']), ['action_type', 'title', 'idempotency_key', 'expectations']);
  input.oneOf = ['payment', 'refund', 'email_sent'].map(action => {
    const base = schemas[action === 'email_sent' ? 'EmailExpectations' : 'MoneyExpectations'];
    const fields = Object.keys(base.properties).filter(k => k !== 'amount_cents' && (k !== 'payment_intent' || action === 'refund'));
    return { properties: { action_type: { const: action }, expectations: closed(pick(base.properties, fields), action === 'email_sent' ? base.required : ['currency', 'amount_minor']) } };
  });
  const error = closed({ error: closed({
    kind: { enum: ['transport', 'auth', 'not_found', 'conflict', 'validation', 'rate_limited', 'server', 'timeout', 'schema_mismatch', 'invalid_input'] },
    http_status: { type: 'integer', minimum: 100, maximum: 599 },
    retry_after_seconds: { type: ['number', 'null'], minimum: 0 },
    message: { type: 'string' },
  }, ['kind', 'message']) });
  const api = Object.fromEntries(['ClaimProjection', 'ClaimDetail', 'VerdictRecordEnvelope', 'Unauthorized', 'ClaimConflict', 'ValidationError', 'UnsupportedSchema', 'MessageError', 'OperationDenied', 'Throttled', 'Unavailable'].map(name => [name, resolve(schemas[name])]));
  const augment = (base, extra) => ({ ...structuredClone(base), properties: { ...structuredClone(base.properties), ...extra }, required: [...base.required, ...Object.keys(extra)] });
  const id = schemas.ClaimDetail.properties.id;
  const verification_id = { ...id, description: 'The verification_id returned by verify_claim (the claim\'s id in the claim detail).' };
  const verdict_record_id = { ...id, description: 'gate.verdict_record_id from get_verdict or wait_for_verdict (null while the gate is pending), or the id in a public record URL /v/{id}.' };
  const max_wait_seconds = { ...wait, description: `Wait budget in seconds; default ${wait.default}, maximum ${wait.maximum}. The MCP client's request timeout must be longer.` };
  const entries = [
    ['verify_claim', input, augment(api.ClaimProjection, { http_status: { type: 'integer', enum: [200, 201, 202] } })],
    ['get_verdict', closed({ verification_id }), api.ClaimDetail],
    ['wait_for_verdict', closed({ verification_id, max_wait_seconds }, ['verification_id']), augment(api.ClaimDetail, { waited_seconds: { type: 'number', minimum: 0 }, polls: { type: 'integer', minimum: 1 } })],
    ['get_verdict_record', closed({ verdict_record_id }), api.VerdictRecordEnvelope],
  ];
  return { api, tools: entries.map(([name, inputSchema, success]) => ({ name, description: describe(name, contract), inputSchema, outputSchema: { type: 'object', oneOf: [success, error] } })) };
}
