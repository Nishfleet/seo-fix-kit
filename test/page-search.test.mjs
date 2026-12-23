import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";
import { matchReportPages } from "../shared/page-search.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.test";
const OWNER = "owner@acme.dev";
const MATE = "mate@studio.dev";

function makeEnv() {
  const sent = [];
  const env = {
    WAITLIST_DB: createTestD1(),
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
    EMAIL: {
      async send(message) {
        sent.push(message);
        return { messageId: `message-${sent.length}` };
      }
    }
  };
  return { env, sent };
}

async function call(env, path, { method = "GET", body, cookie } = {}) {
  const headers = { "cf-connecting-ip": "203.0.113.31", "user-agent": "page-search-test" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  const init = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const response = await worker.fetch(new Request(`${ORIGIN}${path}`, init), env, {
    waitUntil() {},
    passThroughOnException() {}
  });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null, text };
}

async function signIn(env, sent, email) {
  await call(env, "/api/access/request", { method: "POST", body: { email } });
  const token = String(sent.at(-1).text).match(/[?&]access=([A-Za-z0-9_-]+)/)[1];
  const response = await worker.fetch(
    new Request(`${ORIGIN}/api/access/verify`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.31" },
      body: JSON.stringify({ token })
    }),
    env,
    { waitUntil() {}, passThroughOnException() {} }
  );
  return response.headers
    .getSetCookie()
    .find((value) => value.startsWith("__Host-sfk_session="))
    .split(";")[0];
}

const pagesFor = (host, paths) =>
  paths.map((path, index) => ({ url: `https://${host}${path}`, title: `${host} ${path}`, score: 90 - index }));

async function addReport(env, { id, host, paths, createdAt, owner = OWNER }) {
  const url = `https://${host}/`;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO audit_reports (id, url, origin, score, summary_json, report_json, created_at, updated_at, owner_email,
      target_host) VALUES (?, ?, ?, 70, '{}', ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      url,
      url,
      JSON.stringify({ id, url, pageSummaries: pagesFor(host, paths) }),
      createdAt,
      createdAt,
      owner,
      host
    )
    .run();
}

async function seed(env) {
  await addReport(env, {
    id: "report-alpha-old",
    host: "alpha.dev",
    paths: ["/", "/retired-pricing"],
    createdAt: "2026-12-01T00:00:00.000Z"
  });
  await addReport(env, {
    id: "report-alpha-new",
    host: "alpha.dev",
    paths: ["/", "/pricing", "/blog/pricing-guide", ...Array.from({ length: 12 }, (_, i) => `/products/oak-${i}`)],
    createdAt: "2026-12-20T00:00:00.000Z"
  });
  await addReport(env, {
    id: "report-bravo",
    host: "bravo.dev",
    paths: ["/", "/pricing"],
    createdAt: "2026-12-21T00:00:00.000Z"
  });
  await addReport(env, {
    id: "report-other",
    host: "alpha.dev",
    paths: ["/pricing-secret"],
    createdAt: "2026-12-22T00:00:00.000Z",
    owner: "someone@else.dev"
  });
}

test("page search lists real pages from each site's latest report only, best match first", async () => {
  const { env, sent } = makeEnv();
  await seed(env);
  const owner = await signIn(env, sent, OWNER);
  const found = await call(env, "/api/search/pages?q=pricing", { cookie: owner });
  assert.equal(found.status, 200, found.text);
  assert.deepEqual(
    found.json.pages.map((page) => `${page.host}${page.path}`),
    ["bravo.dev/pricing", "alpha.dev/pricing", "alpha.dev/blog/pricing-guide"]
  );
  assert.equal(found.json.pages[1].reportId, "report-alpha-new");
  assert.equal(found.json.pages[1].reportPath, "/beta/reports/report-alpha-new");
  assert.equal(typeof found.json.pages[0].score, "number");
});

test("page search by site name lists that site's pages, capped at eight", async () => {
  const { env, sent } = makeEnv();
  await seed(env);
  const owner = await signIn(env, sent, OWNER);
  const found = await call(env, "/api/search/pages?q=alpha", { cookie: owner });
  assert.equal(found.json.pages.length, 8);
  assert.ok(found.json.pages.every((page) => page.host === "alpha.dev"));
  const scores = found.json.pages.map((page) => page.score);
  assert.deepEqual(
    scores,
    [...scores].sort((a, b) => a - b),
    "the pages needing the most work come first"
  );
  assert.equal((await call(env, "/api/search/pages?q=alpha&limit=50", { cookie: owner })).json.pages.length, 8);
});

test("page search needs a session, ignores one-letter queries, and keeps a teammate to their sites", async () => {
  const { env, sent } = makeEnv();
  await seed(env);
  assert.equal((await call(env, "/api/search/pages?q=pricing")).status, 401);
  const owner = await signIn(env, sent, OWNER);
  assert.deepEqual((await call(env, "/api/search/pages?q=p", { cookie: owner })).json.pages, []);

  const added = await call(env, "/api/team/members", {
    method: "POST",
    cookie: owner,
    body: { email: MATE, role: "viewer", hosts: ["https://bravo.dev/"] }
  });
  assert.equal(added.status, 200, added.text);
  const invitee = await signIn(env, sent, MATE);
  const joined = await call(env, "/api/team/invites", {
    method: "POST",
    cookie: invitee,
    body: { owner: OWNER, accept: true }
  });
  assert.equal(joined.status, 200, joined.text);
  const mate = await signIn(env, sent, MATE);
  const found = await call(env, "/api/search/pages?q=pricing", { cookie: mate });
  assert.equal(found.status, 200, found.text);
  assert.deepEqual(
    found.json.pages.map((page) => `${page.host}${page.path}`),
    ["bravo.dev/pricing"]
  );
});

test("page matching reads page summaries or pages and never repeats a path", () => {
  const reports = [
    {
      id: "r1",
      host: "shop.example",
      report: { pages: [{ url: "https://shop.example/oak?x=1", score: 50 }, { url: "https://shop.example/oak?x=1" }] }
    },
    { id: "r2", host: "none.example", report: null }
  ];
  assert.deepEqual(
    matchReportPages(reports, "oak").map((page) => page.path),
    ["/oak?x=1"]
  );
  assert.deepEqual(matchReportPages(reports, " "), []);
});
