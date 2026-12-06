# Agent desk

The agent desk lets AI agents ask a site questions directly and get answers taken only from that site's own pages. It also shows the owner every question agents asked, including the ones no page answers.

## What agents get

Each desk answers on four routes under `https://seofixkit.com/agent-desk/<host>`:

| Route | Protocol | What it does |
| --- | --- | --- |
| `/ask?query=` | NLWeb-style JSON | Up to 5 matching pages as schema.org items, plus contact facts when asked |
| `/mcp` | MCP (streamable HTTP, stateless) | `ask_site` answers a question; `site_facts` returns phone, email, address, hours and price range |
| `/a2a` | A2A JSON-RPC `message/send` | A text answer quoting the pages, with URLs |
| `/agent-card.json`, `/mcp/server-card.json` | A2A agent card, MCP server card | Discovery |

Answers are built without an AI model: pages are scored against the question's words, and the best sentence from each matching page is quoted with its URL. Nothing is made up, and when no page matches the desk says so. Facts come only from the site's Organization or LocalBusiness markup.

## Owner setup

1. Verify the site on Sites. Only a verified owner can run a desk, so nobody can answer for a site they don't own.
2. Open the site's report and choose **Turn on the agent desk** (Pro and Agency Workspace).
3. Route `/ask`, `/mcp`, `/a2a`, `/.well-known/agent-card.json` and `/.well-known/mcp/server-card.json` on your domain to the desk. The panel gives a Cloudflare Worker and an nginx block.

The desk's index refreshes after each audit of the site.

## Limits

- 600 questions an hour per site; beyond that agents get 429.
- Questions are kept 120 days, then deleted. They are deleted with the owner's account.
- The questions list is available on the API at `GET /v1/sites/{host}/agent-desk` and on MCP as `get_agent_desk`.
