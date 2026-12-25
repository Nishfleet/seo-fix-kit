# Review pack: Claude connector directory and ChatGPT apps

Everything needed to submit the SEO Fix Kit MCP server (`https://seofixkit.com/mcp`) to Anthropic's Claude connector
directory and OpenAI's ChatGPT app directory. Setup for users is in `docs/mcp-and-api.md`.

## What is already in place

- Streamable HTTP MCP server at `/mcp`, every tool by default (the live count is in `tools/list` and the server card; or a subset with `?toolsets=core,…`, see `docs/mcp-and-api.md`), each with a `title` and all four hints (`readOnlyHint`,
  `destructiveHint`, `idempotentHint`, `openWorldHint`), enforced by `test/core-api-flow.test.mjs`.
- 4 MCP prompts (`prompts/list`): `audit_site`, `quick_wins`, `search_console_opportunities`, `compare_competitors`,
  from `shared/mcp-prompts.js`. The same prompts, with 11 or 12 examples each, are public at `/ai-prompts`.
- OAuth 2.1 with PKCE (S256 only), dynamic client registration (RFC 7591), protected-resource metadata (RFC 9728) at
  `/.well-known/oauth-protected-resource`, authorization-server metadata (RFC 8414) at
  `/.well-known/oauth-authorization-server`, and the `iss` parameter on every authorization response (RFC 9207).
  Because of RFC 9207, ChatGPT uses its stable callback `https://chatgpt.com/connector_platform_oauth_redirect`.
  Claude's callbacks `https://claude.ai/api/mcp/auth_callback` and `https://claude.com/api/mcp/auth_callback` register
  like any https callback. Both are covered by `test/ai-directories.test.mjs`.
- CORS `*` on the metadata, registration and token endpoints and on `/mcp`. A `401` from `/mcp` carries
  `WWW-Authenticate: Bearer resource_metadata=...`.
- Server card at `/.well-known/mcp/server-card.json` (tools, annotations, prompts).
- OpenAI domain verification at `/.well-known/openai-apps-challenge`, which serves the `OPENAI_APPS_CHALLENGE` secret
  as plain text (404 until it is set).
- Privacy policy `https://seofixkit.com/privacy` (with a section on connected AI assistants), terms
  `https://seofixkit.com/terms`, support `https://seofixkit.com/support`, security `https://seofixkit.com/security`.
- Tokens: an AI assistant gets a one-hour access token and a rotating refresh token (`grant_type=refresh_token`, 90
  days from its last use; sending a spent refresh token again revokes the connection). "Sign out everywhere" revokes
  both. Tokens issued before refresh existed expire 90 days after migration 0265, and the assistant then signs in again.
- Not built, because neither directory requires it: Client ID Metadata Documents (both clients fall back to dynamic registration), and ChatGPT UI widgets (the
  app returns text only, so no widget content security policy is needed).

## Listing

- Name: SEO Fix Kit
- Short description (under 100 characters): Real-browser SEO audits with the fix for every problem, plus your Search
  Console data.
- Long description: SEO Fix Kit audits websites in a real browser and returns every problem it can prove, with the
  evidence and the exact fix. Ask your assistant to check a page, audit a whole site you own, pick the quick wins,
  read your own Search Console data for pages close to page one and searches you're missing, or compare your site
  with competitors on links and Google results. Every tool carries MCP annotations, and most only read. Tools that
  change something act only for the signed-in account: they start audits and lookups, save notes, settings and
  tracked keywords, submit sitemaps to Google or Bing, and post or send for the owner through accounts they connected
  (review replies, Business Profile posts, review requests, paused ads, post stack drafts, client reports). The 14
  marked destructive change a live site, ad account or Business Profile, or remove data: `apply_cms_fixes`, `rollback_cms_fix`, `set_redirect`, `apply_ads_changes`, `apply_gbp_edit`, `undo_gbp_edit`, `remove_site`, `delete_site_note`, `clear_ai_performance`, `untrack_ai_visibility`, `remove_portal_user`, `revoke_intake_link`, `revoke_share` and `revoke_proposal`. Free accounts get
  previews; full results need a Fix Pack, Pro or Agency Workspace.
- Category: Marketing / SEO / Developer tools.
- Logo: `https://seofixkit.com/brand/app-icon-512.png` (512 px PNG) and `https://seofixkit.com/brand/mark.svg`.
- Screenshots to capture (1280x800, from the reviewer account):
  1. Claude answering "Audit https://seofixkit.com/ and tell me the five problems that matter most" with the tool calls
     shown.
  2. ChatGPT answering "What can I fix in under an hour that will help the most?"
  3. The OAuth consent page at `/oauth/authorize` ("Connect Claude to SEO Fix Kit?").
  4. A Search Console opportunities answer (needs Google connected on the account).
  5. The `/ai-prompts` page.
