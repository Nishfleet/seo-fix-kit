import assert from "node:assert/strict";
import { createHash, createPublicKey, generateKeyPairSync, randomBytes, verify } from "node:crypto";
import test from "node:test";
import fc from "fast-check";
import {
  BIGQUERY_SCOPE,
  GOOGLE_TOKEN_URL,
  REPORTS_PER_RUN,
  bigQueryClient,
  collectRows,
  ensureSchema,
  rankRow,
  nextBatch,
  parseServiceAccountKey,
  runBigQueryExports,
  runExport,
  signServiceAccountJwt
} from "../worker/lib/bigquery.js";
import { exportBigQueryNow, getBigQueryExport, saveBigQueryExport } from "../worker/routes/bigquery.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" }
});
const KEY_FILE = {
  type: "service_account",
  project_id: "acme-analytics",
  private_key_id: "abc123",
  private_key: privateKey,
  client_email: "seo-export@acme-analytics.iam.gserviceaccount.com"
};

const decode = (part) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

function fakeGoogle({ datasetMissing = true, insertAnswer = () => ({}) } = {}) {
  const calls = [];
  const fetcher = async (url, init = {}) => {
    const body = init.body && !String(init.body).startsWith("grant_type") ? JSON.parse(init.body) : init.body;
    calls.push({ url: String(url), method: init.method || "GET", body, auth: init.headers?.authorization });
    if (url === GOOGLE_TOKEN_URL) return Response.json({ access_token: "ya29.test", expires_in: 3600 });
    if (init.method === "GET") return Response.json({}, { status: datasetMissing ? 404 : 200 });
    if (String(url).endsWith("/insertAll")) return Response.json(insertAnswer(body));
    if (String(url).endsWith("/tables") && !datasetMissing) return Response.json({}, { status: 409 });
    return Response.json({}, { status: 200 });
  };
  return { calls, fetcher };
}

function world() {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    REPORTS: { get: async () => null },
    FIX_APPLY_ENCRYPTION_KEY: Buffer.from(randomBytes(32)).toString("base64url")
  };
  return { db, env };
}

function session(db, ownerEmail = OWNER) {
  const token = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: ownerEmail,
    created_at: now,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now,
    access_mode: "self-serve"
  });
  return token;
}

function grantPro(db, ownerEmail = OWNER) {
  const now = new Date().toISOString();
  db.insert("offer_entitlements", {
    id: `ent-${ownerEmail}`,
    owner_email: ownerEmail,
    offer_key: "proof_monitoring",
    status: "active",
    created_at: now,
    updated_at: now
  });
}

