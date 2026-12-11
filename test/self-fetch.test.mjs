import test from "node:test";
import assert from "node:assert/strict";
import { registerSelfFetch, selfAwareFetch } from "../worker/lib/self-fetch.js";

test("audits of the app's own site are served in-process, never through the network", async () => {
  const seen = [];
  registerSelfFetch(async (request) => {
    seen.push([request.url, request.redirect, request.headers.get("user-agent")]);
    return new Response("<h1>own</h1>", { status: 200, headers: { "content-type": "text/html" } });
  });
  const network = [];
  const fetchImpl = selfAwareFetch({ SEOFIXKIT_APP_ORIGIN: "https://seofixkit.com" }, async (input) => {
    network.push(String(input));
    return new Response("other", { status: 200 });
  });
  const own = await fetchImpl("https://seofixkit.com/", { redirect: "manual", headers: { "user-agent": "SEOFixKit" } });
  assert.equal(await own.text(), "<h1>own</h1>");
  await fetchImpl("https://www.seofixkit.com/pricing");
  await fetchImpl("https://example.com/");
  await fetchImpl("https://seofixkit.com.example.net/");
  assert.deepEqual(
    seen.map(([url]) => url),
    ["https://seofixkit.com/", "https://www.seofixkit.com/pricing"]
  );
  assert.equal(seen[0][1], "manual");
  assert.equal(seen[0][2], "SEOFixKit");
  assert.deepEqual(network, ["https://example.com/", "https://seofixkit.com.example.net/"]);
  registerSelfFetch(null);
});

test("the worker registers itself, so its own pages answer an audit's plain fetch", async () => {
  await import("../worker/index.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const fetchImpl = selfAwareFetch(
    { WAITLIST_DB: createTestD1() },
    async () => new Response("network", { status: 522 })
  );
  const response = await fetchImpl("https://seofixkit.com/pricing", {
    redirect: "manual",
    headers: { "user-agent": "SEOFixKit/1 (+https://seofixkit.com/bot; evidence-backed SEO audit)" }
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") || "", /html/);
  assert.match(await response.text(), /<title>/i);
});

test("the free check shows seofixkit.com's own findings in full, and still locks every other site", async () => {
  const { teaserFor } = await import("../worker/routes/public-check.js");
  const env = { SEOFIXKIT_APP_ORIGIN: "https://seofixkit.com" };
  assert.equal(teaserFor(env, "seofixkit.com", true), false);
  assert.equal(teaserFor(env, "www.seofixkit.com", true), false);
  assert.equal(teaserFor(env, "example.com", true), true);
  assert.equal(teaserFor(env, "seofixkit.com.example.net", true), true);
  assert.equal(teaserFor(env, "example.com", false), false);
});

test("in-process answers say they come from Cloudflare, as the real edge does", async () => {
  registerSelfFetch(async () => new Response("ok", { status: 200 }));
  const fetchImpl = selfAwareFetch({}, async () => new Response("network"));
  assert.equal((await fetchImpl("https://seofixkit.com/")).headers.get("server"), "cloudflare");
  registerSelfFetch(async () => new Response("ok", { headers: { server: "own" } }));
  assert.equal((await fetchImpl("https://seofixkit.com/")).headers.get("server"), "own");
  registerSelfFetch(null);
});