- Example prompts for the form: the first three from each section of `/ai-prompts`.

## Tools and annotations

A selection. The full list, with every tool's annotations, is `tools/list` or the server card.

| Tool                     | Title                                                             | Read only | Destructive | Idempotent | Open world |
| ------------------------ | ----------------------------------------------------------------- | --------- | ----------- | ---------- | ---------- |
| `page_check`             | Check one page                                                    | yes       | no          | yes        | yes        |
| `start_audit`            | Start a site audit                                                | no        | no          | no         | yes        |
| `list_audits`            | List audits                                                       | yes       | no          | yes        | no         |
| `get_audit`              | Get audit status                                                  | yes       | no          | yes        | no         |
| `get_audit_issues`       | Get audit issues                                                  | yes       | no          | yes        | no         |
| `get_audit_report`       | Get audit report                                                  | yes       | no          | yes        | no         |
| `get_paid_ads_audit`     | Get paid ads audit                                                | yes       | no          | yes        | no         |
| `competitor_ads`         | See competitors' ads                                              | no        | no          | yes        | yes        |
| `write_ad_copy`          | Write Google Ads copy                                             | no        | no          | no         | yes        |
| `apply_ads_changes`      | Apply approved Google or Microsoft Ads changes                    | no        | yes         | yes        | yes        |
| `publish_ad_draft`       | Add an approved ad to Google Ads or Microsoft Advertising, paused | no        | no          | no         | yes        |
| `domain_links`           | Domain authority and links                                        | yes       | no          | yes        | yes        |
| `link_opportunities`     | Link opportunities                                                | yes       | no          | yes        | no         |
| `get_data_asset_ideas` | Linkable data asset ideas | yes | no | yes | no |
| `record_outreach`        | Record link outreach                                              | no        | no          | yes        | no         |
| `serp_insights`          | Google results insights                                           | yes       | no          | yes        | no         |
| `serp_settings`          | Group keywords or set the rank drop alert                         | no        | no          | yes        | no         |
| `tag_keywords`           | Add or remove a keyword group in bulk                             | no        | no          | yes        | no         |
| `list_tag_rules`         | List automatic keyword group rules                                | yes       | no          | yes        | no         |
| `set_tag_rule`           | Add or delete an automatic keyword group rule                     | no        | no          | yes        | no         |
| `set_rank_devices`       | Track Google positions on desktop, mobile or both                 | no        | no          | yes        | no         |
| `get_content_inventory`      | Monthly content grades for the site's busiest pages               | yes       | no          | yes        | no         |
| `set_rank_engines` | Track Bing and Yahoo positions too | no | no | yes | no |
| `set_tracked_keywords` | Add or remove tracked keywords | no | no | yes | no |
| `get_amazon_search` | Amazon search positions for the store | yes | no | yes | no |
| `set_amazon_search` | Set the Amazon keywords, ASINs and brands to track | no | no | yes | no |
| `check_amazon_search` | Check Amazon search positions now | no | no | no | yes |
| `get_keyword_trends`     | Long-run keyword trends                                           | yes       | no          | yes        | no         |
| `gsc_list_properties`    | List Search Console properties                                    | yes       | no          | yes        | yes        |
| `gsc_opportunities`      | Find Search Console opportunities                                 | yes       | no          | yes        | yes        |
| `gsc_comparison_queries` | Find comparison and alternatives searches                         | yes       | no          | yes        | yes        |
| `gsc_question_queries`   | Find unanswered question searches                                 | yes       | no          | yes        | yes        |
| `gsc_query`              | Query Search Console                                              | yes       | no          | yes        | yes        |
| `gsc_inspect_url`        | Inspect URLs in Search Console                                    | yes       | no          | yes        | yes        |
| `gsc_list_sitemaps`      | List Search Console sitemaps                                      | yes       | no          | yes        | yes        |
| `gsc_submit_sitemap` | Submit a sitemap to Google | no | no | yes | yes |
| `bing_list_sites` | List Bing Webmaster sites | yes | no | yes | yes |
| `bing_queries` | Bing search queries | yes | no | yes | yes |
| `bing_pages` | Bing top pages | yes | no | yes | yes |
| `bing_traffic` | Bing clicks and impressions by day | yes | no | yes | yes |
| `bing_crawl_issues` | Bing crawl problems | yes | no | yes | yes |
| `bing_list_sitemaps` | List Bing sitemaps | yes | no | yes | yes |
| `bing_inspect_url` | Inspect a URL in Bing | yes | no | yes | yes |
| `bing_submit_urls` | Submit URLs to Bing | no | no | yes | yes |
| `bing_submit_sitemap` | Submit a sitemap to Bing | no | no | yes | yes |
| `bing_ai_citations` | Read a Bing AI Performance export | yes | no | yes | yes |
| `gsc_ai_performance` | Stored AI search impressions and citations | yes | no | yes | no |
| `import_ai_performance` | Import an AI search report export | no | no | yes | no |
| `clear_ai_performance` | Clear imported AI search data | no | yes | yes | no |
| `get_ai_crawlers` | AI crawler visits to a site | yes | no | yes | no |
| `get_ai_referrals` | AI referral visits from GA4 | yes | no | yes | yes |
| `get_clarity_insights` | Microsoft Clarity visits and UX problems | yes | no | yes | no |
| `get_ai_visibility` | AI visibility for tracked sites | yes | no | yes | no |
| `get_ai_visibility_trend` | AI visibility trend | yes | no | yes | no |
| `ai_visibility_explore` | Ask AI engines one question | no | no | no | yes |
| `list_site_notes`        | List chart notes for a site                                       | yes       | no          | yes        | no         |
| `add_site_note`          | Add a chart note                                                  | no        | no          | no         | no         |
| `delete_site_note`       | Delete a chart note                                               | no        | yes         | yes        | no         |

