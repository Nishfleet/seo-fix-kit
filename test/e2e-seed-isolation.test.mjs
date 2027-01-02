import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import test from "node:test";
import { SCOPES, createSeedRoutes, dispatchSeedRoute } from "../e2e/seed-routes.mjs";
import { createTestD1 } from "./support/d1.mjs";

const E2E_DIR = new URL("../e2e/", import.meta.url);
const KINDS = ["seed", "job", "mutate", "read"];

/** @type {Record<string, string>} "METHOD /__e2e/path" of a read-only route that may answer without a scope, with
 *   the reason it can't let one test see another's data. No spec may call one. */
const GLOBAL_READ_ALLOWLIST = {
  "GET /__e2e/db/dump":
    "e2e/drive.mjs starts its own test server for one person driving one call and diffs the whole database around it; no spec calls it"
};

const SEED_SAMPLES = {
  "POST /__e2e/site": { host: "isolation.example" },
  "POST /__e2e/webhook": { url: "https://isolation.example/hook" },
  "POST /__e2e/paid-fix-pack": { withPayment: true },
  "POST /__e2e/report-grant": { reportId: "seed-report", targetHost: "client.example" },
  "POST /__e2e/ai-visibility/subscribe": {},
  "POST /__e2e/plan": { offerKey: "proof_monitoring", subscription: true },
  "POST /__e2e/reports": {
    score: 70,
    serpSnapshots: [
      { site_domain: "acme-widgets.example", keyword: "widgets", market: "US", checked_at: "2026-12-01", position: 3 }
    ],
    keywordVolumeMonths: [{ provider: "google_ads", market: "US", keyword: "widgets", month: "2026-11", volume: 90 }]
  }
};

const routeKey = (route) => `${route.method} ${route.path}`;

/** @param {Array<{ method: string, path: string, kind: string, scope: string }>} routes
 * @param {Record<string, string>} allowlist
 * @returns {string[]} one line for each route that breaks the isolation rules */
function isolationProblems(routes, allowlist) {
  const problems = [];
  for (const route of routes) {
    const key = routeKey(route);
    if (!KINDS.includes(route.kind)) problems.push(`${key} has no kind`);
    if (route.scope === "global") {
      if (route.kind !== "read") problems.push(`${key} is a ${route.kind} route with no scope`);
      else if (!String(allowlist[key] || "").trim()) problems.push(`${key} reads global data and is not allowlisted`);
    } else if (!(route.scope in SCOPES)) problems.push(`${key} has an unknown scope "${route.scope}"`);
  }
  const keys = new Set(routes.map(routeKey));
  for (const key of Object.keys(allowlist)) if (!keys.has(key)) problems.push(`${key} is allowlisted but gone`);
  return problems;
}

