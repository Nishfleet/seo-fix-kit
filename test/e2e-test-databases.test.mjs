import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import test from "node:test";
import { createSeedRoutes, dispatchSeedRoute } from "../e2e/seed-routes.mjs";
import { E2E_DB_COOKIE, E2E_DB_HEADER, IDLE_MS, createTestDatabases, requestTestName } from "../e2e/test-databases.mjs";
import { createTestD1 } from "./support/d1.mjs";

const ROOT = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, ROOT), "utf8");

function e2eFiles(dir = new URL("e2e/", ROOT)) {
  return readdirSync(dir).flatMap((name) => {
    const url = new URL(name, dir);
    if (statSync(url).isDirectory()) return e2eFiles(new URL(`${name}/`, dir));
    return [{ name: url.pathname.slice(new URL("e2e/", ROOT).pathname.length), text: readFileSync(url, "utf8") }];
  });
}

/** @description The specs the e2e and cross-browser configs run (playwright.config.mjs, playwright.browsers.config.mjs). */
const specs = () => e2eFiles().filter(({ name }) => /\.(spec|browsers)\.mjs$/.test(name));

/** @param {string | undefined} name @returns {Record<string, string>} a request's headers naming that test */
const named = (name) => (name === undefined ? {} : { [E2E_DB_HEADER]: name });

function counting(options = {}) {
  let made = 0;
  let clock = 0;
  const databases = createTestDatabases({
    create: (name) => ({ name, n: (made += 1) }),
    required: true,
    now: () => clock,
    ...options
  });
  return { databases, made: () => made, tick: (ms) => (clock += ms) };
}

test("each test name gets its own state, and the same name the same state", () => {
  const { databases } = counting();
  const a = databases.resolve(named("w1/desktop:a:0:0"), "GET");
  const b = databases.resolve(named("w2/desktop:b:0:0"), "POST");
  const again = databases.resolve(named("w1/desktop:a:0:0"), "POST");
  assert.ok(a.ok && b.ok && again.ok);
  assert.notEqual(a.state, b.state);
  assert.equal(again.state, a.state);
});

test("a request without the header may only read, and reads the state named for no test", () => {
  const { databases } = counting();
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const refused = databases.resolve(named(undefined), method);
    assert.equal(refused.ok, false, method);
    assert.equal(refused.status, 400);
    assert.match(refused.error, new RegExp(E2E_DB_HEADER));
  }
  const read = databases.resolve(named(""), "GET");
  assert.ok(read.ok);
  assert.equal(read.name, "");
  assert.notEqual(read.state, databases.resolve(named("w1/t"), "GET").state);
});

test("without `required`, a request without the header shares the state named for no test, for e2e/drive.mjs", () => {
  const { databases } = counting({ required: false });
  const first = databases.resolve(named(undefined), "POST");
  assert.ok(first.ok);
  assert.equal(databases.resolve(named(""), "GET").state, first.state);
});

test("a request names its test by header or by cookie, and refuses two different names", () => {
  const cookie = (value) => `theme=dark; ${E2E_DB_COOKIE}=${encodeURIComponent(value)}; other=1`;
  assert.deepEqual(requestTestName({}), { ok: true, name: "" });
  assert.deepEqual(requestTestName({ [E2E_DB_HEADER]: "w1/t" }), { ok: true, name: "w1/t" });
  assert.deepEqual(requestTestName({ cookie: cookie("w1/desktop:t:0:0") }), { ok: true, name: "w1/desktop:t:0:0" });
  assert.deepEqual(requestTestName({ [E2E_DB_HEADER]: "w1/t", cookie: cookie("w1/t") }), { ok: true, name: "w1/t" });
  const both = requestTestName({ [E2E_DB_HEADER]: "w1/t", cookie: cookie("w2/u") });
  assert.equal(both.ok, false);
  assert.equal(requestTestName({ cookie: `${E2E_DB_COOKIE}=%E0%A4%A` }).ok, false);
  const { databases } = counting();
  const byHeader = databases.resolve(named("w1/t"), "POST");
  const byCookie = databases.resolve({ cookie: cookie("w1/t") }, "POST");
  assert.ok(byHeader.ok && byCookie.ok);
  assert.equal(
    byCookie.state,
    byHeader.state,
    "a prefetch or beacon with only the cookie reaches the test's own state"
  );
  assert.equal(databases.resolve({ [E2E_DB_HEADER]: "w1/t", cookie: cookie("w2/u") }, "GET").status, 400);
});

