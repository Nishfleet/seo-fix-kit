# Project Memory

Use this file for durable project truth Codex cannot reliably infer from code alone.

## Decisions

- 2026-12-01 (owner: "best in the market, match or surpass the heavyweights"):
  Search Console and GA4 connect by OAuth for paid owners, replacing CSV-only
  input as the main path (CSV stays as the fallback). Closes the CrawlRaven gap
  noted 2026-08-22. Supersedes the stale PR #431 (GSC only, Arctic): Arctic and
  its @oslojs deps are marked unsupported on npm, so the flow calls Google's
  documented OAuth endpoints directly with PKCE. Setup and design:
  `docs/google-connect.md`. Guarded by `test/google-connect-flow.test.mjs` and
  the property tests in `shared/search-data.test.mjs`. Public copy saying we do
  not connect GSC/GA4 stays until the Google secrets are set in production.

- 2026-10-28 (issue #308): the production D1 database keeps an off-site copy beyond
  Time Travel. Reason: paying customers' email addresses and their
  payment/refund/dispute records live in `seofixkit_waitlist`, Time Travel cannot
  restore a deleted database, and its 30-day bookmark window is shorter than a
  payment dispute or a tax record. Shipped as the stock Cloudflare Workflows D1
  export in `worker/d1-backup-workflow.js`, running daily at 00:00 UTC into
  `r2://seofixkit-backups/d1/`; the runbook is `docs/restore-runbook.md`. The one remaining
  manual step is the long-lived `D1_REST_API_TOKEN` Worker secret: mint it through
  a reviewed `infra/cloudflare-tokens` PR, then
  `npx cf workers secrets update D1_REST_API_TOKEN --worker seo-fix-kit --text <token value>`.
  Decision path: the fleet's
  typed-decision judge returned p=0.82, and one jailed final-say review chose
  build over wontfix.

- 2026-11-10 (issue #398): the production D1 database also keeps a copy outside
  the Cloudflare account. Reason: R2 sits in the same account as the database,
  the Workflows export has no retention, and neither helps if the account is
  lost. Shipped `.github/workflows/d1-export.yml`, a copy of Nishfleet/drive's
  proven weekly export: Mondays 05:37 UTC or by hand, Cloudflare's D1 export
  API, sealed with `age` to the repo variable `AGE_RECIPIENT` and uploaded as
  the 90-day GitHub artifact `d1-backup-seofixkit_waitlist`. Not `wrangler d1
export`: the proven file polls the stock API instead. The one remaining setup
  step is that variable (the backup key's public half, Nish); until it is set
  the run fails loud rather than shipping plaintext. Guarded by
  `test/d1-export.test.mjs`.

## Rejected Paths

- _No rejected paths logged yet._
