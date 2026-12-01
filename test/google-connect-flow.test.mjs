import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { openSecret, sealSecret, tokenContext } from "../worker/lib/google.js";
import { processAuditJob } from "../worker/routes/audits.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const REFRESH = "1//refresh-token-secret";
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
    ...(configured
      ? {
          GOOGLE_OAUTH_CLIENT_ID: "client-id.apps.googleusercontent.com",
          GOOGLE_OAUTH_CLIENT_SECRET: "client-secret",
          GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url")
        }
      : {})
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

function fakeGoogle({ refreshError = "" } = {}) {
  const calls = [];
  const original = globalThis.fetch;
  const reply = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const body = init.body ? String(init.body) : "";
    calls.push({ url, method: init.method || "GET", body, headers: new Headers(init.headers || {}) });
    if (url.href === "https://oauth2.googleapis.com/token") {
      const form = new URLSearchParams(body);
      if (form.get("grant_type") === "authorization_code") {
        const claims = Buffer.from(JSON.stringify({ email: "owner@gmail.com", email_verified: true })).toString(
          "base64url"
        );
        return reply({
          access_token: "access-1",
          refresh_token: REFRESH,
          scope:
            "openid https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/analytics.readonly",
          id_token: `e30.${claims}.sig`
        });
      }
      if (refreshError)
        return reply({ error: refreshError, error_description: "Token has been expired or revoked." }, 400);
      return reply({ access_token: "access-2", scope: "" });
    }
    if (url.href === "https://oauth2.googleapis.com/revoke") return reply({});
    if (url.pathname === "/webmasters/v3/sites") {
      return reply({
        siteEntry: [
          { siteUrl: "sc-domain:example.com", permissionLevel: "siteOwner" },
          { siteUrl: "https://other.com/", permissionLevel: "siteOwner" },
          { siteUrl: "sc-domain:unverified.com", permissionLevel: "siteUnverifiedUser" }
        ]
      });
    }
    if (url.pathname.endsWith("/searchAnalytics/query")) {
      const query = JSON.parse(body);
      if (query.dimensions.join() === "query,page") {
        return reply({
          rows: [
            {
              keys: ["seo fix kit", "https://example.com/pricing"],
              clicks: 120,
              impressions: 2400,
              ctr: 0.05,
              position: 3.2
            },
            {
              keys: ["audit tool", "https://www.example.com/blog/a"],
              clicks: 4,
              impressions: 900,
              ctr: 0.004,
              position: 12.1
            },
            { keys: ["other", "https://shop.example.com/x"], clicks: 50, impressions: 500, ctr: 0.1, position: 2 }
          ]
        });
      }
      return reply({
        rows: [
          { keys: ["https://example.com/pricing"], clicks: 130, impressions: 2600, position: 3.1 },
          { keys: ["https://www.example.com/blog/a"], clicks: 40, impressions: 9000, position: 11 },
          { keys: ["https://shop.example.com/x"], clicks: 50, impressions: 500, position: 2 }
        ]
      });
    }
    if (url.pathname.endsWith("/sitemaps")) {
      return reply({
        sitemap: [{ path: "https://example.com/sitemap.xml", errors: "2", warnings: "0", isPending: false }]
      });
    }
    if (url.pathname === "/v1/urlInspection/index:inspect") {
      const { inspectionUrl } = JSON.parse(body);
      const blocked = inspectionUrl.endsWith("/blog/a");
      return reply({
        inspectionResult: {
          indexStatusResult: blocked
            ? {
                verdict: "FAIL",
                coverageState: "Excluded by 'noindex' tag",
                indexingState: "BLOCKED_BY_META_TAG",
                robotsTxtState: "ALLOWED",
                pageFetchState: "SUCCESSFUL"
              }
            : { verdict: "PASS", coverageState: "Submitted and indexed", robotsTxtState: "ALLOWED" }
        }
      });
    }
    if (url.pathname === "/v1beta/accountSummaries") {
      return reply({
        accountSummaries: [
          {
            displayName: "Example Inc",
            propertySummaries: [
              { property: "properties/111", displayName: "Other site" },
              { property: "properties/222", displayName: "Example.com" }
            ]
          }
        ]
      });
    }
    if (url.pathname === "/v1beta/properties/111/dataStreams") {
      return reply({ dataStreams: [{ webStreamData: { defaultUri: "https://other.com" } }] });
    }
    if (url.pathname === "/v1beta/properties/222/dataStreams") {
      return reply({ dataStreams: [{ webStreamData: { defaultUri: "https://www.example.com/" } }] });
    }
    if (url.pathname === "/v1beta/properties/222:runReport") {
      return reply({
        metadata: { currencyCode: "USD" },
        rows: [
          {
            dimensionValues: [{ value: "www.example.com" }, { value: "/pricing" }],
            metricValues: [{ value: "300" }, { value: "18" }, { value: "540.5" }]
          },
          {
            dimensionValues: [{ value: "www.example.com" }, { value: "/blog/a" }],
            metricValues: [{ value: "220" }, { value: "0" }, { value: "0" }]
          },
          {
            dimensionValues: [{ value: "shop.example.com" }, { value: "/x" }],
            metricValues: [{ value: "999" }, { value: "99" }, { value: "0" }]
          }
        ]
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

function call(env, path, { method = "GET", session, body, cookie = "" } = {}) {
  const cookies = [session ? `sfk_beta_session=${session}` : "", cookie].filter(Boolean).join("; ");
  return app.fetch(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: { ...(cookies ? { cookie: cookies } : {}), ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined
    }),
    env,
    ctx
  );
}

async function connect(env, session) {
  const started = await call(env, "/api/google/connect", { method: "POST", session });
  assert.equal(started.status, 200);
  const { url } = await started.json();
  const cookie = started.headers.get("set-cookie").split(";")[0];
  const state = new URL(url).searchParams.get("state");
  const done = await call(env, `/api/google/callback?state=${state}&code=auth-code`, { cookie });
  return { started, url: new URL(url), cookie, state, done };
}

function seedJob(db, id = "11111111-1111-4111-8111-111111111111", targetUrl = "https://example.com/") {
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
    updated_at: iso(0)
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

test("connecting is closed until the server has Google credentials, and to owners who have not paid", async () => {
  const unconfigured = world({ configured: false });
  const closed = await call(unconfigured.env, "/api/google/connect", { method: "POST", session: unconfigured.session });
  assert.equal(closed.status, 503);
  assert.equal(
    (await (await call(unconfigured.env, "/api/google", { session: unconfigured.session })).json()).configured,
    false
  );

  const unpaid = world({ paid: false });
  const locked = await call(unpaid.env, "/api/google/connect", { method: "POST", session: unpaid.session });
  assert.equal(locked.status, 402);
  assert.equal((await locked.json()).code, "PAID_FEATURE_LOCKED");
  assert.equal((await call(unpaid.env, "/api/google/connect", { method: "POST" })).status, 401);
});

test("connect sends the owner to Google with PKCE, offline access and read-only scopes, then seals the token", async () => {
  const { db, env, session } = world();
  const google = fakeGoogle();
  try {
    const { started, url, done } = await connect(env, session);
    assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    assert.equal(url.searchParams.get("redirect_uri"), `${ORIGIN}/api/google/callback`);
    assert.equal(url.searchParams.get("access_type"), "offline");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.match(url.searchParams.get("code_challenge"), /^[A-Za-z0-9_-]{43}$/);
    assert.deepEqual(url.searchParams.get("scope").split(" ").sort(), [
      "email",
      "https://www.googleapis.com/auth/analytics.readonly",
      "https://www.googleapis.com/auth/webmasters.readonly",
      "openid"
    ]);
    const cookie = started.headers.get("set-cookie");
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Path=\/api\/google\/callback/i);
    assert.match(cookie, /Secure/i);

    assert.equal(done.status, 303);
    assert.equal(done.headers.get("location"), `${ORIGIN}/beta/sites?google=connected`);
    assert.match(done.headers.get("set-cookie"), /Max-Age=0/);

    const exchange = google.calls.find((entry) => entry.url.href === "https://oauth2.googleapis.com/token");
    const form = new URLSearchParams(exchange.body);
    assert.equal(form.get("code"), "auth-code");
    const challenge = createHash("sha256").update(form.get("code_verifier")).digest("base64url");
    assert.equal(
      challenge,
      url.searchParams.get("code_challenge"),
      "the verifier matches the challenge sent to Google"
    );

    const [row] = db.rows("SELECT * FROM google_connections");
    assert.equal(row.owner_email, OWNER);
    assert.equal(row.google_email, "owner@gmail.com");
    assert.equal(row.status, "active");
    assert.ok(
      !JSON.stringify(db.rows("SELECT * FROM google_connections")).includes(REFRESH),
      "no plaintext token in D1"
    );
    assert.equal(await openSecret(env, row.refresh_token_enc, tokenContext(OWNER)), REFRESH);
    assert.equal(await openSecret(env, row.refresh_token_enc, tokenContext("attacker@example.com")), null);

    const status = await (await call(env, "/api/google", { session })).json();
    assert.deepEqual(status.connection.scopes, { searchConsole: true, analytics: true });
    assert.equal(JSON.stringify(status).includes("refresh"), false);
  } finally {
    google.restore();
  }
});

test("the callback refuses a forged, missing, swapped or expired state and never stores a token", async () => {
  const { db, env, session } = world();
  const google = fakeGoogle();
  try {
    const started = await call(env, "/api/google/connect", { method: "POST", session });
    const cookie = started.headers.get("set-cookie").split(";")[0];
    const state = new URL((await started.json()).url).searchParams.get("state");

    const forged = await call(env, `/api/google/callback?state=not-${state}&code=x`, { cookie });
    assert.equal(forged.headers.get("location"), `${ORIGIN}/beta/sites?google=expired`);
    const noCookie = await call(env, `/api/google/callback?state=${state}&code=x`);
    assert.equal(noCookie.headers.get("location"), `${ORIGIN}/beta/sites?google=expired`);
    const expired = await sealSecret(
      env,
      JSON.stringify({ state: "s", verifier: "v", ownerEmail: OWNER, expiresAt: Date.now() - 1 }),
      "google-oauth-state"
    );
    const late = await call(env, `/api/google/callback?state=s&code=x`, { cookie: `sfk_google_oauth=${expired}` });
    assert.equal(late.headers.get("location"), `${ORIGIN}/beta/sites?google=expired`);
    const tokenSealedAsState = await sealSecret(env, JSON.stringify({ state: "s" }), tokenContext(OWNER));
    const swapped = await call(env, `/api/google/callback?state=s&code=x`, {
      cookie: `sfk_google_oauth=${tokenSealedAsState}`
    });
    assert.equal(swapped.headers.get("location"), `${ORIGIN}/beta/sites?google=expired`);
    const denied = await call(env, `/api/google/callback?state=${state}&error=access_denied`, { cookie });
    assert.equal(denied.headers.get("location"), `${ORIGIN}/beta/sites?google=denied`);

    assert.equal(db.rows("SELECT * FROM google_connections").length, 0);
    assert.equal(google.calls.filter((entry) => entry.url.host === "oauth2.googleapis.com").length, 0);
  } finally {
    google.restore();
  }
});

test("an audit of a connected site pulls Search Console queries, pages and GA4 conversions", async () => {
  const { db, env, session } = world();
  const google = fakeGoogle();
  try {
    await connect(env, session);
    google.calls.length = 0;
    const audit = capturingAudit();
    const jobId = seedJob(db);
    await processAuditJob(env, jobId, {
      appOrigin: ORIGIN,
      privateAddressResolver: async () => false,
      runAudit: audit.runAudit
    });

    const [options] = audit.seen;
    assert.deepEqual(
      options.keywordRows.map((row) => [row.query, row.pageUrl, row.source]),
      [
        ["seo fix kit", "https://example.com/pricing", "search-console-api"],
        ["audit tool", "https://www.example.com/blog/a", "search-console-api"]
      ],
      "only the audited host's rows, best first; the shop subdomain stays out"
    );
    const performance = options.searchPerformance;
    assert.equal(performance.status, "ready");
    assert.deepEqual(performance.sources, {
      searchConsole: "sc-domain:example.com",
      analytics: { property: "properties/222", name: "Example.com" }
    });
    assert.equal(performance.totals.clicks, 170);
    assert.equal(performance.totals.keyEvents, 18);
    assert.equal(performance.currencyCode, "USD");
    assert.equal(performance.pages[0].url, "https://example.com/pricing");
    assert.equal(performance.pages[0].keyEvents, 18);

    const gscQueries = google.calls.filter((entry) => entry.url.pathname.endsWith("/searchAnalytics/query"));
    assert.equal(gscQueries.length, 5, "current and previous window by query+page and by page, plus 90 days");
    assert.ok(
      gscQueries.some((entry) => {
        const sent = JSON.parse(entry.body);
        return Date.parse(sent.endDate) - Date.parse(sent.startDate) === 89 * 86_400_000;
      }),
      "a 90-day query+page window feeds the cannibalization check"
    );

    const opportunities = options.searchOpportunities;
    assert.equal(opportunities.status, "ready");
    const inspected = google.calls.filter((entry) => entry.url.pathname === "/v1/urlInspection/index:inspect");
    assert.ok(inspected.length >= 1 && inspected.length <= 15, "a bounded number of live URL inspections");
    for (const entry of inspected) {
      const sent = JSON.parse(entry.body);
      assert.equal(sent.siteUrl, "sc-domain:example.com");
      assert.match(new URL(sent.inspectionUrl).hostname, /(^|\.)example\.com$/);
    }
    assert.deepEqual(
      opportunities.index.notIndexed.map((entry) => [new URL(entry.url).pathname, entry.problems]),
      [["/blog/a", ["a noindex meta tag blocks indexing"]]]
    );
    assert.deepEqual(opportunities.sitemaps, [{ path: "https://example.com/sitemap.xml", problem: "2 errors" }]);
    assert.ok(
      opportunities.strikingDistance.every((page) => !/shop\.example\.com/.test(page.url)),
      "other hosts stay out"
    );
    assert.ok(options.searchConsolePageKeys.has("example.com/pricing"));
    for (const entry of gscQueries) {
      assert.equal(entry.headers.get("authorization"), "Bearer access-2");
      assert.equal(
        entry.url.pathname,
        `/webmasters/v3/sites/${encodeURIComponent("sc-domain:example.com")}/searchAnalytics/query`
      );
    }
    const report = JSON.parse(google.calls.find((entry) => entry.url.pathname.endsWith(":runReport")).body);
    assert.equal(report.dimensionFilter.filter.stringFilter.value, "Organic Search");
    assert.deepEqual(
      report.metrics.map((item) => item.name),
      ["sessions", "keyEvents", "totalRevenue"]
    );

    const [link] = db.rows("SELECT * FROM google_site_links");
    assert.deepEqual(
      [link.target_host, link.gsc_site_url, link.ga4_property_id, link.auto],
      ["example.com", "sc-domain:example.com", "properties/222", 1]
    );
    assert.equal(db.rows("SELECT status FROM audit_jobs WHERE id = ?", jobId)[0].status, "completed");

    google.calls.length = 0;
    await processAuditJob(env, seedJob(db, "22222222-2222-4222-8222-222222222222"), {
      appOrigin: ORIGIN,
      privateAddressResolver: async () => false,
      runAudit: audit.runAudit
    });
    assert.equal(
      google.calls.filter((entry) => /accountSummaries|dataStreams|\/sites$/.test(entry.url.pathname)).length,
      0,
      "the saved link is reused, so later audits skip property discovery"
    );
  } finally {
    google.restore();
  }
});

test("imported CSV rows win over Search Console rows, and unpaid or other sites pull nothing", async () => {
  const { db, env, session } = world();
  const google = fakeGoogle();
  try {
    await connect(env, session);
    const audit = capturingAudit();
    const csvJob = seedJob(db);
    db.sqlite
      .prepare("UPDATE audit_jobs SET keyword_rows_json = ? WHERE id = ?")
      .run(JSON.stringify([{ query: "from csv", pageUrl: "https://example.com/", clicks: 1 }]), csvJob);
    await processAuditJob(env, csvJob, {
      appOrigin: ORIGIN,
      privateAddressResolver: async () => false,
      runAudit: audit.runAudit
    });
    assert.deepEqual(
      audit.seen[0].keywordRows.map((row) => row.query),
      ["from csv"]
    );
    assert.equal(audit.seen[0].searchPerformance.status, "ready", "GA4 and page data still rank the plan");

    const otherSite = seedJob(db, "33333333-3333-4333-8333-333333333333", "https://nomatch.org/");
    await processAuditJob(env, otherSite, {
      appOrigin: ORIGIN,
      privateAddressResolver: async () => false,
      runAudit: audit.runAudit
    });
    assert.equal(audit.seen[1].searchPerformance, null);
    const savedReport = db.rows("SELECT report_json FROM audit_reports ORDER BY created_at DESC LIMIT 1");
    assert.ok(savedReport.length);

    db.sqlite.prepare("UPDATE fix_requests SET refunded_at = ? WHERE owner_email = ?").run(iso(0), OWNER);
    google.calls.length = 0;
    await processAuditJob(env, seedJob(db, "44444444-4444-4444-8444-444444444444"), {
      appOrigin: ORIGIN,
      privateAddressResolver: async () => false,
      runAudit: audit.runAudit
    });
    assert.equal(audit.seen[2].searchPerformance, null);
    assert.equal(
      google.calls.filter((entry) => entry.url.host !== "cloudflare-dns.com").length,
      0,
      "a refunded owner's audit makes no Google call"
    );
  } finally {
    google.restore();
  }
});

test("a revoked Google grant marks the connection for reconnect and the audit still finishes", async () => {
  const { db, env, session } = world();
  let google = fakeGoogle();
  await connect(env, session);
  google.restore();
  google = fakeGoogle({ refreshError: "invalid_grant" });
  try {
    const audit = capturingAudit();
    const jobId = seedJob(db);
    await processAuditJob(env, jobId, {
      appOrigin: ORIGIN,
      privateAddressResolver: async () => false,
      runAudit: audit.runAudit
    });
    assert.equal(audit.seen[0].searchPerformance, null);
    assert.equal(db.rows("SELECT status FROM audit_jobs WHERE id = ?", jobId)[0].status, "completed");
    const [row] = db.rows("SELECT status, last_error FROM google_connections");
    assert.equal(row.status, "needs_reconnect");
    const status = await (await call(env, "/api/google", { session })).json();
    assert.equal(status.connection.status, "needs_reconnect");
    assert.match(status.connection.lastError, /Reconnect/);
    const props = await call(env, "/api/google/properties", { session });
    assert.equal(props.status, 409);
    assert.equal((await props.json()).code, "GOOGLE_RECONNECT");
  } finally {
    google.restore();
  }
});

test("picking properties only accepts ones in the owner's Google account", async () => {
  const { db, env, session } = world();
  const google = fakeGoogle();
  try {
    await connect(env, session);
    const listed = await (await call(env, "/api/google/properties?host=www.example.com", { session })).json();
    assert.deepEqual(
      listed.sites.map((site) => site.siteUrl),
      ["sc-domain:example.com", "https://other.com/"]
    );
    assert.deepEqual(listed.suggestion, {
      host: "example.com",
      gscSiteUrl: "sc-domain:example.com",
      ga4PropertyId: "properties/222"
    });
    const bad = await call(env, "/api/google/sites", {
      method: "PUT",
      session,
      body: { host: "example.com", gscSiteUrl: "sc-domain:unverified.com", ga4PropertyId: "" }
    });
    assert.equal(bad.status, 400);
    const badGa4 = await call(env, "/api/google/sites", {
      method: "PUT",
      session,
      body: { host: "example.com", gscSiteUrl: "", ga4PropertyId: "properties/999" }
    });
    assert.equal(badGa4.status, 400);
    const good = await call(env, "/api/google/sites", {
      method: "PUT",
      session,
      body: { host: "www.example.com", gscSiteUrl: "https://other.com/", ga4PropertyId: "properties/111" }
    });
    assert.equal(good.status, 200);
    assert.deepEqual(
      db.rows("SELECT target_host, gsc_site_url, ga4_property_id, ga4_property_name, auto FROM google_site_links"),
      [
        {
          target_host: "example.com",
          gsc_site_url: "https://other.com/",
          ga4_property_id: "properties/111",
          ga4_property_name: "Other site",
          auto: 0
        }
      ]
    );
  } finally {
    google.restore();
  }
});

test("disconnecting revokes the token at Google and deletes every stored row", async () => {
  const { db, env, session } = world();
  const google = fakeGoogle();
  try {
    await connect(env, session);
    await processAuditJob(env, seedJob(db), {
      appOrigin: ORIGIN,
      privateAddressResolver: async () => false,
      runAudit: capturingAudit().runAudit
    });
    assert.equal(db.rows("SELECT * FROM google_site_links").length, 1);
    const response = await call(env, "/api/google", { method: "DELETE", session });
    assert.deepEqual(await response.json(), { ok: true, revokedAtGoogle: true });
    const revoke = google.calls.find((entry) => entry.url.href === "https://oauth2.googleapis.com/revoke");
    assert.equal(new URLSearchParams(revoke.body).get("token"), REFRESH);
    assert.equal(db.rows("SELECT * FROM google_connections").length, 0);
    assert.equal(db.rows("SELECT * FROM google_site_links").length, 0);
  } finally {
    google.restore();
  }
});
