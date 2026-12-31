import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import fc from "fast-check";
import { mergeBacklinkParts, scanWatFiles, shareOf, r2Ready } from "../server/build-backlinks.js";
import {
  BACKLINKS_POINTER_KEY,
  BACKLINKS_TARGETS_KEY,
  backlinksKey,
  mergeBacklinkTargets,
  mergeVendorBacklinks,
  pageBacklinks,
  parseDataForSeoBacklinks
} from "../shared/backlinks.js";
import { linkProfileTeaser, registrableDomain } from "../shared/link-graph.js";
import { backlinksFor, rememberBacklinkTargets, resetBacklinksCache } from "../worker/lib/backlinks.js";
import { vendorBacklinksFor } from "../worker/lib/paid-backlinks.js";

const TARGETS = ["site.com", "rival.com", "shop.co.uk"];

function watRecord(uri, links, { head = {}, type = "response", escapeSlashes = false } = {}) {
  const payload = {
    Container: { Filename: "test.warc.gz", Compressed: true },
    Envelope: {
      Format: "WARC",
      "WARC-Header-Metadata": { "WARC-Type": type, "WARC-Target-URI": uri },
      "Payload-Metadata": {
        "Actual-Content-Type": "application/http; msgtype=response",
        "HTTP-Response-Metadata": {
          "Response-Message": { Status: "200" },
          "HTML-Metadata": { Head: { Title: "Page", ...head }, Links: links }
        }
      }
    }
  };
  let json = JSON.stringify(payload);
  if (escapeSlashes) json = json.replaceAll("/", "\\/");
  const header = `WARC/1.0\r\nWARC-Type: metadata\r\nWARC-Target-URI: ${uri}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(json)}\r\n\r\n`;
  return gzipSync(`${header}${json}\r\n\r\n`);
}

function watFile(dir, name, records) {
  const info = gzipSync("WARC/1.0\r\nWARC-Type: warcinfo\r\nContent-Length: 2\r\n\r\nok\r\n\r\n");
  writeFileSync(join(dir, name), Buffer.concat([info, ...records]));
  return join(dir, name);
}

function writeWat(dir) {
  return [
    watFile(dir, "a.wat.gz", [
      watRecord("https://blog.net/post", [
        { path: "A@/href", url: "https://www.site.com/pricing", text: "  best   pricing tool " },
        { path: "A@/href", url: "/about", text: "About" },
        { path: "IMG@/src", url: "https://site.com/logo.png", alt: "logo" },
        { path: "A@/href", url: "https://rival.com/", text: "rival", rel: "nofollow noopener" },
        { path: "A@/href", url: "//shop.co.uk/x#top", text: "shop" },
        { path: "A@/href", url: "javascript:void(0)", text: "js" }
      ]),
      watRecord("https://site.com/blog", [
        { path: "A@/href", url: "https://site.com/", text: "home" },
        { path: "A@/href", url: "https://rival.com/compare", text: "compare" }
      ])
    ]),
    watFile(dir, "b.wat.gz", [
      watRecord("http://a.b.shop.co.uk/page", [{ path: "A@/href", url: "https://shop.co.uk/", text: "home" }]),
      watRecord("https://blog.net/post", [{ path: "A@/href", url: "https://www.site.com/pricing", text: "dupe" }]),
      watRecord("https://news.org/a", [{ path: "A@/href", url: "https://site.com/docs", text: "docs" }], {
        escapeSlashes: true
      })
    ]),
    watFile(dir, "c.wat.gz", [
      Buffer.from(gzipSync('WARC/1.0\r\nContent-Length: 20\r\n\r\n{"HTML-Metadata": nope\r\n\r\n')),
      watRecord("https://spam.biz/", [{ path: "A@/href", url: "https://site.com/" }], { type: "request" }),
      watRecord("https://forum.io/t/1", [{ path: "A@/href", url: "img/x", text: "rel" }], {
        head: { Base: "https://site.com/" }
      })
    ])
  ];
}

function bucketFor(files) {
  return {
    async get(key) {
      let bytes;
      try {
        bytes = readFileSync(files.get(key) || "/nonexistent");
      } catch {
        return null;
      }
      const copy = new Uint8Array(bytes);
      return {
        body: new Blob([copy]).stream(),
        json: async () => JSON.parse(Buffer.from(copy).toString("utf8"))
      };
    }
  };
}

