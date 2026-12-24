import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { SAME_SITE_FORM_PATHS } from "../worker/lib/same-site-forms.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const ctx = { waitUntil() {}, passThroughOnException() {} };

function world() {
  const sent = [];
  const env = {
    WAITLIST_DB: createTestD1(),
    EMAIL: { send: async (message) => sent.push(message) },
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>"
  };
  const post = (path, { headers = {}, body = {} } = {}) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method: "POST",
        headers: { "cf-connecting-ip": "203.0.113.40", ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body)
      }),
      env,
      ctx
    );
  return { env, sent, post };
}

const supportMessage = {
  email: "visitor@example.com",
  message: "Do you check Shopify stores?",
  pagePath: "/pricing",
  timeToSubmitMs: 9000
};

test("every public form route refuses a POST the browser marks as cross-site", async () => {
  const { post } = world();
  for (const path of SAME_SITE_FORM_PATHS) {
    const response = await post(path, {
      headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" },
      body: { email: "someone@example.com" }
    });
    assert.equal(response.status, 403, path);
    assert.equal((await response.json()).code, "CROSS_SITE", path);
  }
});

test("a public form refuses a POST from another site's origin even without fetch metadata", async () => {
  const { post, sent } = world();
  const response = await post("/api/access/request", {
    headers: { "content-type": "text/plain", origin: "https://elsewhere.example" },
    body: { email: "someone@example.com" }
  });
  assert.equal(response.status, 403);
  assert.equal(sent.length, 0);
});

test("a same-origin text/plain POST to a public form is refused as not JSON", async () => {
  const { post, env } = world();
  const response = await post("/api/support/messages", {
    headers: { "content-type": "text/plain;charset=UTF-8", origin: ORIGIN, "sec-fetch-site": "same-origin" },
    body: supportMessage
  });
  assert.equal(response.status, 415);
  assert.equal((await response.json()).code, "JSON_ONLY");
  assert.equal(await env.WAITLIST_DB.prepare("SELECT COUNT(*) AS n FROM support_messages").first("n"), 0);
});

test("a same-origin JSON POST from the site's own page still reaches the form handler", async () => {
  const { post, sent } = world();
  const response = await post("/api/support/messages", {
    headers: { "content-type": "application/json", origin: ORIGIN, "sec-fetch-site": "same-origin" },
    body: supportMessage
  });
  assert.equal(response.status, 200);
  assert.equal(sent.length, 1);
});

test("the www host and the request's own origin count as the site's own pages", async () => {
  const { post } = world();
  for (const origin of ["https://www.seofixkit.com", ORIGIN]) {
    const response = await post("/api/access/track", {
      headers: { "content-type": "application/json", origin, "sec-fetch-site": "same-site" },
      body: { step: "form_view" }
    });
    assert.notEqual(response.status, 403, origin);
    assert.notEqual(response.status, 415, origin);
  }
  const preview = await app.fetch(
    new Request("http://127.0.0.1:4393/api/access/track", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://127.0.0.1:4393", "sec-fetch-site": "same-origin" },
      body: JSON.stringify({ step: "form_view" })
    }),
    world().env,
    ctx
  );
  assert.notEqual(preview.status, 403);
});

test("a server-side JSON caller without Origin, such as the WordPress plugin's check, is still accepted", async () => {
  const { post } = world();
  const response = await post("/api/public-check", {
    headers: { "content-type": "application/json" },
    body: { url: "not a url" }
  });
  assert.notEqual(response.status, 403);
  assert.notEqual(response.status, 415);
});

test("routes that must work from other sites are not held to the same-site form rule", async () => {
  const { post } = world();
  const crossSite = { origin: "https://elsewhere.example", "sec-fetch-site": "cross-site" };
  for (const path of ["/v1/audits", "/api/webhooks/dodo", "/oauth/token", "/oauth/register", "/mcp"]) {
    const response = await post(path, { headers: { "content-type": "application/json", ...crossSite }, body: {} });
    const body = await response.text();
    assert.ok(!/"code": "(CROSS_SITE|JSON_ONLY)"/.test(body), `${path} answered ${response.status}: ${body}`);
  }
  const widget = await app.fetch(
    new Request(`${ORIGIN}/api/widget?url=https://example.com`, { headers: crossSite }),
    world().env,
    ctx
  );
  assert.ok(!/CROSS_SITE/.test(await widget.text()));
});
