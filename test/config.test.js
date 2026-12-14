import test from 'node:test';
import assert from 'node:assert/strict';

const load = () => import('../dist/config.js');
const key = 'rsko_local_test_not_a_credential';

test('environment defaults and literal key', async () => {
  const { readConfig } = await load();
  assert.deepEqual(readConfig({ RESEEKO_API_KEY: key }), { apiKey: key, baseUrl: 'https://reseeko.com', httpTimeoutMs: 15000, version: '0.2.1' });
});
for (const value of [undefined, '', 'wrong', 'rsko_' + 'x'.repeat(252)]) {
  test(`startup rejects key precondition ${value?.length ?? 'missing'} without disclosure`, async () => {
    const { readConfig } = await load();
    assert.throws(() => readConfig({ RESEEKO_API_KEY: value }), { message: 'RESEEKO_API_KEY must start with rsko_ and be at most 256 bytes.' });
  });
}
for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
  test(`loopback HTTP allowed: ${host}`, async () => {
    const { readConfig } = await load();
    assert.equal(readConfig({ RESEEKO_API_KEY: key, RESEEKO_BASE_URL: `http://${host}:1234` }).baseUrl, `http://${host}:1234`);
  });
}
for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
  test(`loopback HTTPS allowed: ${host}`, async () => {
    const { readConfig } = await load();
    assert.equal(readConfig({ RESEEKO_API_KEY: key, RESEEKO_BASE_URL: `https://${host}:8443` }).baseUrl, `https://${host}:8443`);
  });
}
// The key goes to one production origin. Any other host is refused, however it is spelled.
for (const url of ['https://example.test', 'https://api.example.test/', 'https://www.reseeko.com', 'https://reseeko.com.example.test', 'https://reseeko.com:8443', 'http://reseeko.com', 'https://reseeko.com@example.test', 'https://example.test#reseeko.com', 'http://example.test', 'ftp://localhost', 'https://user:password@reseeko.com', 'https://reseeko.com/?key=x', 'https://reseeko.com/path', 'http://127.0.0.2:1234', 'http://localhost.example.test', 'garbage']) {
  test(`base URL outside https://reseeko.com and loopback rejected: ${url}`, async () => {
    const { readConfig } = await load();
    assert.throws(() => readConfig({ RESEEKO_API_KEY: key, RESEEKO_BASE_URL: url }), { message: 'RESEEKO_BASE_URL must be https://reseeko.com or a loopback origin.' });
  });
}
for (const value of ['0', '-1', 'NaN', '1.5', '2147483648']) {
  test(`invalid HTTP timer ${value}`, async () => {
    const { readConfig } = await load();
    assert.throws(() => readConfig({ RESEEKO_API_KEY: key, RESEEKO_HTTP_TIMEOUT_MS: value }), { message: 'RESEEKO_HTTP_TIMEOUT_MS must be an integer from 1 to 2147483647.' });
  });
}
test('HTTP timeout override and the production origin written with a trailing slash', async () => {
  const { readConfig } = await load();
  const config = readConfig({ RESEEKO_API_KEY: key, RESEEKO_HTTP_TIMEOUT_MS: '200', RESEEKO_BASE_URL: 'https://reseeko.com/' });
  assert.equal(config.httpTimeoutMs, 200); assert.equal(config.baseUrl, 'https://reseeko.com');
});
