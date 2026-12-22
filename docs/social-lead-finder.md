# Social lead finder: people asking for SEO help, with a mini audit and a drafted reply

> **Switched off (22 Dec 2026).** A real test found no one asking for SEO help on X, and Reddit needs written
> approval first. `SOCIAL_LEADS_ENABLED` in `shared/feature-switches.js` is `false`, which:
> - hides the card in the app
> - answers 404 on `/api/social-leads` and `/v1/social-leads`
> - drops the routes from OpenAPI and the SDKs, and the five MCP tools from `/mcp`
> - stops scheduled scans and queued drafts
> - removes "social lead searches" from the allowance copy
>
> The code, tests and saved data stay. To bring it back, set the switch to `true`, then run `npm run sdk` and
> `npm run ui:strings`, and add the tools back to the MCP docs lists.

The lead finder spots posts on Reddit and X where someone asks for SEO help, AEO help, or "how do I show up in
ChatGPT". For each one it checks the site they mention and drafts a helpful reply with 2 to 3 concrete findings.

**Drafts only.** Nothing is ever posted, replied, sent as a DM or voted on. The owner reads the draft, edits it,
copies it and opens the thread themselves, then marks the lead replied. A test
(`test/social-leads.test.mjs`) checks that no code path sends anything to Reddit or X except Reddit's read-only
OAuth token request.

## Modes

| Mode | Who | Draft points to | Disclosure line |
| --- | --- | --- | --- |
| `agency` | Pro and Agency Workspace customers, for their own SEO services | Nothing: no link to their site | `Disclosure: I run <brand>.` (brand or site is required before scans switch on) |
| `dogfood` | Only the SEO Fix Kit owner account (`founder-override` access, the same gate as other founder-only features) | `https://seofixkit.com/tools` (free checks), added if the draft doesn't name seofixkit.com | `Disclosure: I work on SEO Fix Kit.` |

## How a lead is made

1. **Search** (scheduled about every 4 hours for owners who switched scans on, or "Scan now"). It searches the saved
   keywords (up to 10) on the sources that are on, in the saved subreddits (up to 10) for Reddit. NSFW, locked,
   pinned and deleted posts are skipped. Default keywords are first-person problems ("why isn't my site", "my traffic
   dropped", "show up in chatgpt", "recommend an seo"). On X each keyword is an exact phrase, joined with OR, and must
   come with a search or AI word (seo, google, chatgpt, ranking, indexed and so on). The query itself drops reposts,
   replies, quotes, promoted posts, `#seo` and `#digitalmarketing` posts and posts with giveaway, hiring, dm, audit or
   webinar, so they never use up the daily read limit. Accounts still on the first, narrower defaults move to the new
   ones; keywords someone typed stay.
2. **Dedupe.** Every post that was scored is kept in `social_lead_seen` for 90 days, so the same post is never scored
   or drafted twice, even after a lead is dismissed. Leads are unique per owner, mode, source and post id.
3. **Intent score** (0 to 100, `shared/social-leads.js` `intentScore`). Points for asking a question, asking for help,
   search topics, AI answer topics and sharing a site; a large penalty for posts that offer services ("for hire",
   "DM me", "my agency"), read like promo (hashtags, "here's how", "5 tips") or use a question as the headline for a
   link. A post that doesn't ask for help, or isn't about search or AI answers, stays under the bar. Posts under 40 are
   skipped.
4. **Mini audit.** The asker's site (a link in the post, X's expanded links, or a bare domain like `shop.com`; social,
   search and tool hosts are ignored) gets the same one-page check as the public `/check` page (one page, real
   browser). Its top 3 findings go into the lead. If the browser check fails, the free AI crawler checker
   (`inspectUrl`) runs instead and findings come from robots.txt, firewalls, noindex, title, raw HTML words and
   structured data. Private addresses are refused.
5. **Subreddit rules.** For Reddit leads the subreddit's rules are read (`/r/<sub>/about/rules`). When they ban
   self-promotion or links, the draft has no links and says so in its checks.
6. **Draft.** One call to the AI visibility judge model (the same `askJudge` helper and the same guard-rail rules as
   the AI visibility forum thread replies: answer the question, use only the facts given, no sales pitch, up to 3
   things to check before posting). Without a judge key a plain template draft is written from the findings. The
   disclosure line is always added by code, never left to the model.
