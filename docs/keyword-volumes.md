# Keyword search volumes

Paid audits show an estimated monthly Google search count for the site's
keywords (its Search Console queries, or the rows the owner pasted). No data
subscription: Bing's numbers are free, and the site's own Search Console turns
them into Google estimates. No Google scraping.

## How an estimate is made

1. **Bing** (`worker/lib/keyword-volumes.js`): Microsoft Advertising Ad Insight
   `HistoricalSearchCount/Query` returns exact monthly searches on the Microsoft
   network for the last 24 complete months, all devices. One call covers every
   keyword in an audit. Answers are cached for 30 days per market.
2. **Calibration** (`shared/keyword-volume.js`): for queries where the site
   ranks in the top 3 with at least 20 impressions, Search Console impressions
   are close to Google searches. Each such query gives a Google-to-Bing ratio.
   The site's median ratio is blended with a fallback by n / (n + 3) samples:
   - the median ratio across other sites in the same market (5+ sites, last
     180 days, stored as a hash of the host), or
   - a rough per-country prior (US 7x, GB 9x, IN 25x and so on), shown as a
     rough estimate with a x/÷2.5 range.
3. **Estimate** = Bing monthly × ratio, with a range from the spread of the
   ratios (never narrower than ±25%). Expect 20 to 50% error. Labels:

   | Basis | Confidence |
   | --- | --- |
   | Google Ads Keyword Planner | high |
   | DataForSEO (Google Ads data, pay per call) | high |
   | The site's own Search Console (top 3) | high |
   | Bing × ratio from 5+ of the site's queries | medium |
   | Bing × fewer site queries, pooled or prior ratio | low |

4. **Several sources** (`blendVolumeSources`): the headline number comes from
   the first source in this order: Keyword Planner, DataForSEO, Search
   Console, Bing. Every other source that has the keyword is listed next to
   it, and the range widens to cover all of them. Sources within 1.5x of each
   other "agree", up to 3x "differ", and beyond that they "disagree" and the
   confidence drops one level. Where the site ranks top 3, its Search Console
   impressions also check each provider: the report shows the median
   measured-to-provider ratio (`sourceChecks`, 3+ queries).
5. **Seasonality** comes from Bing's 24 months (peak and low month,
   year-over-year change). The Google Trends API (alpha) has no public request
   format yet; once access is granted it can feed the same monthly series.

Market: the search country the owner chose for the site (`market` on
`rank_device_sites`, set in the rank panel or with `PUT rank-devices
{ "market": "GB" }`), else the site's country domain (`.co.uk` is GB, `.de` is
DE), else `KEYWORD_VOLUME_COUNTRY` (default `US`). 23 markets are supported.
`worker/lib/site-market.js` `siteMarket` is the one lookup every caller uses.

Volumes reorder page-two keywords (biggest search volume first), add the
estimate to that repair item and the growth brief, add a "Search volume" panel
to the report and a section to the repair brief. Teaser reports show none of it.

## Who gets it

Paid only, capped per audit: Fix Pack 50 keywords, Pro 150, Agency Workspace
250, founder 250. Nothing is called until the keys below are set.

## Switching it on: Microsoft Advertising (required, free)

1. Sign up at <https://ads.microsoft.com> (no campaign or spend needed). Note
   the **Account ID** and **Customer ID** (Settings, Accounts & billing; or the
   `aid` and `cid` values in the URL).
2. Get a **developer token**: <https://developers.ads.microsoft.com/Account>,
   sign in with the same user, "Request token". It is free and usually instant
   for a single-user token.
3. Register an app in Microsoft Entra (<https://entra.microsoft.com>, App
   registrations, New registration): name "SEO Fix Kit volumes", supported
   account types "Accounts in any organizational directory and personal
   Microsoft accounts". Under Authentication, add the platform "Mobile and
   desktop applications" with the redirect URI
   `https://login.microsoftonline.com/common/oauth2/nativeclient`, and set
   "Allow public client flows" to Yes. No client secret is needed. Note the
   **Application (client) ID**.
4. Get a refresh token once, signed in as the Microsoft Advertising user. Open
   in a browser:
   ```
   https://login.microsoftonline.com/common/oauth2/v2.0/authorize?client_id=<CLIENT_ID>&response_type=code&redirect_uri=https%3A%2F%2Flogin.microsoftonline.com%2Fcommon%2Foauth2%2Fnativeclient&response_mode=query&scope=https%3A%2F%2Fads.microsoft.com%2Fmsads.manage%20offline_access
   ```
   Copy the `code` from the address you land on, then within a few minutes:
   ```sh
   curl -s https://login.microsoftonline.com/common/oauth2/v2.0/token \
     -d client_id=<CLIENT_ID> \
     -d grant_type=authorization_code -d code=<CODE> \
     -d redirect_uri=https://login.microsoftonline.com/common/oauth2/nativeclient \
     -d scope="https://ads.microsoft.com/msads.manage offline_access"
   ```
   Keep the `refresh_token` from the answer.
