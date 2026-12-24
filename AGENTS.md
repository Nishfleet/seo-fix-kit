# Project AGENTS

Launch stage: 2 (payments). Next trigger: the first business buyer (an agency on white-label reports or the developer API) who asks for a contract, SSO or a security review (stage 3).

Success: Fix Packs delivered and kept, paid, non-test orders that were delivered and not refunded or lost to a dispute (judged from `delivered_at`, `refunded_at` and `dispute_event`, not the status, which a dispute leaves at `delivered` and a failed refund changes to `refund_failed`). Baseline: 0 on 2026-10-15 (query below, read-only). Three older delivered rows are not counted: one is marked `is_test`, and two from launch day, 2026-05-20, have no payment amount recorded. Measured by: `npx cf d1 query 887316c4-ca9d-4068-a7fa-1f530b479437 --sql "SELECT COUNT(*) FROM fix_requests WHERE delivered_at IS NOT NULL AND is_test = 0 AND payment_amount > 0 AND refunded_at IS NULL AND (dispute_event IS NULL OR dispute_event = '' OR dispute_event IN ('dispute.won', 'dispute.cancelled', 'dispute.expired'))"` (read-only; the same rule as `KEPT_FIX_PACK_SQL` in `worker/lib/paid-features.js`, which the digest and revenue metrics use); the funnel before it is `GET /admin/funnel?windowDays=7`.

## Project Rules

- Keep implementation truth in this repo's code and docs.
- Read `MEMORY.md` before making architectural, product, billing, deploy, or positioning decisions.
- Read `ERRORS.md` before retrying setup, build, deploy, or debugging approaches.
- Make the smallest change that solves the current task and verify it before calling it done.
- Merge only through the merge queue: `gh pr merge --auto --squash <number>` (REST: `PUT /repos/{owner}/{repo}/pulls/{number}/ccr/auto_merge` with `merge_method=squash`). The `main` ruleset has no bypass and requires `check` on a branch that is up to date with `main`, so a direct or admin merge is refused; the queue tests each PR against the latest `main` before it lands.
- An e2e test that fails in CI but not for its author goes into `e2e/quarantine.json` (file, exact title, owning lane, date, reason) in a small PR of its own, so it stops blocking merges while it still runs and reports in CI. Its owner fixes it and takes it off the list in the fix PR. Never quarantine a test that catches a real bug: revert or fix the change instead. On a pull request, CI runs every new or changed e2e test five times over (`e2e-changed`, part of `check`), and `e2e flake hunt` runs the whole suite three times every night; a test that fails either one is unreliable and needs a fix before it lands.
