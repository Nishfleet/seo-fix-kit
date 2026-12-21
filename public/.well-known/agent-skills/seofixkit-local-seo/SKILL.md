---
name: seofixkit-local-seo
description: >-
  Run a local business's Google presence through SEO Fix Kit's hosted MCP
  (https://seofixkit.com/mcp): Google Maps rank grid, Business Profile
  performance, unanswered reviews and replies, update, offer and event posts,
  profile edits (hours, holiday hours, attributes, description, category,
  services) with a preview first and an undo after, review requests by email or
  text, and Facebook, Tripadvisor and Trustpilot ratings. Use for local SEO,
  Google Business Profile, "reply to our reviews" or "ask customers for reviews".
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.0.0
---

# Local SEO and the Business Profile

Read how the business shows on Google Maps, then answer reviews, post and edit the profile, each only after the owner approves.

## Setup (about 30 seconds)

1. Add the MCP server. Your client opens a browser to sign in the first time.

   - Claude Code: `claude mcp add --transport http seofixkit https://seofixkit.com/mcp`, then run `/mcp` and choose Authenticate.
   - Cursor (`.cursor/mcp.json`): `{ "mcpServers": { "seofixkit": { "url": "https://seofixkit.com/mcp" } } }`
   - Codex: `codex mcp add seofixkit --url https://seofixkit.com/mcp`
   - Clients without sign-in: send `Authorization: Bearer sfk_live_...` with a key from Developer API in your account.

2. The owner connects Google once in the app (Connect Google, with Business Profile). If `get_reviews` or `get_gbp_edit_preview` says nothing is connected, ask them to connect it there and stop until they're back.

## Tools

| Tool | Use |
| --- | --- |
| `list_audits` | Find the latest audit of the site |
| `get_local_grid` | Maps rank at each grid point, share of local voice, change since last run, review velocity and Business Profile performance |
| `get_local_service_pages` | Services with no page and missing service and main-area page pairs (at most 10), with fix text |
| `get_reviews` | Unanswered Google reviews (with Google's reason when it rejected a reply), the review alert setting, and Facebook, Tripadvisor and Trustpilot ratings and latest reviews |
| `set_review_source` | Add a Facebook, Tripadvisor or Trustpilot page to watch |
| `get_review_requests` | Review sites a request can open, templates, connected mailbox and Twilio, and results |
| `send_review_requests` | Ask customers for a review on Google, Facebook, Trustpilot or Tripadvisor by email or text |
| `draft_review_replies` | Reply drafts, nothing posted |
| `get_review_topics` | The last run of what reviewers praise and complain about, against up to 3 Maps rivals |
| `run_review_topics` | Read the reviews again (uses AI allowance) |
| `post_review_reply` | Post one approved reply on Google, or on Facebook or Trustpilot with `source` |
| `schedule_gbp_post` | Publish or schedule an update, offer or event post |
| `get_gbp_edit_preview` | Locations, the edit log and before and after for an edit, nothing changed |
| `apply_gbp_edit` | Send an approved edit to Google; old values are saved |
| `undo_gbp_edit` | Put the old value back |

## Workflow

1. Call `get_local_grid` for the latest audit. Lead with the keywords where the business is outside the top 3 for most of the grid, the rival that wins those points, and any drop in calls, direction requests or website clicks.
   Call `get_local_service_pages` for the same audit and list the services with no page and the missing service and main-area pages. Fix with one page per service per main area, service and town in the title, H1 and first line, buyer questions from the report, proof from that area and one clear next step; never suggest near-identical town pages.
2. Call `get_reviews`. Draft replies for up to 10 with `draft_review_replies`, show them, let the owner edit, then post each with `post_review_reply` and `confirm: true`. For Facebook or Trustpilot reviews from `otherSites`, pass `source`; Tripadvisor replies only work on Tripadvisor's own site. A review with `replyState: rejected` was turned down by Google: show the reason and draft a new reply. For what customers keep saying, call `get_review_topics` and lead with complaints that come up far more than at rivals. Never suggest what customers should write in a review.
3. For a post, show the text, type, dates and button, then call `schedule_gbp_post` with `confirm: true`.
4. For a profile change, call `get_gbp_edit_preview` and show a table: location, before, after. Apply only the rows the owner approves with `apply_gbp_edit`, passing each row's before text in `expected_before` and `confirm: true`. Google can review a change before it shows; the edit log in the next preview shows its status.
5. If the owner doesn't like a change, call `undo_gbp_edit` with its id.
6. To ask customers for reviews, call `get_review_requests` to check the mailbox or Twilio is connected (if not, ask the owner to connect it in the app). Pick the review site from its `destinations` (ask the owner if there's more than one). Tell the owner how many customers will get the ask, by which channel and for which site, then call `send_review_requests` with `destination` and `confirm: true`.

## Rules

- Never post a reply, publish a post, apply an edit or send review requests without the owner's explicit OK. Never set `confirm` on your own.
- Never ask only happy customers for reviews, offer anything for a review or ask for 5 stars; Google forbids it and the tool refuses it.
- Don't put phone numbers in post text; Google rejects them. Use the Call now button.
- Descriptions can't hold links; keep them under 750 characters.
- If an edit comes back with status `changed`, the location was edited since the preview: preview again and show the new before value.
- Without a paid plan these tools return `PAID_FEATURE_LOCKED`; say so and stop.
