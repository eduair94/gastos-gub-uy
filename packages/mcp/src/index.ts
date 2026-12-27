#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { callTool, describeTools } from './call.js'
import { GastosClient } from './client.js'
import { INSTRUCTIONS, SERVER_INFO } from './instructions.js'

// Stdio MCP server that exposes the conlatuya.checkleaked.cc public API as tools. Configure
// with GASTOS_GUB_API_KEY (optional for reads, required for account tools) and
// optional GASTOS_GUB_BASE_URL. The site serves the same tools over HTTP at /api/mcp.
const client = new GastosClient()

const server = new Server(SERVER_INFO, { capabilities: { tools: {} }, instructions: INSTRUCTIONS })

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: describeTools() }))

server.setRequestHandler(CallToolRequestSchema, async req => ({
  ...await callTool(client, req.params.name, req.params.arguments, { site: client.site }),
}))

async function main(): Promise<void> {
  const transport = new StdioServerTransport()
  await server.connect(transport)
  // stdout is the MCP channel — logs must go to stderr.
  console.error('gastos-gub MCP server running on stdio')
}

main().catch((e) => {
  console.error('Fatal:', e instanceof Error ? e.message : e)
  process.exit(1)
})
