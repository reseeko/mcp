import { McpError } from '@modelcontextprotocol/sdk/types.js';
import type { Config } from './config.js';
import { credentialIn, withoutKey } from './redact.js';
import { waitForVerdict } from './wait.js';
import { createTransport, validator, type Json, type ToolFailure } from './transport.js';

export interface Schemas { tools: Json[]; api: Record<string, Json> }
export interface Context { signal?: AbortSignal; progressToken?: string | number; progress?: (value: Json) => Promise<void> }
export interface Result { content: { type: 'text'; text: string }[]; structuredContent: Json; isError: boolean }
export function gateText(detail: Json): string {
  const g = detail.gate;
  switch (g.state) {
    case 'verified': return 'Verified. The API gate authorizes treating this action as done.' + (g.verdict_record_url !== null ? ` Verdict record: ${g.verdict_record_url}.` : ' No verdict-record link was returned.') + (g.outcome_changed_later ? ' Note: the outcome changed later; read the latest verdict record.' : '');
    case 'pending': return `Not verified yet. Do not report this action as done. Check again in ${g.retry_after_seconds} s (deadline ${g.deadline_at}).`;
    case 'contradicted': return 'Claim contradicted. Do not report this action as done.';
    case 'unverifiable': return `Claim unverifiable. Do not report this action as done (reason: ${g.reason}).`;
    default: throw new Error('Unvalidated gate');
  }
}
export function failure(error: ToolFailure): Result {
  return { structuredContent: { error }, content: [{ type: 'text', text: `Not confirmed. Do not report this action as done.\n${error.message}` }], isError: true };
}
export function success(body: Json, text: string): Result {
  return { structuredContent: body, content: [{ type: 'text', text }], isError: false };
}
export function createTools(config: Config, schemas: Schemas) {
  const transport = createTransport(config, schemas.api);
  const ajv = validator();
  const inputs = new Map(schemas.tools.map(t => [t.name, ajv.compile(t.inputSchema)]));
  const outputs = new Map(schemas.tools.map(t => [t.name, ajv.compile(t.outputSchema)]));
  async function execute(name: string, args: Json, context: Context): Promise<Result> {
    const options = { signal: context.signal };
    if (name === 'wait_for_verdict') return waitForVerdict(transport, args, context);
    if (name === 'verify_claim') {
      const r = await transport.apiRequest('/api/v1/claims', 'ClaimProjection', { ...options, body: args });
      if (r.error) return failure(r.error);
      return success({ ...r.body, http_status: r.status }, `Claim accepted (${r.status}). This response has no gate; do not report the action as done. Use wait_for_verdict or get_verdict with verification_id ${r.body.verification_id}.`);
    }
    if (name === 'get_verdict') {
      const r = await transport.apiRequest(`/api/v1/claims/${args.verification_id}`, 'ClaimDetail', options);
      return r.error ? failure(r.error) : success(r.body, gateText(r.body));
    }
    if (name === 'get_verdict_record') {
      const r = await transport.publicRequest(`/v/${args.verdict_record_id}`, 'VerdictRecordEnvelope', options);
      if (r.error) return failure(r.error);
      const b = r.body;
      return success(b, `Historical verdict: ${b.record.verdict}, observed ${b.record.observed_at}. This record is not a current gate; use get_verdict before treating the action as done. Verify independently: save this JSON envelope as record.json and the keys document (${b.public_key_url}) as keys.json; download verify.php from the public record page and run \`php verify.php record.json keys.json\` (PHP >= 8.1 with ext-sodium).`);
    }
    throw new McpError(-32602, 'Unknown tool');
  }
  return {
    async call(name: string, args: Json, context: Context = {}): Promise<Result> {
      const input = inputs.get(name);
      if (!input) throw new McpError(-32602, 'Unknown tool');
      context.signal?.throwIfAborted();
      // Everything this server emits for a call (the result and any progress note) leaves
      // through here with its own key replaced, whatever the API returned.
      const progress = context.progress;
      const guarded: Context = progress ? { ...context, progress: value => progress(withoutKey(value, config.apiKey)) } : context;
      const valid = input(args);
      const credential = valid ? credentialIn(args, config.apiKey) : null;
      let result = !valid ? failure({ kind: 'invalid_input', message: 'The tool input did not match its schema.' })
        : credential ? failure({ kind: 'invalid_input', message: `The tool input contains what looks like ${credential}. Nothing was sent. Remove it and try again.` })
        : withoutKey(await execute(name, args, guarded), config.apiKey);
      context.signal?.throwIfAborted();
      if (!outputs.get(name)!(result.structuredContent)) result = failure({ kind: 'schema_mismatch', message: 'The API response did not match the supported schema.' });
      return result;
    },
  };
}
