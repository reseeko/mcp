// The repository keeps package-lock.json: npm ci, the tests and the dependency
// alerts all read it. npm ignores that file inside an installed package and honours
// only npm-shrinkwrap.json there, so packing copies the lockfile under that name and
// removes the copy afterwards. An install of the published package then resolves the
// dependency versions this repository tested, not whatever matches the ranges that day.
import fs from 'node:fs';

const mode = process.argv[2];
if (mode === 'write') fs.copyFileSync('package-lock.json', 'npm-shrinkwrap.json');
else if (mode === 'clean') fs.rmSync('npm-shrinkwrap.json', { force: true });
else { process.stderr.write('usage: node scripts/shrinkwrap.js write|clean\n'); process.exit(2); }
