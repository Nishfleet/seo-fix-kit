import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { TEAM_ROUTE_GROUPS, teamAccessDecision, teamRouteGroup } from "../shared/team-access.js";
import { siteScopeBlock } from "../worker/lib/team-sites.js";

const samplePath = (path) => path.replace(/:[A-Za-z_]+(\{[^}]*\})?/g, "x").replace(/\*/g, "x");
const allowed = (path, method, role) => teamAccessDecision({ path, method, role }).ok;
const rolesFor = (path, method) => ["viewer", "editor", "admin"].filter((role) => allowed(path, method, role));

test("every registered /api route has a team permission group", () => {
  const missing = [];
  let checked = 0;
  for (const { method, path } of app.routes) {
    if (!path.startsWith("/api/") || path === "/api/*") continue;
    checked += 1;
    if (!teamRouteGroup(samplePath(path))) missing.push(`${method} ${path}`);
  }
  assert.ok(checked > 300, `only ${checked} /api routes found`);
  assert.deepEqual([...new Set(missing)], []);
});

test("every permission group names a known level for reads and writes", () => {
  const levels = new Set(["member", "viewer", "editor", "admin", "owner"]);
  for (const entry of TEAM_ROUTE_GROUPS) {
    assert.ok(levels.has(entry.read), entry.name);
    assert.ok(levels.has(entry.write), entry.name);
    assert.ok(entry.patterns.length > 0, entry.name);
  }
});

test("a route with no permission group is closed to every teammate", () => {
  for (const method of ["GET", "POST"])
    for (const role of ["viewer", "editor", "admin", "unknown"])
      assert.equal(allowed("/api/not-a-route-yet", method, role), false, `${method} ${role}`);
});

test("each role reaches only the routes its permission allows", () => {
  const expected = [
    ["GET", "/api/reports/r1", ["viewer", "editor", "admin"]],
    ["POST", "/api/audit", ["editor", "admin"]],
    ["PATCH", "/api/reports/r1/repair-queue", ["editor", "admin"]],
    ["POST", "/api/reports/r1/comments", ["editor", "admin"]],
    ["POST", "/api/reports/r1/clarity/sync", ["editor", "admin"]],
    ["POST", "/api/team/members", ["admin"]],
    ["POST", "/api/report-domains", ["admin"]],
    ["POST", "/api/google/connect", ["admin"]],
    ["POST", "/api/bigquery", ["admin"]],
    ["POST", "/api/bigquery/export", ["admin"]],
    ["DELETE", "/api/bigquery", ["admin"]],
    ["PUT", "/api/agency/sender", ["admin"]],
    ["POST", "/api/agency/sender/verify", ["admin"]],
    ["PUT", "/api/agency/widget", ["admin"]],
    ["PUT", "/api/agency/clients/a.com/access", ["admin"]],
    ["POST", "/api/agency/clients/a.com/portal-users", ["admin"]],
    ["POST", "/api/branding", ["admin"]],
    ["POST", "/api/widget", ["admin"]],
    ["PUT", "/api/post-publish/linkedin", ["admin"]],
    ["POST", "/api/post-publish/linkedin/connect", ["admin"]],
    ["PUT", "/api/review-requests/sms", ["admin"]],
    ["DELETE", "/api/sites/a.com", ["admin"]],
    ["POST", "/api/sites/claim", ["editor", "admin"]],
    ["PATCH", "/api/agency/clients/a.com", ["editor", "admin"]],
    ["POST", "/api/social-leads", []],
    ["GET", "/api/billing/summary", []],
    ["POST", "/api/billing/portal", []],
    ["POST", "/api/developer/tokens", []],
    ["POST", "/api/passkeys/register", []],
    ["POST", "/api/account/delete", []],
    ["POST", "/api/sso/settings", []],
    ["POST", "/oauth/authorize", []],
    ["POST", "/api/team/workspace", ["viewer", "editor", "admin"]],
    ["POST", "/api/beta/logout", ["viewer", "editor", "admin"]],
    ["POST", "/api/saved-views", ["viewer", "editor", "admin"]]
  ];
  for (const [method, path, roles] of expected) assert.deepEqual(rolesFor(path, method), roles, `${method} ${path}`);
});

test("a teammate limited to some sites can't ask for every site at once", async () => {
  const request = (body, query = "") =>
    new Request(`https://seofixkit.com/api/bigquery${query}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
  const env = { WAITLIST_DB: null };
  assert.equal((await siteScopeBlock(request({ allSites: true }), env, ["a.com"]))?.code, "TEAM_SITE");
  assert.equal((await siteScopeBlock(request({}, "?allSites=1"), env, ["a.com"]))?.code, "TEAM_SITE");
  assert.equal(await siteScopeBlock(request({ allSites: false, host: "a.com" }), env, ["a.com"]), null);
  assert.equal(await siteScopeBlock(request({ allSites: true }), env, null), null);
});
