#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { readConfig, type Config } from './config.js';
import { createServer } from './server.js';

let config: Config;
try {
  config = readConfig();
} catch (error) {
  process.stderr.write(`${(error as Error).message}\n`);
  process.exit(2);
}
try {
  const schemas = JSON.parse(readFileSync(new URL('./schemas.json', import.meta.url), 'utf8'));
  await createServer(config, schemas).connect(new StdioServerTransport());
} catch {
  process.stderr.write('The MCP server could not start.\n');
  process.exit(1);
}
