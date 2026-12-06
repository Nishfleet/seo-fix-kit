import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";
import {
  VIEW_SCOPES,
  cleanFilters,
  filtersAreDefault,
  filtersFromSearch,
  searchWithFilters
} from "../shared/saved-views.js";
import { boardIssues } from "../src/lib/repair-board.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.test";

function* samples(scope) {
  const values = {
    q: ["", "title", "  spaced  out ", "ünïcode ✓", "a&b=c?d#e", "x".repeat(200)],
    severity: ["all", "critical", "warning", "notice", "bogus", ""],
    category: ["all", "other", "nope", null],
    sort: ["priority", "severity", "pages", "points", "title", "random"],
    board: ["active", "all", "fixed", "regressed", "weird"],
    assignee: ["", "me", "unassigned", "Pat@Example.com", "not an email", "x@y"]
  };
  const keys = Object.keys(VIEW_SCOPES[scope]);
  const pick = (index, key) => values[key][index % values[key].length];
  for (let index = 0; index < 60; index += 1)
    yield Object.fromEntries(keys.map((key, offset) => [key, pick(index * (offset + 3) + offset, key)]));
}

test("filters survive a trip through the URL, and cleaning is idempotent", () => {
  for (const scope of Object.keys(VIEW_SCOPES)) {
    for (const raw of samples(scope)) {
      const clean = cleanFilters(scope, raw);
      assert.deepEqual(cleanFilters(scope, clean), clean, "cleaning twice changes nothing");
      const search = searchWithFilters(scope, clean, "?checkout=return&lang=he");
      const back = filtersFromSearch(scope, search);
      assert.deepEqual(back, { ...clean, ...(clean.q !== undefined && !clean.q.trim() ? { q: "" } : {}) });
      const params = new URLSearchParams(search);
      assert.equal(params.get("checkout"), "return", "other parameters are kept");
      assert.equal(params.get("lang"), "he");
      for (const [key, field] of Object.entries(VIEW_SCOPES[scope]))
        if (clean[key] === field.fallback) assert.equal(params.has(field.param), false, `default ${key} stays out`);
    }
  }
});

test("unknown values fall back to the defaults, and the defaults leave the URL clean", () => {
  assert.deepEqual(filtersFromSearch("problems", "?severity=evil&sort=drop&category=../x"), {
    q: "",
    severity: "all",
    category: "all",
    sort: "priority"
  });
  assert.equal(searchWithFilters("problems", cleanFilters("problems", {}), ""), "");
  assert.ok(filtersAreDefault("repair", {}));
  assert.equal(filtersFromSearch("repair", "?assignee=PAT@example.com").assignee, "pat@example.com");
  assert.deepEqual(cleanFilters("nope", { a: 1 }), {});
});

test("the board filter by assignee never shows someone else's fixes", () => {
  const issues = [
    { issueId: "1", status: "open", assigneeEmail: "me@example.com" },
    { issueId: "2", status: "open", assigneeEmail: "Pat@example.com" },
    { issueId: "3", status: "fixed", assigneeEmail: "me@example.com" },
    { issueId: "4", status: "in_progress", assigneeEmail: "" }
  ];
  const ids = (list) => list.map((issue) => issue.issueId);
  assert.deepEqual(ids(boardIssues(issues, { status: "active", assignee: "me", me: "ME@example.com" })), ["1"]);
  assert.deepEqual(ids(boardIssues(issues, { status: "all", assignee: "me", me: "me@example.com" })), ["1", "3"]);
  assert.deepEqual(ids(boardIssues(issues, { status: "active", assignee: "unassigned" })), ["4"]);
  assert.deepEqual(ids(boardIssues(issues, { status: "active", assignee: "pat@example.com" })), ["2"]);
  assert.deepEqual(boardIssues(issues, { status: "all", assignee: "me", me: "" }), []);
  for (const status of ["all", "active", "open", "fixed"])
    for (const assignee of ["", "me", "unassigned", "pat@example.com"]) {
      const shown = boardIssues(issues, { status, assignee, me: "me@example.com" });
      assert.ok(shown.every((issue) => issues.includes(issue)));
      assert.ok(shown.length <= boardIssues(issues, { status }).length, "an assignee filter only narrows");
    }
});

