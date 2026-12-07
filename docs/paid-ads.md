# Paid ads

Every audit checks whether the site is ready to buy clicks, and paid reports add
the fixes an ads manager would hand over: a bid / don't-bid keyword plan, a
negative keyword list and a responsive search ad draft. No ad account, data
subscription or Google scraping is needed. Code: `shared/paid-ads.js`, tests in
`test/paid-ads.test.mjs` (property tests plus a real rendered audit).

## Site checks (every audit, all plans; teaser shows counts only)

| Check | How | Severity |
| --- | --- | --- |
| robots.txt blocks AdsBot-Google | AdsBot ignores `User-agent: *`, so only groups that name `AdsBot-Google` or `AdsBot-Google-Mobile` count | critical when ad tags run, else notice |
| A redirect drops click IDs | The homepage and its www/apex twin are fetched with `gclid`, `msclkid`, `fbclid` and `utm_*`; any the final URL lost are listed | critical with Google Ads, else warning |
| Google Ads tag without consent mode | Inline `gtag('consent','default')`, `dataLayer` consent commands or Google's consent state, read in the rendered page | warning (needs review) |
| Consent mode without v2 signals | No `ad_user_data` / `ad_personalization` | notice |
| Ad pixels with no consent tool | Meta, Microsoft UET, TikTok, LinkedIn, Pinterest, Reddit, X pixels and 14 consent tools are recognised | notice |
| Ad tags missing on some pages | Tags on the homepage but not on other rendered pages | warning |
| Homepage has no call to action (sites running ads) | No form, `tel:` link or Buy/Book/Contact/Get started style control | warning |
| No privacy policy link where data is collected | Forms or ad tags and no privacy link on any crawled page | warning |

Ad platforms are found from script URLs, ad requests the page actually fired,
pixel globals (`fbq`, `uetq`, ...) and inline snippets, so tags loaded through
Google Tag Manager count too.

## Fix outputs (paid reports, API and MCP)

- **Keyword plan.** From the site's Search Console rows (or pasted CSV) and, when
  Keyword Planner is on, its ideas with top-of-page bids. "Already winning":
  non-brand searches at position 3 or better with clicks (test pausing ads on
  them). "Worth bidding on": non-brand, not how-to, ranking past position 10 or
  not at all, buyer intent first, then by volume.
- **Negative keywords.** Jobs, learning, free/pirated and DIY searches, minus any
  word the site itself uses or that already earns it clicks (a jobs board keeps
  "jobs"). One per line; multi-word entries in quotes (phrase match).
- **Responsive search ad draft.** Up to 15 headlines (30 characters) and 4
  descriptions (90 characters) taken from the site's own title, H1, headings,
  calls to action, meta description and lead text, plus display paths from the
  top keyword, and a Google Ads Editor CSV. Nothing is invented, so claims stay
  true; review before publishing.

`GET /v1/audits/{id}/paid-ads` returns all of it with the matching issues; the
MCP tool `get_paid_ads_audit` wraps it. Without a paid plan both return counts.

## Google Ads account audit (paid plans, after "Add Google Ads" on Sites)

The Sites card offers "Add Google Ads" once the owner setup below is done. It adds
the `adwords` scope to the existing Google connection (incremental consent).
Google only offers this one scope, which allows edits. Audits only read; the
only write is the approved-changes flow below.

On each audit (`worker/lib/google-ads.js`, analysis in `shared/google-ads-audit.js`):

1. `listAccessibleCustomers`, then each account's `customer` row; manager
   accounts expand to their direct client accounts (sent with
   `login-customer-id`). Test accounts are skipped; at most 10 accounts.
2. The account whose enabled ads point most at the audited host is picked.
3. Seven GAQL reads over the last 30 days: campaigns (spend, conversions,
   impression share lost to budget and rank), search terms with spend, keyword
   metrics, keywords with Quality Score parts, enabled ads (strength, policy),
   conversion actions and their conversions.

