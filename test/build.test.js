import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { contract, schemas } from './helpers.js';

for (const value of [undefined, '', 'wrong', 'rsko_' + 'x'.repeat(252)]) {
  test(`CLI precondition failure ${value?.length ?? 'missing'} has exit 2, one stderr line, pure stdout`, () => {
    const env = { PATH: process.env.PATH, ...(value === undefined ? {} : { RESEEKO_API_KEY: value }) };
    const r = spawnSync(process.execPath, ['dist/cli.js'], { encoding: 'utf8', env });
    assert.equal(r.status, 2); assert.equal(r.stdout, '');
    assert.equal(r.stderr, 'RESEEKO_API_KEY must start with rsko_ and be at most 256 bytes.\n');
  });
}
test('build bundles standalone runtime schemas from its contract copy', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reseeko-schema-build-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'contracts')); fs.mkdirSync(path.join(dir, 'dist'));
  fs.writeFileSync(path.join(dir, 'contracts/api.v1.openapi.json'), JSON.stringify(contract));
  const r = spawnSync(process.execPath, [new URL('../scripts/build-schemas.js', import.meta.url).pathname], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'dist/schemas.json'))), schemas);
});
