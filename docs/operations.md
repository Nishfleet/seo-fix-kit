# Operations: incidents, secrets and support

## When something breaks

Check these first, in this order:

1. `https://seofixkit.com/api/health`: `ok`, `browserRun`, `waitlistDb` and `emailNotifications` should all be `true`.
2. `https://seofixkit.com/status` for the live check of each part.
3. Cloudflare dashboard, Workers & Pages, `seo-fix-kit`, Logs (live tail) for the failing route.
4. The `server_errors` table: `npx cf d1 query 887316c4-ca9d-4068-a7fa-1f530b479437 --sql "SELECT created_at, method, path, message FROM server_errors ORDER BY created_at DESC LIMIT 20"`.

| Symptom | Likely cause | What to do |
| --- | --- | --- |
| Site down or 500 everywhere | Bad deploy | Cloudflare, Workers, `seo-fix-kit`, Deployments: roll back to the previous version. Then revert the PR on GitHub. |
| Free check says browsers are busy for more than 10 minutes | Browser Rendering limit reached, or a stuck crawl | Check Browser Rendering usage in Cloudflare. Pause large crawls by unsetting `SEOFIXKIT_LARGE_CRAWL_WORKERS_ENABLED`. |
| Audits queued for more than 30 minutes (urgent alert email) | Queue consumer failing | Check the `AUDIT_QUEUE` consumer logs. Stale jobs are retried and failed automatically within 2 hours. |
| Checkout button errors | Dodo key, product id or Dodo outage | Check [Dodo status](https://status.dodopayments.com) and the `DODO_SEOFIXKIT_*` secrets. Test mode vs live mode is `DODO_SEOFIXKIT_ENVIRONMENT`. |
| Paid but nothing unlocked | Webhook not delivered or rejected | Dodo dashboard, Webhooks: resend the event. Errors are counted in the daily digest. |
| Emails not arriving | Sender domain auth or binding | Cloudflare Email Service logs. Check SPF, DKIM and DMARC on seofixkit.com in Cloudflare DNS. |
| Database wrong after a bad change | Bad migration or bulk update | `docs/restore-runbook.md` (D1 Time Travel, last 30 days). |
| Google connect fails for everyone | OAuth client or verification | Google Cloud console, OAuth consent screen status; `GOOGLE_OAUTH_*` secrets. |
| "API p95 over budget" alert email | Slow D1 queries, a slow upstream, or a slow deploy | Every API response has a `Server-Timing` header (`total`, `db`). Hourly p95 per route: `npx cf d1 query 887316c4-ca9d-4068-a7fa-1f530b479437 --sql "SELECT hour, route, count, total_ms / count AS avg_ms FROM api_latency ORDER BY hour DESC, count DESC LIMIT 40"`. Budgets live in `LATENCY_BUDGETS` (`worker/lib/performance.js`). |

After any outage longer than 15 minutes: post a line on `/status` incidents
(once that feed ships), email affected paying customers, and write three
lines here under "Past incidents": what broke, why, and what stops it
happening again.

### Past incidents

None yet.

## Secrets and settings

Names only. Values live in Cloudflare (Workers, `seo-fix-kit`, Settings,
Variables and Secrets) and are set with
`npx cf workers secrets update NAME --worker seo-fix-kit --type secret_text --text ...`.
Rotate a secret when someone who had it leaves, when it might have leaked,
and otherwise once a year.

| Area | Names | Rotate by |
| --- | --- | --- |
| Admin and sessions | `ADMIN_EXPORT_TOKEN`, `SEOFIXKIT_COOKIE_SECRET`, `BETA_ACCESS_PASSWORD`, `INTERNAL_EMAIL_TOKEN` | Setting a new value. Rotating the cookie secret signs everyone out. |
| Encryption at rest | `FIX_APPLY_ENCRYPTION_KEY`, `GOOGLE_TOKEN_KEY` | Do not rotate casually: stored CMS and Google tokens become unreadable and customers must reconnect. |
| Payments | `DODO_SEOFIXKIT_API_KEY`, `DODO_SEOFIXKIT_WEBHOOK_SECRET`, `DODO_SEOFIXKIT_WEBHOOK_KEY`, `DODO_SEOFIXKIT_BRAND_ID`, `DODO_SEOFIXKIT_BUSINESS_ID`, `DODO_SEOFIXKIT_PRODUCT_*_ID`, `DODO_SEOFIXKIT_ENVIRONMENT` | Dodo dashboard, Developer: new key, update secret, delete old key. |
| GitHub fix PRs | `GITHUB_APP_SLUG`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_PRIVATE_KEY` | GitHub App settings: new private key or client secret, update, revoke old. |
| Google | `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_PAGESPEED_API_KEY`, `GOOGLE_WEB_RISK_API_KEY` | Google Cloud console, Credentials. |
| CMS apps | `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `WEBFLOW_CLIENT_ID`, `WEBFLOW_CLIENT_SECRET` | Each app's partner dashboard. |
| AI visibility | `AI_VISIBILITY_{OPENAI,ANTHROPIC,PERPLEXITY,GEMINI}_API_KEY`, optional `_MODEL` overrides | Each provider console. Set a hard monthly spend cap there too. |
| Keyword volumes | `MSADS_*`, `GOOGLE_ADS_*`, `KEYWORD_VOLUME_COUNTRY`, `KEYWORD_PLANNER_ENABLED`, `SERPER_API_KEY` | Each provider console. |
| Developer webhooks | `SEOFIXKIT_API_WEBHOOK_SECRET` | Setting a new value; customers re-verify signatures. |
| Large crawls | `SEOFIXKIT_LARGE_CRAWL_WORKER_TOKEN`, `SEOFIXKIT_LARGE_CRAWL_ENABLED`, `SEOFIXKIT_LARGE_CRAWL_WORKERS_ENABLED` | Setting a new value on the Worker and the crawl workers together. |
| Switches (not secret) | `SEOFIXKIT_LAUNCH_DATE`, `SEOFIXKIT_LAUNCH_EMAIL`, `SEOFIXKIT_REFERRALS`, `SEOFIXKIT_TEASER_REPORTS`, `SEOFIXKIT_PAGESPEED_DISABLED`, `SEOFIXKIT_EMAIL_FROM`, `SEOFIXKIT_REPLY_TO`, `SEOFIXKIT_APP_ORIGIN`, `SEOFIXKIT_APP_HOSTS`, `SEOFIXKIT_REPORT_DOMAIN_CNAME_TARGET`, `INTERNAL_EMAIL_DOMAINS` | n/a |
| Backups (GitHub Actions secrets) | `D1_REST_API_TOKEN`, `AGE_RECIPIENT` | Cloudflare API tokens page; age key pair. |

Accounts that hold the business, each with a hardware key or app 2FA and
recovery codes stored offline: GitHub, Cloudflare, Dodo, Google (Cloud and
Workspace mail), Porkbun, Shopify Partners, WordPress.org, OpenAI, Anthropic,
Perplexity, Google AI Studio, Microsoft Advertising.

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