Problems (in `report.paidAds.account.problems`, not in the SEO score): no
conversion tracking, primary conversion actions silent for 30 days, spend on
search terms that never convert, paid non-brand searches already ranking top 3
organically (joined with Search Console), Quality Score 4 or less with its
weakest part, campaigns losing 10%+ to budget while converting, 40%+ lost to
rank, broad match on manual bidding, poor or average responsive search ads,
disapproved or limited ads.

Fix outputs: negative keywords mined from wasted search terms (phrase match for
words in 2+ wasted terms, exact match for the rest) that never include a word
from a converting search term or an own keyword, with a Google Ads Editor CSV.
The teaser shows only the problem count and the wasted spend total.

Google Ads API calls are free (quota only), so no spend cap applies.

### AI-written ads

"Write ads" in the panel, `POST /v1/audits/{id}/ad-copy` and the MCP tool
`write_ad_copy` ask Claude for up to 3 ad groups of 15 headlines and 4
descriptions, validated to Google's limits (no `!` in headlines). Input is the
landing page's own text plus Keyword Planner ideas or keywords the caller
passes; Search Console and Google Ads data are never sent to the AI, as the
privacy policy promises. Each call charges $0.15 to the plan's monthly data
allowance (`shared/spend-budget.js`) and the daily ceiling. Needs
`AI_VISIBILITY_ANTHROPIC_API_KEY` (already used for translations).

### Owner setup (once)

Google retired Google Ads API developer tokens on 9 September 2026: access now
belongs to the Google Cloud project behind the OAuth client, and no token is
sent.

1. In the Google Cloud project that holds `GOOGLE_OAUTH_CLIENT_ID`: enable the
   **Google Ads API**, then on its API overview page apply for **Explorer**
   access (real accounts, about 2,880 operations a day; plenty for audits) or
   Basic. Test access only reads test accounts.
2. In the same project, add the scope `https://www.googleapis.com/auth/adwords`
   under Data Access and include it in the app's verification.
3. `npx cf workers secrets update GOOGLE_ADS_ENABLED --worker seo-fix-kit --text true`
   once the access level is approved.

Until `GOOGLE_ADS_ENABLED` is `true` the "Add Google Ads" button stays hidden
and audits skip the account read.

## Microsoft Advertising account audit (paid plans, "Connect Microsoft Advertising" on Sites)

A separate Microsoft sign-in (`login.microsoftonline.com/common`, scope
`https://ads.microsoft.com/msads.manage offline_access`, PKCE). The refresh
token is sealed like the Google one in `microsoft_ads_connections` (migration
0124) and replaced whenever Microsoft rotates it. Code:
`worker/lib/microsoft-ads.js`, routes in `worker/routes/microsoft-ads.js`, card
`src/pages/beta/MicrosoftAdsCard.jsx`.

On each audit, through the Bing Ads API v13 REST endpoints (free, no data spend):

1. `User/Query` for the customers the user can reach, then `AccountsInfo/Query`
   per customer (active accounts only, at most 10).
2. Three reports over `Last30Days`, summary aggregation, CSV in a zip: campaign
   performance (spend, conversions, impressions lost to budget and rank),
   search query performance (with the destination URL) and keyword performance
   (Quality Score and its three parts, match type, bid strategy, final URL).
3. The account whose keyword final URLs and search query destinations point
   most at the audited host is picked, and the same analysis as Google Ads runs
   on it (`auditGoogleAdsAccount(..., { platform: "microsoft" })`), worded for
   Microsoft (UET Tag Helper, Editorial tab). Microsoft reports carry no
   per-goal list, so "no conversion tracking" fires when the account spent and
   recorded no conversions at all; ad strength checks don't apply.

Results go in `report.paidAds.microsoftAccount`, with the same problems,
negatives and proposed `changes`. Approved negatives are added with
`EntityNegativeKeywords` (campaign level, `NestedPartialErrors` mapped per
change): from the panel, `POST /v1/audits/{id}/ads-changes` with
`"platform": "microsoft"`, or the MCP tool `apply_ads_changes` with
`platform: "microsoft"`. Applied changes are stored under `ms:<account id>`.

### Owner setup (once)

1. Microsoft Advertising developer token: sign in to the Microsoft Advertising
   Developer Portal with a Super Admin user and request a universal token.
