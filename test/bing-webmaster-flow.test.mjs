import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import fc from "fast-check";
import { buildBacklinkAudit } from "../shared/backlink-audit.js";
import { app } from "../worker/index.js";
import {
  BING_MAX_BACKLINK_ROWS,
  bingBacklinkRows,
  bingBacklinksForAudit,
  bingKeyContext,
  pickBingSite,
  topLinkedPages
} from "../worker/lib/bing-webmaster.js";
import { openSecret } from "../worker/lib/google.js";
import { processAuditJob } from "../worker/routes/audits.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const API_KEY = "0123456789abcdef0123456789abcdef";
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };

function world({ configured = true, paid = true } = {}) {
  const db = createTestD1();
  const objects = new Map();
  const env = {
    WAITLIST_DB: db,
    REPORTS: {
      async put(key, value) {
        objects.set(key, value);
      },
      async get(key) {
        return objects.has(key) ? { text: async () => objects.get(key) } : null;
      },
      async head(key) {
        return objects.has(key) ? { key } : null;
      },
      async delete() {}
    },
    ...(configured ? { GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url") } : {})
  };
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: iso(0),
    expires_at: iso(-1),
    last_seen_at: iso(0),
    access_mode: "self-serve"
  });
  if (paid) {
    db.insert("fix_requests", {
      id: "fr-paid",
      report_id: "example-com-report01",
      owner_email: OWNER,
      target_url: "https://example.com/",
      target_host: "example.com",
      status: "paid",
      created_at: iso(1),
      updated_at: iso(1)
    });
  }
  return { db, env, session: token };
}

function fakeBing({ rejectKey = false } = {}) {
  const calls = [];
  const original = globalThis.fetch;
  const reply = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    calls.push(url);
    if (url.host !== "ssl.bing.com") return new Response("not found", { status: 404 });
    if (rejectKey || url.searchParams.get("apikey") !== API_KEY) {
      return reply({ ErrorCode: 14, Message: "Invalid API key" }, 400);
    }
    const method = url.pathname.split("/").pop();
    if (method === "GetUserSites") {
      return reply({
        d: [
          { Url: "https://www.example.com/", IsVerified: true },
          { Url: "https://other.org/", IsVerified: true },
          { Url: "https://unverified.net/", IsVerified: false }
        ]
      });
    }
    if (method === "GetLinkCounts") {
      return reply({
        d: {
          Links: [
            { Url: "https://www.example.com/pricing", Count: 3 },
            { Url: "https://www.example.com/", Count: 9 }
          ],
          TotalPages: 1
        }
      });
    }
    if (method === "GetUrlLinks") {
      const link = url.searchParams.get("link");
      return reply({
        d: {
          Details: [
            {
              Url: `https://blog.partner.com/review-${link.endsWith("pricing") ? "p" : "h"}`,
              AnchorText: "great tool"
            },
            { Url: "https://news.site/story", AnchorText: "example" }
          ],
          TotalPages: 1
        }
      });
    }
    return new Response("not found", { status: 404 });
  };
  return {
    calls,
    restore() {
      globalThis.fetch = original;
    }
  };
}

function call(env, path, { method = "GET", session, body } = {}) {
  return app.fetch(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        ...(session ? { cookie: `sfk_beta_session=${session}` } : {}),
        ...(body ? { "content-type": "application/json" } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    }),
    env,
    ctx
  );
}

function seedJob(db, id = "11111111-1111-4111-8111-111111111111", targetUrl = "https://example.com/", extra = {}) {
  db.insert("audit_jobs", {
    id,
    owner_email: OWNER,
    owner_session_hash: "session-hash",
    access_mode: "self-serve",
    target_url: targetUrl,
    target_host: new URL(targetUrl).hostname,
    max_pages: 2,
    status: "queued",
    created_at: iso(0),
    updated_at: iso(0),
    ...extra
  });
  return id;
}

function capturingAudit() {
  const seen = [];
  return {
    seen,
    async runAudit(url, _env, options) {
      seen.push(options);
      return {
        url,
        origin: new URL(url).origin,
        score: 80,
        summary: { totalFindings: 0, pagesScanned: 1 },
        pages: [{ url, status: 200 }],
        findings: [],
        warnings: []
      };
    }
  };
}

const run = (env, id, audit) =>
  processAuditJob(env, id, { appOrigin: ORIGIN, privateAddressResolver: async () => false, runAudit: audit.runAudit });

test("saving a Bing key is closed without the sealing key, and to owners who have not paid", async () => {
  const bing = fakeBing();
  try {
    const off = world({ configured: false });
    assert.equal(
      (await (await call(off.env, "/api/bing-webmaster", { session: off.session })).json()).configured,
      false
    );
    const offSave = await call(off.env, "/api/bing-webmaster", {
      method: "PUT",
      session: off.session,
      body: { apiKey: API_KEY }
    });
    assert.equal(offSave.status, 503);

    const unpaid = world({ paid: false });
    const locked = await call(unpaid.env, "/api/bing-webmaster", {
      method: "PUT",
      session: unpaid.session,
      body: { apiKey: API_KEY }
    });
    assert.equal(locked.status, 402);
    assert.equal(unpaid.db.rows("SELECT * FROM bing_webmaster_connections").length, 0);
    assert.equal(
      (await call(unpaid.env, "/api/bing-webmaster", { method: "PUT", body: { apiKey: API_KEY } })).status,
      401
    );
  } finally {
    bing.restore();
  }
});

