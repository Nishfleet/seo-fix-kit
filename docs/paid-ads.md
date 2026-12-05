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

1. Google Ads API developer token with **Basic access**: in a Google Ads
   manager account, Admin, API Center. Apply for Basic access (Test access only
   reads test accounts). This is the same token Keyword Planner uses.
2. In the Google Cloud project that holds `GOOGLE_OAUTH_CLIENT_ID`: enable the
   **Google Ads API**, add the scope `https://www.googleapis.com/auth/adwords`
   under Data Access, and include it in the app's verification.
3. `npx cf workers secrets update GOOGLE_ADS_DEVELOPER_TOKEN --worker seo-fix-kit --text <token>`
   (skip if already set for Keyword Planner).

Until the token is set the "Add Google Ads" button stays hidden and audits skip
the account read.

### Approved changes (paid plans)

The account audit proposes changes in `paidAds.account.changes`; today these
are the mined negative keywords, each with the campaigns (by id) that wasted
money on it. Nothing is written to Google Ads until the owner approves:

- Report panel: tick changes, "Apply to Google Ads", then "Yes, apply".
- `POST /v1/audits/{id}/ads-changes` with `{"change_ids": [...], "confirm": true}`,
  or the MCP tool `apply_ads_changes` (marked destructive; its description tells
  the agent to show each change and get the owner's approval first).

Only ids the server itself proposed for that report are applied (at most 50 a
call), as campaign negative keywords through `campaignCriteria:mutate` with
`partialFailure`. Each result is stored in `ads_changes` (migration 0123);
a change already applied to that campaign in the same account is skipped, even
from a newer report, and a failed one can be retried. `GET .../paid-ads` lists
what was applied in `appliedChanges`. Code: `worker/lib/ads-changes.js`.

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

## Next phase

More change types (pause keywords that never convert, budget moves to
budget-limited converting campaigns, publishing AI-written ads as paused
drafts) on the same approve-then-apply path, and Meta ads if its API stays free.