2. An app registration in Microsoft Entra ID (Azure portal, App registrations):
   supported account types "any Entra ID tenant and personal Microsoft
   accounts", Web redirect URI `https://seofixkit.com/api/microsoft-ads/callback`,
   then a client secret under Certificates & secrets.
3. Set the Worker secrets `MICROSOFT_ADS_CLIENT_ID`,
   `MICROSOFT_ADS_CLIENT_SECRET` and `MICROSOFT_ADS_DEVELOPER_TOKEN`.

Until all three are set the card stays hidden and audits skip the read.

## OpenAI Ads (ChatGPT ads) account audit (paid plans, "ChatGPT ads" card on Sites)

The customer pastes their own OpenAI Ads Advertiser API key (Ads Manager,
Settings). OpenAI scopes each key to one ad account and documents no public
OAuth flow for third-party tools, so there is no app to register. The key is
checked with `GET /v1/ad_account`, then sealed in `openai_ads_connections`
(migration 0201) with the ad account id and name. Code:
`worker/lib/openai-ads.js`, `shared/openai-ads-audit.js`, routes in
`worker/routes/openai-ads.js` (`GET/PUT/DELETE /api/openai-ads`), card
`src/pages/beta/OpenaiAdsCard.jsx`.

On each audit (base `https://api.ads.openai.com/v1`, bearer key, free):

1. `GET ad_account` for currency and timezone.
2. `GET campaigns` (names and status) and `GET ad_account/insights` with
   `aggregation_level=campaign`, `time_granularity=none`, one
   `time_ranges[]` date range covering the last 30 full days in the account's
   timezone (end exclusive), `fields[]` impressions, clicks, spend, and
   `includes[]=zero_impression_items`. Spend is read in account currency, or
   from `spend_micros` when the API returns micros.
3. Checks: campaigns that spent (at least 5 or 2% of spend) with no clicks,
   campaigns with 1,000+ impressions and under 40% of the account's CTR,
   active campaigns with no impressions, and spend with no conversions when
   the insights rows carry conversions.

Results go in `report.paidAds.openaiAccount` (totals, campaigns, problems,
changes). The one proposed change type is `pause_campaign` for campaigns that
spent with no clicks, applied with `POST campaigns/{id}/pause` from the panel,
`POST /v1/audits/{id}/ads-changes` with `"platform": "openai"`, or MCP
`apply_ads_changes` with `platform: "openai"`. Applied changes are stored under
`oa:<ad account id>`. The panel links to AI visibility so paid ChatGPT
placements sit next to unpaid mentions. Ads data is never sent to the AI.

The Ads API is still in beta and its insights response shape is only partly
documented, so the parser accepts plain (`spend`), namespaced
(`campaign.spend`) and nested (`metrics.spend`) fields. Check one live account
when switching it on.

### Owner setup (once)

Set the Worker variable `OPENAI_ADS_ENABLED=true`. Until then the card stays
hidden and audits skip the read.

## More approved changes (Google Ads and Microsoft Advertising)

Besides negatives, each account audit proposes, in `changes` (each with a
`label` to show the owner):

- `pause_keyword`: keywords with 10+ clicks, no conversions and spend at or
  above the account's cost per conversion. Never proposed while the account
  records no conversions (tracking may be broken). Google:
  `adGroupCriteria:mutate` status `PAUSED`; Microsoft: `PUT Keywords`.
- `raise_budget`: campaigns losing 10%+ of impressions to budget whose cost per
  conversion is at most 1.2x the account's, not on a shared budget. The money
  comes from the wasted spend the negatives stop: the increases add up to at
  most the daily waste, and none is more than +50%. The id holds the exact new
  amount. Google: `campaignBudgets:mutate`; Microsoft: `PUT Campaigns`
  `DailyBudget` (budgets read with `Campaigns/QueryByAccountId`).