const request = (token, body, method = "POST") =>
  new Request("https://seofixkit.com/api/bigquery", {
    method,
    headers: { cookie: `sfk_beta_session=${token}`, "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {})
  });

function seedData(db, at = "2026-12-01T10:00:00.000Z") {
  const report = {
    score: 72,
    summary: { critical: 1, warnings: 0, notices: 0, pagesScanned: 3 },
    findings: [
      {
        id: "missing-title-home",
        severity: "critical",
        title: "Missing title on home",
        pageUrl: "https://shop.example.com/",
        fix: "Add a descriptive, unique title.",
        confidence: "verified",
        source: "rendered"
      }
    ],
    repairPlan: []
  };
  db.insert("audit_reports", {
    id: "shop-example-com-1",
    url: "https://shop.example.com/",
    origin: "https://shop.example.com",
    score: 72,
    summary_json: JSON.stringify(report.summary),
    report_json: JSON.stringify(report),
    created_at: at,
    updated_at: at,
    owner_email: OWNER,
    owner_session_hash: "seeded",
    target_host: "shop.example.com",
    expires_at: "2027-12-01T00:00:00.000Z"
  });
  db.insert("serp_snapshots", {
    owner_email: OWNER,
    site_domain: "example.com",
    keyword: "trail shoes",
    market: "us",
    checked_at: at,
    position: 4,
    url: "https://shop.example.com/shoes"
  });
  db.insert("ai_visibility_sites", {
    id: "site-1",
    owner_email: OWNER,
    target_host: "shop.example.com",
    brand_json: JSON.stringify({ name: "Trailco" }),
    prompts_json: JSON.stringify([{ text: "Best trail shoes", intent: "informational" }]),
    next_run_at: at,
    created_at: at,
    updated_at: at
  });
  db.insert("ai_visibility_samples", {
    run_id: "run-1",
    item_index: 0,
    site_id: "site-1",
    provider: "openai",
    prompt: "best trail shoes",
    mentioned: 1,
    cited: 0,
    position: 2,
    sentiment: "mixed",
    market: "GB",
    analysis_json: JSON.stringify({
      aspects: [
        { who: "", aspect: "price", polarity: "negative", note: "" },
        { who: "", aspect: "quality", polarity: "positive", note: "" },
        { who: "Rival", aspect: "support", polarity: "negative", note: "" }
      ]
    }),
    created_at: at
  });
  db.insert("local_snapshots", {
    owner_email: OWNER,
    site: "shop.example.com",
    checked_at: at,
    profile_json: JSON.stringify({
      reviews: { yours: 84, rivals: [] },
      performance: {
        through: "2026-11-28",
        days: 28,
        views: 900,
        calls: 14,
        websiteClicks: 30,
        directions: 6,
        messages: 0,
        bookings: 2
      }
    }),
    grid_json: JSON.stringify({
      keywords: [{ keyword: "shoe shop", top3: 12, points: 49, averageRank: 4.2, ranks: [] }]
    })
  });
  db.insert("local_snapshots", {
    owner_email: OWNER,
    site: "other.example.org",
    checked_at: at,
    profile_json: null,
    grid_json: JSON.stringify({ keywords: [{ keyword: "elsewhere", top3: 1, points: 9, averageRank: 3, ranks: [] }] })
  });
  const themeRun = (site) =>
    db.insert("review_themes", {
      owner_email: OWNER,
      site,
      checked_at: at,
      result_json: JSON.stringify({
        checkedAt: at,
        you: { reviews: 40 },
        rows: [
          {
            theme: "speed",
            label: "Speed and wait time",
            you: { mentions: 10, praise: 5, complaints: 20 },
            rivals: { praise: 10, complaints: null }
          }
        ]
      })
    });
  themeRun("shop.example.com");
  themeRun("other.example.org");
}

test("the service account JWT is RS256-signed with the BigQuery scope and Google's token audience", async () => {
  const { key } = parseServiceAccountKey(JSON.stringify(KEY_FILE));
  const jwt = await signServiceAccountJwt(key, Date.UTC(2026, 11, 5));
  const [header, claims, signature] = jwt.split(".");
  assert.deepEqual(decode(header), { alg: "RS256", typ: "JWT", kid: "abc123" });
  const body = decode(claims);
  assert.equal(body.iss, KEY_FILE.client_email);
  assert.equal(body.scope, BIGQUERY_SCOPE);
  assert.equal(body.aud, GOOGLE_TOKEN_URL);
  assert.equal(body.exp - body.iat, 3600);
  assert.ok(
    verify(
      "RSA-SHA256",
      Buffer.from(`${header}.${claims}`),
      createPublicKey(publicKey),
      Buffer.from(signature, "base64url")
    )
  );
});

test("only a real service account key is accepted", () => {
  assert.match(parseServiceAccountKey("not json").error, /whole JSON/);
  assert.match(parseServiceAccountKey({ ...KEY_FILE, type: "authorized_user" }).error, /service account/);
  assert.match(parseServiceAccountKey({ ...KEY_FILE, private_key: "" }).error, /private_key/);
  assert.equal(parseServiceAccountKey(KEY_FILE).key.projectId, "acme-analytics");
});

test("connecting creates the dataset, eight partitioned tables with fixed schemas and the latest AI traffic view", async () => {
  const google = fakeGoogle();
  await ensureSchema(bigQueryClient("tok", google.fetcher), {
    projectId: "acme-analytics",
    datasetId: "seo_fix_kit",
    location: "EU"
  });
  const [get, dataset, ...tables] = google.calls;
  assert.equal(get.url, "https://bigquery.googleapis.com/bigquery/v2/projects/acme-analytics/datasets/seo_fix_kit");
  assert.deepEqual(dataset.body, {
    datasetReference: { projectId: "acme-analytics", datasetId: "seo_fix_kit" },
    location: "EU"
  });
  assert.deepEqual(
    tables.map((call) => call.body.tableReference.tableId),
    [
      "audits",
      "issues",
      "ranks",
      "local",
      "business_profile",
      "review_themes",
      "ai_visibility",
      "ai_traffic",
      "ai_traffic_latest"
    ]
  );
  assert.equal(tables.at(-1).body.view.useLegacySql, false);
  assert.match(tables.at(-1).body.view.query, /`acme-analytics\.seo_fix_kit\.ai_traffic`/);
  const audits = tables[0].body;
  assert.deepEqual(
    audits.schema.fields.map((field) => field.name),
    ["report_id", "host", "audited_at", "score", "critical", "warnings", "notices", "pages_scanned"]
  );
  assert.deepEqual(audits.timePartitioning, { type: "DAY", field: "audited_at" });
  assert.equal(
    google.calls.every((call) => call.auth === "Bearer tok"),
    true
  );

  const existing = fakeGoogle({ datasetMissing: false });
  await ensureSchema(bigQueryClient("tok", existing.fetcher), {
    projectId: "acme-analytics",
    datasetId: "seo_fix_kit",
    location: "US"
  });
  assert.equal(
    existing.calls.length,
    14,
    "existing ranks, ai_visibility and ai_traffic tables get the new columns patched in, and the view its new query"
  );
  const existingPatches = existing.calls.filter((call) => call.method === "PATCH");
  assert.deepEqual(
    existingPatches.map((call) => call.url.split("/tables/")[1]),
    ["ranks", "ai_visibility", "ai_traffic", "ai_traffic_latest"]
  );
  assert.match(existingPatches[3].body.view.query, /IGNORE NULLS/);
});

test("paging the export never drops or repeats a row, however many share a timestamp", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.integer({ min: 0, max: 2 }), { minLength: 1, maxLength: 3 * REPORTS_PER_RUN }),
      async (minutes) => {
        const { db, env } = world();
        minutes.forEach((minute, index) =>
          db.insert("audit_reports", {
            id: `r-${index}`,
            url: "https://shop.example.com/",
            origin: "https://shop.example.com",
            score: 70,
            summary_json: "{}",
            report_json: "{}",
            created_at: `2026-11-01T10:0${minute}:00.000Z`,
            updated_at: "2026-11-01T10:00:00.000Z",
            owner_email: OWNER,
            owner_session_hash: "seeded",
            target_host: "shop.example.com"
          })
        );
        const seen = [];
        let cursors = {};
        for (let page = 0; page < 20; page += 1) {
          const batch = await collectRows(env, { owner_email: OWNER, target_host: "shop.example.com" }, cursors);
          seen.push(...batch.tables.audits.map((row) => row.report_id));
          cursors = batch.cursors;
          if (!batch.more) break;
        }
        assert.deepEqual(seen.slice().sort(), minutes.map((_, index) => `r-${index}`).sort());
      }
    ),
    { numRuns: 40 }
  );
  assert.equal(nextBatch([], "at", 2).cursor, null);
});