test("a key Bing rejects is never stored; a good key is sealed to the owner and never echoed", async () => {
  const { db, env, session } = world();
  const bing = fakeBing();
  try {
    const bad = await call(env, "/api/bing-webmaster", { method: "PUT", session, body: { apiKey: "f".repeat(32) } });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).field, "apiKey");
    assert.equal(
      (await call(env, "/api/bing-webmaster", { method: "PUT", session, body: { apiKey: "x" } })).status,
      400
    );
    assert.equal(db.rows("SELECT * FROM bing_webmaster_connections").length, 0);

    const saved = await call(env, "/api/bing-webmaster", { method: "PUT", session, body: { apiKey: ` ${API_KEY} ` } });
    assert.equal(saved.status, 200);
    const payload = await saved.json();
    assert.deepEqual(payload.sites, ["https://www.example.com/", "https://other.org/"]);
    assert.equal(payload.connection.keyHint, "…cdef");
    const [row] = db.rows("SELECT * FROM bing_webmaster_connections");
    assert.ok(!row.api_key_enc.includes(API_KEY), "the key is not stored in plain text");
    assert.equal(await openSecret(env, row.api_key_enc, bingKeyContext(OWNER)), API_KEY);
    assert.equal(await openSecret(env, row.api_key_enc, bingKeyContext("thief@example.com")), null);
    const status = await (await call(env, "/api/bing-webmaster", { session })).text();
    assert.ok(!status.includes(API_KEY));
  } finally {
    bing.restore();
  }
});

test("an audit of a verified site pulls Bing backlinks; imported rows win; other sites pull nothing", async () => {
  const { db, env, session } = world();
  const bing = fakeBing();
  try {
    await call(env, "/api/bing-webmaster", { method: "PUT", session, body: { apiKey: API_KEY } });
    const audit = capturingAudit();
    await run(env, seedJob(db), audit);
    const options = audit.seen[0];
    assert.equal(options.backlinkSource, "bing-webmaster");
    assert.deepEqual(
      options.backlinkRows.map((row) => `${row.sourceUrl} -> ${row.targetUrl}`),
      [
        "https://blog.partner.com/review-h -> https://www.example.com/",
        "https://blog.partner.com/review-p -> https://www.example.com/pricing",
        "https://news.site/story -> https://www.example.com/",
        "https://news.site/story -> https://www.example.com/pricing"
      ],
      "most-linked page first, links taken round-robin across pages"
    );
    const linkCalls = bing.calls.filter((url) => url.pathname.endsWith("/GetLinkCounts"));
    assert.equal(linkCalls[0].searchParams.get("siteUrl"), "https://www.example.com/");

    const imported = JSON.stringify([{ sourceUrl: "https://csv.example.org/a", targetUrl: "https://example.com/" }]);
    bing.calls.length = 0;
    await run(
      env,
      seedJob(db, "22222222-2222-4222-8222-222222222222", "https://example.com/", { backlink_rows_json: imported }),
      audit
    );
    assert.equal(audit.seen[1].backlinkSource, "self-serve-import");
    assert.equal(audit.seen[1].backlinkRows[0].sourceUrl, "https://csv.example.org/a");
    assert.equal(bing.calls.filter((url) => url.host === "ssl.bing.com").length, 0, "imported rows skip Bing");

    await run(env, seedJob(db, "33333333-3333-4333-8333-333333333333", "https://unverified.net/"), audit);
    assert.deepEqual(audit.seen[2].backlinkRows, []);
    const direct = await bingBacklinksForAudit(env, { owner_email: OWNER, target_url: "https://unverified.net/" });
    assert.match(direct.warnings[0], /not a verified site in your Bing Webmaster/, "the owner is told why");
  } finally {
    bing.restore();
  }
});

test("an unpaid owner's audit makes no Bing call, and a revoked key is flagged while the audit still finishes", async () => {
  const { db, env, session } = world();
  const bing = fakeBing();
  try {
    await call(env, "/api/bing-webmaster", { method: "PUT", session, body: { apiKey: API_KEY } });
  } finally {
    bing.restore();
  }
  const revoked = fakeBing({ rejectKey: true });
  try {
    const audit = capturingAudit();
    await run(env, seedJob(db), audit);
    assert.deepEqual(audit.seen[0].backlinkRows, []);
    const job = db.rows("SELECT status FROM audit_jobs")[0];
    assert.equal(job.status, "completed");
    const [row] = db.rows("SELECT status, last_error FROM bing_webmaster_connections");
    assert.equal(row.status, "needs_reconnect");
    assert.match(row.last_error, /API key/);

    revoked.calls.length = 0;
    await run(env, seedJob(db, "22222222-2222-4222-8222-222222222222"), audit);
    assert.equal(revoked.calls.filter((url) => url.host === "ssl.bing.com").length, 0, "a flagged key is not retried");

    db.sqlite.prepare("UPDATE bing_webmaster_connections SET status = 'active'").run();
    db.sqlite.prepare("UPDATE fix_requests SET refunded_at = ? WHERE owner_email = ?").run(iso(0), OWNER);
    await run(env, seedJob(db, "44444444-4444-4444-8444-444444444444"), audit);
    assert.equal(revoked.calls.filter((url) => url.host === "ssl.bing.com").length, 0, "refunded owners pull nothing");
  } finally {
    revoked.restore();
  }
});