function harness() {
  const env = {
    WAITLIST_DB: createTestD1(),
    AI_VISIBILITY_OPENAI_API_KEY: "e2e-fake",
    AI_VISIBILITY_PERPLEXITY_API_KEY: "e2e-fake"
  };
  const sentEmails = [];
  const githubPulls = [];
  const delivered = [];
  const routes = createSeedRoutes({
    env,
    sentEmails,
    githubPulls,
    deliverWebhook: async (payload) => {
      delivered.push(payload);
      return Response.json({ ok: true });
    }
  });
  const call = (method, path, body) =>
    dispatchSeedRoute(
      routes,
      new Request(`http://127.0.0.1${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) })
    );
  return { env, db: env.WAITLIST_DB, sentEmails, githubPulls, delivered, routes, call };
}

function tableCounts(db, owner) {
  const tables = db.sqlite
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'`
    )
    .all()
    .map((row) => row.name);
  return Object.fromEntries(
    tables.map((table) => {
      const owned = db.sqlite
        .prepare(`PRAGMA table_info("${table}")`)
        .all()
        .some((column) => column.name === "owner_email");
      const total = db.sqlite.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get().n;
      const mine = owned
        ? db.sqlite.prepare(`SELECT COUNT(*) AS n FROM "${table}" WHERE owner_email = ?`).get(owner).n
        : null;
      return [table, { owned, total, mine }];
    })
  );
}

function e2eSources(dir = E2E_DIR) {
  return readdirSync(dir).flatMap((name) => {
    const url = new URL(name, dir);
    if (statSync(url).isDirectory()) return e2eSources(new URL(`${name}/`, dir));
    return /\.m?js$/.test(name) ? [{ name, text: readFileSync(url, "utf8") }] : [];
  });
}

test("every /__e2e route names a kind and an owner scope, or is an allowlisted global read", () => {
  const { routes } = harness();
  assert.ok(routes.length > 0);
  assert.deepEqual(isolationProblems(routes, GLOBAL_READ_ALLOWLIST), []);
  assert.equal(new Set(routes.map(routeKey)).size, routes.length, "each route is listed once");
});

test("the isolation check fails on an unscoped seed or job, and on a global read that isn't allowlisted", () => {
  const routes = [
    { method: "POST", path: "/__e2e/a", kind: "seed", scope: "global" },
    { method: "POST", path: "/__e2e/b", kind: "job", scope: "global" },
    { method: "GET", path: "/__e2e/c", kind: "read", scope: "global" },
    { method: "GET", path: "/__e2e/d", kind: "read", scope: "global" },
    { method: "POST", path: "/__e2e/e", kind: "seed", scope: "site" }
  ];
  assert.deepEqual(isolationProblems(routes, { "GET /__e2e/d": "a fixed list", "GET /__e2e/gone": "x" }), [
    "POST /__e2e/a is a seed route with no scope",
    "POST /__e2e/b is a job route with no scope",
    "GET /__e2e/c reads global data and is not allowlisted",
    'POST /__e2e/e has an unknown scope "site"',
    "GET /__e2e/gone is allowlisted but gone"
  ]);
});

test("the server serves /__e2e only through the route table, and every path the specs call is in it", () => {
  const { routes } = harness();
  const server = readFileSync(new URL("server.mjs", E2E_DIR), "utf8");
  assert.deepEqual(server.match(/\/__e2e\/[\w-]+/g) || [], [], "e2e/server.mjs declares no /__e2e route of its own");
  assert.match(server, /dispatchSeedRoute\(seedRoutes,/);
  const paths = new Set(routes.map((route) => route.path));
  const called = e2eSources()
    .filter(({ name }) => name !== "seed-routes.mjs")
    .flatMap(({ name, text }) => (text.match(/\/__e2e\/[\w/-]+/g) || []).map((path) => ({ name, path })));
  assert.ok(called.length > 0);
  assert.deepEqual(
    called.filter(({ path }) => !paths.has(path)),
    [],
    "a spec calls a /__e2e path the server doesn't have"
  );
  const globalPaths = new Set(routes.filter((route) => route.scope === "global").map((route) => route.path));
  assert.deepEqual(
    called.filter(({ name, path }) => name.endsWith(".spec.mjs") && globalPaths.has(path)),
    [],
    "a spec reads a global route, so it could see other tests' rows"
  );
});

test("a scoped route called without its scope answers 400 and writes nothing", async () => {
  const { routes, db, call } = harness();
  for (const route of routes.filter((candidate) => candidate.scope !== "global")) {
    const before = tableCounts(db, "");
    const response = await call(route.method, route.path, route.method === "POST" ? {} : undefined);
    assert.equal(response.status, 400, routeKey(route));
    assert.match((await response.json()).error, new RegExp(SCOPES[route.scope].param));
    assert.deepEqual(tableCounts(db, ""), before, `${routeKey(route)} wrote rows without a scope`);
  }
});

test("every seed writes rows only for its owner, outside the tables it declares global", async () => {
  const { routes, db, call } = harness();
  const seeds = routes.filter((route) => route.kind === "seed");
  assert.deepEqual(
    seeds.map(routeKey).filter((key) => !(key in SEED_SAMPLES)),
    [],
    "add a sample body for each new seed route"
  );
  for (const route of seeds) {
    const owner = `owner-${route.path.replace(/\W+/g, "-")}@example.com`;
    const before = tableCounts(db, owner);
    const response = await call(route.method, route.path, { ...SEED_SAMPLES[routeKey(route)], ownerEmail: owner });
    assert.equal(response.status, 200, `${routeKey(route)}: ${await response.clone().text()}`);
    const after = tableCounts(db, owner);
    const written = Object.keys(after).filter((table) => after[table].total !== before[table].total);
    assert.ok(written.length > 0, `${routeKey(route)} wrote nothing`);
    for (const table of written) {
      const added = after[table].total - before[table].total;
      if (after[table].owned)
        assert.equal(after[table].mine - before[table].mine, added, `${routeKey(route)}: ${table}`);
      else
        assert.ok(
          String(route.globalTables?.[table] || "").trim(),
          `${routeKey(route)} wrote ${table}, which has no owner column, without declaring why`
        );
    }
  }
});

test("a scoped mutation changes only its owner's rows", async () => {
  const { db, call } = harness();
  for (const owner of ["a@example.com", "b@example.com"])
    db.insert("agency_proposals", {
      id: `p-${owner}`,
      owner_email: owner,
      report_id: "r1",
      host: "acme-widgets.example",
      title: "Proposal",
      items_json: "[]",
      next_step_on: "2030-01-01",
      created_at: "2026-12-01T00:00:00.000Z",
      updated_at: "2026-12-01T00:00:00.000Z"
    });
  assert.equal((await call("POST", "/__e2e/proposal-due", { ownerEmail: "a@example.com" })).status, 200);
  assert.deepEqual(db.rows(`SELECT owner_email, next_step_on FROM agency_proposals ORDER BY owner_email`), [
    { owner_email: "a@example.com", next_step_on: "2001-01-01" },
    { owner_email: "b@example.com", next_step_on: "2030-01-01" }
  ]);
});

test("the AI visibility tick works one owner's run to the end however many older runs other owners left open", async () => {
  const { db, call } = harness();
  const at = "2026-12-01T00:00:00.000Z";
  const site = (owner, id) =>
    db.insert("ai_visibility_sites", {
      id,
      owner_email: owner,
      target_host: "acme-widgets.example",
      brand_json: JSON.stringify({ name: "Acme Widgets", aliases: [] }),
      competitors_json: "[]",
      prompts_json: JSON.stringify([{ text: "best widgets" }, { text: "widget alternatives" }]),
      engines_json: JSON.stringify(["openai", "perplexity"]),
      next_run_at: at,
      created_at: at,
      updated_at: at
    });
  for (const n of [1, 2, 3, 4, 5]) {
    const owner = `busy${n}@example.com`;
    await call("POST", "/__e2e/ai-visibility/subscribe", { ownerEmail: owner });
    site(owner, `busy-${n}`);
    db.insert("ai_visibility_runs", {
      id: `busy-run-${n}`,
      site_id: `busy-${n}`,
      owner_email: owner,
      status: "running",
      plan_json: "{}",
      total: 500,
      cursor: 0,
      started_at: `2026-11-0${n}T00:00:00.000Z`
    });
  }
  await call("POST", "/__e2e/ai-visibility/subscribe", { ownerEmail: "me@example.com" });
  site("me@example.com", "mine");

  const tick = await (await call("POST", "/__e2e/ai-visibility/tick", { ownerEmail: "me@example.com" })).json();

  assert.deepEqual({ started: tick.started, finished: tick.finished }, { started: 1, finished: 1 });
  assert.deepEqual(db.rows(`SELECT status FROM ai_visibility_runs WHERE owner_email = 'me@example.com'`), [
    { status: "done" }
  ]);
  assert.deepEqual(
    db.rows(`SELECT DISTINCT status, cursor FROM ai_visibility_runs WHERE owner_email != 'me@example.com'`),
    [{ status: "running", cursor: 0 }],
    "other owners' runs are left alone"
  );
});

test("recorded emails and pull requests are read back only for their own recipient or report", async () => {
  const { sentEmails, githubPulls, call } = harness();
  sentEmails.push({ to: "a@example.com", text: "a" }, { to: "b@example.com", text: "b" });
  githubPulls.push(
    { head: "x", body: "[Open the report](http://127.0.0.1/beta/reports/report-1)", tree: [] },
    { head: "y", body: "[Open the report](http://127.0.0.1/beta/reports/report-10)", tree: [] }
  );
  assert.deepEqual(
    (await (await call("GET", "/__e2e/emails?to=a%40example.com")).json()).map((email) => email.text),
    ["a"]
  );
  assert.deepEqual(
    (await (await call("GET", "/__e2e/github/pulls?report=report-1")).json()).map((pull) => pull.head),
    ["x"]
  );
});

test("the payment hook pays only the owner's own fix request", async () => {
  const { db, delivered, call } = harness();
  assert.equal((await call("POST", "/__e2e/dodo/pay", { ownerEmail: "nobody@example.com" })).status, 404);
  for (const owner of ["a@example.com", "b@example.com"])
    db.insert("fix_requests", {
      id: `fr-${owner}`,
      report_id: `r-${owner}`,
      owner_email: owner,
      target_url: "https://acme-widgets.example/",
      target_host: "acme-widgets.example",
      status: "checkout_created",
      created_at: owner === "b@example.com" ? "2026-12-02T00:00:00.000Z" : "2026-12-01T00:00:00.000Z",
      updated_at: "2026-12-01T00:00:00.000Z"
    });
  assert.equal((await call("POST", "/__e2e/dodo/pay", { ownerEmail: "a@example.com" })).status, 200);
  assert.deepEqual(
    delivered.map((payload) => payload.data.metadata.fix_request_id),
    ["fr-a@example.com"]
  );
});

test("an unknown /__e2e path is a 404 and a wrong method a 405, not a fall-through to the Worker", async () => {
  const { call } = harness();
  assert.equal((await call("GET", "/__e2e/nothing-here")).status, 404);
  assert.equal((await call("GET", "/__e2e/reports")).status, 405);
});