test("builds page-level backlinks from WAT files and serves them from R2", async () => {
  const dir = mkdtempSync(join(tmpdir(), "backlinks-"));
  try {
    const files = writeWat(dir);
    const parts = [];
    for (const shard of ["0/2", "1/2"]) {
      parts.push(
        await scanWatFiles({
          files: shareOf(files, shard),
          targets: TARGETS,
          crawl: "test-1",
          shard,
          log: () => {}
        })
      );
    }
    assert.equal(
      parts.reduce((total, part) => total + part.files, 0),
      3
    );
    const out = join(dir, "out");
    const { pointer } = mergeBacklinkParts({ parts, crawl: "test-1", previous: "test-0", out });
    assert.equal(pointer.targets, 3);
    assert.equal(pointer.withLinks, 3);

    const read = (domain) => JSON.parse(gunzipSync(readFileSync(join(out, `${domain}.json.gz`))).toString("utf8"));
    const site = read("site.com");
    assert.deepEqual(site.links.map((link) => [link.source, link.target, link.anchor]).sort(), [
      ["https://blog.net/post", "https://www.site.com/pricing", "best pricing tool"],
      ["https://forum.io/t/1", "https://site.com/img/x", "rel"],
      ["https://news.org/a", "https://site.com/docs", "docs"]
    ]);
    assert.equal(site.total, 3, "the same link seen in two files is counted once");
    const rival = read("rival.com");
    assert.deepEqual(rival.links.map((link) => [link.source, link.nofollow]).sort(), [
      ["https://blog.net/post", true],
      ["https://site.com/blog", false]
    ]);
    assert.deepEqual(
      read("shop.co.uk").links.map((link) => link.target),
      ["https://shop.co.uk/x"],
      "subdomains of the target are internal links"
    );

    const old = join(dir, "old");
    mergeBacklinkParts({
      parts: [
        {
          targets: ["site.com"],
          links: { "site.com": [["https://gone.org/", "https://site.com/", "old", 0]] }
        },
        { targets: [], links: { "site.com": [["https://blog.net/post", "https://site.com/", "x", 0]] } }
      ],
      crawl: "test-0",
      out: old
    });
    resetBacklinksCache();
    const env = {
      REPORTS: bucketFor(
        new Map([
          [BACKLINKS_POINTER_KEY, join(out, "current.json")],
          [backlinksKey("test-1", "site.com"), join(out, "site.com.json.gz")],
          [backlinksKey("test-0", "site.com"), join(old, "site.com.json.gz")]
        ])
      )
    };
    const backlinks = await backlinksFor(env, "site.com", [["news.org", 60]]);
    assert.equal(backlinks.crawl, "test-1");
    assert.equal(backlinks.previousCrawl, "test-0");
    assert.equal(backlinks.links[0].source, "https://news.org/a", "strongest referrer first");
    assert.equal(backlinks.links[0].authority, 60);
    assert.deepEqual(
      backlinks.links.filter((link) => link.isNew).map((link) => registrableDomain(link.source)),
      ["news.org", "forum.io"]
    );
    assert.deepEqual(backlinks.lostSourceDomains, ["gone.org"]);
    assert.equal(await backlinksFor(env, "rival.com"), null, "no file means not tracked");

    const teaser = linkProfileTeaser({
      status: "ready",
      target: { domain: "site.com", authority: 30, referringDomains: 3 },
      linkGap: [],
      backlinks
    });
    assert.equal(teaser.backlinkCount, 3);
    assert.ok(!JSON.stringify(teaser).includes("http"), "teasers carry counts only");
  } finally {
    rmSync(dir, { recursive: true, force: true });
    resetBacklinksCache();
  }
});

test("backlinks stay off until a crawl is published, and paid audits record their targets", async () => {
  resetBacklinksCache();
  assert.equal(await backlinksFor({ REPORTS: { get: async () => null } }, "site.com"), null);
  assert.equal(await backlinksFor({}, "site.com"), null);

  const stored = new Map();
  const bucket = {
    get: async (key) => (stored.has(key) ? { json: async () => JSON.parse(stored.get(key)) } : null),
    put: async (key, value) => stored.set(key, value)
  };
  await rememberBacklinkTargets(
    { REPORTS: bucket },
    ["https://www.site.com/x", "https://rival.com", "bad"],
    "2026-12-01"
  );
  assert.deepEqual(Object.keys(JSON.parse(stored.get(BACKLINKS_TARGETS_KEY)).domains).sort(), [
    "rival.com",
    "site.com"
  ]);
  const { changed } = mergeBacklinkTargets(JSON.parse(stored.get(BACKLINKS_TARGETS_KEY)), ["site.com"], "2026-12-03");
  assert.equal(changed, false, "a domain seen this week is not rewritten");
  const later = mergeBacklinkTargets(JSON.parse(stored.get(BACKLINKS_TARGETS_KEY)), [], "2027-06-01");
  assert.deepEqual(later.file.domains, {}, "targets nobody audited for 120 days drop out");
  resetBacklinksCache();
});

