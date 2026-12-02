import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// The package ships its own copy of the API contract and examples so it builds
// and tests standalone. Inside the monorepo, that copy must be byte-identical
// to the application's canonical contract; outside it, there is nothing to compare.
const here = path.dirname(new URL(import.meta.url).pathname);
const local = path.join(here, '..', 'contracts');
const canonical = path.join(here, '..', '..', 'app', 'contracts');

test('shipped contract copy matches the application contract when the monorepo is present', { skip: !fs.existsSync(canonical) && 'standalone checkout' }, () => {
  for (const rel of ['api.v1.openapi.json', ...fs.readdirSync(path.join(canonical, 'examples')).map(f => path.join('examples', f))]) {
    assert.equal(fs.readFileSync(path.join(local, rel), 'utf8'), fs.readFileSync(path.join(canonical, rel), 'utf8'), rel + ' differs from app/contracts');
  }
});