test("connect stores a sealed key, exports new rows once, and never returns the key", async () => {
  const { db, env } = world();
  const token = session(db);
  const locked = await saveBigQueryExport(request(token, { key: KEY_FILE }), env, {}, {});
  assert.equal(locked.status, 402);
  grantPro(db);

  const bad = await saveBigQueryExport(
    request(token, { key: { ...KEY_FILE, type: "user" }, datasetId: "seo", host: "shop.example.com" }),
    env,
    {},
    {}
  );
  assert.equal(bad.status, 400);

  const google = fakeGoogle();
  const saved = await saveBigQueryExport(
    request(token, { key: JSON.stringify(KEY_FILE), datasetId: "seo_fix_kit", host: "www.shop.example.com" }),
    env,
    {},
    { fetcher: google.fetcher }
  );
  const savedBody = await saved.json();
  assert.equal(saved.status, 200);
  assert.equal(savedBody.connection.projectId, "acme-analytics");
  assert.equal(savedBody.connection.host, "shop.example.com");
  assert.doesNotMatch(JSON.stringify(savedBody), /PRIVATE KEY/);
  const [stored] = db.rows("SELECT * FROM bigquery_exports");
  assert.doesNotMatch(stored.key_sealed, /PRIVATE KEY|seo-export/);
  const status = await (await getBigQueryExport(request(token, null, "GET"), env)).json();
  assert.doesNotMatch(JSON.stringify(status), /PRIVATE KEY/);

  seedData(db);
  const sent = fakeGoogle({ datasetMissing: false });
  const exported = await (await exportBigQueryNow(request(token, {}), env, {}, { fetcher: sent.fetcher })).json();
  assert.equal(exported.ok, true);
  assert.equal(exported.rows, 7, "local rows and review topics for other sites stay out");
  const inserts = sent.calls.filter((call) => call.url.endsWith("/insertAll"));
  assert.deepEqual(
    inserts.map((call) => call.url.split("/tables/")[1]),
    [
      "audits/insertAll",
      "issues/insertAll",
      "ranks/insertAll",
      "ai_visibility/insertAll",
      "local/insertAll",
      "business_profile/insertAll",
      "review_themes/insertAll"
    ]
  );
  assert.deepEqual(inserts[6].body.rows[0].json, {
    host: "shop.example.com",
    checked_at: "2026-12-01T10:00:00.000Z",
    theme: "Speed and wait time",
    reviews: 40,
    mentions: 10,
    praise: 0.05,
    complaints: 0.2,
    rivals_praise: 0.1,
    rivals_complaints: null
  });
  assert.deepEqual(inserts[5].body.rows[0].json, {
    host: "shop.example.com",
    checked_at: "2026-12-01T10:00:00.000Z",
    through: "2026-11-28",
    days: 28,
    views: 900,
    calls: 14,
    website_clicks: 30,
    directions: 6,
    messages: 0,
    bookings: 2
  });
  assert.deepEqual(inserts[4].body.rows[0].json, {
    host: "shop.example.com",
    checked_at: "2026-12-01T10:00:00.000Z",
    reviews: 84,
    keyword: "shoe shop",
    points: 49,
    top_three: 12,
    top_three_share: 0.245,
    average_rank: 4.2
  });
  assert.deepEqual(inserts[0].body.rows[0].json, {
    report_id: "shop-example-com-1",
    host: "shop.example.com",
    audited_at: "2026-12-01T10:00:00.000Z",
    score: 72,
    critical: 1,
    warnings: 0,
    notices: 0,
    pages_scanned: 3
  });
  assert.equal(inserts[1].body.rows[0].json.issue, "Missing title on home");
  assert.equal(inserts[2].body.rows[0].json.location, "us");
  assert.deepEqual(inserts[3].body.rows[0].json, {
    host: "shop.example.com",
    checked_at: "2026-12-01T10:00:00.000Z",
    engine: "openai",
    model: null,
    prompt: "best trail shoes",
    mentioned: true,
    cited: false,
    position: 2,
    branded: false,
    intent: "informational",
    sentiment: "mixed",
    negative_aspects: ["price"],
    positive_aspects: ["quality"],
    market: "GB"
  });
  const patches = sent.calls.filter((call) => call.method === "PATCH");
  assert.deepEqual(
    patches.map((call) => call.url.split("/tables/")[1]),
    ["ranks", "ai_visibility", "ai_traffic", "ai_traffic_latest"]
  );
  assert.ok(patches[0].body.schema.fields.some((field) => field.name === "device"));
  assert.ok(patches[1].body.schema.fields.some((field) => field.name === "intent"));
  assert.ok(patches[2].body.schema.fields.some((field) => field.name === "exported_at"));
  assert.ok(patches[2].body.schema.fields.some((field) => field.name === "ai_clicks"));
  assert.match(inserts[0].body.rows[0].insertId, /^[a-f0-9]{40}$/);

  const again = fakeGoogle({ datasetMissing: false });
  db.sqlite.exec("UPDATE bigquery_exports SET next_export_at = '2000-01-01T00:00:00.000Z'");
  assert.deepEqual(await runBigQueryExports(env, { fetcher: again.fetcher }), { exported: 1 });
  assert.equal(again.calls.filter((call) => call.url.endsWith("/insertAll")).length, 0);
  const [after] = db.rows("SELECT last_rows, last_error, cursors_json FROM bigquery_exports");
  assert.equal(after.last_rows, 0);
  assert.equal(JSON.parse(after.cursors_json).audits.split("#")[0], "2026-12-01T10:00:00.000Z");
  assert.equal(JSON.parse(after.cursors_json).local.split("#")[0], "2026-12-01T10:00:00.000Z");
  assert.equal(JSON.parse(after.cursors_json).review_themes.split("#")[0], "2026-12-01T10:00:00.000Z");
});

