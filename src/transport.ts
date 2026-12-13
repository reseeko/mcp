import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import type { Config } from './config.js';
import { mask, maskFreeText } from './redact.js';

export type Json = Record<string, any>;
export type Kind = 'transport' | 'auth' | 'not_found' | 'conflict' | 'validation' | 'rate_limited' | 'server' | 'timeout' | 'schema_mismatch' | 'invalid_input';
export interface ToolFailure { kind: Kind; message: string; http_status?: number; retry_after_seconds?: number | null }
export type Response = { body: Json; status: number; error?: never } | { error: ToolFailure; body?: never; status?: never };
export interface RequestOptions { signal?: AbortSignal; budgetSignal?: AbortSignal; body?: Json }
export function validator() {
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  addFormats.default(ajv);
  return ajv;
}
export function retryAfter(value: string | null, now = Date.now()): number | null {
  if (value === null) return null;
  if (/^\d+$/.test(value)) {
    const n = Number(value);
    return Number.isSafeInteger(n) ? n : null;
  }
  // Do not let Date.parse reinterpret numeric garbage as a calendar date.
  if (!/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)) return null;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, Math.ceil((date - now) / 1000)) : null;
}
export function createTransport(config: Config, schemas: Record<string, Json>) {
  const ajv = validator();
  const checks: Record<string, ValidateFunction> = Object.fromEntries(Object.entries(schemas).map(([k, v]) => [k, ajv.compile(v)]));
  async function request(path: string, schema: string, authenticated: boolean, options: RequestOptions): Promise<Response> {
    options.signal?.throwIfAborted();
    options.budgetSignal?.throwIfAborted();
    const timer = AbortSignal.timeout(config.httpTimeoutMs);
    const signal = AbortSignal.any([timer, ...[options.signal, options.budgetSignal].filter((s): s is AbortSignal => !!s)]);
    const headers: Record<string, string> = { Accept: 'application/json', 'User-Agent': `reseeko-mcp/${config.version}` };
    if (authenticated) { headers.Authorization = `Bearer ${config.apiKey}`; headers['Reseeko-Schema'] = '1'; }
    if (options.body) headers['Content-Type'] = 'application/json';
    try {
      const response = await fetch(config.baseUrl + path, { method: options.body ? 'POST' : 'GET', headers, body: options.body ? JSON.stringify(options.body) : undefined, signal, redirect: 'error' });
      const raw = await response.text();
      let body: unknown;
      try { body = JSON.parse(raw); } catch { body = null; }
      if (!response.ok) {
        const status = response.status;
        const kind: Kind = status === 401 || status === 403 ? 'auth' : status === 404 ? 'not_found' : status === 409 ? 'conflict' : status === 422 ? 'validation' : status === 429 ? 'rate_limited' : status >= 500 ? 'server' : 'transport';
        const candidates = status === 401 ? ['Unauthorized'] : status === 403 ? ['OperationDenied', 'MessageError'] : status === 404 ? ['MessageError'] : status === 409 ? ['ClaimConflict'] : status === 422 ? ['ValidationError', 'UnsupportedSchema', 'MessageError'] : status === 429 ? ['Throttled'] : status === 503 ? ['Unavailable'] : [];
        const known = candidates.some(name => checks[name](body));
        return { error: { kind, http_status: status, message: known ? mask((body as Json).message, config.apiKey) : 'The API request failed.', ...(status === 429 ? { retry_after_seconds: retryAfter(response.headers.get('retry-after')) } : {}) } };
      }
      if ((authenticated && response.headers.get('reseeko-schema') !== '1') || !checks[schema](body)) {
        return { error: { kind: 'schema_mismatch', http_status: response.status, message: 'The API response did not match the supported schema.' } };
      }
      // Free text the API relays (a claim title, an error message) is masked here; a public
      // verdict record carries neither and is returned as it was signed.
      return { body: authenticated ? maskFreeText(body as Json, config.apiKey) : body as Json, status: response.status };
    } catch {
      options.signal?.throwIfAborted();
      options.budgetSignal?.throwIfAborted();
      return timer.aborted
        ? { error: { kind: 'timeout', message: 'The API request timed out.' } }
        : { error: { kind: 'transport', message: 'The API request could not be completed.' } };
    }
  }
  return {
    apiRequest(path: string, schema: string, options: RequestOptions = {}) { return request(path, schema, true, options); },
    publicRequest(path: string, schema: string, options: RequestOptions = {}) { return request(path, schema, false, options); },
  };
}
