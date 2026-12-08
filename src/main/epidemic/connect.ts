// Conexão real com o MCP da Epidemic Sound usando o SDK oficial (Streamable HTTP + Bearer).
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Connector, McpConnection } from './service';
import type { ToolInfo, ToolResultLike } from './adapter';

export const EPIDEMIC_MCP_URL = 'https://www.epidemicsound.com/a/mcp-service/mcp';
const TIMEOUT_MS = 20_000;

export function createConnector(appVersion: string, fetchImpl?: typeof fetch): Connector {
  return async (apiKey: string): Promise<McpConnection> => {
    const transport = new StreamableHTTPClientTransport(new URL(EPIDEMIC_MCP_URL), {
      requestInit: { headers: { Authorization: `Bearer ${apiKey}` } },
      ...(fetchImpl ? { fetch: fetchImpl } : {}),
    });
    const client = new Client({ name: 'deck-virtual', version: appVersion });
    await client.connect(transport, { timeout: TIMEOUT_MS });
    return {
      async listTools() {
        const tools: ToolInfo[] = [];
        let cursor: string | undefined;
        do {
          const page = await client.listTools(cursor ? { cursor } : undefined, { timeout: TIMEOUT_MS });
          tools.push(...(page.tools as ToolInfo[]));
          cursor = page.nextCursor;
        } while (cursor);
        return tools;
      },
      async callTool(name, args) {
        return (await client.callTool({ name, arguments: args }, undefined, { timeout: TIMEOUT_MS })) as ToolResultLike;
      },
      async close() {
        await client.close();
      },
    };
  };
}