function makeEnv() {
  const sent = [];
  return {
    sent,
    env: {
      WAITLIST_DB: createTestD1(),
      SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
      EMAIL: {
        async send(message) {
          sent.push(message);
          return { messageId: `m${sent.length}` };
        }
      }
    }
  };
}

async function call(env, path, { method = "GET", body, cookie } = {}) {
  const headers = { "cf-connecting-ip": "203.0.113.40", "user-agent": "views-test" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  const response = await worker.fetch(
    new Request(`${ORIGIN}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }),
    env,
    { waitUntil() {}, passThroughOnException() {} }
  );
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null, text };
}

async function signIn(env, sent, email) {
  await call(env, "/api/access/request", { method: "POST", body: { email } });
  const token = String(sent.at(-1).text).match(/[?&]access=([A-Za-z0-9_-]+)/)[1];
  const response = await worker.fetch(
    new Request(`${ORIGIN}/api/access/verify`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.40" },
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

async function addMember(env, member, role) {
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO team_members (id, owner_email, member_email, role, status, created_at, updated_at) VALUES (?, ?, ?, ?,
      'active', ?, ?)`
  )
    .bind(crypto.randomUUID(), "owner@example.com", member, role, now, now)
    .run();
}

test("shared views reach the whole workspace, private ones stay with their author", async () => {
  const { env, sent } = makeEnv();
  await addMember(env, "editor@example.com", "editor");
  await addMember(env, "viewer@example.com", "viewer");
  const owner = await signIn(env, sent, "owner@example.com");
  const editor = await signIn(env, sent, "editor@example.com");
  const viewer = await signIn(env, sent, "viewer@example.com");
  const outsider = await signIn(env, sent, "outsider@example.com");

  const empty = await call(env, "/api/saved-views", {
    method: "POST",
    cookie: owner,
    body: { scope: "problems", name: "Nothing", filters: {} }
  });
  assert.equal(empty.status, 400);

  const shared = await call(env, "/api/saved-views", {
    method: "POST",
    cookie: editor,
    body: {
      scope: "problems",
      name: "  Critical   on /products ",
      filters: { severity: "critical", q: "/products", evil: 1 },
      shared: true
    }
  });
  assert.equal(shared.status, 200, shared.text);
  const sharedView = shared.json.views.find((view) => view.id === shared.json.id);
  assert.equal(sharedView.name, "Critical on /products");
  assert.deepEqual(sharedView.filters, { q: "/products", severity: "critical", category: "all", sort: "priority" });

  const mine = await call(env, "/api/saved-views", {
    method: "POST",
    cookie: viewer,
    body: { scope: "repair", name: "My open fixes", filters: { assignee: "me" } }
  });
  assert.equal(mine.status, 200, mine.text);
  const viewerShare = await call(env, "/api/saved-views", {
    method: "POST",
    cookie: viewer,
    body: { scope: "repair", name: "Team", filters: { board: "fixed" }, shared: true }
  });
  assert.equal(viewerShare.status, 403);

  const ownerList = (await call(env, "/api/saved-views", { cookie: owner })).json.views.map((view) => view.name);
  assert.deepEqual(ownerList, ["Critical on /products"]);
  const viewerList = (await call(env, "/api/saved-views", { cookie: viewer })).json.views.map((view) => view.name);
  assert.deepEqual(viewerList.sort(), ["Critical on /products", "My open fixes"]);
  assert.deepEqual((await call(env, "/api/saved-views", { cookie: outsider })).json.views, []);

  const viewerDelete = await call(env, `/api/saved-views/${shared.json.id}`, { method: "DELETE", cookie: viewer });
  assert.equal(viewerDelete.status, 403);
  const outsiderDelete = await call(env, `/api/saved-views/${shared.json.id}`, { method: "DELETE", cookie: outsider });
  assert.equal(outsiderDelete.status, 404);
  const ownerDelete = await call(env, `/api/saved-views/${shared.json.id}`, { method: "DELETE", cookie: owner });
  assert.equal(ownerDelete.status, 200, ownerDelete.text);
  assert.deepEqual(ownerDelete.json.views, []);
});
