import fs from 'node:fs';
import { buildSchemas } from './schema-model.js';
// Deliberately no fallback to the Laravel tree: distribution must be self-contained.
const contract = JSON.parse(fs.readFileSync('contracts/api.v1.openapi.json', 'utf8'));
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/schemas.json', JSON.stringify(buildSchemas(contract)) + '\n');