test("a malformed header is refused", () => {
  const { databases } = counting();
  for (const header of ["no-slash", "/missing-worker", "w1/", "w1/has space"])
    assert.equal(databases.resolve(named(header), "GET").status, 400, header);
});

test("a worker's next test drops its last one, and the last one's name is refused from then on", () => {
  const { databases, made } = counting();
  const first = databases.resolve(named("w1/t1"), "GET");
  const other = databases.resolve(named("w2/t1"), "GET");
  const second = databases.resolve(named("w1/t2"), "GET");
  assert.ok(first.ok && other.ok && second.ok);
  assert.equal(databases.size(), 2);
  const late = databases.resolve(named("w1/t1"), "GET");
  assert.equal(late.ok, false);
  assert.equal(late.status, 410);
  assert.equal(made(), 3, "a finished test's state is never built again");
  assert.equal(databases.resolve(named("w2/t1"), "GET").state, other.state, "another worker's test is untouched");
});

test("a state nothing used for IDLE_MS is dropped, and its name refused", () => {
  const { databases, tick } = counting();
  assert.ok(databases.resolve(named("w1/t1"), "GET").ok);
  tick(IDLE_MS + 1);
  assert.ok(databases.resolve(named("w2/t1"), "GET").ok);
  assert.equal(databases.size(), 1);
  assert.equal(databases.resolve(named("w1/t1"), "GET").status, 410);
});

test("rows one test seeds can't be read by another test, however wide its query", async () => {
  const databases = createTestDatabases({
    required: true,
    create: () => {
      const env = { WAITLIST_DB: createTestD1() };
      return {
        env,
        routes: createSeedRoutes({
          env,
          sentEmails: [],
          githubPulls: [],
          deliverWebhook: async () => Response.json({})
        })
      };
    }
  });
  const writer = databases.resolve(named("w1/writer"), "POST");
  const reader = databases.resolve(named("w2/reader"), "GET");
  assert.ok(writer.ok && reader.ok);
  for (const score of [40, 50, 60, 70])
    await dispatchSeedRoute(
      writer.state.routes,
      new Request("http://127.0.0.1/__e2e/reports", {
        method: "POST",
        body: JSON.stringify({ ownerEmail: "writer@example.com", score })
      })
    );
  assert.equal(writer.state.env.WAITLIST_DB.rows("SELECT id FROM audit_reports LIMIT 4").length, 4);
  assert.deepEqual(reader.state.env.WAITLIST_DB.rows("SELECT id FROM audit_reports LIMIT 4"), []);
  assert.deepEqual(reader.state.env.WAITLIST_DB.rows("SELECT id FROM score_history"), []);
});

test("the e2e server builds every database, email list and fake site inside one test's state", () => {
  const server = read("e2e/server.mjs");
  const start = server.indexOf("function createTestState(");
  assert.ok(start > 0, "e2e/server.mjs has createTestState");
  const end = server.indexOf("\n}\n", start);
  const body = server.slice(start, end);
  const outside = server.slice(0, start) + server.slice(end);
  assert.deepEqual(outside.match(/createTestD1\(\)/g) || [], [], "a database made outside createTestState is shared");
  assert.match(body, /createTestD1\(\)/);
  for (const name of ["sentEmails", "githubPulls", "wordpressSites", "createSeedRoutes\\("])
    assert.match(body, new RegExp(name), `${name} belongs to one test`);
  assert.doesNotMatch(
    outside,
    /^(const|let) (sentEmails|githubPulls|wordpressSites|wordpress|seedRoutes|env)\b/m,
    "module-level state would be shared by every test"
  );
  assert.match(body, /PRAGMA query_only = ON/, "the state for requests without the header refuses writes");
});

