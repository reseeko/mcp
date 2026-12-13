// Release step, run after `npm test` in CI: packs the package and refuses to go on
// unless the archive is byte-identical to the one the packed-archive test installed
// and drove (its integrity is recorded in evidence/npm-pack.json by that test).
// Prints the archive name and digests, and hands them to the next job when run
// under GitHub Actions.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const tested = JSON.parse(fs.readFileSync('evidence/npm-pack.json', 'utf8'));
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const pack = JSON.parse(execFileSync('npm', ['pack', '--json', '--silent'], { encoding: 'utf8' }))[0];
const bytes = fs.readFileSync(pack.filename);
const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64');
const fail = message => { process.stderr.write(message + '\n'); process.exit(1); };
if (tested.version !== pkg.version || pack.version !== pkg.version) fail(`version mismatch: tested ${tested.version}, packed ${pack.version}, package.json ${pkg.version}`);
if (integrity !== tested.integrity || integrity !== pack.integrity) fail(`the packed archive is not the one the tests drove: ${integrity} != ${tested.integrity}`);
if (fs.existsSync('npm-shrinkwrap.json')) fail('packing left npm-shrinkwrap.json behind');
const sha256 = createHash('sha256').update(bytes).digest('hex');
console.log(`archive=${pack.filename}\nsha256=${sha256}\nintegrity=${integrity}\nfiles=${pack.entryCount}`);
if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `archive=${pack.filename}\nsha256=${sha256}\n`);
