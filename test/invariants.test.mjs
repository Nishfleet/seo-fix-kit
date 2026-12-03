import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { normalizeUrl, withScoreGains } from "../shared/audit-engine.js";
import { issuePatternKey, scoreBreakdown, scoreFindings } from "../shared/fix-patterns.js";
import { stripRawTextBlocks } from "../shared/html.js";
import {
  BETA_AGENCY_LIMITS,
  OFFER_KEYS,
  PAID_AGENCY_LIMITS,
  agencyWorkspaceAccessFromEntitlements,
  monitoringAccessFromEntitlements
} from "../shared/offers.js";
import { stripHash, withoutHash } from "../shared/url.js";
import { fetchPublicUrl, isPrivateHostname, resolvesToPrivateAddress } from "../shared/url-safety.js";
import { checkQuotaSet, quotaTargetKey, releaseQuotaSet } from "../worker/lib/security.js";
import { publicCheckQuotaChecks } from "../worker/routes/public-check.js";
import { createTestD1 } from "./support/d1.mjs";

const RUNS = { numRuns: 300 };
const hostLabel = fc.stringMatching(/^[a-z0-9]([a-z0-9-]{0,10}[a-z0-9])?$/);
const domain = fc
  .tuple(fc.array(hostLabel, { minLength: 1, maxLength: 3 }), fc.constantFrom("com", "org", "dev", "co.uk"))
  .map(([labels, tld]) => `${labels.join(".")}.${tld}`);
const octet = fc.integer({ min: 0, max: 255 });
const privateIpv4 = fc.oneof(
  fc.tuple(fc.constantFrom(0, 10, 127), octet, octet, octet),
  fc.tuple(fc.constant(169), fc.constant(254), octet, octet),
  fc.tuple(fc.constant(172), fc.integer({ min: 16, max: 31 }), octet, octet),
  fc.tuple(fc.constant(192), fc.constant(168), octet, octet),
  fc.tuple(fc.constant(100), fc.integer({ min: 64, max: 127 }), octet, octet),
  fc.tuple(fc.integer({ min: 224, max: 255 }), octet, octet, octet)
);
function hex(high, low) {
  return `${((high << 8) | low).toString(16)}`;
}

function ipv6Embeddings([a, b, c, d]) {
  return [
    `::ffff:${a}.${b}.${c}.${d}`,
    `::ffff:${hex(a, b)}:${hex(c, d)}`,
    `::${hex(a, b)}:${hex(c, d)}`,
    `::ffff:0:${hex(a, b)}:${hex(c, d)}`,
    `64:ff9b::${hex(a, b)}:${hex(c, d)}`,
    `2002:${hex(a, b)}:${hex(c, d)}::`,
    `2002:${hex(a, b)}:${hex(c, d)}:1:2:3:4:5`
  ];
}

function dnsAnswer(records) {
  return new Response(JSON.stringify({ Status: 0, Answer: records }), { status: 200 });
}

test("DNS guard fails closed when a lookup errors or is refused", async () => {
  await fc.assert(
    fc.asyncProperty(
      domain,
      fc.constantFrom("throw", 500, 429, 403),
      fc.constantFrom("A", "AAAA"),
      async (host, failure, failing) => {
        const fetcher = async (url) => {
          if (!url.endsWith(`type=${failing}`)) return dnsAnswer([]);
          if (failure === "throw") throw new Error("network down");
          return new Response("", { status: failure });
        };
        const original = console.error;
        console.error = () => {};
        try {
          assert.equal(await resolvesToPrivateAddress(host, fetcher), true);
        } finally {
          console.error = original;
        }
      }
    ),
    { numRuns: 60 }
  );
});

test("guarded fetches never reach a host the resolver or literal check calls private, across redirects", async () => {
  const hop = fc.oneof(
    domain.map((host) => ({ host, private: false })),
    domain.map((host) => ({ host, private: true })),
    privateIpv4.map((octets) => ({ host: octets.join("."), private: true })),
    privateIpv4.map((octets) => ({ host: `[${ipv6Embeddings(octets)[2]}]`, private: true }))
  );
  await fc.assert(
    fc.asyncProperty(fc.array(hop, { minLength: 1, maxLength: 7 }), async (chain) => {
      const privateHosts = new Set(
        chain.filter((entry) => entry.private).map((entry) => entry.host.replace(/^\[|\]$/g, ""))
      );
      const fetched = [];
      const fetcher = async (url) => {
        fetched.push(new URL(url).hostname);
        const index = fetched.length;
        if (index >= chain.length) return new Response("ok", { status: 200 });
        return new Response("", { status: 302, headers: { location: `https://${chain[index].host}/next` } });
      };
      const resolver = async (hostname) => privateHosts.has(hostname.replace(/^\[|\]$/g, ""));
      await fetchPublicUrl(fetcher, `https://${chain[0].host}/`, {}, { privateAddressResolver: resolver }).catch(
        () => {}
      );
      for (const hostname of fetched) {
        assert.equal(privateHosts.has(hostname.replace(/^\[|\]$/g, "")), false, hostname);
        assert.equal(isPrivateHostname(hostname), false, hostname);
      }
    }),
    { numRuns: 200 }
  );
});

