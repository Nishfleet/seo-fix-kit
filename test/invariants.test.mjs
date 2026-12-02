import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { normalizeUrl, projectedScore, publicAuditUrlStatus, withScoreGains } from "../shared/audit-engine.js";
import { distinctFixes, issuePatternKey, scoreBreakdown, scoreFindings } from "../shared/fix-patterns.js";
import { stripRawTextBlocks } from "../shared/html.js";
import { stripHash, withoutHash } from "../shared/url.js";
import { fetchPublicUrl, isPrivateHostname, resolvesToPrivateAddress } from "../shared/url-safety.js";
import { runBounded } from "../worker/lib/bounded.js";
import { quotaTargetKey } from "../worker/lib/security.js";
import { publicCheckQuotaChecks } from "../worker/routes/public-check.js";

const RUNS = { numRuns: 300 };

const word = fc.stringMatching(/^[A-Za-z][a-z0-9]{0,8}$/);
const baseTitle = fc
  .array(word, { minLength: 1, maxLength: 5 })
  .map((words) => words.join(" "))
  .filter((title) => !/\bon\b/i.test(title));
const pathLabel = fc
  .array(fc.stringMatching(/^[a-z0-9_.~-]{0,8}$/), { minLength: 1, maxLength: 4 })
  .map((segments) => `/${segments.join("/")}`);
const pageLabel = fc.oneof(fc.constant("home"), pathLabel);
const severity = fc.constantFrom("critical", "warning", "notice", "good");
const finding = fc.record({
  title: fc
    .tuple(fc.constantFrom("Missing H1", "Thin content", "Broken link", "Slow page", "No canonical"), pageLabel)
    .map(([title, label]) => `${title} on ${label}`),
  severity
});
const findings = fc.array(finding, { maxLength: 40 });

function planFrom(list) {
  return list.filter((item) => item.severity !== "good").map((item) => ({ title: item.title }));
}

test("score stays an integer between 0 and 100", () => {
  fc.assert(
    fc.property(findings, (list) => {
      const score = scoreFindings(list);
      assert.ok(Number.isInteger(score) && score >= 0 && score <= 100, `score ${score}`);
    }),
    RUNS
  );
});

test("removing findings never lowers the score", () => {
  fc.assert(
    fc.property(findings, fc.array(fc.boolean(), { maxLength: 40 }), (list, keep) => {
      const kept = list.filter((_item, index) => keep[index] ?? true);
      assert.ok(scoreFindings(kept) >= scoreFindings(list));
    }),
    RUNS
  );
});

test("score and penalty do not depend on finding order", () => {
  fc.assert(
    fc.property(findings, fc.integer(), (list, seed) => {
      const shuffled = [...list].sort((left, right) => hash(left.title + seed) - hash(right.title + seed));
      assert.equal(scoreFindings(shuffled), scoreFindings(list));
      assert.equal(scoreBreakdown(shuffled).penalty, scoreBreakdown(list).penalty);
    }),
    RUNS
  );
});

test("good findings never change the score", () => {
  fc.assert(
    fc.property(findings, fc.array(baseTitle, { maxLength: 10 }), (list, titles) => {
      const good = titles.map((title) => ({ title, severity: "good" }));
      assert.equal(scoreFindings([...list, ...good]), scoreFindings(list));
    }),
    RUNS
  );
});

test("each score gain is non-negative and equals the score after fixing that pattern", () => {
  fc.assert(
    fc.property(findings, (list) => {
      const score = scoreFindings(list);
      for (const item of withScoreGains(planFrom(list), list)) {
        if (item.scoreGain === undefined) continue;
        const key = issuePatternKey(item.title);
        const after = scoreFindings(list.filter((entry) => issuePatternKey(entry.title) !== key));
        assert.ok(item.scoreGain >= 0);
        assert.equal(score + item.scoreGain, after);
        assert.ok(score + item.scoreGain <= 100);
      }
    }),
    RUNS
  );
});