## Data handling answers

- What data does the server receive? Only tool arguments: page or site addresses, audit IDs, Search Console property
  names, date ranges and filters, note text. Never the conversation.
- What does it return? Audit results for public pages and the user's own sites, and the user's own Search Console data
  (read-only), only to the account that connected it.
- Authentication: OAuth sign-in by email link creates an API key (stored as a SHA-256 hash) for that client. Users
  revoke it under Developer API in their account. Keys can also be pasted as `Authorization: Bearer`.
- Storage and retention: reports expire after 30 days (12 months on Pro and Agency, 30 days after the plan ends), and
  Fix Pack reports are kept. Error logs are kept 7 days. Account
  deletion removes reports, sites, keys and connections at once. See `/privacy`.
- AI training: we don't train models on customer data. Search Console queries go to Anthropic, through its API with
  no training, only for features the user turns on or asks for: title and description fixes, answers to questions
  about a report, and report translations. AI visibility suggests questions from Search Console queries; one the user
  adds as a tracked question is sent to the AI answer engines they check, and ChatGPT and Gemini can get it through
  their public apps via DataForSEO, whose consumer terms can allow training. The AI follow-up search check, when the user
  runs it on a report, sends the top Search Console query of up to 5 report pages as seed questions to the ChatGPT app
  via DataForSEO, or to one answer engine's API when the scraper is off. Otherwise Search Console data reaches an
  assistant only when the user asks that assistant for it. For rank checks and search volumes, the query text alone (with the search
  country) goes to DataForSEO, Serper, Litescrape and our own Google Ads and Microsoft Advertising accounts. The full list is
  under "Google user data" in `/privacy`.
- Writes: these tools are not read-only (`readOnlyHint: false`); every other tool only reads. They are:
  - Destructive (`destructiveHint: true`), changing a live site, ad account or Business Profile, or removing data:
    `apply_cms_fixes`, `rollback_cms_fix`, `set_redirect`, `apply_ads_changes`, `apply_gbp_edit`, `undo_gbp_edit`, `remove_site`, `delete_site_note`, `clear_ai_performance`, `untrack_ai_visibility`, `remove_portal_user`, `revoke_intake_link`, `revoke_share` and `revoke_proposal`.
  - Post, publish, send or submit outside SEO Fix Kit, through accounts the owner connected: `post_review_reply`,
    `schedule_gbp_post`, `send_review_requests`, `publish_ad_draft`, `publish_post`, `gsc_submit_sitemap`,
    `bing_submit_urls`, `bing_submit_sitemap`, `publish_client_summary`, `send_client_report` and
    `invite_portal_user`.
  - Save or spend inside SEO Fix Kit (start audits and checks, run paid lookups from the plan's data allowance, save
    notes, settings, tracked keywords, drafts and client records): `check_draft`, `ask_audit`, `start_audit`,
    `write_ad_copy`, `verify_cms_fix`, `run_review_topics`, `draft_review_replies`, `set_review_source`,
    `record_outreach`, `do_not_contact`, `create_post_stack`, `record_post`, `check_posts`, `serp_settings`,
    `tag_keywords`, `set_tag_rule`, `keyword_research`, `backlink_history`, `backlink_report`, `bulk_domains`,
    `keyword_gap`, `find_competitors`, `keyword_metrics`, `serp_results`, `competitor_ads`, `competitor_playbook`,
    `import_rank_history`, `set_rank_devices`, `set_rank_engines`, `set_tracked_keywords`, `set_amazon_search`, `check_amazon_search`, `import_ai_performance`,
    `set_daily_rank_checks`, `set_link_alerts`, `content_brief`, `restore_brief_draft`, `add_site`, `verify_site`,
    `update_site_settings`, `add_site_note`, `track_ai_visibility`, `update_ai_visibility`, `track_ai_follow_up_question`, `run_ai_visibility`,
    `ai_visibility_explore`, `ai_prompt_volumes`, `ai_mentions_lookup`, `update_client`, `add_work_log`,
    `set_client_report`, `share_report`, `draft_client_summary`, `start_prospects`, `create_proposal`,
    and `create_intake_link`.
