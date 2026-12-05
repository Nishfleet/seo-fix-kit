import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import {
  OTHER_SEGMENT,
  autoSegments,
  cleanSegments,
  segmentBaseline,
  segmentMatcher,
  summarizeSegments
} from "../shared/page-segments.js";
import { createTestD1 } from "./support/d1.mjs";

const page = (path, score, critical = 0, warnings = 0, notices = 0) => ({
  url: `https://a.example${path}`,
  score,
  critical,
  warnings,
  notices
});

test("patterns match path prefixes and * wildcards, case-insensitively", () => {
  assert.equal(segmentMatcher("/blog/")("/blog/post"), true);
  assert.equal(segmentMatcher("/blog/")("/Blog/post"), true);
  assert.equal(segmentMatcher("/blog/")("/blogroll"), false);
  assert.equal(segmentMatcher("shop/*/sale")("/shop/shoes/sale/a"), true);
  assert.equal(segmentMatcher("/shop/*/sale")("/shop/sale"), false);
  assert.equal(segmentMatcher("/a.b(c)")("/a.b(c)/x"), true);
  assert.equal(segmentMatcher("/a.b")("/axb"), false);
  assert.equal(segmentMatcher("")("/x"), false);
});

test("segments are validated with plain-language errors", () => {
  assert.deepEqual(cleanSegments([{ name: " Blog ", pattern: "blog/" }]), {
    segments: [{ name: "Blog", pattern: "/blog/" }]
  });
  assert.match(cleanSegments([{ name: "", pattern: "/x" }]).error, /name and a URL pattern/);
  assert.match(cleanSegments([{ name: "A", pattern: "https://a.example/x" }]).error, /not a full address/);
  assert.match(cleanSegments([{ name: "A", pattern: "/a b" }]).error, /space/);
  assert.match(
    cleanSegments([
      { name: "A", pattern: "/a" },
      { name: "a", pattern: "/b" }
    ]).error,
    /Two segments/
  );
  assert.match(cleanSegments(Array.from({ length: 21 }, (_, i) => ({ name: `S${i}`, pattern: "/x" }))).error, /20/);
  assert.match(cleanSegments("nope").error, /list of segments/);
  assert.deepEqual(cleanSegments({ segments: [] }), { segments: [] });
});

test("auto segments use top folders with at least two pages", () => {
  const pages = [
    page("/", 90),
    page("/blog/a", 80),
    page("/blog/b", 70),
    page("/shop/x", 60),
    page("/shop/y", 50),
    page("/about", 90)
  ];
  assert.deepEqual(autoSegments(pages), [
    { name: "/blog/", pattern: "/blog/" },
    { name: "/shop/", pattern: "/shop/" }
  ]);
});

test("summaries put each page in its first matching segment, count issues and compare with the baseline", () => {
  const segments = [
    { name: "Sale", pattern: "/shop/*/sale" },
    { name: "Shop", pattern: "/shop/" },
    { name: "Blog", pattern: "/blog/" }
  ];
  const now = [
    page("/shop/shoes/sale", 40, 1, 2),
    page("/shop/shoes", 80, 0, 1, 1),
    page("/shop/hats", 60, 0, 2),
    page("/blog/a", 90),
    page("/contact", 100)
  ];
  const before = segmentBaseline({
    id: "r1",
    pageSummaries: [page("/shop/shoes/sale", 30, 2, 2), page("/shop/shoes", 70, 0, 3), page("/contact", 100)]
  });
  const rows = summarizeSegments(now, segments, before);
  assert.deepEqual(
    rows.map((row) => [row.name, row.pages, row.score, row.critical, row.warnings, row.notices]),
    [
      ["Sale", 1, 40, 1, 2, 0],
      ["Shop", 2, 70, 0, 3, 1],
      ["Blog", 1, 90, 0, 0, 0],
      [OTHER_SEGMENT, 1, 100, 0, 0, 0]
    ]
  );
  assert.deepEqual(rows[0].change, { score: 10, issues: -1, pages: 0 });
  assert.deepEqual(rows[1].change, { score: 0, issues: 1, pages: 1 });
  assert.equal(rows[2].change, null);
  assert.deepEqual(rows[1].worst, ["/shop/hats", "/shop/shoes"]);
  assert.equal(segmentBaseline({}), null);
  assert.equal(
    rows.reduce((sum, row) => sum + row.pages, 0),
    now.length,
    "every page lands in exactly one segment"
  );
});

test("owners save, read and clear segments per site; signed-out visitors can't", async () => {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  const at = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: "owner@example.com",
    created_at: at,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: at,
    access_mode: "self-serve"
  });
  const env = { WAITLIST_DB: db };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const call = (method, body, signedIn = true) =>
    app.fetch(
      new Request("https://seofixkit.com/api/sites/www.a.example/segments", {
        method,
        headers: { ...(signedIn ? { cookie: `sfk_beta_session=${token}` } : {}), "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {})
      }),
      env,
      ctx
    );
  assert.equal((await call("GET", null, false)).status, 401);
  assert.deepEqual(await (await call("GET")).json(), { ok: true, site: "a.example", custom: false, segments: [] });
  const bad = await call("PUT", { segments: [{ name: "Blog", pattern: "" }] });
  assert.equal(bad.status, 400);
  const saved = await (await call("PUT", { segments: [{ name: "Blog", pattern: "/blog/" }] })).json();
  assert.deepEqual(saved.segments, [{ name: "Blog", pattern: "/blog/" }]);
  await call("PUT", { segments: [{ name: "Shop", pattern: "/shop/" }] });
  assert.deepEqual((await (await call("GET")).json()).segments, [{ name: "Shop", pattern: "/shop/" }]);
  assert.equal((await (await call("PUT", { segments: [] })).json()).custom, false);
  assert.equal((await (await call("GET")).json()).custom, false);
});