test("projected score only ever promises a rise and never passes 100", () => {
  fc.assert(
    fc.property(findings, fc.integer({ min: 1, max: 6 }), (list, limit) => {
      const projection = projectedScore(planFrom(list), list, scoreFindings(list), limit);
      if (!projection) return;
      assert.ok(projection.to > projection.from && projection.to <= 100);
      assert.ok(projection.fixes >= 1 && projection.fixes <= limit);
    }),
    RUNS
  );
});

test("the same problem on many pages counts as one fix and is penalised at most to its cap", () => {
  fc.assert(
    fc.property(
      baseTitle,
      fc.constantFrom("critical", "warning", "notice"),
      fc.uniqueArray(pageLabel, { minLength: 1, maxLength: 30 }),
      (title, level, labels) => {
        const list = labels.map((label) => ({ title: `${title} on ${label}`, severity: level }));
        const cap = { critical: 28, warning: 10, notice: 3 }[level];
        assert.ok(scoreBreakdown(list).penalty <= cap);
        assert.equal(distinctFixes(planFrom(list), 10).length, 1);
        const gains = withScoreGains(planFrom(list), list);
        assert.ok(gains.every((item) => item.sameIssueCount === labels.length));
      }
    ),
    RUNS
  );
});

test("issue pattern key ignores the page label and is idempotent", () => {
  fc.assert(
    fc.property(baseTitle, pageLabel, (title, label) => {
      assert.equal(issuePatternKey(`${title} on ${label}`), issuePatternKey(title));
      assert.equal(issuePatternKey(`False positive guarded on ${label}: ${title}`), `False positive guarded: ${title}`);
    }),
    RUNS
  );
  fc.assert(
    fc.property(fc.string({ maxLength: 60 }), (title) => {
      assert.equal(issuePatternKey(issuePatternKey(title)), issuePatternKey(title));
    }),
    RUNS
  );
  assert.equal(issuePatternKey("Missing H1 on homepage-x"), "Missing H1 on homepage-x");
  assert.equal(issuePatternKey("Missing H1 on home"), "Missing H1");
  assert.equal(issuePatternKey(" "), issuePatternKey(""));
});

const scheme = fc.stringMatching(/^[a-z][a-z0-9+.-]{0,10}$/).filter((value) => !/^https?$/.test(value));
const hostLabel = fc.stringMatching(/^[a-z0-9]([a-z0-9-]{0,10}[a-z0-9])?$/);
const domain = fc
  .tuple(fc.array(hostLabel, { minLength: 1, maxLength: 3 }), fc.constantFrom("com", "org", "dev", "co.uk"))
  .map(([labels, tld]) => `${labels.join(".")}.${tld}`);
const urlish = fc.oneof(
  fc.webUrl({ withFragments: true, withQueryParameters: true }),
  domain,
  fc.tuple(domain, fc.webPath(), fc.webFragments()).map(([host, path, frag]) => `${host}${path}#${frag}`),
  fc.string({ maxLength: 40 })
);

test("normalizeUrl is idempotent, http(s) only, hash-free and credential-free", () => {
  fc.assert(
    fc.property(urlish, (input) => {
      let once;
      try {
        once = normalizeUrl(input);
      } catch {
        return;
      }
      const parsed = new URL(once);
      assert.ok(["http:", "https:"].includes(parsed.protocol));
      assert.equal(parsed.hash, "");
      assert.equal(parsed.username + parsed.password, "");
      assert.equal(normalizeUrl(once), once);
    }),
    { numRuns: 1000 }
  );
});

test("stripHash is idempotent, drops the hash, keeps the query and only trims trailing slashes", () => {
  fc.assert(
    fc.property(fc.webUrl({ withFragments: true, withQueryParameters: true }), (input) => {
      const stripped = stripHash(input);
      const before = new URL(withoutHash(input));
      const after = new URL(stripped);
      assert.equal(stripHash(stripped), stripped);
      assert.equal(after.hash, "");
      assert.equal(after.search, before.search);
      assert.equal(after.origin, before.origin);
      assert.equal(after.pathname, before.pathname.replace(/\/+$/, "") || "/");
    }),
    { numRuns: 1000 }
  );
  assert.equal(stripHash("https://x.com/p?next=/"), "https://x.com/p?next=/");
  assert.equal(stripHash("https://x.com/a//#top"), "https://x.com/a");
});