`adGroups` lists the account's ad groups (id, campaign, top keywords, landing
pages). An AI-written ad, or any ad the owner approves, can be added to one of
them **paused**: "Add as a paused ad" under each written ad group in the panel,
`POST /v1/audits/{id}/ad-drafts` (`ad_group_id`, `headlines`, `descriptions`,
`path1`, `path2`, `final_url`, `platform`, `confirm: true`) or the MCP tool
`publish_ad_draft`. The text is checked against the 30/90/15 character limits,
the final URL must be on the audited site, and the same ad is never added to
the same ad group twice. Google: `adGroupAds:mutate`; Microsoft: `POST Ads`
(`ResponsiveSearch`, status `Paused`).

## Competitors' ads (paid plans, report panel, API and MCP)

The "Competitors' ads" card under Paid ads, `POST /v1/audits/{id}/competitor-ads`
and MCP `competitor_ads`:

- **Who advertises on your keywords** (free). Every DataForSEO rank check
  already returns Google's paid results, so each snapshot keeps up to 6 ads
  (domain, headline, description, URL) in `serp_snapshots.features_json`. The
  card lists the domains seen, how many tracked keywords each bids on, its
  share of checks and its latest ad, with links to its Meta Ad Library and
  Google Ads Transparency pages. Serper results carry no ads, so this fills only
  on DataForSEO.
- **A rival's ad copy over time** (free). Each headline and description the
  rival showed on your keywords, with the keywords, first and last seen dates
  and how often it was seen. History grows with every rank check and stays
  180 days.
- **Ads Transparency** (one paid call, cached 7 days, from the plan's data
  allowance). DataForSEO `serp/google/ads_search/live/advanced` with the rival's
  domain as `target`: up to 40 ads with format, first and last shown dates,
  days running, preview links and whether the ad ran in the last 7 days, plus
  a summary (active, new in the last 30 days, by format, longest running).
  Budgeted at $0.002 a call under the `dataforseo-ads` spend line. Off until
  DataForSEO is set up, like the rest of paid research.

- **Meta and TikTok** (paid, off until `SCRAPECREATORS_API_KEY` is set).
  ScrapeCreators reads the public Meta Ad Library and TikTok Ads Library
  pages; its terms (section 06) allow commercial use and resale, and its
  credits never expire. Meta: `/v1/facebook/adLibrary/search/companies` finds
  the rival's page (exact brand-name match first, then most Instagram
  followers), then `/v1/facebook/adLibrary/company/ads` lists its ads in the
  site's search country, with body, headline, platforms, run dates and a link
  to the ad in the library. TikTok: `/v1/tiktok/ad-library/search` with
  `advertiser_name`, keeping only advertisers whose name contains the brand,
  with first and last shown dates and estimated audience. TikTok's library
  holds only ads shown in the EEA, Switzerland and the UK, so for a site whose
  search country is elsewhere the TikTok lookup is skipped (no charge) and the
  panel says why. Each call is
  budgeted at $0.002 from the plan's data allowance under the
  `scrapecreators` spend line, and each answer is cached 7 days.
  - TikTok's official Commercial Content API is not used: its terms limit the
    data to research into ad risks, which showing rivals' ads to marketers is
    not.
  - Meta's official Ad Library API (`ads_archive`, EU and political ads only)
    stays built but off. It runs only with `META_AD_LIBRARY_ENABLED=true` and
    `META_AD_LIBRARY_TOKEN`, and wins over ScrapeCreators when on. Turn it on
    only after reading the clause Meta shows when "Ad Library API" is added to
    the app, because Meta's platform terms forbid reselling platform data.
  - Check one live call of each at switch-on: the vendors' docs hosts are
    blocked from cloud sessions, so the parsers follow published examples and
    skip anything unexpected.
- **Ads in ChatGPT answers** (paid). "Check ChatGPT ads" (or `chatgpt: true`)
  sends the top 5 tracked keywords to DataForSEO's ChatGPT scraper
  (`ai_optimization/chat_gpt/llm_scraper/live/advanced`) and keeps the
  `chat_gpt_ad` items: advertiser, domain, title, snippet, URL and whether it
  rendered. $0.004 per new keyword from the data allowance under
  `dataforseo-chatgpt-ads`, cached 7 days per keyword.

## Next phase

Meta ads only if its API stays free; bid changes once conversion value data is
reliable enough to act on.
