---
name: seofixkit-seo-vs-ads
description: >-
  Compare paid search with organic results to stop paying for clicks you already
  win, through SEO Fix Kit's hosted MCP (https://seofixkit.com/mcp): ad tracking
  and landing page checks, keywords you rank top 3 for, buyer-intent keywords worth
  bidding on, negative keywords. Use for Google Ads and SEO overlap, or PPC
  vs SEO budget questions.
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.0.0
---

# SEO vs paid search

Where ads and organic overlap, and where each should take the lead.

## Setup (about 30 seconds)

1. Add the MCP server. Your client opens a browser to sign in the first time.

   - Claude Code: `claude mcp add --transport http seofixkit https://seofixkit.com/mcp`, then run `/mcp` and choose Authenticate.
   - Cursor (`.cursor/mcp.json`): `{ "mcpServers": { "seofixkit": { "url": "https://seofixkit.com/mcp" } } }`
   - Codex: `codex mcp add seofixkit --url https://seofixkit.com/mcp`
   - Clients without sign-in: send `Authorization: Bearer sfk_live_...` with a key from Developer API in your account.

2. Call `list_sites` and use a verified site. If a tool returns `connect_url` or `upgrade_url`, give it to the user and stop until they're back.

## Tools

| Tool | Use |
| --- | --- |
| `get_paid_ads_audit` | Ad tags, consent mode, click IDs kept through redirects, AdsBot access, landing page calls to action, keywords you already rank top 3 for, buyer-intent keywords and a negative keyword list |
| `gsc_query` | Organic clicks and position for the same keywords |
| `write_ad_copy` | Draft responsive search ads for the keywords worth bidding on |

## Workflow

1. Run `get_paid_ads_audit` on the latest audit. Fix tracking problems first: lost gclid or msclkid on redirects, missing consent mode, AdsBot blocked.
2. For the keywords you already rank top 3 for, pull `gsc_query` clicks. If the site gets most clicks organically, suggest testing lower bids on that keyword in one campaign.
3. For buyer-intent keywords where the site doesn't rank, those are worth bidding on while the organic page is built.
4. Paste the negative keyword list into the account only after the user reviews it.
5. Draft ads with `write_ad_copy` if the user wants them.

## Rules

- Never change a live ads account without the user's explicit OK. `apply_ads_changes` asks for confirmation; show the changes first.
- Brand terms may still need ads when competitors bid on them. Check before suggesting a cut.