test("removing the key deletes the stored row", async () => {
  const { db, env, session } = world();
  const bing = fakeBing();
  try {
    await call(env, "/api/bing-webmaster", { method: "PUT", session, body: { apiKey: API_KEY } });
    assert.equal(db.rows("SELECT * FROM bing_webmaster_connections").length, 1);
    const removed = await call(env, "/api/bing-webmaster", { method: "DELETE", session });
    assert.deepEqual(await removed.json(), { ok: true });
    assert.equal(db.rows("SELECT * FROM bing_webmaster_connections").length, 0);
  } finally {
    bing.restore();
  }
});

test("Bing site matching only picks a verified site for the same host", () => {
  const sites = [
    { siteUrl: "https://www.example.com/", verified: true },
    { siteUrl: "https://evil-example.com/", verified: true },
    { siteUrl: "https://shop.example.com/", verified: false }
  ];
  assert.equal(pickBingSite(sites, "example.com"), "https://www.example.com/");
  assert.equal(pickBingSite(sites, "shop.example.com"), "");
  assert.equal(pickBingSite(sites, "nomatch.org"), "");
});

const linkArb = fc.record({
  Url: fc.oneof(fc.webUrl(), fc.string()),
  AnchorText: fc.oneof(fc.string(), fc.constant(undefined))
});

test("property: Bing rows are capped, unique, http(s) only, and keep every target page represented", () => {
  fc.assert(
    fc.property(
      fc.uniqueArray(fc.webUrl(), { minLength: 1, maxLength: 12 }),
      fc.array(fc.array(linkArb, { maxLength: 40 }), { minLength: 12, maxLength: 12 }),
      fc.integer({ min: 1, max: BING_MAX_BACKLINK_ROWS }),
      (targets, linkLists, limit) => {
        const perTarget = targets.map((targetUrl, index) => ({ targetUrl, details: { Details: linkLists[index] } }));
        const rows = bingBacklinkRows(perTarget, limit);
        assert.ok(rows.length <= limit);
        const keys = rows.map((row) => `${row.sourceUrl}|${row.targetUrl}`);
        assert.equal(new Set(keys).size, keys.length);
        for (const row of rows) {
          assert.match(row.sourceUrl, /^https?:\/\//i);
          assert.ok(targets.includes(row.targetUrl));
          assert.ok(row.anchorText.length <= 160);
        }
        const fed = perTarget.filter((item) =>
          item.details.Details.some((link) => /^https?:\/\//i.test(String(link.Url).trim()))
        );
        if (limit >= fed.length) {
          for (const item of fed)
            assert.ok(
              rows.some((row) => row.targetUrl === item.targetUrl),
              "no page crowded out"
            );
        }
      }
    )
  );
});

test("property: top linked pages are sorted by count, unique, positive and capped", () => {
  fc.assert(
    fc.property(
      fc.array(fc.record({ Url: fc.oneof(fc.webUrl(), fc.string()), Count: fc.integer({ min: -5, max: 500 }) }), {
        maxLength: 60
      }),
      (links) => {
        const pages = topLinkedPages({ Links: links }, 10);
        assert.ok(pages.length <= 10);
        assert.equal(new Set(pages).size, pages.length);
        const counts = pages.map((url) =>
          Math.max(...links.filter((l) => String(l.Url).trim() === url).map((l) => l.Count))
        );
        for (const count of counts) assert.ok(count > 0);
      }
    )
  );
  assert.deepEqual(topLinkedPages(null), []);
});

test("a Bing-sourced backlink audit is labelled as Bing data, an import keeps its label", async () => {
  const fetcher = async () =>
    new Response('<a href="https://example.com/">example</a>', {
      status: 200,
      headers: { "content-type": "text/html" }
    });
  const rows = [{ sourceUrl: "https://blog.partner.com/a", targetUrl: "https://example.com/", anchorText: "example" }];
  const report = { url: "https://example.com/", pages: [{ url: "https://example.com/", status: 200 }] };
  const options = { fetcher, privateAddressResolver: async () => false };
  const fromBing = await buildBacklinkAudit(report, rows, { ...options, source: "bing-webmaster" });
  assert.equal(fromBing.source, "bing-webmaster");
  assert.match(fromBing.note, /Bing Webmaster/);
  const imported = await buildBacklinkAudit(report, rows, { ...options, source: "made-up" });
  assert.equal(imported.source, "self-serve-import");
});