test("normalizeUrl rejects every non-http scheme", () => {
  fc.assert(
    fc.property(scheme, domain, (name, host) => {
      assert.throws(() => normalizeUrl(`${name}://${host}/`));
    }),
    RUNS
  );
});

const octet = fc.integer({ min: 0, max: 255 });
const privateIpv4 = fc.oneof(
  fc.tuple(fc.constantFrom(0, 10, 127), octet, octet, octet),
  fc.tuple(fc.constant(169), fc.constant(254), octet, octet),
  fc.tuple(fc.constant(172), fc.integer({ min: 16, max: 31 }), octet, octet),
  fc.tuple(fc.constant(192), fc.constant(168), octet, octet),
  fc.tuple(fc.constant(100), fc.integer({ min: 64, max: 127 }), octet, octet),
  fc.tuple(fc.integer({ min: 224, max: 255 }), octet, octet, octet)
);
const anyIpv4 = fc.tuple(octet, octet, octet, octet);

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

test("every IPv6 form that embeds a private IPv4 address is private", () => {
  fc.assert(
    fc.property(privateIpv4, (octets) => {
      for (const host of ipv6Embeddings(octets)) {
        assert.equal(isPrivateHostname(host), true, host);
        assert.equal(publicAuditUrlStatus(`https://[${host}]/`).ok, false, host);
      }
    }),
    RUNS
  );
});

test("embedding an IPv4 address in IPv6 never changes its verdict", () => {
  fc.assert(
    fc.property(anyIpv4, (octets) => {
      const verdict = isPrivateHostname(octets.join("."));
      for (const host of ipv6Embeddings(octets)) {
        assert.equal(isPrivateHostname(host), verdict, host);
        assert.equal(isPrivateHostname(new URL(`https://[${host}]/`).hostname), verdict, host);
      }
    }),
    RUNS
  );
});

test("every spelling of an IPv4 address gets the same verdict", () => {
  fc.assert(
    fc.property(anyIpv4, (octets) => {
      const verdict = isPrivateHostname(octets.join("."));
      const value = ((octets[0] << 24) >>> 0) + (octets[1] << 16) + (octets[2] << 8) + octets[3];
      for (const spelling of [
        String(value),
        `0x${value.toString(16)}`,
        octets.map((part) => `0${part.toString(8)}`).join(".")
      ]) {
        assert.equal(isPrivateHostname(new URL(`http://${spelling}/`).hostname), verdict, spelling);
      }
    }),
    RUNS
  );
});

test("the regressions behind the private-address counterexamples stay closed", () => {
  for (const host of [
    "[64:ff9b::7f00:1]",
    "[::7f00:1]",
    "[2002:7f00:1::]",
    "[::ffff:7f00:1]",
    "[fe80::1]",
    "[fd00::1]",
    "[2001::1]"
  ]) {
    assert.equal(publicAuditUrlStatus(`https://${host}/`).ok, false, host);
  }
  for (const host of ["[2606:4700:4700::1111]", "[2001:4860:4860::8888]"]) {
    assert.equal(publicAuditUrlStatus(`https://${host}/`).ok, true, host);
  }
});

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