5. Set the Worker secrets:
   ```sh
   npx cf workers secrets update MSADS_DEVELOPER_TOKEN --worker seo-fix-kit --text <developer token>
   npx cf workers secrets update MSADS_CLIENT_ID --worker seo-fix-kit --text <application id>
   npx cf workers secrets update MSADS_REFRESH_TOKEN --worker seo-fix-kit --text <refresh token>
   npx cf workers secrets update MSADS_CUSTOMER_ID --worker seo-fix-kit --text <customer id>
   npx cf workers secrets update MSADS_ACCOUNT_ID --worker seo-fix-kit --text <account id>
   ```
   Optional: `KEYWORD_VOLUME_COUNTRY` (default `US`) for sites on `.com`;
   `MSADS_CLIENT_SECRET` only if you registered a Web app with a secret
   instead; `MSADS_TENANT` if the app is single-tenant.

Microsoft replaces the refresh token on every use. The newest one is kept in
D1, sealed with `FIX_APPLY_ENCRYPTION_KEY` (already set for CMS fixes); without
that key the seed secret is used each time and expires after 90 days. Setting
a new `MSADS_REFRESH_TOKEN` replaces the saved one.

## Later: Google Ads Keyword Planner (optional)

Exact-ish Google numbers replace the estimate when this is on. Google retired
developer tokens on 9 September 2026, so access comes from the Google Cloud
project that owns `GOOGLE_ADS_CLIENT_ID`: enable the Google Ads API there and
apply for **Explorer** or Basic access on its API overview page (Test access
returns no real data). Then set `GOOGLE_ADS_CUSTOMER_ID`,
`GOOGLE_ADS_LOGIN_CUSTOMER_ID` (the manager account, if any),
`GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_REFRESH_TOKEN`
(scope `https://www.googleapis.com/auth/adwords`) and finally
`KEYWORD_PLANNER_ENABLED=true`. `GOOGLE_ADS_API_VERSION` defaults to `v26`;
raise it when Google sunsets that version.

## Later: DataForSEO (optional, pay per call)

On whenever `DATAFORSEO_LOGIN` and `DATAFORSEO_PASSWORD` are set (the same keys
as rank tracking and research), unless `KEYWORD_VOLUME_DATAFORSEO=false`.
`keywords_data/google_ads/search_volume/live` costs about $0.075 per call of up
to 1,000 keywords, taken from the owner's monthly data allowance and the daily
spend ceiling (vendor `dataforseo-volume`). Answers are cached for 30 days per
market, so a keyword is bought at most once a month. Keywords Google Ads would
reject (over 80 characters, over 10 words, or with symbols such as `?`, `(` or
`,`) are never sent; they are cached empty so they aren't tried again for 30
days. A task error (any status other than 20000) is refunded to the allowance;
a timeout is not, because DataForSEO may already have billed it.

## Long-run trends

Every monthly volume a provider returns is also kept in `keyword_volume_months`
(provider, market, keyword, month), which is never pruned. We ask Google Ads for
its last 47 complete months (falling back to its default 12 if it refuses the
range) and Bing for 24, so over time we hold more history than either API still
gives out. Each keyword's line uses one provider only, so counts on different
scales never mix in one series: the first of Google Ads, DataForSEO, Bing that
holds at least 12 months, else the one with the most months. Each line says which
source it came from (`series[].source`).

The report's "How demand for your keywords moves" panel (and
`GET /api/reports/:id/keyword-trends`, `GET /v1/audits/:id/keyword-trends`, MCP
`get_keyword_trends`) charts up to 5 of the site's tracked keywords:

- Search interest, scaled 0-100 against the busiest month of the chosen
  keywords, the way Google Trends does; switch to "Your position" to see the
  site's average Google position that month from stored rank checks.
- 2 years, 5 years or all stored months.
- Year-on-year change (last 3 stored months against the same months a year
  earlier) and the busiest calendar month once every month has data.

It reads only stored rows, so it costs nothing to open.

## Later: Google Trends API (alpha, optional)

Apply at <https://developers.google.com/search/apis/trends>. The request
format is shared only with accepted testers, so there is no client yet; Bing's
monthly history covers seasonality until then.

## Keyword ideas

When the Google Ads provider is on (`KEYWORD_PLANNER_ENABLED=true` plus the
`GOOGLE_ADS_*` secrets), paid audits also ask Keyword Planner
`generateKeywordIdeas`, seeded with the site's URL and its 10 busiest
keywords. Ideas the site already has are dropped; the rest are sorted by
average monthly Google searches with competition and the top-of-page bid.
Caps per audit: Fix Pack 25, Pro 50, Agency Workspace 100. One API call per
audit, free. Teaser reports show only how many ideas there are and their
combined searches. Accounts with no ad spend may get rounded volumes from
Google; the numbers are still Google's own.