test("a refused insert keeps the cursor, saves a readable error and retries later", async () => {
  const { db, env } = world();
  grantPro(db);
  const token = session(db);
  const google = fakeGoogle();
  await saveBigQueryExport(
    request(token, { key: KEY_FILE, datasetId: "seo", allSites: true }),
    env,
    {},
    { fetcher: google.fetcher }
  );
  seedData(db);
  const [row] = db.rows("SELECT * FROM bigquery_exports");
  const now = Date.UTC(2026, 11, 5);
  const failing = fakeGoogle({
    datasetMissing: false,
    insertAnswer: () => ({ insertErrors: [{ index: 0, errors: [{ message: "no such field: foo" }] }] })
  });
  const result = await runExport(env, row, { fetcher: failing.fetcher, now });
  assert.equal(result.ok, false);
  assert.match(result.error, /turned down 1 audits rows: no such field: foo/);
  const [after] = db.rows("SELECT * FROM bigquery_exports");
  assert.equal(after.cursors_json, "{}");
  assert.equal(after.next_export_at, new Date(now + 3 * 3_600_000).toISOString());

  const forbidden = async (url) =>
    url === GOOGLE_TOKEN_URL
      ? Response.json({ access_token: "t" })
      : Response.json({ error: { message: "Access Denied" } }, { status: 403 });
  const denied = await runExport(env, after, { fetcher: forbidden, now });
  assert.match(denied.error, /Opening the dataset: Access Denied.*BigQuery Data Editor/);

  const refused = async () =>
    Response.json({ error: "invalid_grant", error_description: "Invalid JWT" }, { status: 400 });
  assert.match((await runExport(env, after, { fetcher: refused, now })).error, /Google refused the key: Invalid JWT/);

  db.sqlite.exec("DELETE FROM offer_entitlements");
  db.sqlite.exec("UPDATE bigquery_exports SET next_export_at = '2000-01-01T00:00:00.000Z'");
  assert.deepEqual(await runBigQueryExports(env, { fetcher: google.fetcher }), { exported: 0 });
});

test("rank rows say which engine, device and place each check came from", () => {
  const row = (market, position = 3) => ({
    site_domain: "example.com",
    keyword: "trail shoes",
    checked_at: "2026-12-01T10:00:00.000Z",
    position,
    url: "https://example.com/",
    market
  });
  const places = new Map([[1012873, "Austin, Texas"]]);
  assert.deepEqual(
    ["US", "US:bing", "GB:mobile", "US:near1012873", "US:near999"].map((market) => {
      const out = rankRow(row(market), places);
      return [out.location, out.market, out.engine, out.device, out.place, out.place_code];
    }),
    [
      ["US", "US", "google", "desktop", "Whole country", null],
      ["US:bing", "US", "bing", "desktop", "Whole country", null],
      ["GB:mobile", "GB", "google", "mobile", "Whole country", null],
      ["US:near1012873", "US", "google", "desktop", "Austin, Texas", 1012873],
      ["US:near999", "US", "google", "desktop", "Place 999", 999]
    ]
  );
});