test("DNS guard flags a host when any answer is private and passes it when all are public", async () => {
  const publicIpv4 = anyIpv4.filter((octets) => !isPrivateHostname(octets.join(".")));
  await fc.assert(
    fc.asyncProperty(
      domain,
      fc.array(publicIpv4, { maxLength: 4 }),
      fc.option(privateIpv4),
      async (host, good, bad) => {
        const records = good.map((octets) => ({ type: 1, data: octets.join(".") }));
        if (bad) records.push({ type: 28, data: ipv6Embeddings(bad)[4] });
        const fetcher = async () => dnsAnswer(records);
        assert.equal(await resolvesToPrivateAddress(host, fetcher), Boolean(bad));
      }
    ),
    { numRuns: 100 }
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

test("quota buckets never hold the raw host and every spelling of a host shares one bucket", async () => {
  await fc.assert(
    fc.asyncProperty(
      domain,
      fc.constantFrom("", " ", "\t"),
      fc.constantFrom("", "."),
      fc.boolean(),
      async (host, pad, dot, upper) => {
        const spelled = `${pad}${upper ? host.toUpperCase() : host}${dot}${pad}`;
        const plain = await publicCheckQuotaChecks("iphash", host);
        const variant = await publicCheckQuotaChecks("iphash", spelled);
        assert.deepEqual(
          variant.map((check) => check.bucket),
          plain.map((check) => check.bucket)
        );
        for (const check of plain) assert.equal(check.bucket.includes(host), false, check.bucket);
        assert.equal(await quotaTargetKey(new URL(`https://${host}./`).hostname), await quotaTargetKey(host));
      }
    ),
    { numRuns: 100 }
  );
});

const marker = fc.stringMatching(/^[a-z]{6,10}$/).map((value) => `leak${value}`);
const rawTag = fc.constantFrom("script", "style", "noscript");
const closing = fc
  .tuple(fc.constantFrom("", " ", "\n", "\t "), fc.constantFrom("", " foo", ' a="b"'), fc.boolean())
  .map(([space, attrs, upper]) => [space, attrs, upper]);

test("raw text blocks never leak into page text, whatever their end tag looks like", () => {
  fc.assert(
    fc.property(
      fc.array(fc.tuple(word, rawTag, marker, closing, fc.boolean()), { minLength: 1, maxLength: 6 }),
      word,
      (blocks, tailWord) => {
        const html =
          blocks
            .map(([text, tag, secret, [space, attrs, upper], closed]) => {
              const name = upper ? tag.toUpperCase() : tag;
              return `<p>${text}</p><${name} data-x="1">${secret}${closed ? `</${name}${space}${attrs}>` : ""}`;
            })
            .join("") + (blocks.at(-1)[4] ? `<p>${tailWord}</p>` : "");
        const stripped = stripRawTextBlocks(html);
        for (const [, , secret] of blocks) assert.equal(stripped.includes(secret), false, html);
        const firstOpen = blocks.findIndex((block) => !block[4]);
        const visible = firstOpen === -1 ? blocks : blocks.slice(0, firstOpen + 1);
        for (const [text] of visible) assert.ok(stripped.includes(`<p>${text}</p>`), html);
      }
    ),
    RUNS
  );
  assert.equal(stripRawTextBlocks("<scripted-thing>kept</scripted-thing>"), "<scripted-thing>kept</scripted-thing>");
});

test("runBounded never exceeds its limit, keeps input order and stops starting work after a failure", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.integer({ min: 0, max: 5 }), { maxLength: 40 }),
      fc.integer({ min: -2, max: 12 }),
      fc.option(fc.nat()),
      async (delays, limit, failAt) => {
        let inFlight = 0;
        let peak = 0;
        let started = 0;
        let failedAtStart = null;
        const width = Math.max(1, Math.trunc(limit) || 1);
        const failing = failAt === null || !delays.length ? -1 : failAt % delays.length;
        const run = runBounded(delays, limit, async (delay, index) => {
          started += 1;
          inFlight += 1;
          peak = Math.max(peak, inFlight);
          for (let step = 0; step < delay; step += 1) await Promise.resolve();
          inFlight -= 1;
          if (index === failing) {
            failedAtStart = started;
            throw new Error("boom");
          }
          return delay * 2;
        });
        if (failing === -1) {
          assert.deepEqual(
            await run,
            delays.map((delay) => delay * 2)
          );
        } else {
          await assert.rejects(run, /boom/);
          assert.ok(started <= failedAtStart + width - 1);
        }
        assert.ok(peak <= width);
      }
    ),
    { numRuns: 300 }
  );
});

function hash(text) {
  let value = 0;
  for (const character of text) value = (Math.imul(value, 31) + character.charCodeAt(0)) | 0;
  return value;
}
