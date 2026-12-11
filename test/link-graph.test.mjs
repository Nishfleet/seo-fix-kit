import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import fc from "fast-check";
import { buildLinkGraph, latestRelease, releaseCandidates } from "../server/build-link-graph.js";
import {
  LINK_GRAPH_MANIFEST_KEY,
  authorityScore,
  indexKey,
  linkGap,
  linkProfileTeaser,
  packKey,
  registrableDomain,
  reverseDomain
} from "../shared/link-graph.js";
import { linkProfile, lookupDomain, resetLinkGraphCache } from "../worker/lib/link-graph.js";

const DOMAINS = ["big.com", "blog.net", "news.org", "rival.com", "shop.co.uk", "site.com", "tiny.io", "lonely.dev"];
const LINKS = [
  ["blog.net", "big.com"],
  ["news.org", "big.com"],
  ["site.com", "big.com"],
  ["rival.com", "big.com"],
  ["big.com", "news.org"],
  ["big.com", "rival.com"],
  ["news.org", "rival.com"],
  ["blog.net", "rival.com"],
  ["blog.net", "site.com"],
  ["tiny.io", "site.com"],
  ["big.com", "shop.co.uk"],
  ["site.com", "site.com"]
];

function writeGraph(dir) {
  const sorted = [...DOMAINS].map(reverseDomain).sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
  const id = new Map(sorted.map((rev, index) => [reverseDomain(rev), index]));
  const inbound = new Map(DOMAINS.map((domain) => [domain, 0]));
  for (const [from, to] of LINKS) if (from !== to) inbound.set(to, inbound.get(to) + 1);
  const byStrength = [...DOMAINS].sort((a, b) => inbound.get(b) - inbound.get(a) || a.localeCompare(b));
  const file = (name, lines) => {
    writeFileSync(join(dir, name), gzipSync(lines.join("\n") + "\n"));
    return join(dir, name);
  };
  return {
    vertices: file(
      "v.gz",
      sorted.map((rev, index) => `${index}\t${rev}\t1`)
    ),
    edges: file("e.gz", LINKS.map(([from, to]) => `${id.get(from)}\t${id.get(to)}`).sort()),
    ranks: file("r.gz", [
      "#harmonicc_pos\t#harmonicc_val\t#pr_pos\t#pr_val\t#host_rev\t#n_hosts",
      ...byStrength.map((domain, index) => `${index + 1}\t1.0\t${index + 1}\t0.1\t${reverseDomain(domain)}\t1`)
    ])
  };
}

function bucketFor(out, release) {
  const files = new Map([
    [LINK_GRAPH_MANIFEST_KEY, join(out, "manifest.json")],
    [indexKey(release), join(out, "index.bin")]
  ]);
  for (let pack = 0; pack < 4; pack += 1) files.set(packKey(release, pack), join(out, `pack-000${pack}.bin`));
  return {
    async get(key, options = {}) {
      let bytes;
      try {
        bytes = readFileSync(files.get(key) || "/nonexistent");
      } catch {
        return null;
      }
      if (options.range) bytes = bytes.subarray(options.range.offset, options.range.offset + options.range.length);
      const copy = new Uint8Array(bytes);
      return {
        body: new Blob([copy]).stream(),
        json: async () => JSON.parse(Buffer.from(copy).toString("utf8")),
        arrayBuffer: async () => copy.buffer
      };
    }
  };
}