7. **Warnings** on every draft, including edited ones: missing disclosure, a link where the community bans them,
   more than one link, over 280 characters on X, and sales phrases.

Statuses are `new`, `replied` and `dismissed`. Only the owner changes them.

## Sources and terms (checked December 2026)

| Source | State | Why |
| --- | --- | --- |
| Manual | On | The owner pastes a Reddit or X post link and what they asked. We never fetch the post. Works with no keys. |
| X | Off until `X_BEARER_TOKEN` is set | X API v2 recent search on the owner's own developer app, pay per use (about $0.005 per post read, credits bought up front, no subscription). Capped per account and mode each day (see Caps), never across all accounts, so one busy customer can't use up other customers' searches. Customers' reads are charged to their plan's monthly data allowance and burn cap. The owner's own scans count against the daily ceiling for spend with no customer behind it (`DATA_SPEND_DAILY_USD`). Reading and searching is allowed; we never post, so X's automation rules on replies don't apply. |
| Reddit | Off until `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET` and `REDDIT_DATA_API_APPROVED=true` are set | Since the Responsible Builder Policy (November 2025) every Data API app needs Reddit's approval first, and commercial use needs Reddit's written approval and agreement. Finding sales leads is commercial use, so Reddit search stays off until Reddit approves this use in writing. Once approved, app-only OAuth (`client_credentials`) reads search and subreddit rules well inside the free 100 queries a minute, capped at 400 calls a day. |

Never used: Facebook groups (no scraping), Google results (no scraping), and any monthly-subscription API.

## Caps

- 25 new leads per owner and mode a day (`SOCIAL_LEADS_PER_DAY`), 8 manual scans a day, 30 posts added by hand a day.
- X posts read per account and mode a day: Pro 100 (at most $0.50 a day, about $15 a month), Agency Workspace 300 ($1.50 a day, about $45 a month), the owner's own account 200 ($1 a day). A scan reads at most 100 posts. Under 10 left, X is skipped and the scan shows "daily limit reached".
- Scheduled scans: 5 due owners per 15-minute run, each owner at most every 4 hours.
- Leads stuck in the queue for 30 minutes are drafted by the next scheduled run (5 per run).

## Setup for the owner

1. X (optional): create an app in the X Developer Console, buy pay-per-use credits, and add `X_BEARER_TOKEN` to the Worker as type **Secret** (Workers > seo-fix-kit > Settings > Variables and Secrets > Add, type Secret). Never add it as a plain-text variable: the next deploy removes plain-text dashboard variables, and a plain-text value counts as exposed. The deploy log hides values and flags such a variable by name; if it does, regenerate the token and add it again as a Secret.
2. Reddit (optional): create a "script" or "web" app at reddit.com/prefs/apps, request Data API access, and once
   Reddit approves this use in writing set `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`, a `REDDIT_USER_AGENT` like
   `web:seofixkit-lead-finder:1.0 (by /u/<username>)`, and `REDDIT_DATA_API_APPROVED=true`.
3. Drafting uses the AI visibility judge keys that are already set (`AI_VISIBILITY_*_API_KEY`).
4. In the app (Sites page, "People asking for SEO help"), pick the "SEO Fix Kit" mode, check the keywords and
   subreddits, and switch "Scan every 4 hours" on.

## Where it lives

- Storage: migration `0245_social_leads.sql` (`social_lead_settings`, `social_leads`, `social_lead_seen`,
  `social_lead_usage`).
- Logic: `worker/lib/social-leads.js`, shared rules in `shared/social-leads.js`.
- Routes: `/api/social-leads` (app) and `/v1/social-leads` (API key): `GET`, `POST` (add by hand), `PUT /settings`,
  `POST /scan`, `PATCH /{lead_id}`. OpenAPI in `shared/openapi-social-leads.js`.
- MCP tools: `list_social_leads`, `find_social_leads`, `add_social_lead`, `update_social_lead`,
  `set_social_lead_settings` (toolset `links`).
- Cron: `runSocialLeadScans` in the monitoring lane; drafts run on the audit queue (`kind: "social-lead"`).
- Panel: `src/pages/beta/SocialLeadsCard.jsx`, lazy-loaded on the Sites page.
