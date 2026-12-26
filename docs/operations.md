# Operations: incidents, secrets and support

## When something breaks

Check these first, in this order:

1. `https://seofixkit.com/api/health`: `ok`, `browserRun`, `waitlistDb` and `emailNotifications` should all be `true`. `build.sha` is the commit serving and `build.versionId` the Cloudflare Worker version (see Rollback).
2. `https://seofixkit.com/status` for the live check of each part.
3. Cloudflare dashboard, Workers & Pages, `seo-fix-kit`, Logs (live tail) for the failing route.
4. The `server_errors` table: `npx cf d1 query 887316c4-ca9d-4068-a7fa-1f530b479437 --sql "SELECT created_at, method, path, message FROM server_errors ORDER BY created_at DESC LIMIT 20"`.

| Symptom | Likely cause | What to do |
| --- | --- | --- |
| Site down or 500 everywhere | Bad deploy | A deploy whose smoke fails rolls itself back. If it got past the smoke, roll back by hand: Runbooks, Rollback. Then revert the PR on GitHub. |
| Free check says browsers are busy for more than 10 minutes | Browser Rendering limit reached, or a stuck crawl | Check Browser Rendering usage in Cloudflare. Pause large crawls by setting `SEOFIXKIT_LARGE_CRAWL_WORKERS_ENABLED=false`. |
| Audits queued for more than 30 minutes (urgent alert email) | Queue consumer failing | Check the `AUDIT_QUEUE` consumer logs. Stale jobs are retried and failed automatically within 2 hours. |
| Checkout button errors | Dodo key, product id or Dodo outage | Check [Dodo status](https://status.dodopayments.com) and the `DODO_SEOFIXKIT_*` secrets. Test mode vs live mode is `DODO_SEOFIXKIT_ENVIRONMENT`. |
| "Dodo charges … for a Fix Pack, but the site advertises …" or "early-bird Fix Pack price ends" alert | The Dodo Fix Pack price was not changed on the day the early-bird ends (13 Jan 2027 for a 14 Dec launch), or was changed early | In Dodo, set the Fix Pack product to the price the alert names. The early-bird badge on /pricing and in reports shows only while Dodo still charges $99. |
| Paid but nothing unlocked | Webhook not delivered or rejected | Dodo dashboard, Webhooks: resend the event. Errors are counted in the daily digest. |
| Emails not arriving | Sender domain auth or binding | Cloudflare Email Service logs. Check SPF, DKIM and DMARC on seofixkit.com in Cloudflare DNS. |
| Database wrong after a bad change | Bad migration or bulk update | `docs/restore-runbook.md` (D1 Time Travel, last 30 days). |
| Google connect fails for everyone | OAuth client or verification | Google Cloud console, OAuth consent screen status; `GOOGLE_OAUTH_*` secrets. |
| "API p95 over budget" alert email | Slow D1 queries, a slow upstream, or a slow deploy | Every API response has a `Server-Timing` header (`total`, `db`). Hourly p95 per route: `npx cf d1 query 887316c4-ca9d-4068-a7fa-1f530b479437 --sql "SELECT hour, route, count, total_ms / count AS avg_ms FROM api_latency ORDER BY hour DESC, count DESC LIMIT 40"`. Budgets live in `LATENCY_BUDGETS` (`worker/lib/performance.js`). |
| "Free tool ... checks failed in the last hour" alert, or "Free SEO tools" / "Page checks" down on `/status` | The DNS-over-HTTPS resolver failing (every check reads as a private address), a blocked egress, or Browser Rendering down | Every free check and live tool run logs one `tool_outcome` JSON line (tool, outcome, duration, host hash). Counts per 10 minutes: `npx cf d1 query 887316c4-ca9d-4068-a7fa-1f530b479437 --sql "SELECT bucket, tool, outcome, count FROM tool_outcomes ORDER BY bucket DESC LIMIT 40"`. The admin page shows the last 24 hours per tool. |

### Error and maintenance pages

A person who loads a page (a `GET` or `HEAD` whose `Accept` prefers HTML) when
the Worker hits an unhandled error sees a 500 page in the site's look with Try
again, the homepage, `/status` and a reference to quote to support. The
reference is the Cloudflare ray id (`x-request-id` on the response); find it in
Workers Logs, where the `Unhandled error on ... (ref ...)` line carries it.
APIs and machine routes (`/api/`, `/v1/`, `/admin/`, `/mcp`, `/oauth/token`,
`/oauth/register`, `/.well-known/`, `/ask`, `/a2a`, `/agent-desk/`, webhooks
and any path ending in a file extension) keep the JSON error. The list lives
in `worker/lib/error-pages.js`.

**Maintenance mode.** Off by default. Turn it on with
`npx cf workers secrets update MAINTENANCE_MODE --worker seo-fix-kit --text true`
and off by setting it to `false` (read on every request, no deploy).
Optional `MAINTENANCE_RETRY_AFTER` sets the `Retry-After` seconds (30 to
86400, default 600); the page turns it into "about N minutes" and reloads
itself after that long. While it is on:

- pages answer `503` with the maintenance page;
- APIs, MCP and webhooks answer `503` JSON `{"error": "...", "code": "MAINTENANCE"}`
  with `Retry-After`. Dodo and Shopify retry webhooks that fail, so nothing is
  lost if maintenance is shorter than their retry window;
- `/status`, `/status/feed.xml`, `/api/status`, `/api/health`, `/robots.txt`
  and static files (`/assets/`, `/fonts/`, `/tokens.css`, `/rum.js` and so on)
  stay up. Cron jobs and queue consumers keep running; pause them separately
  if the maintenance needs them stopped.
- operator routes stay up too: `/beta/admin` and every `/admin/*` route (each
  still needs the admin token or session), `/api/deep-health`, and
  `/api/ops/*` (still needs `SYNTHETIC_CHECK_TOKEN`), so the founder can see
  orders and support during the outage. `/api/health` says
  `"maintenance": true`;
- a deploy during maintenance is not rolled back for it: the deploy smoke
  still checks `/api/health`, `/api/deep-health` and that `/admin/summary`
  refuses a request without a token, and skips `/check` and `/mcp`, which
  answer `503` on purpose, while `/api/health` reports maintenance.

After any outage longer than 15 minutes: check the `/status` history shows
it, email affected paying customers, and write three lines here under "Past
incidents": what broke, why, and what stops it happening again.

## Runbooks

Each one: confirm, contain, tell people, then fix. Write it up under "Past
incidents" afterwards.

### Rollback (bad deploy)

Automatic: the CI `deploy` job records the serving Worker version before it
deploys. The deploy smoke (`node server/smoke-production.mjs deploy`) then
needs `/api/health` to serve `build.sha` equal to the commit just deployed
(`SMOKE_EXPECTED_SHA`, retried for about a minute), plus the health, page,
MCP and admin checks. A failure rolls back to the recorded version, and
`node server/smoke-production.mjs rollback` fails the job unless
`build.versionId` is that version again. The commit stays on main.

By hand, when a bad build got past the smoke:

1. Confirm: `curl -s https://seofixkit.com/api/health | jq .build` shows the
   bad `sha`. Find the version to go back to:
   `npx cf workers deployments list --worker seo-fix-kit` (the deploy job's
   summary also shows the version it replaced).
2. Contain: `npx cf workers deployments create --worker seo-fix-kit --strategy percentage --versions '[{"version_id":"<id>","percentage":100}]'`
   (the same command CI runs), or Cloudflare, Workers, `seo-fix-kit`,
   Deployments.
3. Verify: `SMOKE_EXPECTED_VERSION_ID=<id> node server/smoke-production.mjs rollback`
   must print `ok`, then `node server/smoke-production.mjs deploy` with
   `SMOKE_EXPECTED_SHA` set to that version's commit.
4. Fix main: revert the bad PR (through the merge queue) before anything else
   merges, or the next deploy ships the bad commit again. A rollback never
   touches D1; migrations are expand-only (see Migrations), so the older
   Worker runs on the newer schema.

Rehearsal: the `rollback-rehearsal` workflow (Actions tab, run by hand in a
quiet hour) runs steps 1 to 3 against production. It sends all traffic to the
version before the serving one, checks `/api/health` serves it, then always
returns to the version that was serving and checks that too. It shares the
`deploy-production` concurrency group, so it never overlaps a deploy. The
version picking is tested in `test/rollback-target.test.mjs`. Log each run's
date and timings here.

### Stop changes to customers' sites (bad fix or a platform misbehaving)

One switch stops every write to customer sites, with no deploy. It covers CMS fixes, Autopilot, GitHub and GitLab fix pull requests, and Google Business Profile edits, posts and review replies (manual and automatic; platform name `google-business`). Scheduled posts stay scheduled while paused and go out on the first run after. Undo and revert-all keep working while writes are stopped. It's stored in D1 (`fix_apply_controls`) and checked on every apply.

1. Read the current settings: `GET /admin/fix-apply-controls` with the admin token. The answer lists the platform and fix-kind names.
2. Stop everything: `PUT /admin/fix-apply-controls` with `{"paused": true, "reason": "Short note customers will see"}`.
   - Stop one platform only: `{"pausedProviders": ["shopify"]}`.
   - Customers get "Changes … are paused for a short while, so nothing was changed. Undo still works." Autopilot records the run as paused and tries again on its next run.
3. Switch back on: `PUT` with `{}`. Each `PUT` replaces the whole setting, and the admin audit log records who saved what.

Staged rollout of a new or changed fix kind: `PUT` with `{"rollouts": {"jsonLd": {"sites": ["example.com"], "percent": 5}}}`.
- That kind then reaches the listed sites, plus a fixed 5% of all others. Each site's share is decided by a hash of the kind and the site, so the same sites stay in as the percentage grows.
- An apply that includes a held kind is refused with `FIX_KIND_NOT_RELEASED` and the kinds named. Autopilot leaves held kinds out.
- Raise `percent` step by step to 100, then remove the entry.

If the saved setting can't be read, writes stay stopped until it's saved again.

### Dodo outage (checkout or webhooks failing)

1. Confirm: [Dodo status](https://status.dodopayments.com) (also in the
   digest and on `/status` under "Providers we depend on"), the
   `webhook-errors` alert, the "Dodo webhook unlocks within 5 minutes" SLO
   burn alert.
2. Contain: nothing to switch off. Checkout fails closed (no payment, no
   unlock); paid-but-locked buyers are the risk. Payment reconciliation
   (`worker/lib/payment-reconcile.js`) covers lost webhooks: every 15 minutes
   it asks Dodo about checkouts open for 10 minutes to 48 hours, and the
   checkout return page asks at once. A confirmed payment goes through the
   webhook's own fulfilment path under the ledger id `reconcile:<payment_id>`.
   The `payment-reconciled` alert means an order was unlocked this way; the
   `webhook-rejected` alert means 3 or more webhooks failed their signature
   in an hour (check `DODO_SEOFIXKIT_WEBHOOK_SECRET`; counts by reason are in
   `dodo_webhook_rejections`). The "finish your checkout" email is held for
   any order that reconciliation has not found unpaid in the last 90 minutes.
3. When Dodo recovers: Dodo dashboard, Webhooks, resend every failed event
   from the window. Then
   `SELECT webhook_id, status, error FROM dodo_webhook_events WHERE status NOT IN ('processed', 'ignored') ORDER BY first_received_at DESC LIMIT 50`
   must come back empty.
4. Email anyone who paid during the window and confirm their unlock.

### Browser Rendering quota reached

1. Confirm: "browsers are busy" errors, the audit queue alert, the "Audits
   finish within 30 minutes" SLO burn, the Browser Rendering line in the
   digest, and Cloudflare dashboard, Browser Rendering, usage.
2. Contain: set `SEOFIXKIT_LARGE_CRAWL_WORKERS_ENABLED=false`; large crawls use
   most browser time. Queued audits keep retrying for 2 hours.
3. Fix: raise the limit in Cloudflare or wait for the window to reset, then
   switch large crawls back on.

### Email bounce spike

1. Confirm: Cloudflare Email Service logs show bounces or rejections, the
   `notification-errors` alert, the synthetic `sign-in` check failing,
   customers reporting missing sign-in links.
   `GET /admin/email-health` shows the last 24 hours of sends by status, the
   suppression list by reason, today's bulk room and whether Cloudflare's daily
   limit was hit.
2. Contain: lifecycle and marketing emails can wait; sign-in links must keep
   working. Set `SEOFIXKIT_BULK_EMAIL_DAILY_CAP=0` to stop bulk mail (the launch
   email, win-back, upsell, nudges, roadmap and blog) for the day. Sign-in,
   receipts, billing notices and ops alerts are never held by the cap.
3. Check SPF, DKIM and DMARC on seofixkit.com in Cloudflare DNS, the sender
   in `SEOFIXKIT_EMAIL_FROM`, and blocklists (MXToolbox).
4. Hard bounces and complaints suppress the address automatically through the
   `seofixkit-email-events` queue (dead letters go to
   `seofixkit-email-events-dlq`). That needs both queues to exist and an
   Email Sending event subscription on seofixkit.com that sends
   `message.bounced` and `message.complained` to `seofixkit-email-events`
   (dashboard: Queues, then Subscriptions). Suppressed addresses get no lifecycle,
   alert or client mail, but sign-in and payment emails are still attempted.
   Add or lift one by hand with `POST /admin/email-suppressions`
   (`{"email": "...", "action": "suppress" | "unsuppress"}`).

Email limits: bulk mail stops at `SEOFIXKIT_BULK_EMAIL_DAILY_CAP` sends a day
(default 150). When `SEOFIXKIT_EMAIL_DAILY_LIMIT` is set to Cloudflare's daily
quota, bulk mail also stops at 60% of it. Once Cloudflare returns
`E_DAILY_LIMIT_EXCEEDED`, bulk mail waits until the next UTC day. The send
log (`email_sends`) keeps a SHA-256 of each address, never the address, for 30
days.

### AI provider model retirement

A FAILING line in the digest's AI engines section, or the provider in
"Upstream providers not green". See "AI model retirements" below: set the
new model in `AI_VISIBILITY_{OPENAI,ANTHROPIC,PERPLEXITY,GEMINI}_MODEL`, no
deploy needed. Report translation and ad copy use
`AI_VISIBILITY_ANTHROPIC_MODEL` too; app translation uses
`AI_TRANSLATION_MODEL` (default `claude-sonnet-5-6`).

### Leaked secret

1. Rotate first, investigate second ("Secrets and settings" says how per
   secret), and revoke the old value at the provider so it stops working.
2. `SEOFIXKIT_COOKIE_SECRET` leaked: rotate anyway, it signs everyone out.
   `FIX_APPLY_ENCRYPTION_KEY` or `GOOGLE_TOKEN_KEY` leaked: set the new key and
   put the old one in `FIX_APPLY_ENCRYPTION_KEY_PREVIOUS` or
   `GOOGLE_TOKEN_KEY_PREVIOUS` so saved connections keep working; Google tokens
   are re-sealed on use. Remove the previous key once customers have
   reconnected, since anyone holding it can still open old copies.
3. Pushed to the public repo: rotate before rewriting history; the old
   value is already copied. Secret scanning alerts land in the repo's
   Security tab.
4. Check the provider's logs for use of the old value. If customer data was
   reachable, follow "Data breach" next.

### Data breach (personal data exposed)

The clock starts when we become aware.

1. Contain within the hour: close the hole, rotate secrets, revoke sessions
   (`DELETE FROM beta_sessions`). Keep logs and `server_errors` rows as
   evidence.
2. Scope: which tables and which people (emails, payment records, reports,
   connected CMS or Google tokens).
3. GDPR (EU and UK buyers): notify the supervisory authority within 72 hours
   of awareness unless the breach is unlikely to risk people's rights, and
   tell affected people without undue delay when the risk is high. Record
   every breach either way.
4. India DPDP Rules: tell each affected person without delay, send the Data
   Protection Board an intimation without delay, and a full report within
   72 hours (what happened, scale, likely impact, what was done, a contact).
   In force from 13 May 2027; follow it now.
5. Tell Dodo (merchant of record) if payment data is involved.

## Service level objectives

Three written SLOs over a rolling 28 days, computed from D1
(`shared/slo.js`, `worker/lib/reliability.js`). The daily digest shows each
one's level and error budget left.

| SLO | Target | Good event | Measured from |
| --- | --- | --- | --- |
| Free page check succeeds | 99.5% | The synthetic `/api/public-check` of `/fixture/rendered-page` returns a score | `synthetic_checks` (`public-check`) |
| Audits finish within 30 minutes | 99% | An audit job reaches `completed` or `failed` within 30 minutes of being queued (a customer site that fails still finished) | `audit_jobs` |
| Dodo webhook unlocks within 5 minutes | 99.9% | A Dodo webhook is processed, or deliberately ignored, within 5 minutes of first receipt | `dodo_webhook_events` |

Burn-rate alerts run with the urgent alerts: the fast pair fires when the
last hour and the last 15 minutes both burn the error budget at 14.4x or
more, the slow pair when the last 6 hours and the last hour both burn at 6x
or more. Either needs at least 2 bad events, so one blip never pages. An SLO
alert means: open the matching runbook above.

## Alerts

`sendUrgentOpsAlerts` runs every 15 minutes and treats each condition as an
episode (`worker/lib/ops-alerts.js`, rows in `ops_digest_runs` with
`alert_kind` `open` or `resolved`): one alert when it starts, nothing more
while it holds, however many days that is, and one `Resolved: ...` line when
it clears, sent only if the opening alert got through. A send that throws, or
that nothing carried, is retried on the next run, up to 3 attempts
(`ALERT_MAX_ATTEMPTS`). The same condition coming back later is a new
episode and alerts again. Alerts go by email and by push when set:

- `ALERT_NTFY_URL`: an ntfy topic URL (`https://ntfy.sh/<long-random-topic>`,
  free; subscribe to the topic in the ntfy phone app). The topic name is the
  password: keep it long and secret.
- `SLACK_ALERT_WEBHOOK_URL`: a Slack incoming webhook
  (`https://hooks.slack.com/services/...`).

Both are off by default. Conditions: audits queued over 30 minutes, webhook
errors, customer email errors, audit failures, a server error spike,
overdue Fix Packs, SLO burns, a synthetic check failing twice in a row,
large crawls with no progress for 2 hours, report translations stuck or
failing, any scheduled job not ok for over 2 hours (failed, too many failed
items, or cut short by its lane's time budget; lifecycle emails and app
translation included; a lifecycle, activation or feedback email that fails
makes its task fail, after the rest of the batch is sent), a customer email
that failed for good in the last 24 hours (`lifecycle_emails` rows with
`status = 'failed'`; `last_error` says why), a cron lane stale (see Scheduled
work), the cron not running for an hour, the weekly D1
backup workflow failing or older than 8 days, and the daily R2 backup older
than 36 hours.

A backup that is absent alerts like a late one (`worker/lib/reliability.js`):
an empty `d1/` prefix in `BACKUP_BUCKET` is `backup-r2-missing`, a listing
that fails is `backup-r2-unreadable`, and the listing pages through every key
so the newest dump is always found. The weekly export alerts only once
`gh:d1-export` has reported a heartbeat (the workflow is off until
`AGE_RECIPIENT` is set); a heartbeat with no success yet is `backup-missing`.
It keeps the 8-day limit, not 36 hours, because it runs weekly.

## Watchdog Worker

`watchdog/` is a second Worker, `seo-fix-kit-watchdog`, that the CI
`deploy-watchdog` job deploys on every merge. Every 5 minutes it fetches
`/api/health` and `/api/health/synthetic` from outside the main Worker. The
site counts as down when health doesn't answer 200 or the main Worker's own
checks are more than 45 minutes old. After two failed checks in a row it
alerts once, again every 6 hours while the site stays down, and once when it
is back. Its state is kept in its own Durable Object, so a broken deploy, a
crash loop or a D1 outage on the main Worker can't silence it. A whole
Cloudflare outage is still left to `synthetic.yml` on GitHub.

Alerts go by email to `WATCHDOG_EMAIL_TO` (support@seofixkit.com), with no
secret needed, and by push when the Worker has the secret `WATCHDOG_NTFY_URL`
(an ntfy topic URL, set in the dashboard on `seo-fix-kit-watchdog`). Each
time its alert targets change, it sends one "Watchdog is on" message, which
proves the new path. Every alert is also written to `ops_digest_runs` as
`alert:watchdog-*`, so the admin page lists it. When nothing carried an
alert, the page shows "Watchdog has no alert target that worked" with the
reason, and an undelivered down alert is retried on the next run.

To see whether its alerts went out without opening the admin page, run the
`watchdog-check` workflow by hand. It prints the status and reason of the last
five `alert:watchdog-*` rows (no alert text) and fails when the newest
"Watchdog is on" row is missing or did not send.

## Synthetic checks

The 15-minute user journeys run inside the Worker, from the first job of the
`monitoring` cron lane (`runSyntheticProbes` in
`worker/lib/synthetic-probes.js`, minutes 1, 16, 31 and 46). Each probe calls
the Worker's own fetch handler in-process (no network hop, no token); the only
outside call is the Dodo test API. Results go straight into `synthetic_checks`
through `recordSyntheticChecks`, the same writer `POST /api/ops/report` uses,
so `sendUrgentOpsAlerts` (audits lane, next tick) alerts after two failures in
a row. A broken journey therefore alerts within about 30 minutes.

| Check | Where it runs | Why |
| --- | --- | --- |
| `public-check` (free check on `/fixture/rendered-page`) | In-process cron | A Worker route. The probe's request is marked in-isolate (`worker/lib/in-process-probe.js`), which skips the public rate limits with no token. The audit still loads the fixture in a real browser session (about 100 a day). |
| `mcp` (401 Bearer challenge and server card tools) | In-process cron | Worker routes; the anonymous path needs no token. |
| `sign-in` (sign-in link to the canary address, hourly at minute 1) | In-process cron, when `SYNTHETIC_CANARY_EMAIL` is set on the Worker | A Worker route that hands the link to the email binding. It proves the email binding accepted the link. It does not open the inbox, so real delivery is not tested. |
| `dodo-checkout` (Dodo test-mode checkout) | In-process cron, when `DODO_SYNTHETIC_TEST_API_KEY` and `DODO_SYNTHETIC_TEST_PRODUCT_ID` are set on the Worker | Calls the Dodo test API, so nothing depends on the edge. |
| `site` (`/api/health` answers ok) | Outside (GitHub) | Needs the real edge: DNS, TLS and Cloudflare routing. |
| `check-page` (`/check` heading) | Outside (GitHub) | Needs the real edge and asset serving through it. |
| `synthetic-freshness` (`GET /api/health/synthetic`) | Outside (GitHub) | The dead man's switch for the probes above. The Worker can't report a stopped cron, a crash in `scheduled()` or D1 being down. |
| `cron-freshness` (`GET /api/health/cron`: every lane in `shared/cron-lanes.js` started within 45 minutes and finished a run within 57) | Outside (GitHub) | The dead man's switch for the cron lanes: a deploy with no triggers, a crash in `scheduled()`, a Cloudflare cron incident or a stuck lease, none of which the Worker can alert on itself. |
| `live-lag` (merged work on main not live within 15 minutes) | Outside (GitHub) | Reads GitHub deployments with the workflow's own `GITHUB_TOKEN`. The Worker doesn't know its commit, and anonymous GitHub API calls from shared Cloudflare IPs get rate-limited. |
| `health`, `check-page`, `mcp` (deploy mode) | Deploy job | These run once after each deploy, and a failure rolls back. Unchanged. |

The probes stay well inside a scheduled invocation's limits. They run one at a
time, and each gets at most 45 seconds (`PROBE_TIMEOUT_MS`). The run stops
starting probes after 150 seconds (`PROBES_BUDGET_MS`), inside the lane's
12-minute budget, and makes at most a few subrequests (the browser session,
the email, Dodo). A probe that fails or times out is recorded as failed and
never throws. A probe cut by the budget is not recorded, because missing is
not a failure. Only a failed D1 write throws, and then the lane's other jobs
still run and the job's `cron:runSyntheticProbes` heartbeat shows the error.
The probes skip during maintenance, and `SEOFIXKIT_SYNTHETIC_PROBES=off` turns
them off.

`.github/workflows/synthetic.yml` is only the outside watchdog. It runs
`node server/smoke-production.mjs synthetic` on a `*/15` schedule and by hand,
needs no secrets, and runs the five outside checks above.
`synthetic-freshness` fails when the Worker's last in-process run is over 45
minutes old (`SYNTHETIC_STALE_MINUTES`: 15 minutes plus two missed ticks), or
when there is no run at all. Each check gets one retry 30 seconds later. If
any check still fails, the run goes red and GitHub emails the repo owner. The
watchdog writes nothing to the Worker. GitHub runs this schedule late: 34 runs
from 16 to 23 Dec 2026, every 3 to 7 hours. So a whole-Worker outage or a
stopped cron is caught within about 7 hours.
`POST /api/ops/report` with `SYNTHETIC_CHECK_TOKEN` still records results
from outside, and the weekly `d1-export.yml` reports its heartbeat there.

To prove an alert reaches a person, open the admin page and press "Send test
alert" (or run the Synthetic checks workflow by hand with "Only send a test
alert" ticked, which calls `POST /api/ops/test-alert` with the ops token). The
Worker sends one test line the way every alert goes: push to `ALERT_NTFY_URL`
and `SLACK_ALERT_WEBHOOK_URL`, and email to the admin address. Ops alerts and
the daily digest are emailed to our own inboxes too; `INTERNAL_EMAIL_TOKEN`
only holds back the fix-pack and payment copies. The admin page lists the last
10 alerts. An alert that nothing carried is shown as failed with the reason,
and the next run tries it again. Do this after changing any alert secret.

After every deploy, the deploy job runs `node server/smoke-production.mjs
deploy`: every `/api/health` field true, `/api/deep-health` ready
(bindings, schema, checkout, and the Dodo webhook signature self-test, which
signs and verifies a sample payload with the configured secret without
exposing it), the `/check` heading, and the MCP check above. Any failure
rolls back to the previous Worker version.

## Migrations

The deploy job applies new D1 migrations before it deploys the Worker, and a
failed smoke check rolls the Worker back, but never the database. So every
migration must work under the code before it: the version serving while the
migration applies, and the version a rollback returns to.

- **Expand:** a migration only adds: tables, columns (with a `DEFAULT` when
  `NOT NULL`), indexes, rows.
- **Contract:** dropping or renaming a table or column waits until a merged
  PR has stopped reading it. That later migration carries a
  `-- contract: nothing reads <name> since #<PR>` line.
- `test/migration-safety.test.mjs` refuses `DROP TABLE`, `DROP COLUMN` and
  `RENAME` in any migration after 0263 without that line. SQLite's
  rebuild-a-table pattern (create, copy, drop, rename) counts as a contract
  step.

## Scheduled work

The cron runs as five triggers, one per lane in `worker/lib/scheduled.js`
(`CRON_LANES`), each every 15 minutes, a minute apart: audits (:00), monitoring
(:01), crawls (:02), messaging (:03) and data (:04). Each lane is its own
invocation with its own CPU, wall and subrequest budget, and stops starting new
jobs after 12 minutes. A trigger the code doesn't know runs every lane.

Heartbeats (`ops_heartbeats`): `lane:<lane>` is stamped when a lane run
starts (`updated_at`, state `running`) and when it finishes (`last_ok_at`).
Each job's `cron:<job>` row is written as that job ends, with a state: `ok`,
`failed` (it threw), `degraded` (it returned `{ processed, failed }` item
counts and more than 20% of items failed, `ITEM_FAILURE_LIMIT`) or
`cut_short` (the lane's budget ran out before it started). Uptime checks,
traffic alerts and lifecycle email selectors report item counts. A job that
is not ok for 2 hours alerts, and admin shows a "Scheduled jobs" panel with
each lane's ages, every job that is not ok, and the current alert lines.

Failure sweepers in the audits lane:

- Audit jobs: a failed queue send leaves the job `queued` (never run inline);
  the sweeper re-sends at most 20 a tick once `enqueued_at` is 10 minutes old,
  and fails jobs untouched for 12 hours.
- Developer webhooks: failures are retried after 1m, 5m, 30m, 2h and 12h, then
  marked `failed`; `pending` rows older than 5 minutes are swept into a retry.
  Run time follows the 15-minute cadence, so short waits round up to the next tick.
- CMS changes stuck in `applying` for 15 minutes become `failed` ("interrupted");
  their saved changes stay, so Rollback still works.

Post-audit steps (schedule update, Fix Pack delivery, emails, webhooks, Bing,
HighLevel) each run on their own; a failure is logged to `server_errors` as
`post-audit:<job>:<step>` and the other steps still run.

## Upstream providers

The cron polls the public status feeds at most every 15 minutes into
`upstream_status`: Cloudflare, OpenAI, Anthropic (`status.claude.com`) and
GitHub through Statuspage's `/api/v2/status.json` (and the unresolved
incidents, or `summary.json` where that 404s, when not green); Google Cloud
through `incidents.json` (only Gemini, Vertex AI, Identity, OAuth and Console
products); Dodo through its RSS feed (`status.dodopayments.com/rss`; it has
no JSON status API), where an incident posted in the last 3 hours counts as
active, so check its page for the current state
(`worker/lib/upstream-status.js`). Providers that are not green appear in
the daily digest and, with what they affect, on `/status` under "Providers
we depend on".

## Our own brand in AI answers

`ensureOwnBrandTracking` (scheduled, `worker/lib/own-brand-visibility.js`)
adds `seofixkit.com` once to AI visibility on the founder account: the
newest founder sign-in, or `OWN_BRAND_OWNER_EMAIL` if set. It brings 20
buyer prompts and five rivals, runs weekly like any tracked site, and shows
on the normal AI visibility screen. It seeds once (marker in R2), so
removing the site keeps it removed. `OWN_BRAND_TRACKING=off` turns it off.

`runSelfAudit` (audits lane, `worker/lib/self-audit.js`) starts a 25-page audit
of the app's own site in the same founder account once a day, through the
normal queue, browser and report storage. It keeps a fresh full report of
seofixkit.com in the founder's dashboard and proves a signed-in audit still
finishes (`/api/status` `lastAuditCompletedAt`). It skips while an audit of the
site started in the last 24 hours, or while the live Worker version is less than 20 minutes
old (`VERSION_METADATA`), so a deploy's cold start never shows up as slow pages; the next 15-minute run
starts it. `SEOFIXKIT_SELF_AUDIT=off` turns it off.
The founder account is `OWN_BRAND_OWNER_EMAIL`, else the newest founder
sign-in, else the newest admin session, else whoever verified the app's own
domain. `/api/status` `ownSiteAudit` shows the last self-audit's status and
times (no email); `null` means none has started, so no founder account was
found.

## Spend tracking

`vendor_spend` keeps per UTC day: owner `*` for the whole app's paid data
calls (counted for the runaway alert at 80% and 100% of paying customers'
allowances / 30 x 3, never a stop), each customer's own day total (their burn
cap: half their month in one day pauses only them until midnight UTC), owner
`*system` for paid data with no customer behind it (`DATA_SPEND_DAILY_USD`,
default $20, a hard stop for founder and system calls only), owner `*ai` for the
estimated cost of AI provider calls by provider and feature (AI visibility,
report and app translation, ad copy, page fixes, the report assistant,
post stacks, outreach drafts, review replies and themes, client summaries;
from each response's token usage and the list prices in
`shared/ai-pricing.js`), and owner `*browser` for Browser Rendering sessions
and their estimated cost from open time.

