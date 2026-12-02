import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { Config } from './config.js';
import { createTools, type Schemas } from './tools.js';

export function createServer(config: Config, schemas: Schemas): Server {
  const server = new Server({ name: '@reseeko/mcp', version: config.version }, { capabilities: { tools: {} } });
  const tools = createTools(config, schemas);
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: schemas.tools }));
  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const result = await tools.call(request.params.name, request.params.arguments ?? {}, {
      signal: extra.signal,
      progressToken: request.params._meta?.progressToken,
      progress: async params => {
        extra.signal.throwIfAborted();
        await extra.sendNotification({ method: 'notifications/progress', params });
      },
    });
    return { ...result };
  });
  return server;
}