- Subprocessors: Cloudflare (hosting), Dodo Payments (billing). Full list in `/dpa`.
- Contact: support@seofixkit.com.

## Reviewer test account

There is no free tier with full results, so each reviewer gets a paid test login. Run this with the admin token:

```
curl -X POST https://seofixkit.com/admin/reviewer-access \
  -H "Authorization: Bearer $ADMIN_EXPORT_TOKEN" -H "content-type: application/json" \
  -d '{"email":"seofixkit-review@<your-domain>","ttlDays":60}'
```

It returns an invite code and a `signInUrl`, good for 50 sign-ins over 60 days. The account gets Pro and Agency
Workspace (source `directory-reviewer`) and `seofixkit.com` as a verified site, so `start_audit` works. Use a mailbox
you control as the email. The invite code works as the password, so no email link is needed. Give reviewers:

- Email: the address above. Password / invite code: the returned `inviteCode`.
- Steps: open `https://seofixkit.com/beta`, choose "Use an invite code", enter both (or just open the `signInUrl`, which fills them in). Then in Claude or
  ChatGPT add the connector `https://seofixkit.com/mcp`, approve the sign-in, and try "Audit https://seofixkit.com/".
- Search Console tools: connect a Google account with access to a Search Console property under Sites, or test with
  the other tools. Without Google connected, they return a `connect_url`, which is the expected behaviour.

Remove access after review:

```
curl -X DELETE https://seofixkit.com/admin/reviewer-access \
  -H "Authorization: Bearer $ADMIN_EXPORT_TOKEN" -H "content-type: application/json" \
  -d '{"email":"seofixkit-review@<your-domain>"}'
```

## Submission steps

### Claude connector directory (Anthropic)

1. Sign in to claude.ai with a paid plan, as an organization owner or admin.
2. Read the criteria: https://claude.com/docs/connectors/building/review-criteria and
   https://claude.com/docs/connectors/building/submission.
3. Open the submission form from the admin settings (Organization settings, Connectors, submit to the directory), as
   linked from the submission page. Choose a remote MCP connector.
4. Fill in: server URL `https://seofixkit.com/mcp`, auth OAuth 2.0 (dynamic client registration, no client secret),
   the listing text, logo and screenshots above, privacy policy, support and documentation URLs
   (`https://seofixkit.com/docs#api`), the tool list, and the reviewer account.
5. Submit. Anthropic scans it and lists it as a community connector. Verified status is a separate review.

### ChatGPT app directory (OpenAI)

1. At https://platform.openai.com, finish organization identity verification (Settings, Organization, Verification)
   under the publisher name "SEO Fix Kit".
2. Read https://developers.openai.com/apps-sdk/app-submission-guidelines and
   https://developers.openai.com/apps-sdk/deploy/submission.
3. Test it first: in ChatGPT, Settings, Apps, Advanced, turn on developer mode, create an app with
   `https://seofixkit.com/mcp`, OAuth, and run the example prompts.
4. Start a submission in the Platform dashboard (Apps). Copy the domain verification token it shows and set it:
   `npx cf workers secrets update OPENAI_APPS_CHALLENGE --worker seo-fix-kit --text <token>`. Check that
   `https://seofixkit.com/.well-known/openai-apps-challenge` returns exactly that token, then press Verify.
5. Fill in: MCP URL, authentication OAuth with dynamic client registration, the listing text, logo, screenshots, example
   prompts, privacy policy and support URLs, the reviewer credentials, and "no UI components" for the content security
   policy question.
6. Submit for review.
