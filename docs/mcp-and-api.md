# MCP server and API

SEO Fix Kit runs the same page check and site audit from Claude Code, Cursor, any
MCP client, or your own scripts.

## Keys and what you get

Create an API key in the app (Developer API), or with `POST /api/developer/tokens`
while signed in. Send it as `Authorization: Bearer sfk_live_...`.

| Caller | Page check | Audit results |
| --- | --- | --- |
| No key | Teaser, per-network limits (6 an hour, 15 a day) | Not available |
| Key, no paid plan | Teaser, per-network limits | Teaser: score and problem counts by area and severity, `upgrade_url` |
| Key on Pro or Agency Workspace | Every problem with evidence and fix, 60 an hour and 500 a day per key | Full issues and report |

A Fix Pack unlocks the full results of the one report it was bought for. Teaser
responses carry `"teaser": true` and `"code": "PLAN_REQUIRED"`. Repair queue and
repair action endpoints return `402` without a paid plan.

## MCP

The server is at `https://seofixkit.com/mcp` (streamable HTTP, stateless).

Claude Code:

```sh
claude mcp add --transport http seofixkit https://seofixkit.com/mcp \
  --header "Authorization: Bearer $SEOFIXKIT_API_KEY"
```

Cursor (`.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "seofixkit": {
      "url": "https://seofixkit.com/mcp",
      "headers": { "Authorization": "Bearer sfk_live_..." }
    }
  }
}
```

Leave the header out to use only `page_check` without an account.

| Tool | Needs a key | Does |
| --- | --- | --- |
| `page_check` | No | Checks one public page in a real browser |
| `start_audit` | Yes | Queues a multi-page audit of a verified site |
| `list_audits` | Yes | Lists your recent audits |
| `get_audit` | Yes | Returns one audit's status |
| `get_audit_issues` | Yes | Returns a finished audit's problems |
| `get_audit_report` | Yes | Returns a finished audit's report |
| `get_paid_ads_audit` | Yes | Paid ads checks, keyword plan, negative keywords and an ad draft |
| `domain_links` | Yes | Authority, referring domains and link gap for any domain |
| `link_opportunities` | Yes | Ranked sites to ask for a link, joined from every link signal (see below) |
| `record_outreach` | Yes | Marks a prospect contacted, replied, won, lost or skipped |

Each tool returns the JSON of the matching API endpoint below.

## HTTP API

```sh
curl -X POST https://seofixkit.com/v1/page-check \
  -H "Authorization: Bearer $SEOFIXKIT_API_KEY" -H "content-type: application/json" \
  -d '{"url":"https://example.com/"}'

curl -X POST https://seofixkit.com/v1/audits \
  -H "Authorization: Bearer $SEOFIXKIT_API_KEY" -H "content-type: application/json" \
  -d '{"url":"https://example.com/","max_pages":50}'

curl https://seofixkit.com/v1/audits/$AUDIT_ID -H "Authorization: Bearer $SEOFIXKIT_API_KEY"
curl https://seofixkit.com/v1/audits/$AUDIT_ID/issues -H "Authorization: Bearer $SEOFIXKIT_API_KEY"
curl https://seofixkit.com/v1/audits/$AUDIT_ID/paid-ads -H "Authorization: Bearer $SEOFIXKIT_API_KEY"
```

Add `"extraction_rules": ["Price | .price", "GA ID | /G-[A-Z0-9]+/"]` to pull your own
fields from every page (CSS selector, optional `@attribute`, or `/regex/`); results come
back in the report's `custom_extraction`. `start_audit` takes the same list.

`GET /v1/audits/{audit_id}/link-opportunities` and `PUT /v1/audits/{audit_id}/outreach`
(`{"domain":"blog.com","status":"won","linkUrl":"https://blog.com/post"}`) back the
link tools. See [link-engine.md](link-engine.md).

Audits need a site verified in your account. Poll `GET /v1/audits/{audit_id}` until
`status` is `complete`, or subscribe to the `audit.completed` webhook. The full list of
endpoints is returned by `GET /api/developer`.

## Directory listings

`server.json` at the repo root is the listing for the official MCP Registry, and
`/.well-known/mcp/server-card.json` is built from the live tool list for Smithery and
other directories. Keep `server.json`'s `version` equal to `VERSION` in
`shared/audit-engine.js`; a test checks this.

Official MCP Registry (once, then after each version bump):

```sh
brew install mcp-publisher
mcp-publisher login github   # sign in as a member of the Nishfleet organization
mcp-publisher publish        # run from the repo root
```

Check it with `curl "https://registry.modelcontextprotocol.io/v0.1/servers?search=seo-fix-kit"`.
The registry feeds GitHub's MCP list, PulseMCP and other directories.

Smithery: sign in at smithery.ai/new, enter `https://seofixkit.com/mcp`, and finish the
publish flow. It scans the tools on its own, and reads the server card if the scan
cannot finish. Then complete Settings, Verification on the server page.
