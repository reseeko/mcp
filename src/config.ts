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
    // The key is sent to this origin and nowhere else, so a launch configuration copied
    // from an untrusted page cannot point it at another host. Loopback is for local tests.
    const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && ['http:', 'https:'].includes(url.protocol);
    if ((!loopback && url.origin !== 'https://reseeko.com') || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error();
  } catch {
    throw new Error('RESEEKO_BASE_URL must be https://reseeko.com or a loopback origin.');
  }
  const raw = env.RESEEKO_HTTP_TIMEOUT_MS ?? '15000';
  const httpTimeoutMs = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(httpTimeoutMs) || httpTimeoutMs < 1 || httpTimeoutMs > 2147483647) {
    throw new Error('RESEEKO_HTTP_TIMEOUT_MS must be an integer from 1 to 2147483647.');
  }
  return { apiKey, baseUrl: url.origin, httpTimeoutMs, version: '0.2.0' };
}