test("the e2e server picks a test's state before it serves a seed route or the Worker", () => {
  const server = read("e2e/server.mjs");
  const handler = server.slice(server.indexOf("http.createServer("));
  const resolved = handler.indexOf(`databases.resolve(request.headers, request.method)`);
  assert.ok(resolved > 0, "every request goes through databases.resolve");
  const before = handler.slice(0, resolved);
  assert.doesNotMatch(before, /dispatchSeedRoute\(|worker\.fetch\(/);
  assert.match(handler.slice(resolved), /if \(!resolved\.ok\)/);
  assert.match(handler, /testState\.run\(resolved\.state, \(\) =>\s+dispatchSeedRoute\(seedRoutes,/);
  assert.match(handler, /testState\.run\(resolved\.state, \(\) =>\s+workerCall\.run\(/);
});

test("the e2e configs make every request name its test", () => {
  for (const config of ["playwright.config.mjs", "playwright.browsers.config.mjs"])
    assert.match(read(config), /E2E_DB_PER_TEST: "required"/, config);
  const fixtures = read("e2e/fixtures.mjs");
  assert.match(fixtures, /\[E2E_DB_HEADER\]: testDatabase\(testInfo\)/);
  assert.match(fixtures, /return `\$\{workerNonce\}\/\$\{clientId\(testInfo\)\}`;/);
  assert.match(
    fixtures,
    /extraHTTPHeaders: async \(\{ extraHTTPHeaders \}, use, testInfo\) => \{\s+await use\(\{ \.\.\.extraHTTPHeaders, \.\.\.testHeaders\(testInfo\) \}\)/
  );
  assert.match(fixtures, /context\.setExtraHTTPHeaders\(testHeaders\(testInfo\)\)/);
  assert.match(
    fixtures,
    /storageState: async \(\{ storageState \}, use, testInfo\) => \{[^}]+use\(\{ cookies: testCookies\(testInfo\)/
  );
  assert.match(fixtures, /name: E2E_DB_COOKIE,\s+value,/);
});

/** @param {{ name: string, text: string }[]} files
 * @returns {string[]} one line for each spec that could reach a database other than its own test's */
function specProblems(files) {
  const problems = [];
  for (const { name, text } of files) {
    if (/from "@playwright\/test"/.test(text)) problems.push(`${name} imports @playwright/test, not e2e/fixtures.mjs`);
    else if (!/from "(\.\.?\/)+fixtures\.mjs"/.test(text)) problems.push(`${name} doesn't import e2e/fixtures.mjs`);
    if (/\bextraHTTPHeaders\s*:|\.setExtraHTTPHeaders\(/.test(text.replace(/\bpage\.setExtraHTTPHeaders\(/g, "")))
      problems.push(`${name} replaces a context's headers`);
    if (/x-e2e-db|sfk_e2e_db|storageState/i.test(text)) problems.push(`${name} names a test's database itself`);
  }
  return problems;
}

test("every spec runs on the fixtures that send its test's header, and none drops it", () => {
  const found = specs();
  assert.ok(found.length > 100);
  assert.deepEqual(specProblems(found), []);
});

test("the spec check catches a spec that would reach another test's database", () => {
  const ok = 'import { test } from "./fixtures.mjs";\nawait page.setExtraHTTPHeaders({ "x-e2e-teaser": "true" });';
  assert.deepEqual(
    specProblems([
      { name: "ok.spec.mjs", text: ok },
      { name: "a.spec.mjs", text: 'import { test } from "@playwright/test";' },
      {
        name: "b.spec.mjs",
        text: 'import { test } from "./fixtures.mjs";\nbrowser.newContext({ extraHTTPHeaders: {} });'
      },
      { name: "c.spec.mjs", text: 'import { test } from "./fixtures.mjs";\nawait context.setExtraHTTPHeaders({});' },
      { name: "d.spec.mjs", text: 'import { test } from "./fixtures.mjs";\nconst h = { "x-e2e-db": "w/t" };' },
      { name: "e.spec.mjs", text: 'import { test } from "./helpers.mjs";' }
    ]),
    [
      "a.spec.mjs imports @playwright/test, not e2e/fixtures.mjs",
      "b.spec.mjs replaces a context's headers",
      "c.spec.mjs replaces a context's headers",
      "d.spec.mjs names a test's database itself",
      "e.spec.mjs doesn't import e2e/fixtures.mjs"
    ]
  );
});
