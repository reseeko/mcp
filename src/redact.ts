// Credential-shaped text is kept out of three places: what this server sends to the
// API (the tool input is refused and nothing is sent), the free text it relays to the
// model (claim titles and API messages are masked), and everything it emits (its own
// key is replaced wherever it appears). The shapes are the vendors' published key
// formats. The last pass of mask() is a heuristic for bare random tokens: like any
// such filter it misses short, dictionary-like or unusually regular secrets.
export const MASK = '[redacted]';

const SHAPES: [label: string, shape: RegExp][] = [
  ['a Reseeko API key', /rsko_[A-Za-z0-9_-]{20,}/g],
  ['a Stripe key', /\b[sr]k_(?:live|test)_[A-Za-z0-9]{10,}/g],
  ['a Stripe webhook secret', /\bwhsec_[A-Za-z0-9]{16,}/g],
  ['a Stripe client secret', /\b(?:pi|seti)_[A-Za-z0-9]+_secret_[A-Za-z0-9]{10,}/g],
  ['an Anthropic API key', /\bsk-ant-[A-Za-z0-9_-]{16,}/g],
  ['an API key', /\bsk-(?:[A-Za-z0-9]{32,}|(?:proj|svcacct|admin)-[A-Za-z0-9_-]{40,})/g],
  ['a Google API key', /\bAIza[0-9A-Za-z_-]{35}/g],
  ['an AWS access key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['a GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/g],
  ['an npm token', /\bnpm_[A-Za-z0-9]{30,}/g],
  ['a Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
  ['a JSON Web Token', /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
];
const FREE_TEXT = new Set(['title', 'message']);
const TOKEN = /[A-Za-z0-9+=_-]{32,}/g;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Provider object ids (pi_..., cs_test_...) are identifiers, not credentials; the
// credential prefixes that share this form are matched by SHAPES before this pass.
const PREFIXED_ID = /^[a-z]{2,6}_(?:(?:test|live)_)?[A-Za-z0-9]+$/;

function bits(text: string): number {
  const counts = new Map<string, number>();
  for (const c of text) counts.set(c, (counts.get(c) ?? 0) + 1);
  let h = 0;
  for (const n of counts.values()) h -= (n / text.length) * Math.log2(n / text.length);
  return h;
}
function switches(text: string): number {
  let n = 0;
  for (let i = 1; i < text.length; i++) if (/\d/.test(text[i]) !== /\d/.test(text[i - 1])) n++;
  return n;
}
// A run of 32 or more token characters is taken for a random secret when it is hex
// with both digits and letters, or when its parts that mix digits and letters, taken
// together, are long, varied and switch between digits and letters often. The words
// and plain numbers of a slug or a file name drop out; a UUID and a provider id are
// left alone. Measured on generated tokens: about 93 to 96 in 100 at 32 characters
// (base62, base64), 97 or more at 40, and every hex token.
function looksRandom(token: string): boolean {
  if (UUID.test(token) || PREFIXED_ID.test(token)) return false;
  if (/^[0-9a-f]+$/i.test(token)) return /\d/.test(token) && /[a-f]/i.test(token) && bits(token) >= 3;
  const mixed = token.split(/[-_+=]/).filter(part => /\d/.test(part) && /[A-Za-z]/.test(part)).join('');
  if (mixed.length < 16 || bits(mixed) < 3.5 || switches(mixed) < 4) return false;
  return (/[a-z]/.test(mixed) && /[A-Z]/.test(mixed)) || switches(mixed) >= 6;
}
function* strings(value: unknown): Generator<string> {
  if (typeof value === 'string') yield value;
  else if (Array.isArray(value)) for (const v of value) yield* strings(v);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) yield* strings(v);
}

/** Names the first known credential shape in a tool input, or returns null. Known shapes only: a refusal has to be certain. */
export function credentialIn(value: unknown, ownKey: string): string | null {
  for (const text of strings(value)) {
    if (text.includes(ownKey)) return "this server's own API key";
    for (const [label, shape] of SHAPES) if (text.search(shape) !== -1) return label;
  }
  return null;
}
/** Masks credential-shaped text in one free-text value relayed to the model. */
export function mask(text: string, ownKey: string): string {
  let out = text.replaceAll(ownKey, MASK);
  for (const [, shape] of SHAPES) out = out.replace(shape, MASK);
  return out.replace(TOKEN, token => (looksRandom(token) ? MASK : token));
}
/** A copy of an API body with its free-text fields (title, message) masked; every other value is returned as it came. */
export function maskFreeText<T>(value: T, ownKey: string): T {
  if (Array.isArray(value)) return value.map(v => maskFreeText(v, ownKey)) as T;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, typeof v === 'string' && FREE_TEXT.has(k) ? mask(v, ownKey) : maskFreeText(v, ownKey)])) as T;
}
/** A copy of anything this server is about to emit, with its own key replaced in every string. */
export function withoutKey<T>(value: T, ownKey: string): T {
  if (typeof value === 'string') return value.replaceAll(ownKey, MASK) as T;
  if (Array.isArray(value)) return value.map(v => withoutKey(v, ownKey)) as T;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withoutKey(v, ownKey)])) as T;
}
