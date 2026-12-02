// Source-level stdio fixture. Packed-package acceptance is a separate gate.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { schemas, config } from './helpers.js';
import { createServer } from '../dist/server.js';
const server = createServer(config(process.env.RESEEKO_BASE_URL), schemas);
await server.connect(new StdioServerTransport());