The free page check (`/check`, `POST /api/public-check`) gives way to paid
work. Its overall caps are `PUBLIC_CHECK_HOURLY_CAP` (default 200) and
`PUBLIC_CHECK_DAILY_CAP` (default 1,500) checks across all visitors;
`FREE_CHECK_BROWSER_DAILY_USD` (default $2) stops free checks once the day's
`*browser` spend, paid audits included, reaches it. Free checks also answer
`BROWSER_BUSY` (the page retries on its own) when fewer than two Browser
Rendering sessions or launches would be left for paid audits. A cap or the
spend ceiling answers 503 `CHECKS_PAUSED` and sends one email and push that day
per reason (owner `*free-check-pause`). Paid API checks and the synthetic probe
are not counted. Each visitor network can check one site 5 times a day; a site
takes 20 checks an hour and 60 a day from everyone. A
check that runs past 60 seconds closes its browser, answers 504 `TIMEOUT` and
gives the visitor's checks back. The live tools (`/api/tools/live`) take 20
checks an hour and 60 a day per target host.

`AI_SPEND_DAILY_USD` (default $25) is a hard stop for AI calls no customer
pays for (translations, client summaries). Calls a customer's allowance pays
for (AI visibility answers and judging, explore, fan-out, drafts, ad copy, page
fixes) pass `charged` or `allowance` to `meteredAiFetch`: they are counted
here but stop only at that customer's allowance. Every AI provider call goes
through `meteredAiFetch` (`worker/lib/spend-budget.js`), which first reserves
the most the call can cost (prompt size, `max_tokens`, web searches) with one
conditional D1 statement, so concurrent calls can't overshoot, then settles to
the real cost from the response (a failed answer settles to $0; a call that
dies mid-way keeps its reservation). When the reservation would pass the
ceiling, the call is never sent: it throws `AiBudgetError`, the route answers
503 with `code: "AI_BUDGET_PAUSED"` and a plain message, scheduled AI work
stops for the run, and one email and push go out that day with the biggest
features. If the counter can't be read, calls are refused (fail closed). A
direct `fetch` to an AI provider host that skips the meter is refused by
`installAiFetchGuard` (`worker/lib/ai-spend-guard.js`). App translation
may use at most $2 a day (`AI_TRANSLATION_DAILY_USD` overrides it). The digest shows yesterday's AI cost and browser minutes. Set by hand
too: Cloudflare budget alerts (Billing, Budget alerts) and a hard monthly cap
in each AI provider console. The Workers spend limit does not cover Browser
Rendering or AI.

