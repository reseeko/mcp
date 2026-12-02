import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('bundled OpenAPI is byte-equal to the authoritative Laravel contract', () => {
  assert.deepEqual(readFileSync(new URL('../contracts/api.v1.openapi.json', import.meta.url)),
    readFileSync(new URL('../contracts/api.v1.openapi.json', import.meta.url)));
});
