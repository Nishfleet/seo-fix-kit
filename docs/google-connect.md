# Search Console and GA4 connection

Paid owners connect Google once on **Sites**. Every audit after that (including
weekly scheduled ones) pulls, for the audited host:

- Search Console: query + page rows and page totals for the last 28 days and the
  28 days before (ending 3 days ago, Google's data lag).
- GA4: organic-search landing pages (`sessionDefaultChannelGroup = Organic Search`)
  with sessions, key events and revenue, filtered to the audited host.

- Search Console opportunity reports (`shared/search-opportunities.js`, adapted
  from the MIT google-search-console skill in github.com/Illyism/seo-skills):
  striking-distance pages (non-brand, positions 5 to 20), CTR leaks against
  position floors (top 8, 200+ impressions), breakout and 5+ word fan-out
  queries versus the previous 28 days, cannibalization over 90 days, pages that
  lost all impressions, crawled pages with no impressions, sitemap problems, and
  live URL Inspection on up to 15 priority pages (audited URL, vanished pages,
  converting pages, top pages). Google's URL Inspection quota is 2,000 a day
  per property, so a weekly audit uses under 1%. Each finding becomes a repair
  item and a brief section. When keyword rows come from Search Console, these
  replace the keyword audit's coarser low-CTR, page-two and cannibalization
  repairs; pasted CSV rows keep them.

The repair plan is then ordered by severity, then by key events, revenue, clicks
and impressions on the pages each fix touches (`shared/search-data.js`). Pasted
CSV rows still work and win over Search Console rows for the keyword checks.

## How it is built

- OAuth 2.0 authorization code flow with PKCE (S256) against Google's documented
  endpoints, `access_type=offline`, scopes `openid email webmasters.readonly
  analytics.readonly`. No OAuth library: Arctic (used in the stale #431) is
  marked unsupported on npm.
- The state, PKCE verifier and owner travel in an AES-GCM sealed, HttpOnly,
  `SameSite=Lax` cookie scoped to `/api/google/callback` for 10 minutes. The
  session cookie is `SameSite=Strict`, so Google's redirect cannot carry it.
- The refresh token is sealed with AES-GCM under a key derived (HKDF) from
  `GOOGLE_TOKEN_KEY`, with the owner's email as associated data. Access tokens
  are never stored. `invalid_grant` marks the connection "needs reconnect".
- Disconnect and account deletion revoke the token at Google and delete
  `google_connections` and `google_site_links`.
- Gate: `hasPaidFixPack` (the `paid_owners` view) at connect, at callback and on
  every audit, so a refund stops the pulls.

## Last 24 hours (fresh data)

Search Console's period comparisons use `dataState: "final"`, which lags two to
three days. Each audit also asks for the last 10 days by `hour` with
`dataState: "hourly_all"` (the API's hourly data; the newest hours are partial)
and for yesterday's and the same weekday's clicks by page with `dataState:
"all"`. `shared/search-pulse.js` turns that into `searchPerformance.pulse`:
clicks and impressions for the latest 24 hours against the same hours a week
earlier, and the pages that gained or lost 3+ clicks. Days are Pacific time, as
in Search Console. A property without hourly data simply has no pulse.

## Clicks over 24 hours, 7 days, 30 days, 12 months and all history

The report's Search Console block switches between five periods, each against
the period just before it: the last 24 hours (hourly data, above), 7 days, 30
days, 12 months, and all history. The daily periods end yesterday (Pacific) and
come from one `["date"]` query with `dataState: "all"` covering Google's full
16 months (486 days), plus `["page"]` queries for the 7- and 30-day windows and
the windows before them, which list the pages that gained or lost 3+ clicks.
12 months and all history also show clicks by month.

Google drops data older than 16 months, so each audit saves the daily clicks
and impressions in D1 (`search_history`, migration 0129, keyed by owner and
Search Console property). Only days that changed are written. Saved days
older than Google's window are kept, so all history keeps growing for as long
as the site is audited at least once every 16 months (weekly monitoring does
that). When the period before reaches back past the first day we have (12 months, until two years of days are saved), the report compares clicks per day and says so. Disconnecting Google or deleting the account deletes
the saved history.

## Owner setup (Google Cloud)

1. In Google Cloud console, pick or create a project for SEO Fix Kit.
2. APIs & Services, Library: enable **Google Search Console API**, **Google
   Analytics Admin API** and **Google Analytics Data API**.
3. Google Auth Platform, Branding: app name "SEO Fix Kit", support email, logo,
   home page `https://seofixkit.com`, privacy policy
   `https://seofixkit.com/privacy`, terms `https://seofixkit.com/terms`,
   authorized domain `seofixkit.com`.
4. Audience: External. While in Testing, add your own Google account as a test
   user (Testing refresh tokens expire after 7 days).
5. Data Access: add `openid`, `.../auth/userinfo.email`,
   `.../auth/webmasters.readonly`, `.../auth/analytics.readonly`.
6. Clients, Create client, Web application. Authorized redirect URI:
   `https://seofixkit.com/api/google/callback` (add a preview origin's
   `/api/google/callback` too if you test there).
7. Set the Worker secrets:
   ```sh
   npx cf workers secrets update GOOGLE_OAUTH_CLIENT_ID --worker seo-fix-kit --text <client id>
   npx cf workers secrets update GOOGLE_OAUTH_CLIENT_SECRET --worker seo-fix-kit --text <client secret>
   npx cf workers secrets update GOOGLE_TOKEN_KEY --worker seo-fix-kit --text "$(openssl rand -base64 32)"
   ```
   To change `GOOGLE_TOKEN_KEY`, first copy the current value to
   `GOOGLE_TOKEN_KEY_PREVIOUS`, then set the new key. Saved Google tokens still
   open with the previous key and are re-sealed with the new one on their next
   use. A key change without the previous key raises the "GOOGLE_TOKEN_KEY"
   ops alert and marks no connection broken.
8. Publish the app and submit it for verification. Both Google scopes are
   "sensitive" (not "restricted"), so Google reviews the consent screen, a short
   demo video and why each scope is needed; no third-party security assessment.

Until the three secrets are set, the Sites card is hidden and the routes answer
503, so merging changes nothing live.

## Optional sitemap submits

Off until `GOOGLE_SITEMAP_SCOPE_READY=true`. When it's on, the Google card
offers **Allow sitemap submits**. That asks the customer for the
`https://www.googleapis.com/auth/webmasters` scope, which is edit access to Search
Console. `gsc_submit_sitemap` and `POST /v1/search-console/sitemaps` then work
for customers who allowed it. While it's off, those two answer 409
`GOOGLE_SITEMAP_SCOPE` and the help article says it isn't switched on.

To switch it on:

1. Google Auth Platform, Data Access: add `.../auth/webmasters`.
2. Resubmit for verification and explain that it's only used, on request, to
   submit the customer's own sitemap. Update the demo video to show the
   opt-in.
3. Once Google approves it:
   ```sh
   npx cf workers secrets update GOOGLE_SITEMAP_SCOPE_READY --worker seo-fix-kit --text true
   ```

## When a connection breaks

A revoked or expired Google sign-in, Bing API key or Microsoft Advertising sign-in
marks the connection `needs_reconnect`. A scheduled job (`runConnectionAlerts`) then
sends paying owners one email and a `connection.broken` webhook, which also posts to
Slack, Teams, Discord and Google Chat channels. The alert explains that audits, alerts
and scheduled client reports will lack that data until the owner reconnects. It fires
once for each break: `broken_alerted_at` (migration 0143) is compared with the
connection's `updated_at`, so a reconnect followed by a later break alerts again.

## Search types

`POST /v1/search-console/query` and the MCP `gsc_query` tool accept `webMultimodal` as
well as the classic types. It covers Google Lens, Circle to Search and image uploads,
and has no query text. They also accept the `brandedClassification` dimension, for
Google's own branded and non-branded split.
