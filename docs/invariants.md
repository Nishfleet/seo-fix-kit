# Invariants

Every rule the product relies on, and how strongly it is held. Run them all with `npm test`.

- **Proved**: a machine-checked proof over every possible input (Z3), or exhaustive enumeration of the real function over a finite domain.
- **Model-checked**: every behaviour of the real code within a stated bound, or random schedules of it with shrinking.
- **Property-tested**: hundreds of random inputs per run (fast-check), with shrinking to a minimal counterexample.

| # | Invariant | Strength | Where |
|---|---|---|---|
| 1 | No IPv4 address outside the globally reachable space passes the private-address guard | Proved: all 2^24 /24 blocks of the real `isPrivateIpv4`, against the IANA special-purpose registry | `test/proofs/address-guard.proof.test.mjs` |
| 2 | The only extra IPv4 space the guard blocks is multicast, 224.0.0.0/4 | Proved: same enumeration | same |
| 3 | No IPv6 address outside the globally reachable space passes the guard, including NAT64, 6to4, mapped and compatible forms that embed a private IPv4 address | Proved: Z3 over all 2^128 addresses, with the model checked against the real `isPrivateIpv6` | same |
| 4 | The guard never blocks an ordinary global unicast IPv6 address | Proved: Z3 over all 2^128 | same |
| 5 | A failed DNS lookup is treated as private | Property-tested | `test/invariants.test.mjs` |
| 6 | No redirect in a guarded fetch reaches a private host, and redirects stop at the cap | Property-tested | same |
| 7 | Each severity's penalty is between 0 and its cap and never falls as the issue repeats | Proved: Z3 for every count; the real `severityPenalty` matches the model for every count up to 100,000 (flat past that, also proved) | `test/proofs/product.proof.test.mjs` |
| 8 | Penalties are multiples of 0.25, so sums and `toFixed(2)` never round | Proved by enumeration up to 100,000 points | same |
| 9 | The score is an integer from 0 to 100 and never rises when the penalty grows | Proved: Z3; the real `scoreFromPenalty` matches the model for every penalty up to 1,000 points | same |
| 10 | Fixing findings never lowers the score, and every score gain is exactly the score after that fix | Proved per group (Z3) plus 7 and 9; property-tested end to end | same, and `test/invariants.test.mjs` |
| 11 | The score does not depend on finding order or on "good" findings | Property-tested | `test/invariants.test.mjs` |
| 12 | `runBounded` never runs more than its limit, uses the full limit, keeps input order, and starts nothing after a failure | Model-checked: every completion order for up to 5 tasks, 9 kinds of limit, a failure at every position | `test/proofs/product.proof.test.mjs` |
| 13 | The early-bird badge shows exactly while $99 is charged, for 30 days from launch, and the switch to $299 is at the same millisecond | Proved: every boundary of every launch date 2026-2030 | same |
| 14 | `normalizeUrl` and `stripHash` are idempotent, return only http(s) URLs with no hash or credentials, and reject every other scheme | Property-tested | `test/invariants.test.mjs` |
| 15 | `issuePatternKey` ignores the page label and is idempotent | Property-tested | same |
| 16 | Every spelling of a host shares one quota bucket, and the raw host is never stored | Property-tested | same |
| 17 | Script, style and noscript content never leaks into page text, closed or not | Property-tested | same |
| 18 | A rejected quota set leaves every count unchanged; releasing an accepted set gives every count back (#489, #495) | Property-tested on real SQLite | same |
| 19 | Adding an active plan never lowers a limit; an active Agency Workspace never allows less than it sells; without one the beta allowance applies | Property-tested | same |
| 20 | Dodo event classes (payment, refund, dispute, subscription) are disjoint, and the disputes that keep paid access are exactly Dodo's resolved ones | Proved: exhaustive over every event the code knows | `test/proofs/product.proof.test.mjs` |
| 21 | The `paid_owners` view and the per-report unlock agree on every order state: status, refund, every dispute event, test mode | Proved: exhaustive, all 320 order states on real SQLite with every migration | same |
| 22 | No customer runs more than 2 audits at once; the running rows are exactly the audits executing; no queued audit is left without a queue message; every audit finishes (#496) | Model-checked: random schedules of deliveries, at-least-once redeliveries, busy browsers and failures against the real `processAuditJob` and SQLite | same |
| 23 | No route a signed-in free customer can call, by cookie or API key, shows a locked report's details: every GET route, and every write route under `/api/` and `/v1/` (MCP forwards to the same `/v1` handlers) | Checked over every such route of the app | `test/bug-history.test.mjs` |
| 24 | A teaser never contains a problem's details, keyword ideas, link gap, backlinks or tracked keywords | Property-tested | same |
| 25 | Audits of one host saved in the same millisecond, by one customer or two, get distinct `host-<UUIDv4>` report ids, and each row and stored report stays its owner's (#507) | Checked with a frozen clock on real SQLite | `test/bug-history.test.mjs` |
| 26 | Rewording a check keeps its rule id: an ignore rule saved on the old wording still hides it, the delta calls it still open, its fingerprint is unchanged, and a report saved before rule ids keeps its score. A problem only a newer check finds is a new check, not a regression | Checked: a rename through the real registry sync, and the real engine on the accuracy corpus | `test/rule-ids.test.mjs` |

## Bug history

`test/bug-history.test.mjs` holds past fixes as one table, one row per fix, each named after the PR or commit it guards. Fixes also held elsewhere are listed with their file.

Of the 53 product-logic bug fixes found in `git log` (copy, CSS, CI, docs and dependency fixes left out), **52 are held by a test**:

- **Bug-history rows (36):** #453, #55, #91, #109, #143, #197, #83, #456, #471, e8ec4c1, 6949643, 8c23d2f, #368, 78f3660, #58, #59, b3e0ca2, 21301bb, 94de12d, e91c5d4, 70af351, a8df21d, 18cead8, 292c949, 0b443c7, #491, 945c105, cfa6d70, #101, #107, and the front-end fixes whose logic is a plain function: c635cb8, ffd733d, 78c2f81, c215011, #335, #141. The route scan also holds #453, #489 and #495.
- **Proofs and invariants (8):** #473 (address guard), #451 and #446 (invariants 5, 15-17), #106 and #88 (invariant 16), b74f046 (invariant 12), #489 (invariants 18, 21), #496 (invariant 22).
- **Benchmark fixtures (2):** #132 and b92e57f (`test/benchmark-fixtures.test.mjs`, fixture `declared-images-that-do-not-load`).
- **Other tests:** #118 (`worker/routes/public-check.test.mjs`), #495 (`test/launch-bug-hunt.test.mjs`, which also holds #489, #491 and #496), #336 (`e2e/account.spec.mjs` opens a report at `#share`).
- **Front-end flows (3, `e2e/account.spec.mjs`):** 9574965 (leaving a report while Check again is queued stops polling the audit job), 2d9521d (after another person signs in on the same browser, the first person's cached reports are gone the moment the session check sees the new owner) and 14286fa (the Reports page shows a loading skeleton, not "No reports yet.", while data loads, and a Try again banner when the load fails). Adding the 9574965 test caught a regression from #489: the app passed the abort signal where `pollAuditJob` now takes `{ signal }`, so every queued audit's first backoff threw and the poll hung.

18cead8 and 292c949 were broad hardening commits; their rows hold the rules that survive (only Dodo sets paid, refunded or disputed; checkout never defaults to live mode or opens with config missing), not every line they touched.

Not held by a test (1): d6faa5c (its script, `scripts/run-live-audit-batch.mjs`, no longer exists).

## Counterexamples found

| Found by | Input | Was | Now |
|---|---|---|---|
| Proof 1 | `192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24` (IPv4 documentation ranges) | fetched | blocked |
| Proof 3 | `3fff::/20` (IPv6 documentation range, RFC 9637) | fetched | blocked |
| Proof 3 | 6to4 addresses wrapping the ranges above, such as `2002:c000:201::` | fetched | blocked |
| Properties, PR #451 | `[64:ff9b::7f00:1]`, `[::7f00:1]`, `[2002:7f00:1::]`, Teredo | fetched | blocked |
| Properties, PR #451 | DNS lookup failure | treated as public | treated as private |
| Properties, PR #451 | `example.com.` vs `example.com` | two quota buckets | one |
| Properties, PR #451 | `issuePatternKey("Missing H1 on homepage-x")` | `Missing H1page-x` | unchanged |
| Properties, PR #451 | Unclosed `<script>` | leaked into page text | stripped |
| Invariant 19 | A customer with both Pro and Agency Workspace | 5 monitored sites, fewer than Agency alone (25) | 25 |
| Invariant 19 | An active Agency Workspace whose stored limits are empty, or lower than the plan's (for example after the plan's limits rise) | beta allowance: 5 client sites, 1 report domain | the plan's limits: 25 client sites, 3 report domains |

## Not proved, and why

- **Regex-based text helpers** (`issuePatternKey`, `stripRawTextBlocks`) are property-tested only. JavaScript regex semantics, such as lookahead, are not in Z3's string theory.
- **The fair share (22)** is model-checked, not proved: it rests on the claim being one SQL statement, which D1 runs atomically, so deliveries are explored one at a time. A worker the stale-job sweep marks failed after 20 minutes may still be running, so the limit counts rows, not processes.
- **The route scan** sends one plausible body to each write route; it shows no write route echoes locked details for that input, not for every input.
- **The crawler's output** depends on live pages, so it is held by the benchmark fixtures (`test/benchmark-fixtures.test.mjs`) rather than by proofs.