### Tracing an AI spend spike

`vendor_spend` holds one running total per provider and feature per day, so
it can say a day went over but not when, on which model or in how many calls.
Every metered call therefore also writes one row to `ai_call_log` (migration
0240): time, day, feature, provider, the model that answered (from the
response, so a fallback shows), HTTP status, outcome (`ok`, `http-error`,
`threw`, `unread`), input and output tokens, web searches, the reserved and
settled cost and the duration. Rows add up to the `*ai` counter and are
deleted after 90 days. Each call also logs one `{"aiCall": …}` line, so the
Worker's logs carry the same record.

Where to look:

- The ceiling alert lists the day's biggest feature and model pairs with the
  first and last call times.
- The daily digest lists yesterday's AI spend by feature and model.
- The **AI spend report** workflow (Actions, run it with a UTC day) reads
  production with SELECTs and GETs only and writes the report to the run
  summary: the spend counter, the per-call log by hour, feature and model, AI
  visibility answers and report translations by hour, the AI task heartbeats,
  the next day's digest, that day's deployments, the AI settings on the live
  Worker (secret values never shown), the translation dictionaries in R2 and
  the Worker's logs. It prints no account emails or prompts.
- The provider consoles have the provider's own record. The app holds
  ordinary API keys, which can't read usage or cost: Anthropic's Usage and
  Cost API needs an Admin API key (`sk-ant-admin…`, made by an organization
  admin in the Claude Console), and Google's needs Cloud Billing access on the
  project behind the Gemini key (Billing reports, or a billing export to
  BigQuery).