test("guarded fetches give up after the redirect cap instead of following a loop", async () => {
  const fetcher = async (url) => new Response("", { status: 302, headers: { location: `${url}x` } });
  await assert.rejects(fetchPublicUrl(fetcher, "https://example.com/", {}, { maxRedirects: 2 }), /Too many redirects/);
});

const pageLabel = fc.oneof(
  fc.constant("home"),
  fc
    .array(fc.stringMatching(/^[a-z0-9_.~-]{0,8}$/), { minLength: 1, maxLength: 4 })
    .map((parts) => `/${parts.join("/")}`)
);
const baseTitle = fc
  .array(fc.stringMatching(/^[A-Za-z][a-z0-9]{0,8}$/), { minLength: 1, maxLength: 5 })
  .map((words) => words.join(" "))
  .filter((title) => !/\bon\b/i.test(title));
const findings = fc.array(
  fc.record({
    title: fc
      .tuple(fc.constantFrom("Missing H1", "Thin content", "Broken link", "Slow page"), pageLabel)
      .map(([title, label]) => `${title} on ${label}`),
    severity: fc.constantFrom("critical", "warning", "notice", "good")
  }),
  { maxLength: 40 }
);

test("score: fixing findings never lowers it, order and good findings never change it, and every gain is exact", () => {
  fc.assert(
    fc.property(findings, fc.array(fc.boolean(), { maxLength: 40 }), fc.integer(), (list, keep, seed) => {
      const score = scoreFindings(list);
      assert.ok(Number.isInteger(score) && score >= 0 && score <= 100);
      assert.ok(scoreFindings(list.filter((_item, index) => keep[index] ?? true)) >= score);
      const shuffled = [...list].sort(
        (left, right) => ((left.title.length * seed) % 7) - ((right.title.length * seed) % 7)
      );
      assert.equal(scoreBreakdown(shuffled).penalty, scoreBreakdown(list).penalty);
      assert.equal(scoreFindings([...list, { title: "Fine", severity: "good" }]), score);
      const plan = list.filter((item) => item.severity !== "good").map((item) => ({ title: item.title }));
      for (const item of withScoreGains(plan, list)) {
        if (item.scoreGain === undefined) continue;
        const key = issuePatternKey(item.title);
        assert.equal(
          score + item.scoreGain,
          scoreFindings(list.filter((entry) => issuePatternKey(entry.title) !== key))
        );
      }
    }),
    RUNS
  );
});

test("issuePatternKey ignores the page label and is idempotent", () => {
  fc.assert(
    fc.property(baseTitle, pageLabel, fc.string({ maxLength: 60 }), (title, label, raw) => {
      assert.equal(issuePatternKey(`${title} on ${label}`), issuePatternKey(title));
      assert.equal(issuePatternKey(issuePatternKey(raw)), issuePatternKey(raw));
    }),
    RUNS
  );
  assert.equal(issuePatternKey("Missing H1 on homepage-x"), "Missing H1 on homepage-x");
});

test("normalizeUrl and stripHash are idempotent and return http(s) URLs with no hash or credentials", () => {
  fc.assert(
    fc.property(
      fc.oneof(fc.webUrl({ withFragments: true, withQueryParameters: true }), domain, fc.string({ maxLength: 40 })),
      fc.stringMatching(/^[a-z][a-z0-9+.-]{0,10}$/).filter((name) => !/^https?$/.test(name)),
      (input, scheme) => {
        assert.throws(() => normalizeUrl(`${scheme}://example.com/`));
        let once;
        try {
          once = normalizeUrl(input);
        } catch {
          return;
        }
        const parsed = new URL(once);
        assert.ok(["http:", "https:"].includes(parsed.protocol));
        assert.equal(parsed.hash + parsed.username + parsed.password, "");
        assert.equal(normalizeUrl(once), once);
        const stripped = stripHash(once);
        assert.equal(stripHash(stripped), stripped);
        assert.equal(new URL(stripped).search, new URL(withoutHash(once)).search);
      }
    ),
    { numRuns: 1000 }
  );
});

test("quota: every spelling of a host shares one bucket that never holds the raw host", async () => {
  await fc.assert(
    fc.asyncProperty(
      domain,
      fc.constantFrom("", " "),
      fc.constantFrom("", "."),
      fc.boolean(),
      async (host, pad, dot, upper) => {
        const plain = await publicCheckQuotaChecks("iphash", host);
        const variant = await publicCheckQuotaChecks(
          "iphash",
          `${pad}${upper ? host.toUpperCase() : host}${dot}${pad}`
        );
        assert.deepEqual(
          variant.map((check) => check.bucket),
          plain.map((check) => check.bucket)
        );
        for (const check of plain) assert.equal(check.bucket.includes(host), false);
        assert.equal(await quotaTargetKey(`${host}.`), await quotaTargetKey(host));
      }
    ),
    { numRuns: 100 }
  );
});

