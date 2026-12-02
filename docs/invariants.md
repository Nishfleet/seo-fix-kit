# Invariants

Every rule the product relies on, and how strongly it is held. Run them all with `npm test`; the proofs live in `test/proofs/`.

- **Proved**: a machine-checked proof over every possible input (Z3, or exhaustive enumeration of the real function).
- **Model-checked**: every behaviour within a stated bound.
- **Property-tested**: thousands of random inputs per run (fast-check), with shrinking to a minimal counterexample.

| # | Invariant | Strength | Where |
|---|---|---|---|
| 1 | No IPv4 address outside the globally reachable space passes the private-address guard | Proved: all 2^24 /24 blocks of the real `isPrivateIpv4`, against the IANA special-purpose registry | `test/proofs/address-guard.proof.test.mjs` |
| 2 | The only extra IPv4 space the guard blocks is multicast, 224.0.0.0/4 | Proved: same enumeration | same |
| 3 | No IPv6 address outside the globally reachable space passes the guard, including NAT64, 6to4, mapped and compatible forms that embed a private IPv4 address | Proved: Z3 over all 2^128 addresses. The model is checked against the real `isPrivateIpv6` on 50,000 edge-biased inputs, and its IPv4 part on every first and second octet | same |
| 4 | The guard never blocks an ordinary global unicast IPv6 address | Proved: Z3 over all 2^128 | same |
| 5 | A failed DNS lookup is treated as private | Property-tested | `test/invariants.test.mjs` |
| 6 | No redirect in a guarded fetch reaches a private host | Property-tested | same |
| 7 | Each severity's penalty for one issue is between 0 and its cap and never falls as the issue repeats | Proved: Z3 for every count, and the real `severityPenalty` matches the model for every count up to 100,000 (it is flat past that) | `test/proofs/score.proof.test.mjs` |
| 8 | Penalties are exact: every penalty is a multiple of 0.25, so floating-point sums and `toFixed(2)` never round | Proved by enumeration up to 100,000 points | same |
| 9 | The score is an integer from 0 to 100 and never rises when the penalty grows | Proved: Z3, and the real `scoreFromPenalty` matches the model for every penalty up to 1,000 points (the score is 0 from 100.5 on) | same |
| 10 | Fixing findings never lowers the score, and every score gain is non-negative | Proved: per-group monotonicity (Z3) plus 7 and 9, since the penalty is a sum of per-group terms. Also property-tested end to end | same, and `test/invariants.test.mjs` |
| 11 | The score does not depend on finding order or on "good" findings | Property-tested (it is a sum over a grouped map) | `test/invariants.test.mjs` |
| 12 | `runBounded` never runs more than its limit at once, uses the full limit, returns results in input order, and starts nothing after a failure | Model-checked: every completion order for up to 5 tasks, 9 kinds of limit, and a failure at every position | `test/proofs/bounded.proof.test.mjs` |
| 13 | The early-bird badge shows exactly while the $99 price is charged, for 30 days from launch, and the switch to $299 happens at the same millisecond | Proved: both functions only compare the time with launch and launch + 30 days, and every boundary is checked for every launch date from 2026 to 2030 | `test/proofs/early-bird.proof.test.mjs` |
| 14 | `normalizeUrl` is idempotent and only returns http(s) URLs with no hash or credentials | Property-tested | `test/invariants.test.mjs` |
| 15 | `issuePatternKey` ignores the page label and is idempotent | Property-tested | same |
| 16 | Every spelling of a host shares one quota bucket, and the raw host is never stored | Property-tested | same |
| 17 | Script, style and noscript content never leaks into page text | Property-tested | same |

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

## Not proved, and why

- **Regex-based text helpers** (`issuePatternKey`, `stripRawTextBlocks`) are property-tested only. JavaScript regex semantics, such as lookahead, are not in Z3's string theory.
- **The crawler's output** depends on live pages, so it is held by the benchmark fixtures (`test/benchmark-fixtures.test.mjs`) rather than by proofs.
