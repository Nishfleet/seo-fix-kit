# Local depth

Runs inside each paid audit when the site has local details (entered, or from a connected Google Business Profile).
Built in `shared/local-depth.js` (pure rules), `worker/lib/local-depth.js` (snapshots, local AI answers),
`worker/lib/review-replies.js` + `worker/routes/review-replies.js` (review replies), panel
`src/pages/report/LocalDepthPanel.jsx`.

- **Ask Maps readiness**: scores the Business Profile on what Gemini in Maps answers from: description length,
  extra categories, services, hours, attributes, recent photos, an Update in the last 30 days, and answered
  reviews, plus the Message button (WhatsApp `url_whatsapp` or text `url_text_messaging` attribute) and, for
  categories that take bookings or orders, Book and Order links. Needs the Business Profile connection (reads
  attributes, media, localPosts and Place Actions `placeActionLinks`).
- **Profile action links** (`shared/profile-actions.js`): findings for no Message button, a message link that isn't
  wa.me or sms:, no Book/Order link of the owner's own (category-based), a preferred link Google added
  (`providerType` AGGREGATOR_3P), and no menu link for food businesses. The editor's "Message and menu links" field
  PATCHes URL attributes; "Book or order link" creates or patches a preferred MERCHANT place action link, and undo
  deletes or restores it. Owner step: enable the My Business Place Actions API in the OAuth client's GCP project.
- **Share of local voice**: from the Maps rank grid, how often you are top 3, the top competitor per keyword and
  who leads at each point. Compared with the previous run (table `local_snapshots`, last 12 kept per site).
- **Same address**: other Maps listings on the same street address (one extra Maps places lookup, $0.003,
  cached 6 days, inside the plan's data allowance), flagged harder when they share your category.
- **Local AI answers**: asks the cheapest configured AI engine "Who are the best {keyword} in {city}?" for 1 to 3
  keywords by plan, and records whether you and the grid's leaders are named. Charged to the plan allowance.
- **Profile edit watch**: compares the profile's name, phone, website, address, category and hours with the last
  run, and reads Google's own pending updates (`getGoogleUpdated`) when the profile is connected.
- **Review gating**: every audit scans page text for review requests aimed only at happy customers, rewards for
  reviews, asks for 5-star reviews (Google policy, FTC 16 CFR 465), and asks that tell reviewers to name staff or
  mention keywords, services or places (Google Maps rating-manipulation rule, April 2026; `DIRECTION` patterns).
- **Review replies**: unreplied reviews load live from the Business Profile; the owner drafts replies with AI
  ($0.05 per batch from the plan allowance, `AI_VISIBILITY_ANTHROPIC_API_KEY`), edits, and posts each one.
  Without a connection, a pasted review gets a draft to copy.
- **Service-area businesses**: from the profile's `serviceArea`, flags a customer-location-only listing that shows
  a street address, more than 20 service areas, LocalBusiness markup that shows the address the profile hides or
  lists no `areaServed`, and service areas the site never names.

## LocalBusiness markup vs your business details

Each page keeps its LocalBusiness JSON-LD `telephone` and `address` (street and postcode, up to 3 each) in
`page.localSchema`. The local audit compares them with the business details the owner entered, or the Google listing
when it is connected. A phone is different when its last 9 digits differ (so `+44 113 ...` and `0113 ...` match). An
address is different when its postcode isn't in the entered address (spaces and case ignored; skipped when the
entered address has no postcode), or its house number isn't among the entered address's numbers. A mismatch raises "Your LocalBusiness markup has a different phone or
address from your business" with the page, both values and the corrected fields as a snippet. It reaches the client
report through the local repairs list (`shared/local-seo-audit.js` `schemaNapMismatches`).

Each node is classified by its `name`, never by the page's text. The business name the owner typed and every node
name are compared the same way: lower case, accents folded ("Zürich" matches "Zurich"), letters of any script kept,
"&" or "+" read as "and", a leading "The" and a trailing legal suffix such as Ltd, LLC, GmbH or & Sons dropped (a
one-word brand keeps its "& Sons" or "& Co"). When the typed name ends with the entered town, as Business Profile
titles often do ("Acme Plumbing Leeds", "Acme Plumbing - Leeds"), the brand without the town counts too. Up to 10 own
nodes are kept per page: names with Head Office, Headquarters, HQ, Main Office or Registered Office first, then
shortest names first, so the head office is kept wherever it sits in a graph.