test("quota: a rejected set leaves every count as it was, and an accepted set released gives every count back", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const counts = () =>
    Object.fromEntries(db.rows("SELECT bucket, count FROM audit_usage").map((row) => [row.bucket, row.count]));
  await fc.assert(
    fc.asyncProperty(
      fc.uniqueArray(fc.record({ bucket: fc.constantFrom("a", "b", "c"), limit: fc.integer({ min: 1, max: 3 }) }), {
        minLength: 1,
        selector: (check) => check.bucket
      }),
      fc.array(fc.tuple(fc.constantFrom("a", "b", "c"), fc.integer({ min: 0, max: 3 })), { maxLength: 3 }),
      async (set, seeded) => {
        db.sqlite.exec("DELETE FROM audit_usage");
        for (const [bucket, count] of seeded) {
          db.sqlite
            .prepare(
              "INSERT OR REPLACE INTO audit_usage (bucket, count, window_start, updated_at) VALUES (?, ?, 'w', 'w')"
            )
            .run(bucket, count);
        }
        const before = counts();
        const checks = set.map((check) => ({ ...check, windowStart: "w", error: "limit", resetAt: new Date(0) }));
        const result = await checkQuotaSet(env, checks);
        const after = counts();
        const level = (bucket, snapshot) => snapshot[bucket] ?? 0;
        if (!result.ok) {
          for (const bucket of ["a", "b", "c"]) assert.equal(level(bucket, after), level(bucket, before), bucket);
          return;
        }
        for (const check of checks)
          assert.ok(level(check.bucket, after) <= Math.max(check.limit, level(check.bucket, before)));
        await releaseQuotaSet(env, checks);
        for (const bucket of ["a", "b", "c"]) assert.equal(level(bucket, counts()), level(bucket, before), bucket);
      }
    ),
    RUNS
  );
});

test("plans: adding an active plan never lowers a limit, and a paid plan never allows less than it sells", () => {
  const row = fc.record({
    offer_key: fc.constantFrom(OFFER_KEYS.MONITORING, OFFER_KEYS.AGENCY_WORKSPACE, OFFER_KEYS.FIX_PACK),
    status: fc.constantFrom("active", "cancelled", "on_hold"),
    limits_json: fc.oneof(
      fc.constant(null),
      fc.constant("{}"),
      fc
        .dictionary(
          fc.constantFrom("monitoredSites", ...Object.keys(PAID_AGENCY_LIMITS)),
          fc.integer({ min: -5, max: 60 })
        )
        .map((limits) => JSON.stringify(limits))
    )
  });
  fc.assert(
    fc.property(fc.array(row, { maxLength: 4 }), row, fc.integer({ min: 0, max: 40 }), (rows, extra, active) => {
      const grown = [...rows, extra];
      assert.ok(
        monitoringAccessFromEntitlements(grown, active).limit >= monitoringAccessFromEntitlements(rows, active).limit
      );
      const before = agencyWorkspaceAccessFromEntitlements(rows).limits;
      const after = agencyWorkspaceAccessFromEntitlements(grown).limits;
      for (const key of Object.keys(PAID_AGENCY_LIMITS)) {
        assert.ok(before[key] >= BETA_AGENCY_LIMITS[key], key);
        if (grown.some((item) => item.offer_key === OFFER_KEYS.AGENCY_WORKSPACE && item.status === "active")) {
          assert.ok(after[key] >= PAID_AGENCY_LIMITS[key], key);
        }
      }
      if (
        rows.find((item) => item.offer_key === OFFER_KEYS.AGENCY_WORKSPACE && item.status === "active") === undefined
      ) {
        assert.deepEqual(before, BETA_AGENCY_LIMITS);
      }
    }),
    RUNS
  );
});

test("raw text blocks never leak into page text, closed or not, whatever the end tag looks like", () => {
  fc.assert(
    fc.property(
      fc.constantFrom("script", "style", "noscript", "SCRIPT"),
      fc.stringMatching(/^[a-z]{6,10}$/),
      fc.constantFrom("", "</script>", "</script >", '</script\n a="b">', "</style>", "</noscript>", "</SCRIPT>"),
      (tag, secret, end) => {
        const close = end.replace(/script|style|noscript/i, tag);
        const stripped = stripRawTextBlocks(`<p>keep</p><${tag} x="1">leak${secret}${end ? close : ""}`);
        assert.equal(stripped.includes(`leak${secret}`), false);
        assert.ok(stripped.includes("<p>keep</p>"));
      }
    ),
    RUNS
  );
  assert.equal(stripRawTextBlocks("<scripted-thing>kept</scripted-thing>"), "<scripted-thing>kept</scripted-thing>");
});
