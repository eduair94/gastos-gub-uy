# @gastos-gub/mcp

An [MCP](https://modelcontextprotocol.io) server for **conlatuya.checkleaked.cc**, the
transparency site over Uruguay's public purchases. Any MCP client (Claude, ChatGPT, Cursor…)
can query everything the site publishes.

## Use the hosted server (recommended)

No install and no key:

```
https://conlatuya.checkleaked.cc/api/mcp
```

Claude Code:

```bash
claude mcp add --transport http conlatuya https://conlatuya.checkleaked.cc/api/mcp
```

Claude, ChatGPT or Cursor: add a custom connector and paste the address. The transport is
Streamable HTTP, stateless: each `POST` is one JSON-RPC request with one JSON answer.

To use the account tools, send an API key in `x-api-key` or `Authorization: Bearer`. Create one at
<https://conlatuya.checkleaked.cc/app/api-keys>.

## Run it locally over stdio

```bash
npm install
npm run build
```

`claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "gastos-gub": {
      "command": "node",
      "args": ["/absolute/path/to/packages/mcp/dist/index.js"],
      "env": { "GASTOS_GUB_API_KEY": "gk_live_your_key_here" }
    }
  }
}
```

| Variable | Default | Notes |
|---|---|---|
| `GASTOS_GUB_API_KEY` | none | Optional for reads. Account tools need the `write` scope. |
| `GASTOS_GUB_BASE_URL` | `https://conlatuya.checkleaked.cc` | Set it for a self-hosted instance. |

## Tools

| Tool | What it does |
|---|---|
| `search` | Start here when you have a name. |
| `search_site` | Searches everything the site has written: pages, investigations, case files, daily notes, compilations and Parliament sessions. |
| `read_page` | Reads one written page of the site as text: method, investigations, comparisons, about, privacy. |
| `contract_stats` | Count, total, median, spending per year, top buyers and top suppliers for a set of contracts. |
| `search_tenders` | Search live government tenders (llamados / open calls) currently receiving offers. |
| `get_tender` | Get one open tender by its compraId. |
| `get_tender_summary` | Get the AI summary of a tender pliego (objeto, requirements, deadlines, guarantees). |
| `get_tender_benchmarks` | Get historical award-price percentiles per rubro for the items in a tender. |
| `list_contracts` | List/search contracts (OCDS releases). |
| `get_contract` | Get one contract by its OCDS release id, ocid or Mongo _id. |
| `get_supplier` | Get a supplier profile (RUT-based id) plus recent contracts. |
| `get_buyer` | Get a buyer (government entity) profile: total spending, number of awards and suppliers, years and the first and last award dates. |
| `list_anomalies` | Contracts that depart from the usual price, supplier or quantity. |
| `get_provider_anomalies` | Providers ranked by concentration of unexplained anomaly flags (overprice, captive-buyer signal). |
| `get_category_distribution` | Government spending distribution by category. |
| `get_tender_estimate` | Estimated total for an open tender, from past award prices of the same articles. |
| `get_tender_recent_awards` | Who won recent purchases of the same articles as an open tender, and at what price. |
| `list_expected_purchases` | Purchases that a public body is expected to call soon, from its annual plan and from recurrence. |
| `list_suppliers` | Suppliers of the State with their total and number of contracts. |
| `get_supplier_competition` | How many bidders a supplier faced, its win rate and its usual rivals. |
| `list_buyers` | Public bodies with their spending, contracts and suppliers. |
| `get_buyer_news` | Recent press and official news about a public body. |
| `get_buyer_audits` | Resolutions of the Tribunal de Cuentas about a public body. |
| `get_anomaly` | One alert with its context: the usual price range, the contract and the reason. |
| `top_buyers` | Public bodies that spend most, in one year or in all. |
| `top_suppliers` | Suppliers that are paid most, in one year or in all. |
| `get_spending_trend` | Spending per year since 2002: nominal, real (UI) and US dollars, coverage and share of GDP. |
| `list_products` | Articles and services the State buys, by SICE code: spending, contracts, buyers and suppliers. |
| `get_product` | One article by its SICE code: usual price, range, top buyers and suppliers. |
| `find_supplier_contacts` | Business contact data of State suppliers: email, phone, website, address and activity. |
| `find_buyer_contacts` | Purchasing office contacts of the public bodies, as published in their calls. |
| `get_topic_spending` | Spending on a topic defined by a public list of terms: total, bodies, suppliers, parties and the method. |
| `get_report` | Reads one precomputed report. |
| `list_publications` | Lists what the site publishes. |
| `get_publication` | Reads one publication in full: a case file, a curro, a compilation, a daily note, a newsletter issue, a session of Parliament or an unanswered request. |
| `search_transcript` | Finds words in the automatic transcript of one session of Parliament and returns each passage with its second in the video. |
| `list_endpoints` | Lists every public read of the API with its parameters. |
| `call_endpoint` | Reads any public endpoint listed by list_endpoints. |
| `list_my_watches` | List the alerts (watches) on the authenticated account. |
| `create_watch` | Create an alert (watch) on the authenticated account. |
| `list_saved_calls` | List the bookmarked calls on the authenticated account. |
| `get_calendar` | Upcoming tender deadlines for the authenticated account (saved calls + calls matching active alerts). |

`list_endpoints` and `call_endpoint` reach every documented public read, so a new endpoint is
available here once it is in the OpenAPI document. `search_site` and `read_page` reach the text of
the pages. The REST reference is at <https://conlatuya.checkleaked.cc/docs>.

## Code map

| File | What it holds |
|---|---|
| [src/tools.ts](src/tools.ts) | The one tool registry. The stdio server, `/api/mcp` and the site's assistant read it. |
| [src/reports.ts](src/reports.ts) | The analytical reports behind `get_report`. |
| [src/endpoints.ts](src/endpoints.ts) | The generic reads, taken from the OpenAPI document. |
| [src/shape.ts](src/shape.ts) | Trims an answer for a model and adds `pageUrl`. |
| [src/instructions.ts](src/instructions.ts) | What every client reads first: units, caveats, how to cite. |
| [src/api.ts](src/api.ts), [src/client.ts](src/client.ts) | The HTTP client and its types. |

Add a tool in `tools.ts`, then run `npx tsx tests/unit/mcp-tools.test.ts`.