- **Head office**: the bare brand ("Acme Plumbing", "Acme Plumbing Ltd"), the brand plus "Head Office",
  "Headquarters", "HQ", "Main Office" or "Registered Office" (also after a legal suffix: "Acme Plumbing Ltd - Head
  Office"), the brand and one more word ("Smile Dental &
  Hygiene"), the brand plus the entered town ("Acme Plumbing Leeds"), or an unbranded node named "Head Office". The
  towns are the comma parts after the first, read without postcodes and state or province codes, with their endings
  and first word ("12 Park Row, Leeds West Yorkshire LS1 5HD" gives Leeds; "Austin TX 78702" and "Sydney NSW 2000"
  give Austin and Sydney; "Leeds West" is not a town). A comma part that ends in a street or building word (Road,
  Street, House, Court, Estate, Tower and the like) gives no town, so "Unit 4, Bradford Road Trading Estate, Leeds" or
  "1st Floor, York House, Leeds" give only Leeds. A head office is always compared with the business's phone and
  address, whatever the page says, so stale markup next to a moving notice in any language is flagged.
- **One-location sites**: when the brand-named nodes, units and list entries on the site carry at most one address
  besides the entered one (the same address counts once, with or without its postcode), any name that starts with
  the brand ("Acme Plumbing Services", "Acme Plumbing UK", "Acme Plumbing of Leeds", or a business that moved but
  still says "Acme Plumbing Leeds") is the business and is compared. The exception is a node named for its own town,
  a town other than the entered one, at an address other than the entered one: a branch page on a site that marks up
  only that branch. Its town is its `addressLocality` (a name word starting with it counts, so "North Yorkshire"
  matches York, and "City of York" gives York; Chinese, Japanese and Korean names match on their first two
  characters), or the words printed after its street on its page. A node that is also on the home page counts as a
  branch only when its page shows its phone or address, so a business that moved and kept its old markup everywhere is
  still flagged.
- **Branch**: on a site whose markup holds two or more addresses besides the entered one, the brand plus any other
  words ("Acme Plumbing
  York", "Acme Plumbing Leeds South"). A branch is never flagged, whatever its page says. A `subOrganization` or
  `department` node with a name of its own ("York") is a branch too. When a page's graph or a list holds a brand-named
  node that matches the business, its other brand-named nodes (a franchisor's national office, say) are branches,
  unless they are named for the entered town.
- **Anything else** (an unbranded name, another business's name, no name): a node whose address is the business's is
  the head office. Otherwise it is excused only when its address is site-wide: on at least half of the crawled pages
  with text (and at least two), or on the contact page (a footer or contact block). One mention elsewhere doesn't
  excuse it. Only the first 50 distinct such addresses are counted across the pages; any more are still looked up on
  the contact pages, which keeps 1,000-page crawls of directory-style sites near a second.

The postcode test is skipped when the entered address has no postcode, judged by a postcode-shaped token (so a
Japanese "丸の内1-1-1" typed without its 〒 code has none). Eircodes typed with or without the space and Swedish,
Greek or Czech "111 51" codes count; a number after Suite, Unit, Apt, Building, Level or # and a comma part that is only a house number
("Av. Paulista, 1000") don't. A ZIP+4 in the markup matches the entered 5-digit ZIP.

The one accepted miss is a moved branch whose own markup still has its old address. Every case in both directions is in
`test/local-moving-notices.test.mjs`.

Only the page's own LocalBusiness nodes are compared. Nodes nested under `member`, `makesOffer` or `itemReviewed` (a
partner, a supplier, a reviewed shop) are never the business: a page whose only LocalBusiness is one of these gets
"LocalBusiness schema is missing". When a page has no LocalBusiness node of its own, `subOrganization` and
`department` nodes are checked by the same names, unless the Organization or one of them matches the business. A list
(`itemListElement`, a store locator) counts as the brand's own locations only when an entry's name contains the
business name and at least one entry's phone or address is shown on a crawled page, or its `url` is on the audited
site; a partner list with brand-like names stays "missing". Its entries are classified the same way, except that when
the list has a bare-brand or Head Office entry, an entry named for the entered town is a franchisee (a branch), so a
stale head office beside a correct "Acme Plumbing Leeds" franchisee is the one flagged.

## Multi-location brands

When two or more Business Profile listings on the connected account link to the audited site, the report adds a Locations table with one row per listing (up to 200):

- where the listing links (its own page or the homepage),
- whether that page works (crawled pages are reused; up to 25 uncrawled listing pages get one polite status check),
- whether the page shows the listing's phone and street address,
- the location's rating, review count and unanswered reviews (reviews are read for up to 25 extra locations).

Findings: listings that link to the homepage, listings that link to a broken page, location pages whose phone or address don't match, and locations with a low rating or three or more unanswered reviews.

Those same listings also become Google destinations when the site has two or more of them (`reviewRequestKit` in `shared/review-requests.js`): the send form, the API (`destinations`) and the MCP tools show one Google destination per listing, each with its own review link. The report preselects the location furthest behind: biggest review gap against its local leaders (the highest review count among the top 3 rivals in the Maps rank grid), or the fewest reviews when there is no grid leader data. The panel shows the reason in one line and the owner can pick another location. With one listing nothing changes. The form tells the owner to send this to customers of this location, to ask every customer the same way (not only happy ones), and that reviews must come from real customers of that location; Google's review policy check still refuses gating, incentives, star asks and telling people what to write.

## Store locators

A page that loads a store-locator widget (StoreRocket, Stockist, Storemapper, Yext, Bullseye and others, or Google Maps with locator wording) is flagged when its raw HTML links to fewer than two store pages and the sitemap lists fewer than two. The fix is a page per store plus a plain `/locations/` index.

## Business Profile performance

For the listing that matches the audited site, the audit reads the Business Profile Performance API (`businessprofileperformance.googleapis.com`). It uses the `business.manage` scope the Google connection already asks for, and each audit makes two calls:

- daily views (Maps and Search, mobile and desktop), calls, website clicks, direction requests, messages and bookings for the last 56 days, ending 3 days ago because Google's data lags. The report compares the last 28 days with the 28 before.
- monthly search terms that showed the profile over the last three full months. Small counts come back from Google as "fewer than N".

A warning fires when calls, clicks, directions, messages and bookings together fall 30% or more from at least 20. The Business Profile Performance API must be enabled in the Google Cloud project that owns the OAuth client.

## Google posts

On paid plans, the Local depth panel can publish an update to the connected Business Profile listing, either straight away or at a chosen time. Each update has text up to 1,500 characters, an optional button (Learn more, Book, Order online, Buy, Sign up or Call now) and an optional photo URL. The API is `accounts/*/locations/*/localPosts` (Business Profile API v4).

A post can be an update, an offer or an event. Offers and events have a title (up to 58 characters) and a start and end, entered in the business's local time and sent as the post's `event.schedule`. An offer can add a coupon code, a link to redeem online and terms (`offer`), and takes no button. The end must be after the start and after the post goes live. The type and its details are stored in `gbp_posts.topic_json` (migration 0209).

Google has no scheduling of its own, so scheduled posts wait in D1 table `gbp_posts` (migration 0201). The messaging cron lane publishes due posts every 15 minutes and tries each one up to 3 times. A post stuck in "publishing" goes back to the queue after 15 minutes. Text containing a phone number is refused up front, because Google rejects it. Use the Call now button instead.

Repeating posts (`repeat` = `weekly` or `monthly`, optional `repeat_until` day; migration 0221) don't rely on Google's own recurrence: after each copy is posted or finally fails, `queueRepeat` inserts the next copy as a new scheduled row, with offer and event dates shifted by the same step (`nextRepeat` in `shared/gbp-posts.js`). Cancelling the queued copy stops the series. Monthly repeats keep the day of the month, clamped to the month's last day.

## Profile status

Each audit calls the Verifications API (`locations/*:getVoiceOfMerchantState`) for the site's listings (up to 25 plus the primary) and reads `metadata.duplicateLocation`. `shared/gbp-status.js` maps that to live, suspended (`BUSINESS_LOCATION_SUSPENDED`), disabled (`BUSINESS_LOCATION_DISABLED`), guidelines, duplicate (`resolveOwnershipConflict` or `duplicateLocation`), pending verification, waiting on Google or unverified, and adds findings (critical for suspended, disabled, guidelines and unverified). The review-watch cron (Pro daily, Agency hourly) stores the status in D1 `gbp_listing_status` and sends `listing.status_changed` (webhook, chat, push) plus an email when it changes; the first check alerts only on problems. While the primary listing is suspended or disabled, due posts move back a day and automatic review replies are skipped. Needs the My Business Verifications API enabled in the OAuth client's Google Cloud project.

## Review alerts and automatic replies

On Pro and Agency Workspace, a connected Business Profile listing is watched for new reviews: once an hour on Agency Workspace and once a day on Pro. Watching starts when the reviews section first loads, set to alerts only. The first check only records the reviews already there, so old reviews never trigger an alert.

Each 1 or 2 star review that comes in sends an audit email (unless the owner stopped audit emails), a push alert and the `review.low_star` webhook, which chat URLs get by default. The owner can switch the watch off, or opt in to automatic replies to new 4 and 5 star reviews. Replies are written by the same review reply writer and count against the plan's monthly AI allowance. At most 20 are posted per site per day. Every automatic reply is logged in D1 table `review_auto_replies` and listed under the setting, where Remove reply deletes it from Google. Low-star reviews are never answered automatically. If Google rejects an automatic reply, the watch switches back to alerts and the owner gets an audit email, a push alert and the `review.reply_rejected` webhook (chat URLs get it by default), linking to the report's reviews section so they can rewrite it and turn automatic replies back on.

Settings live in D1 table `review_watch` (migration 0206), which also keeps the last 300 review ids seen. The monitoring cron lane runs `runReviewWatch` every 15 minutes and checks up to 10 due sites per run.

## Editing the Business Profile

On paid plans, the Local depth panel edits the connected listing directly through the Business Information API (`locations.patch` with an `updateMask`): the description, the website, the opening hours, holiday hours (`specialHours`, merged by date so dates you leave out keep their hours), yes-or-no attributes (`locations.updateAttributes` with an `attributeMask`, offered from `attributes.list` for the location's category), the primary category, the free-form services, and new photos (v4 `media`, from an https address). The current primary category moves to the additional categories. Structured services stay as they are.

Public holidays come from `shared/public-holidays.js`: a bundled table for 15 countries (US, CA, GB, IE, AU, NZ, IN, DE, FR, ES, IT, NL, BR, MX and ZA) built from fixed dates, Easter offsets and nth-weekday rules, with Diwali dated to 2028. The listing's `storefrontAddress.regionCode` picks the country; any other country gets Christmas and New Year's Day. The audit flags each holiday in the next 21 days that has no special hours, and the holiday hours editor offers the next 60 days' holidays as one-tap dates.

Each change shows a before and after preview first. One change can go to every location on the account whose website is this site, up to 50 at a time. Every change is logged in D1 table `gbp_edits` (migration 0208) with the previous value, and Undo sends that value back (for a photo, it deletes the photo).

The log shows each edit's state: sent, under Google's review (the field is in `getGoogleUpdated`'s `pendingMask`), live (the listing now shows the new value), or changed on Google (Google shows something else, which usually means it rejected or overrode the edit). When Google has changed a field itself (`metadata.hasGoogleUpdated`), the panel shows both versions with "Keep mine", which sends your value again, and "Take Google's", which saves Google's value as yours. Both are logged and can be undone.

Help articles for owners: the Local businesses category in `shared/help-articles.js` (`maps-rankings`, `business-profile`, `get-reviews`), linked from the panels.

## Agents and the API

Every local action is also on `/v1` with an API key, under `/v1/audits/{audit_id}/`: `local-grid`, `gbp-performance`, `reviews`, `review-drafts`, `reviews/{review_id}/reply`, `review-watch`, `gbp-posts`, `gbp-edits` (with `preview`, `apply` and `{edit_id}/undo`), `review-requests` (with `cancel`) and `review-sources` (with `{source}` to remove). They share the `/api/reports/:id/...` handlers through `worker/routes/local-report.js`, which accepts either a session or an API key and resolves an audit id to its report.

The MCP tools are `get_local_grid`, `get_reviews`, `draft_review_replies`, `get_review_topics`, `run_review_topics`, `post_review_reply`, `schedule_gbp_post`, `get_gbp_edit_preview`, `apply_gbp_edit`, `undo_gbp_edit`, `get_review_requests`, `send_review_requests` and `set_review_source`; `get_reviews` also returns the other review sites. The Zapier app and n8n node have a Send Review Requests action (with an optional review site), so a finished sale or job can ask for a review. Posting, publishing and applying need `confirm: true`. `apply_gbp_edit` takes `expected_before` (location name to the preview's before text); a location that changed since comes back with status `changed` and nothing is sent. The `seofixkit-local-seo` skill tells agents the workflow.

## Sending review requests

Pro and Agency Workspace owners can send the review request for them from the report's review panel. Paste a customer list (name plus email or mobile, or a CSV export) and pick email or text message. Emails go from the owner's connected Gmail or Outlook (the same mailbox as link outreach); texts go through the owner's own Twilio account (Account SID, Auth Token and a sending number, checked against Twilio and stored sealed), so Twilio bills them per message and we pay nothing.

The messaging cron lane (`runReviewRequests`) sends up to 100 emails and 200 texts per owner a day, and one optional reminder 3, 5, 7 or 10 days later if the link wasn't opened. Every message carries a tracked link (`/rv/{token}`, which logs the click and redirects only to a known review form: Google, `facebook.com/{page}/reviews`, `trustpilot.com/evaluate/{domain}` or `tripadvisor.com/UserReviewEdit-d{id}`, checked by `reviewTarget`) and, for email, an opt-out page (`/email/review-unsubscribe/{token}`). Texts end with "Reply STOP to opt out", which Twilio enforces. Anyone who opted out is skipped, and nobody is asked again for the same site within 90 days. Templates go through the same review policy check as the copy-paste templates (no gating, rewards or 5-star asks). Tables: `review_requests`, `review_request_settings`, `review_request_optouts`, `sms_connections`.

Each send picks a `destination`: `google` (from the report's Business Profile or Maps place id, and with several listings linked to the site the recommended Google location unless another `google:<location>` destination is chosen), or any linked review source (`reviewDestinations` in `worker/lib/review-request-send.js`). In the multi-location case the state response includes `defaultDestination` and a one-line `reason`, and `destination: "google"` still picks the recommended location for older callers. Saved templates are retargeted to the chosen site's link and name (`retargetText`). The panel shows for every paid report that has at least one destination, so a store with only Trustpilot linked can still send asks. Yelp stays out: its terms ban asking for reviews.

## Reviews on other sites

Pro and Agency Workspace owners can add their Facebook Page, Tripadvisor listing and Trustpilot page under "Reply to reviews", or, on reports without local details (most online stores), in a standalone "Reviews on other sites" section. Each is read once a day by the review watch cron (`checkOtherSources` in `worker/lib/review-watch.js`, reading through `worker/lib/review-sources.js`): rating, review count (kept as history for a reviews-a-month pace) and the latest reviews. A new 1 or 2 star review sends the same `review.low_star` alert as Google, with `source` set to `facebook`, `tripadvisor` or `trustpilot`. The first read of a source never alerts. These reads run on their own daily pass, keyed on `review_sources.checked_at`, whatever the Google alert mode: setting "New review alerts" to Off stops the alerts but the ratings and history keep updating.

Neither queue can stall on skipped sites. The Google watch orders by `review_watch.due_at` (migration 0216): a check sets it to the next interval for the owner's plan, a site whose owner has no Pro or Agency plan is pushed a day out, and a site not due yet is pushed to its due time. The other-sites pass stamps `checked_at` on lapsed owners' sites and on sources whose vendor key isn't set.

Google moderates replies (`reviewReply.reviewReplyState`: PENDING, APPROVED, REJECTED, with `policyViolation` on rejected ones). A rejected reply counts as unanswered again and shows Google's reason; pending replies count as answered and are reported as `waiting`. When an automatic reply comes back rejected, its log row is marked `rejected` and the site's mode drops from `auto_positive` to `alerts`, and the owner is alerted once (`review.reply_rejected`) when the mode actually changes.

- **Facebook:** the owner signs in with Facebook (`pages_show_list`, `pages_read_engagement`, `pages_read_user_content`, `pages_manage_engagement`) and picks a Page they manage. Page tokens are sealed. Negative recommendations count as 1 star, positive as 5. Needs `META_APP_ID` and `META_APP_SECRET`, and Meta app review for `pages_read_user_content` and `pages_manage_engagement` (an owner step).
- **Tripadvisor:** the owner pastes the listing address; we read the location id from `-d12345-`. Uses the Content API with `TRIPADVISOR_API_KEY` (5,000 free calls a month), two calls per site a day, capped by `TRIPADVISOR_DAILY_CALLS` (default 150).
- **Trustpilot:** found from the site's domain with the public Business Units API and `TRUSTPILOT_API_KEY`, capped by `TRUSTPILOT_DAILY_CALLS` (default 500).
- **Yelp** is not built: its API is a paid plan, which is the owner's call.

Each source stays hidden until its keys are set. Tables: `review_sources` (with the latest 25 reviews in `reviews_json`), `review_source_calls`, `meta_connections`.

### Replying to Facebook and Trustpilot reviews

Each source's latest reviews show under it with **Draft a reply** (the same AI drafter as Google) and **Post on Facebook/Trustpilot** (`POST /api/reports/:id/review-sources/reply`, `/v1/audits/:id/review-sources/reply`, MCP `post_review_reply` with `source`). Only reviews from the latest read can be answered; posted replies are kept in `review_source_replies` and shown under the review.

- **Facebook:** posts the Page's comment on the recommendation's story (`POST /{story-id}/comments` with the Page token). A permission error asks the owner to reconnect and allow replies.
- **Trustpilot:** the owner signs in with Trustpilot once (business-user OAuth, `/api/review-sources/trustpilot/connect` and `/callback`); tokens are sealed in `trustpilot_connections` and refreshed when they run out. Replies go to `POST /v1/private/reviews/{id}/reply`. Owner step: set `TRUSTPILOT_API_SECRET` and add `https://seofixkit.com/api/review-sources/trustpilot/callback` as the app's redirect URL. Without the secret the sign-in button stays hidden.
- **Tripadvisor** only takes owner replies on its own site (Management Center), so we link there instead.

## Review themes

`shared/review-themes.js` and `worker/lib/review-themes.js`: on demand (Run in the report's local section, `POST /api/reports/:id/review-themes`, `/v1/audits/:id/review-themes`, MCP `run_review_topics`; `get_review_topics` reads the last run). Reads up to 150 of the owner's Google reviews from the Business Profile API and up to 40 reviews for each of the top 3 rank-grid rivals from Serper's reviews endpoint (by `cid`, two pages at the Maps call price). One Claude call tags each review with themes and polarity (10 fixed themes). The result compares the share of reviews praising or complaining about each theme against the rivals' average, and flags at most 3 complaint themes at 8% or more of reviews and at least twice the rivals' rate. It costs `REVIEW_THEMES_COST_USD` from the monthly AI and data allowance, plus the rival review calls. Stored in `review_themes` (migration 0219); the latest run is shown, marked stale after 7 days. Fixes never suggest what customers should write (Google's April 2026 review rule). Client side: `reportInsights` passes the latest run to the white-label report, PDF and portal, and the scheduled email reads it too; `reportReviewThemes` shows it only when it is under `REVIEW_THEMES_REPORT_DAYS` (45) old, with up to 6 topics and one praise and one complaint quote, and `reviewThemesHeadline` picks the email line (the top complaint at 5% or more and 3 or more reviews, else the top praise). `GET /v1/looker/review-themes` gives one row per run and topic (shares 0 to 1) for the Looker **Review topics by check** dataset; `reviewThemeRows` builds those rows and the BigQuery `review_themes` table (own cursor, insert key host + checked_at + theme, 100 runs per export).

BigQuery: `worker/lib/bigquery.js` exports `local_snapshots` to a `local` table (one row per site, check and Maps keyword, insert key host + keyword + checked_at, up to 100 checks per run, own `local` cursor). Rows come from `localSnapshotRows` in `shared/local-depth.js`, which `/v1/looker/local` also uses.

Business Profile history: `localDepthForAudit` stores `performanceSnapshot(listing.performance)` (28-day totals + `through`) in `local_snapshots.profile_json.performance` on every local check. `profilePerformanceRow` (`shared/gbp-performance.js`) turns it into one row per check for `GET /v1/looker/business-profile` (Looker **Business Profile calls, clicks and views by check**) and the BigQuery `business_profile` table (same cursor as `local`, insert key host + checked_at). Checks before this change have no row. `KEEP_SNAPSHOTS` (60) local checks are kept per site, about a year of weekly checks; BigQuery keeps everything once exported.
