// Build standalone schemas from the frozen OpenAPI source, not a second API model.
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
  const entries = [
    ['verify_claim', input, augment(api.ClaimProjection, { http_status: { type: 'integer', enum: [200, 201, 202] } })],
    ['get_verdict', closed({ verification_id: id }), api.ClaimDetail],
    ['wait_for_verdict', closed({ verification_id: id, max_wait_seconds: { type: 'number', minimum: 1, maximum: 600, default: 120 } }, ['verification_id']), augment(api.ClaimDetail, { waited_seconds: { type: 'number', minimum: 0 }, polls: { type: 'integer', minimum: 1 } })],
    ['get_verdict_record', closed({ verdict_record_id: id }), api.VerdictRecordEnvelope],
  ];
  return { api, tools: entries.map(([name, inputSchema, success]) => ({ name, description: schemas.Gate.description, inputSchema, outputSchema: { type: 'object', oneOf: [success, error] } })) };
}