### Past incidents

None yet.

## Admin identity

Admin still opens with `ADMIN_EXPORT_TOKEN`, but the audit log only names a
person the server has checked. Unlock admin in a browser that is signed in to
the founder account with a passkey, an email link, Google, Microsoft or SSO,
and `admin_sessions.verified_by` and `admin_audit_log.actor_verified_by` read
`account-sign-in`. A Cloudflare Access token for a founder email reads
`access`, once `CF_ACCESS_TEAM_DOMAIN` (for example `team.cloudflareaccess.com`)
and `CF_ACCESS_AUD` (the Access application's audience tag) are set. Sessions
the admin token can make itself (`founder`, `invite-code`, `support`) never
count. Anything else is recorded as `unverified-admin`, and a typed email or an
`cf-access-authenticated-user-email` header is kept only as `claimed …` in the
detail.

`ADMIN_REQUIRE_VERIFIED_IDENTITY=1` refuses the token without a checked
identity, for the browser and for bearer calls, with code
`ADMIN_IDENTITY_REQUIRED`. Turn it on only after a live admin session shows
"checked by your account sign-in" on the admin page. To undo, remove the
variable.

## Secrets and settings

Names only. Values live in Cloudflare (Workers, `seo-fix-kit`, Settings,
Variables and Secrets) and are set with
`npx cf workers secrets update NAME --worker seo-fix-kit --type secret_text --text ...`.
Rotate a secret when someone who had it leaves, when it might have leaked,
and otherwise once a year.

| Area | Names | Rotate by |
| --- | --- | --- |
| Admin and sessions | `ADMIN_EXPORT_TOKEN`, `SEOFIXKIT_COOKIE_SECRET`, `BETA_ACCESS_PASSWORD`, `INTERNAL_EMAIL_TOKEN` | Setting a new value. Rotating the cookie secret signs everyone out. `BETA_ACCESS_PASSWORD` signs in founder emails only. |
| Encryption at rest | `FIX_APPLY_ENCRYPTION_KEY`, `GOOGLE_TOKEN_KEY` | Do not rotate casually: stored CMS and Google tokens become unreadable and customers must reconnect. |
| Payments | `DODO_SEOFIXKIT_API_KEY`, `DODO_SEOFIXKIT_WEBHOOK_SECRET`, `DODO_SEOFIXKIT_WEBHOOK_KEY`, `DODO_SEOFIXKIT_BRAND_ID`, `DODO_SEOFIXKIT_BUSINESS_ID`, `DODO_SEOFIXKIT_PRODUCT_*_ID`, `DODO_SEOFIXKIT_ENVIRONMENT` | Dodo dashboard, Developer: new key, update secret, delete old key. |
| GitHub fix PRs | `GITHUB_APP_SLUG`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_PRIVATE_KEY` | GitHub App settings: new private key or client secret, update, revoke old. |
| Google | `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_PAGESPEED_API_KEY`, `GOOGLE_WEB_RISK_API_KEY`, `GOOGLE_SITEMAP_SCOPE_READY` (switch) | Google Cloud console, Credentials. |
| Company sign-in (SSO) | `GOOGLE_SSO_CLIENT_ID`, `GOOGLE_SSO_CLIENT_SECRET`, `MICROSOFT_SSO_CLIENT_ID`, `MICROSOFT_SSO_CLIENT_SECRET`, `MICROSOFT_SSO_TENANT` | Google Cloud Credentials, or Entra Certificates & secrets (Microsoft client secrets expire, 24 months at most). Sessions that are already signed in keep working. |
| Channels | `GITLAB_CLIENT_ID`, `GITLAB_CLIENT_SECRET`, `YOUTUBE_API_KEY`, `PINTEREST_APP_ID`, `PINTEREST_APP_SECRET`, `ETSY_KEYSTRING`, `ETSY_SHARED_SECRET`, `AMAZON_SPAPI_CLIENT_ID`, `AMAZON_SPAPI_CLIENT_SECRET`, `AMAZON_SPAPI_APP_ID` | Each vendor's developer console ([docs/channel-integrations.md](channel-integrations.md)). Customers reconnect after a client secret change. |
| Post stack publishing | `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, optional `LINKEDIN_API_VERSION` (YYYYMM, default 202607) | LinkedIn developer portal, app with the "Share on LinkedIn" and "Sign In with LinkedIn using OpenID Connect" products; redirect URL `https://seofixkit.com/api/post-publish/linkedin/callback`. |
| Social lead finder | `X_BEARER_TOKEN` (owner's own X app, pay per use), `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`, optional `REDDIT_USER_AGENT`, switch `REDDIT_DATA_API_APPROVED`, optional cap `SOCIAL_LEADS_PER_DAY` (X reads are capped per account by plan, see the lead finder doc) | X Developer Console (regenerate the bearer token) and reddit.com/prefs/apps. Reddit stays off until Reddit approves the app in writing ([docs/social-lead-finder.md](social-lead-finder.md)). |
| CMS apps | `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `WEBFLOW_CLIENT_ID`, `WEBFLOW_CLIENT_SECRET`, `WEBFLOW_EU_CLIENT_ID`, `WEBFLOW_EU_CLIENT_SECRET` | Each app's partner dashboard. The EU pair comes from registering the same app again in a workspace on eu.webflow.com (Webflow EU hosting), with the same redirect URI. |
| AI visibility | `AI_VISIBILITY_{OPENAI,ANTHROPIC,PERPLEXITY,GEMINI}_API_KEY`, optional `_MODEL` overrides | Each provider console. Set a hard monthly spend cap there too. |
| Keyword volumes | `MSADS_*`, `GOOGLE_ADS_*`, `KEYWORD_VOLUME_COUNTRY`, `KEYWORD_PLANNER_ENABLED`, `SERPER_API_KEY` | Each provider console. |
| Developer webhooks | `SEOFIXKIT_API_WEBHOOK_SECRET` | Setting a new value; customers re-verify signatures. |
| Push alerts | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Do not rotate casually: every subscribed device stops receiving push until the person turns it on again. `npm run push:keys` makes a new pair. |
| Large crawls | `SEOFIXKIT_LARGE_CRAWL_WORKER_TOKEN`, `SEOFIXKIT_LARGE_CRAWL_ENABLED`, `SEOFIXKIT_LARGE_CRAWL_WORKERS_ENABLED` | Setting a new value on the Worker and the crawl workers together. |
| Switches (not secret) | `MAINTENANCE_MODE`, `MAINTENANCE_RETRY_AFTER` (see "Error and maintenance pages"), `SEOFIXKIT_LAUNCH_DATE`, `SEOFIXKIT_LAUNCH_EMAIL`, `SEOFIXKIT_REFERRALS`, `SEOFIXKIT_TEASER_REPORTS`, `SEOFIXKIT_PAGESPEED_DISABLED`, `SEOFIXKIT_EMAIL_FROM`, `SEOFIXKIT_REPLY_TO`, `SEOFIXKIT_APP_ORIGIN`, `SEOFIXKIT_APP_HOSTS`, `SEOFIXKIT_REPORT_DOMAIN_CNAME_TARGET`, `SEOFIXKIT_WHITE_LABEL_SENDER_DOMAINS` (see `docs/white-label-email.md`), `INTERNAL_EMAIL_DOMAINS` | n/a |
| Backups (GitHub Actions secrets) | `D1_REST_API_TOKEN`, `AGE_RECIPIENT` | Cloudflare API tokens page; age key pair. |
| Reliability | `SYNTHETIC_CHECK_TOKEN` (Worker secret and GitHub Actions secret, same value; only for the D1 backup heartbeat and the manual test alert), `ALERT_NTFY_URL`, `SLACK_ALERT_WEBHOOK_URL`, `AI_SPEND_DAILY_USD`, `AI_TRANSLATION_DAILY_USD`, `PUBLIC_CHECK_HOURLY_CAP`, `PUBLIC_CHECK_DAILY_CAP`, `FREE_CHECK_BROWSER_DAILY_USD`. Optional Worker settings for the in-process probes: `SYNTHETIC_CANARY_EMAIL` (hourly sign-in link), `DODO_SYNTHETIC_TEST_API_KEY` and `DODO_SYNTHETIC_TEST_PRODUCT_ID` (Dodo test checkout), `SEOFIXKIT_SYNTHETIC_PROBES=off` (switch). GitHub Actions only: `SMOKE_MCP_TOKEN` (optional, deploy smoke) | Setting a new value in both places. |

Accounts that hold the business, each with a hardware key or app 2FA and
recovery codes stored offline: GitHub, Cloudflare, Dodo, Google (Cloud and
Workspace mail), Porkbun, Shopify Partners, WordPress.org, OpenAI, Anthropic,
Perplexity, Google AI Studio, Microsoft Advertising.

## Owner switches for advertised features

These features are built and promised in the app or help centre, but stay off
until the owner sets their values. While a feature is off, the help centre shows a
note saying so, and the app hides its buttons. Set each with
`npx cf workers secrets update NAME --worker seo-fix-kit --text ...`.

| Feature | Set | Owner step first | While it's off |
| --- | --- | --- | --- |
| Referrals: "Give 20%, get 20%" card on Billing, `?ref=` links and the referral discount at checkout (`worker/lib/referrals.js`) | `SEOFIXKIT_REFERRALS=true`. Also needs `DODO_SEOFIXKIT_API_KEY` and `DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID`, which are already set. | Decide to open referrals. The discount codes are created in Dodo automatically. | No card on Billing. `/docs/referrals` says referrals aren't open yet, and the support chat's affiliate answer says "not yet". |
| Shopify robots.txt edits: the Apply button for robots.txt on Shopify stores, which writes `templates/robots.txt.liquid` with `themeFilesUpsert` (`shared/fix-apply/shopify.js`) | `SHOPIFY_THEME_WRITES=true` | Send Shopify's Online Store Protected Scope Exemption request for `write_themes` and wait for approval. See [shopify-app-store.md](shopify-app-store.md#before-submitting). | Shopify stores see robots.txt under "need a hand edit", with the text to copy and a link to the theme code editor. |
| Shopify translated SEO: the Apply button for the SEO title and description on `/fr/`-style pages, written as translations with `translationsRegister` (`shared/fix-apply/shopify.js`) | `SHOPIFY_TRANSLATION_WRITES=true` | Run `shopify app deploy` from `integrations/shopify/` so stores are asked for `read_translations` and `write_translations`. See [shopify-app-store.md](shopify-app-store.md#before-submitting). | Translated pages are listed under "need a hand edit", with the text to copy and a link to Translate & Adapt. |
| Meta and TikTok ads: a rival's Facebook, Instagram and TikTok ads in "Competitors' ads" through ScrapeCreators (`worker/lib/ad-libraries.js`) | Secret `SCRAPECREATORS_API_KEY` | Buy ScrapeCreators credits (pay as you go, credits never expire) and copy the API key. Each lookup is budgeted from the customer's data allowance. | The rival's row links to the Meta Ad Library and Google Ads Transparency websites instead, and there is no TikTok section. |
| Meta's official Ad Library API, instead of ScrapeCreators for Meta (Graph API `ads_archive`, EU and political ads only) | `META_AD_LIBRARY_ENABLED=true` and secret `META_AD_LIBRARY_TOKEN` | Leave off. First add "Ad Library API" in the Meta app dashboard and read the access clause it shows, because Meta's platform terms forbid reselling platform data. Then confirm identity, make a long-lived token and set both. | Meta ads come from ScrapeCreators when its key is set. |
| Google sitemap submits: the "Allow sitemap submits" option on the Google card, the `gsc_submit_sitemap` MCP tool and `POST /v1/search-console/sitemaps` (`worker/lib/google.js` `sitemapScopeReady`) | `GOOGLE_SITEMAP_SCOPE_READY=true` | Add the `https://www.googleapis.com/auth/webmasters` scope under Google Auth Platform, Data Access, and get it through Google verification. It is a sensitive scope that asks for edit access to Search Console. See [google-connect.md](google-connect.md#optional-sitemap-submits). | The option is hidden, the API and MCP answer 409 `GOOGLE_SITEMAP_SCOPE`, the MCP tool description says it isn't switched on, and `/docs/google-search-console` says so. |
| Company sign-in: **Continue with Google** and **Continue with Microsoft** on the sign-in page, and the Agency "Single sign-on" card that locks a company email domain to SSO (`worker/lib/sso.js`) | Google: `GOOGLE_SSO_CLIENT_ID` and `GOOGLE_SSO_CLIENT_SECRET`. Microsoft: `MICROSOFT_SSO_CLIENT_ID` and `MICROSOFT_SSO_CLIENT_SECRET`, plus optional `MICROSOFT_SSO_TENANT` (`organizations` by default; `common` or a tenant GUID also work). Each provider switches on alone. | **Google:** in Google Cloud, Clients, Create client, Web application, with redirect URI `https://seofixkit.com/api/sso/google/callback`. Use a separate client from the Search Console connection, with scopes `openid` and `email` only. **Microsoft:** in Microsoft Entra, App registrations, New registration, choose "Accounts in any organizational directory", add a Web redirect URI `https://seofixkit.com/api/sso/microsoft/callback`, then create a client secret under Certificates & secrets. Put the secret's expiry date in the calendar. | No SSO buttons appear, and the SSO card answers "Single sign-on isn't switched on for SEO Fix Kit yet." |

## AI model retirements

The daily digest lists each AI answer engine's answered and failed calls for
the last 24 hours. A line starting with FAILING means every call failed, which
usually means the provider retired the model. Check the provider's
deprecations page, then set the new model name in
`AI_VISIBILITY_{OPENAI,ANTHROPIC,PERPLEXITY,GEMINI}_MODEL`. No deploy is
needed.

## Compliance dates

- 13 May 2027: India's DPDP Rules (notice, consent, security, breach
  reporting, retention and data-principal rights) apply in full. The privacy
  page already lists DPDP rights and the grievance contact. Before that date,
  check the notice wording and the 72-hour breach report to the Data
  Protection Board.
- 13 January 2027: the Fix Pack early-bird price ends. Raise the Dodo price to
  $299 that day. Raise the regional Fix Pack products too, if set: T1 to $119, T2 to $179
  (`docs/regional-pricing.md`).

## Data requests (access and erasure)

Anyone can email support@seofixkit.com asking for a copy of their data or its
deletion, with or without an account (privacy page, "If you don't have an
account"). Reply to the sending address first to confirm it is theirs, then
answer within 30 days:

- Copy: `GET /admin/data-requests?email=ADDRESS` (admin session or bearer
  token) downloads every row that names the address in any email column:
  account tables, waitlist, support chat, audit-widget leads, teammates,
  referrals. Secrets are withheld. Send the file as the reply.
- Erase: `POST /admin/data-requests/erase` with
  `{"email": "ADDRESS", "confirmEmail": "ADDRESS"}`. If the address owns an
  account this runs the normal account deletion (same blockers: open Fix Pack,
  live subscription, open checkout); it then removes the address from support
  chat, widget leads, the waitlist and referral records.

Both write to the admin audit log.

Customers see their own workspace activity log under Billing, "Account
activity" (`/api/account/audit-log`, CSV with `?format=csv`), kept 13 months.

## Support inbox and roadmap

The promise we publish lives in `shared/support-promise.js` (chat, /support,
/pricing and /security all read it). Chat messages land in the Support inbox
under /beta/admin: reply from your email client (the Reply link), then press
Mark replied, and Close when it's done. Closing a replied message sends one
"Did this solve it?" email; a No reopens it. A message with no reply after
24 hours triggers the urgent alert, and the daily digest's Support line shows
median first reply, CSAT and chat deflection for the last 30 days. Roadmap
items are added and moved in the same admin page; moving one to Shipped
emails everyone who voted for it once, and the changelog date links it to
that day's /changelog entry.

## Saved support replies

Reply the same day. Sign with your first name; buyers want a person.

**1. "Is my score bad?"**
Scores under 70 usually mean a few problems that each cost a lot, not many
small ones. The report lists the fixes worth the most points first. Start
with the top three; most people see the score move on the next rerun.

**2. "This finding looks wrong."**
Thanks, that's exactly what I want to hear about. Can you send the report
link and the finding's name? Every finding has the evidence we saw in the
browser, and if it's a false alarm I'll fix the check and rerun your report.

**3. "How do I unlock the full report?"**
The Fix Pack unlocks one report: every problem, its fix as ready-to-ship
files, and a rerun to confirm it. Pro unlocks every report you run. Both are
on the report page, under the score.

**4. "Can I get a refund?"**
(Terms: a Fix Pack whose repair pass hasn't started, or a first plan payment,
is refundable in full within 14 days; after that it's case by case.)
Of course. Reply with the email you paid with, and I'll refund it through
Dodo, our payment provider. It usually shows on your card within 5 to 10
business days.

**5. "How do I cancel?"**
Dashboard, Billing, "Manage billing". That opens Dodo's portal, where you can
cancel. You keep access until the end of the paid month.

**6. "I need an invoice with my company details / VAT number."**
Dodo is our merchant of record, so it issues the invoice and handles the tax.
Use Dashboard, Billing, "Manage billing" to add your company details and
download invoices.

**7. "Do you guarantee rankings?"**
No, and be wary of anyone who does. We find what stops Google and AI
crawlers reading your pages, give you the fix, and prove it's fixed. Rankings
depend on many things outside any audit tool.

**8. "The sign-in link didn't arrive."**
Check spam and promotions, and search for "SEO Fix Kit". Links expire after
15 minutes. If it's still missing, reply with your address and I'll check the
send log.

**9. "Can you fix it for me?"**
With the Fix Pack we go through the fixes with you. If your site is on
GitHub, WordPress, Shopify or Webflow, you can approve fixes and we apply
them; otherwise you get the files and exact steps.

**10. "Do you work with agencies / white label?"**
Yes. Agency Workspace adds your branding on reports and PDFs, your own report
domain, team seats and client share links. Happy to do a 15-minute call.

## PR previews

A preview runs the pull request's code, so it never uses production resources. It deploys to its own Worker and gets a staging D1 database and a staging R2 bucket. It has no email, queue, backup or cron bindings, and no production secrets, because secrets belong to each Worker.

Previews are skipped until the owner sets them up. To set them up:

1. In Cloudflare, create a Worker named `seo-fix-kit-preview`, a D1 database `seofixkit_preview` and an R2 bucket for it. Apply the migrations to the new database.
2. In GitHub, go to Settings → Secrets and variables → Actions → Variables. Set `PREVIEW_WORKER` (the Worker name), `PREVIEW_D1_ID` (the new database id) and `PREVIEW_R2_BUCKET` (the bucket name).
3. Add any secrets a preview needs to the preview Worker only, using test-mode keys. Never copy production keys there.
