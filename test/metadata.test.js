import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import Ajv from 'ajv';
import formats from 'ajv-formats';
const read = name => JSON.parse(fs.readFileSync(new URL(`../${name}`, import.meta.url)));

test('registry metadata validates pinned official schema and hash', () => {
  const provenance = read('contracts/server.schema.provenance.json');
  const bytes = fs.readFileSync(new URL('../contracts/server.schema.json', import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), provenance.sha256);
  const ajv = new Ajv({ strict: false, allErrors: true }); formats(ajv);
  const check = ajv.compile(JSON.parse(bytes));
  const server = read('server.json');
  assert.equal(check(server), true, JSON.stringify(check.errors));
  assert.equal(server.$schema, provenance.url);
  const pkg = read('package.json'); assert.equal(server.name, pkg.mcpName); assert.equal(server.version, pkg.version);
  assert.equal(server.packages[0].identifier, pkg.name); assert.equal(server.packages[0].transport.type, 'stdio');
  const key = server.packages[0].environmentVariables.find(e => e.name === 'RESEEKO_API_KEY');
  assert.equal(key.isRequired, true); assert.equal(key.isSecret, true);
  assert.equal(server.packages[0].environmentVariables.find(e => e.name === 'RESEEKO_BASE_URL').default, 'https://reseeko.com');
});
for (const name of ['claude-desktop.json','cursor.json']) {
  test(`client fixture ${name} is valid launch JSON`, () => {
    const entry = read(`examples/${name}`).mcpServers.reseeko;
    assert.equal(entry.command, 'npx'); assert.deepEqual(entry.args, ['-y','@reseeko/mcp']);
    assert.deepEqual(Object.keys(entry.env).sort(), ['RESEEKO_API_KEY','RESEEKO_BASE_URL']);
    assert.equal(entry.env.RESEEKO_API_KEY, 'rsko_REPLACE_FROM_SETTINGS'); assert.equal(entry.env.RESEEKO_BASE_URL, 'https://reseeko.com');
  });
}
test('Claude Code shell fixture has expected argv and env delimiter', () => {
  const path = new URL('../examples/claude-code.sh', import.meta.url).pathname;
  // Parse rather than execute the shell fixture; never launch an external client.
  const parsed = spawnSync('python3', ['-c', 'import shlex,json,sys; print(json.dumps(shlex.split(open(sys.argv[1]).read(), comments=True)))', path], { encoding: 'utf8' });
  assert.equal(parsed.status, 0, parsed.stderr);
  assert.deepEqual(JSON.parse(parsed.stdout), ['claude','mcp','add','reseeko','--env','RESEEKO_API_KEY=rsko_REPLACE_FROM_SETTINGS','--','npx','-y','@reseeko/mcp']);
});
