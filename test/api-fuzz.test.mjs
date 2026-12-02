import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import fc from "fast-check";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";

function world() {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: "owner@example.com",
    created_at: now,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now,
    access_mode: "self-serve"
  });
  const store = new Map();
  const env = {
    WAITLIST_DB: db,
    AUDIT_QUEUE: { async send() {} },
    REPORTS: {
      async put(key, value) {
        store.set(key, String(value));
      },
      async get() {
        return null;
      },
      async delete() {}
    },
    EMAIL: { async send() {} },
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>"
  };
  return { env, token };
}

async function call({ env }, request) {
  const pending = [];
  const ctx = { waitUntil: (promise) => pending.push(promise), passThroughOnException() {} };
  const response = await app.fetch(request, env, ctx);
  await Promise.allSettled(pending);
  return response;
}

const writeRoutes = [
  ...new Set(
    app.routes
      .filter((route) => ["POST", "PUT", "PATCH", "DELETE"].includes(route.method) && route.path.startsWith("/api/"))
      .map((route) => `${route.method} ${route.path.replace(/:[A-Za-z]+/g, "x1")}`)
  )
];

const garbage = fc.oneof(
  fc.constantFrom("{", "[", "null", "1", '"x"', '{"a":', "", "\u0000", "{}", "[]", '{"url":123}', '{"reportId":{}}'),
  fc.string({ maxLength: 40 }),
  fc.json().map((value) => value)
);

test("945c105, cfa6d70: no write API answers garbage with a server error, signed in or not", async () => {
  assert.ok(writeRoutes.length > 50, `${writeRoutes.length} routes`);
  const state = world();
  await fc.assert(
    fc.asyncProperty(fc.constantFrom(...writeRoutes), garbage, fc.boolean(), async (route, body, signedIn) => {
      const [method, path] = route.split(" ");
      const headers = { "content-type": "application/json", "cf-connecting-ip": "198.51.100.7" };
      if (signedIn) headers.cookie = `sfk_beta_session=${state.token}`;
      const response = await call(state, new Request(`${ORIGIN}${path}`, { method, headers, body }));
      assert.ok(
        response.status < 500 || response.status === 503,
        `${route} with ${JSON.stringify(body)}: ${response.status}`
      );
    }),
    { numRuns: 600 }
  );
});

test("9b74cdc: unknown addresses answer 404, never the homepage", async () => {
  const state = world();
  const asked = [];
  state.env.ASSETS = {
    async fetch(request) {
      asked.push(new URL(request.url).pathname);
      return new Response("not found", { status: 404 });
    }
  };
  await fc.assert(
    fc.asyncProperty(fc.stringMatching(/^[a-z0-9-]{3,12}$/), async (slug) => {
      const api = await call(state, new Request(`${ORIGIN}/api/no-such-${slug}`));
      assert.equal(api.status, 404);
      assert.equal((await api.json()).error, "Not found.");
      asked.length = 0;
      const page = await call(state, new Request(`${ORIGIN}/no-such-page-${slug}`));
      assert.equal(page.status, 404);
      assert.deepEqual(asked, [`/no-such-page-${slug}`]);
    }),
    { numRuns: 100 }
  );
});

test("419af52: every www address redirects permanently to the same path on the apex", async () => {
  const state = world();
  await fc.assert(
    fc.asyncProperty(
      fc.stringMatching(/^(\/[a-z0-9_-]{0,10}){0,3}$/),
      fc.stringMatching(/^(\?[a-z]=[a-z0-9]{0,4})?$/),
      async (path, query) => {
        const target = `${path || "/"}${query}`;
        const response = await call(state, new Request(`https://www.seofixkit.com${target}`));
        assert.equal(response.status, 301, target);
        assert.equal(response.headers.get("location"), `${ORIGIN}${target}`);
      }
    ),
    { numRuns: 100 }
  );
});
