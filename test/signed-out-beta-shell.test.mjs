import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { isSignedOutShell, withSignedOutMark } from "../worker/lib/beta-shell.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const SHELL =
  '<!doctype html><html lang="en"><head><title>SEO Fix Kit</title></head><body><div id="root"></div><script type="module" src="/assets/index.js"></script></body></html>';

function world() {
  return {
    WAITLIST_DB: createTestD1(),
    ASSETS: {
      fetch: async () =>
        new Response(SHELL, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public" } })
    }
  };
}

async function open(path, cookie = "") {
  const response = await app.fetch(
    new Request(`${ORIGIN}${path}`, { headers: cookie ? { cookie } : {} }),
    world(),
    ctx
  );
  return { response, html: await response.text() };
}

const htmlTag = (html) => html.match(/<html\b[^>]*>/)?.[0] || "";

test("a workspace page opened with no session cookie is marked signed out and never shared between visitors", async () => {
  for (const path of ["/beta", "/beta/", "/beta/reports", "/beta/billing?plan=agency_workspace&interval=year"]) {
    const { response, html } = await open(path);
    assert.equal(response.status, 200, path);
    assert.match(htmlTag(html), / data-session="none"/, `${path} says signed out on first paint`);
    assert.doesNotMatch(html, /data-summary|sfk-account-summary/, `${path} carries no account summary`);
    assert.match(response.headers.get("cache-control") || "", /no-store/);
    assert.match(response.headers.get("vary") || "", /cookie/i);
  }
  const { html } = await open("/beta", "theme=dark; sfk_mcp_oauth=client_id%3Dmcp_nope");
  assert.match(htmlTag(html), / data-session="none"/, "cookies other than the session don't count");
});

test("a workspace page opened with a session cookie is not marked and still carries the account summary", async () => {
  for (const cookie of ["sfk_beta_session=abc", "__Host-sfk_session=abc", "theme=dark; __Host-sfk_session=abc"]) {
    const { response, html } = await open("/beta", cookie);
    assert.equal(response.status, 200);
    assert.doesNotMatch(html, /data-session=/, cookie);
    assert.match(htmlTag(html), / data-summary="inline"/, cookie);
    assert.match(html, /<script type="application\/json" id="sfk-account-summary">/);
    assert.match(response.headers.get("cache-control") || "", /private, no-store/);
    assert.match(response.headers.get("vary") || "", /cookie/i);
  }
});

test("sign-in links, the ops page and shared briefs are never marked signed out", async () => {
  for (const path of ["/beta?access=tok123&email=a%40b.example", "/beta/admin", "/beta/brief/abc"]) {
    const request = new Request(`${ORIGIN}${path}`);
    assert.equal(isSignedOutShell(request), false, path);
  }
  const { html } = await open("/beta?access=tok123");
  assert.doesNotMatch(html, /data-session=/, "a sign-in link still checks the session it creates");
  assert.equal(isSignedOutShell(new Request(`${ORIGIN}/pricing`)), false);
});

test("the signed-out mark sits beside a pending connect name on the connect page", async () => {
  const { html } = await open("/beta/connect-ai");
  const tag = htmlTag(html);
  assert.match(tag, / data-session="none"/);
  assert.match(tag, / data-connect=""/);
});

test("the signed-out mark changes only the opening html tag", () => {
  const marked = withSignedOutMark(SHELL);
  assert.equal(marked.replace(' data-session="none"', ""), SHELL);
  assert.equal(htmlTag(marked), '<html data-session="none" lang="en">');
  assert.equal(withSignedOutMark("<p>no html tag</p>"), "<p>no html tag</p>");
});
