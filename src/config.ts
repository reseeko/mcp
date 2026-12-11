export interface Config {
  apiKey: string;
  baseUrl: string;
  httpTimeoutMs: number;
  version: string;
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const apiKey = env.RESEEKO_API_KEY;
  if (!apiKey || !apiKey.startsWith('rsko_') || Buffer.byteLength(apiKey) > 256) {
    throw new Error('RESEEKO_API_KEY must start with rsko_ and be at most 256 bytes.');
  }
  let url: URL;
  try {
    url = new URL(env.RESEEKO_BASE_URL ?? 'https://reseeko.com');
    if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error();
  } catch {
    throw new Error('RESEEKO_BASE_URL must be an HTTPS origin or loopback HTTP origin.');
  }
  const raw = env.RESEEKO_HTTP_TIMEOUT_MS ?? '15000';
  const httpTimeoutMs = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(httpTimeoutMs) || httpTimeoutMs < 1 || httpTimeoutMs > 2147483647) {
    throw new Error('RESEEKO_HTTP_TIMEOUT_MS must be an integer from 1 to 2147483647.');
  }
  return { apiKey, baseUrl: url.origin, httpTimeoutMs, version: '0.1.3' };
}
