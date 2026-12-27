/**
 * La parte del OpenAPI que nació con el asistente: el servidor MCP y la lectura de lo escrito.
 * `openapi.ts` la suma a `paths`.
 */
const TAG = 'Written content & MCP'

const jsonAnswer = (description: string, properties: object) => ({
  description,
  content: {
    'application/json': {
      schema: { type: 'object', properties: { success: { type: 'boolean', example: true }, data: { type: 'object', properties } } },
    },
  },
})

const failure = (description: string) => ({ description })

export const assistantTag = {
  name: TAG,
  description: 'Search and read what the site has written, and connect an AI assistant to all of it through MCP.',
}

export const assistantPaths = {
  '/api/site/search': {
    get: {
      tags: [TAG],
      summary: 'Search pages, investigations and other written content',
      description: 'Searches the written content: pages, case files, curros, compilations, daily notes and sessions of Parliament. '
        + 'It ignores accents and case. To search contracts, suppliers and public bodies use `/api/search`.',
      operationId: 'searchSite',
      parameters: [
        { name: 'q', in: 'query', required: true, description: 'Words in Spanish.', schema: { type: 'string', maxLength: 120 }, example: 'convenio construcción' },
        { name: 'limit', in: 'query', description: 'Results to return.', schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } },
      ],
      responses: {
        200: jsonAnswer('Results, best match first.', {
          total: { type: 'integer', description: 'How many documents match.' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                kind: { type: 'string', enum: ['page', 'cases', 'curros', 'compilations', 'daily_notes', 'parliament'] },
                id: { type: 'string', description: 'The slug, or the videoId of a session. Absent on a page.' },
                path: { type: 'string', example: '/investigaciones/sunca' },
                title: { type: 'string' },
                summary: { type: 'string' },
              },
            },
          },
        }),
        400: failure('`q` is missing.'),
        503: failure('The index is not available. Try again.'),
      },
    },
  },
  '/api/site/page': {
    get: {
      tags: [TAG],
      summary: 'Read a written page as Markdown',
      description: 'The text of one written page (method, investigations, comparisons), without menus or charts. Take `path` from `/api/site/search`. '
        + 'A long page comes in parts of up to 12,000 characters. The text is refreshed every hour.',
      operationId: 'readSitePage',
      parameters: [
        { name: 'path', in: 'query', required: true, description: 'Path of the page.', schema: { type: 'string' }, example: '/about' },
        { name: 'part', in: 'query', description: 'Part to read, from 1 to `parts`.', schema: { type: 'integer', minimum: 1, default: 1 } },
      ],
      responses: {
        200: jsonAnswer('The text of the page.', {
          path: { type: 'string', example: '/about' },
          url: { type: 'string', format: 'uri' },
          title: { type: 'string' },
          description: { type: 'string' },
          part: { type: 'integer', example: 1 },
          parts: { type: 'integer', example: 1 },
          text: { type: 'string', description: 'Markdown.' },
          renderedAt: { type: 'string', format: 'date-time' },
        }),
        404: failure('That path is not a written page.'),
        503: failure('Too many pages are being read. Try again in a few seconds.'),
      },
    },
  },
  '/api/mcp': {
    post: {
      tags: [TAG],
      summary: 'MCP server (Model Context Protocol)',
      description: [
        'A remote [MCP](https://modelcontextprotocol.io) server over Streamable HTTP. Give this address to Claude, ChatGPT, Cursor or any MCP client and it can query the whole site. It needs no key and no installation.',
        '',
        '```bash',
        'claude mcp add --transport http conlatuya https://conlatuya.checkleaked.cc/api/mcp',
        '```',
        '',
        'The transport is stateless: each `POST` carries one JSON-RPC 2.0 message and gets one JSON answer. There is no event stream, so `GET` answers 405.',
        '',
        '- **Methods:** `initialize`, `ping`, `tools/list`, `tools/call`.',
        '- **Data:** every tool reads this same API. `list_endpoints` and `call_endpoint` reach any public read in this document.',
        '- **Account tools:** send an API key to list your alerts, saved calls and deadlines. `create_watch` needs the `write` scope.',
        '- **Size:** an answer has up to 24,000 characters. A longer one is shortened and says how much is missing. Send `params._meta.maxChars` (from 2,000) for a shorter one.',
        '- **Browser:** any site can call it. The browser sends no cookies to it from another site.',
      ].join('\n'),
      operationId: 'mcp',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['jsonrpc', 'method'],
              properties: {
                jsonrpc: { type: 'string', enum: ['2.0'] },
                id: { description: 'Absent on a notification.', type: ['string', 'integer'] },
                method: { type: 'string', enum: ['initialize', 'notifications/initialized', 'ping', 'tools/list', 'tools/call'] },
                params: { type: 'object' },
              },
            },
            examples: {
              list: { summary: 'List the tools', value: { jsonrpc: '2.0', id: 1, method: 'tools/list' } },
              call: {
                summary: 'Add up the ambulances bought in 2024',
                value: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'contract_stats', arguments: { search: 'ambulancia', year: 2024 } } },
              },
            },
          },
        },
      },
      responses: {
        200: {
          description: 'JSON-RPC answer. A tool that fails answers 200 with `result.isError: true` and the reason.',
          content: {
            'application/json': {
              schema: { type: 'object', properties: { jsonrpc: { type: 'string' }, id: {}, result: { type: 'object' }, error: { type: 'object', properties: { code: { type: 'integer' }, message: { type: 'string' } } } } },
            },
          },
        },
        202: failure('The message was a notification. There is no body.'),
        400: failure('The body is not JSON.'),
        405: failure('Only `POST` is available.'),
        415: failure('`Content-Type` must be `application/json`.'),
        429: failure('Too many requests: 60 per minute per IP, 600 with an API key.'),
      },
    },
  },
}