test("only external links to a target domain are kept", () => {
  const host = fc
    .tuple(
      fc.constantFrom("", "www.", "blog.", "a.b."),
      fc.constantFrom("site.com", "rival.com", "shop.co.uk", "other.net", "co.uk", "news.org")
    )
    .map(([sub, domain]) => `${sub}${domain}`);
  const link = fc.record({
    path: fc.constantFrom("A@/href", "AREA@/href", "IMG@/src", "LINK@/href"),
    url: fc.oneof(
      fc
        .tuple(fc.constantFrom("https://", "http://", "//"), host, fc.constantFrom("", "/", "/p?q=1"))
        .map((p) => p.join("")),
      fc.constantFrom("/x", "x.html", "mailto:a@site.com", "#top")
    ),
    text: fc.string({ maxLength: 20 })
  });
  const targets = new Set(TARGETS);
  fc.assert(
    fc.property(host, fc.array(link, { maxLength: 8 }), (sourceHost, links) => {
      const source = `https://${sourceHost}/page`;
      const record = {
        Envelope: {
          "WARC-Header-Metadata": { "WARC-Target-URI": source },
          "Payload-Metadata": { "HTTP-Response-Metadata": { "HTML-Metadata": { Links: links } } }
        }
      };
      for (const row of pageBacklinks(record, targets)) {
        const domain = registrableDomain(row.target);
        assert.ok(targets.has(domain));
        assert.equal(row.domain, domain);
        assert.notEqual(domain, registrableDomain(source));
        assert.ok(row.anchor.length <= 200);
      }
    })
  );
});

test("DataForSEO backlinks are paid per call, cached a week, and merged by source", async () => {
  const now = Date.parse("2026-12-05T00:00:00Z");
  const payload = {
    tasks: [
      {
        status_code: 20000,
        result: [
          {
            total_count: 4210,
            items: [
              {
                url_from: "https://blog.example/post",
                url_to: "https://site.com/guide",
                anchor: "great guide",
                dofollow: true,
                domain_from_rank: 71.4,
                first_seen: "2026-11-28 10:00:00 +00:00"
              },
              {
                url_from: "https://news.org/a",
                url_to: "https://site.com/",
                dofollow: false,
                domain_from_rank: 50,
                first_seen: "2024-01-01 00:00:00 +00:00"
              },
              { url_from: "javascript:alert(1)", url_to: "https://site.com/" }
            ]
          }
        ]
      }
    ]
  };
  const parsed = parseDataForSeoBacklinks(payload, now);
  assert.equal(parsed.total, 4210);
  assert.equal(parsed.links.length, 2, "non-web URLs are dropped");
  assert.deepEqual(
    parsed.links.map((link) => [link.vendorRank, link.isNew, link.nofollow]),
    [
      [71, true, false],
      [50, false, true]
    ]
  );
  assert.equal(parseDataForSeoBacklinks({ tasks: [{ result: null }] }), null);

  const merged = mergeVendorBacklinks(
    { links: [{ source: "https://news.org/a", target: "https://site.com/", authority: 60 }], topTargets: [] },
    { ...parsed, checkedAt: "2026-12-05T00:00:00.000Z" }
  );
  assert.deepEqual(
    merged.links.map((link) => link.source),
    ["https://blog.example/post", "https://news.org/a"],
    "a source already found is not repeated; strongest first"
  );
  assert.deepEqual([merged.vendor.total, merged.vendor.added, merged.vendor.newLast30], [4210, 1, 1]);
  assert.equal(mergeVendorBacklinks(null, parsed).crawl, "", "works without a Common Crawl file");
  assert.equal(mergeVendorBacklinks(null, null), null);

  const stored = new Map();
  const env = {
    DATAFORSEO_LOGIN: "login",
    DATAFORSEO_PASSWORD: "secret",
    REPORTS: {
      get: async (key) => (stored.has(key) ? { json: async () => JSON.parse(stored.get(key)) } : null),
      put: async (key, value) => stored.set(key, value)
    }
  };
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify(payload), { status: 200 });
  };
  const paid = { owner_email: "owner@site.com", access_mode: "founder-override" };
  const first = await vendorBacklinksFor(env, paid, "site.com", { fetcher, now });
  assert.equal(first.cached, false);
  assert.equal(calls[0].url, "https://api.dataforseo.com/v3/backlinks/backlinks/live");
  assert.equal(calls[0].body[0].target, "site.com");
  assert.equal(calls[0].body[0].mode, "one_per_domain");
  const again = await vendorBacklinksFor(env, paid, "site.com", { fetcher, now: now + 86_400_000 });
  assert.equal(again.cached, true);
  assert.equal(calls.length, 1, "a second audit within a week costs nothing");
  assert.equal(
    await vendorBacklinksFor(env, { owner_email: "free@site.com" }, "other.com", { fetcher, now }),
    null,
    "unpaid owners never trigger a call"
  );
  assert.equal(
    await vendorBacklinksFor(env, { owner_email: "free@site.com" }, "site.com", { fetcher, now }),
    null,
    "a cached paid result is never shown to an owner whose plan doesn't cover the site"
  );
  assert.equal(await vendorBacklinksFor({ ...env, PAID_BACKLINKS: "false" }, paid, "x.com", { fetcher, now }), null);
  assert.equal(calls.length, 1);
});

test("data runs skip when the token has no R2 access, and fail on anything else", async () => {
  const refused = (status) => ({
    get: async () => {
      throw Object.assign(new Error(`HTTP ${status}`), { status });
    }
  });
  assert.equal(await r2Ready({ get: async () => null }), true);
  assert.equal(await r2Ready(refused(403)), false);
  await assert.rejects(r2Ready(refused(401)), /HTTP 401/);
  await assert.rejects(r2Ready(refused(500)), /HTTP 500/);
});