test("builds a Common Crawl graph and serves authority, referrers and the link gap from R2", async () => {
  const dir = mkdtempSync(join(tmpdir(), "link-graph-"));
  try {
    const out = join(dir, "out");
    const manifest = await buildLinkGraph({ ...writeGraph(dir), release: "test-1", out, log: () => {} });
    assert.equal(manifest.domains, DOMAINS.length);
    assert.equal(manifest.ranked, DOMAINS.length);
    assert.equal(manifest.edges, LINKS.length - 1, "self links are dropped");
    assert.equal(manifest.emitted, 5, "domains nobody links to are left out");

    resetLinkGraphCache();
    const env = { REPORTS: bucketFor(out, "test-1") };
    const big = await lookupDomain(env, "https://www.big.com/pricing");
    assert.equal(big.domain, "big.com");
    assert.equal(big.referringDomains, 4);
    assert.equal(big.authority, 100);
    assert.deepEqual(
      big.refs.map(([domain]) => domain),
      ["rival.com", "site.com", "news.org", "blog.net"],
      "strongest referrer first"
    );
    assert.equal((await lookupDomain(env, "shop.co.uk")).referringDomains, 1);
    assert.equal((await lookupDomain(env, "a.b.shop.co.uk")).domain, "shop.co.uk");
    assert.equal((await lookupDomain(env, "lonely.dev")).found, false);

    const profile = await linkProfile(env, "https://site.com/", ["https://rival.com/", "https://site.com/x"]);
    assert.equal(profile.status, "ready");
    assert.equal(profile.release, "test-1");
    assert.deepEqual(
      profile.competitors.map((row) => row.domain),
      ["rival.com"]
    );
    assert.deepEqual(
      profile.linkGap.map((row) => row.domain),
      ["big.com", "news.org"],
      "blog.net already links to site.com"
    );
    const teaser = linkProfileTeaser(profile);
    assert.deepEqual(Object.keys(teaser).sort(), ["authority", "domain", "linkGapCount", "referringDomains", "status"]);
    assert.equal(teaser.linkGapCount, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    resetLinkGraphCache();
  }
});

test("link data stays off until a release is published", async () => {
  resetLinkGraphCache();
  assert.equal(await linkProfile({ REPORTS: { get: async () => null } }, "https://site.com/"), null);
  assert.equal(await linkProfile({}, "https://site.com/"), null);
  resetLinkGraphCache();
});

const label = fc.stringMatching(/^[a-z0-9]([a-z0-9-]{0,8}[a-z0-9])?$/).filter((text) => !text.startsWith("xn--"));

test("registrable domain is idempotent and a suffix of the host", () => {
  fc.assert(
    fc.property(
      fc.array(label, { minLength: 1, maxLength: 4 }),
      fc.constantFrom("com", "co.uk", "io", "com.au"),
      (labels, tld) => {
        const host = `${labels.join(".")}.${tld}`;
        const domain = registrableDomain(`https://WWW.${host}:8080/path`);
        assert.equal(registrableDomain(domain), domain);
        assert.ok(host.endsWith(domain));
        assert.equal(domain.split(".").length, tld.split(".").length + 1);
      }
    )
  );
});

test("authority is 0-100 and never rises as a domain's position falls", () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 2, max: 2e8 }),
      fc.integer({ min: 1, max: 2e8 }),
      fc.integer({ min: 1, max: 2e8 }),
      (total, a, b) => {
        const [high, low] = [Math.min(a, b), Math.max(a, b)];
        const strong = authorityScore(high, high, total);
        const weak = authorityScore(low, low, total);
        assert.ok(strong >= weak && strong <= 100 && weak >= 0);
      }
    )
  );
  assert.equal(authorityScore(1, 1, 118e6), 100);
});

test("the link gap never lists the site itself or a domain that already links to it", () => {
  const ref = fc.tuple(
    fc.constantFrom("a.com", "b.com", "c.com", "d.com", "me.com", "x.com"),
    fc.integer({ min: 0, max: 100 })
  );
  fc.assert(
    fc.property(
      fc.array(ref, { maxLength: 6 }),
      fc.array(fc.record({ domain: fc.constantFrom("x.com", "y.com"), refs: fc.array(ref, { maxLength: 6 }) }), {
        maxLength: 3
      }),
      (ownRefs, competitors) => {
        const gap = linkGap({ domain: "me.com", refs: ownRefs }, competitors);
        const own = new Set(ownRefs.map(([domain]) => domain));
        for (const row of gap) {
          assert.ok(row.domain !== "me.com" && !own.has(row.domain));
          assert.ok(row.linksTo.length >= 1 && !row.linksTo.includes(row.domain));
        }
      }
    )
  );
});

test("the monthly build finds the newest published web graph without a repo variable", async () => {
  const names = releaseCandidates(new Date(Date.UTC(2026, 0, 15)), 3);
  assert.deepEqual(names, ["cc-main-2025-26-nov-dec-jan", "cc-main-2025-oct-nov-dec", "cc-main-2025-sep-oct-nov"]);
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(url);
    if (!url.includes("cc-main-2026-sep-oct-nov/")) throw new Error(`${url}: HTTP 404`);
  };
  const release = await latestRelease({ now: new Date(Date.UTC(2026, 11, 11)), fetchImpl });
  assert.equal(release, "cc-main-2026-sep-oct-nov");
  assert.match(asked[0], /cc-main-2026-oct-nov-dec\/domain\/cc-main-2026-oct-nov-dec-domain-vertices\.txt\.gz$/);
  assert.equal(await latestRelease({ fetchImpl: async () => Promise.reject(new Error("404")) }), "");
});
