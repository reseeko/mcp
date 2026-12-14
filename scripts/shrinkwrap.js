// The repository keeps package-lock.json: npm ci, the tests and the dependency
// alerts all read it. npm ignores that file inside an installed package and honours
// only npm-shrinkwrap.json there, so packing writes the lockfile under that name and
// removes it afterwards. An install of the published package then resolves the
// dependency versions this repository tested, not whatever matches the ranges that day.
//
// The shipped file leaves out the entries npm marks `dev`: the packages only this
// repository's own build and tests need. npm installs every entry of a dependency's
// shrinkwrap, so 0.2.0, which shipped the lockfile whole, made each install download
// the TypeScript compiler and the Node type definitions for nothing.
import fs from 'node:fs';

export function shipped(lock) {
  const packages = Object.fromEntries(Object.entries(lock.packages).filter(([, entry]) => entry.dev !== true));
  return { ...lock, packages };
}

const mode = process.argv[2];
if (mode === 'write') {
  const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
  fs.writeFileSync('npm-shrinkwrap.json', `${JSON.stringify(shipped(lock), null, 2)}\n`);
} else if (mode === 'clean') fs.rmSync('npm-shrinkwrap.json', { force: true });
else if (mode !== undefined || process.argv[1]?.endsWith('shrinkwrap.js')) { process.stderr.write('usage: node scripts/shrinkwrap.js write|clean\n'); process.exit(2); }
