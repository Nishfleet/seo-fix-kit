import assert from "node:assert/strict";
import test from "node:test";
import { fixedPageUrls, saveBingConnection, submitFixedPagesToBing } from "../worker/lib/bing-webmaster.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@acme.dev";
const now = new Date().toISOString();

test("pages whose problems a rerun proved fixed are sent to Bing for recrawl, for paying owners only", async () => {
  const report = {
    reportDelta: {
      status: "ready",
      fixedIssues: [
        { pageUrl: "https://acme.dev/pricing#plans" },
        { pageUrl: "https://acme.dev/pricing" },
        { pageUrl: "https://other.dev/" },
        { pageUrl: "javascript:alert(1)" },
        { pageUrl: "https://acme.dev/blog/a" }
      ]
    }
  };
  assert.deepEqual(fixedPageUrls(report, "acme.dev"), ["https://acme.dev/pricing", "https://acme.dev/blog/a"]);
  assert.deepEqual(fixedPageUrls({ reportDelta: { status: "first_report" } }, "acme.dev"), []);

  const db = createTestD1();
  const env = { WAITLIST_DB: db, GOOGLE_TOKEN_KEY: Buffer.alloc(32, 7).toString("base64") };
  await saveBingConnection(env, OWNER, "bing-key-1234567890abcdef");
  const job = { owner_email: OWNER, target_url: "https://acme.dev/", access_mode: "self-serve" };
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).includes("GetUserSites"))
      return Response.json({ d: [{ Url: "https://acme.dev/", IsVerified: true }] });
    return Response.json({ d: null });
  };
  try {
    assert.deepEqual(await submitFixedPagesToBing(env, job, report), { submitted: 0 }, "no paid plan, no submit");
    assert.equal(calls.length, 0);
    db.insert("offer_entitlements", {
      id: "ent-pro",
      owner_email: OWNER,
      offer_key: "proof_monitoring",
      status: "active",
      source: "dodo_subscription",
      created_at: now,
      updated_at: now
    });
    assert.deepEqual(await submitFixedPagesToBing(env, job, report), { submitted: 2 });
  } finally {
    globalThis.fetch = realFetch;
  }
  const submit = calls.find((call) => call.url.includes("SubmitUrlBatch"));
  assert.equal(submit.init.method, "POST");
  assert.deepEqual(JSON.parse(submit.init.body), {
    siteUrl: "https://acme.dev/",
    urlList: ["https://acme.dev/pricing", "https://acme.dev/blog/a"]
  });
});

test("WordPress and Webflow pages only promise one-click fixes when they are switched on, and /refunds lands on the refund terms", async () => {
  const { app } = await import("../worker/index.js");
  const db = createTestD1();
  const get = (path, env = {}) =>
    app.fetch(new Request(`https://seofixkit.com${path}`), { WAITLIST_DB: db, ...env }, { waitUntil() {} });
  for (const path of ["/wordpress-seo-audit", "/webflow-seo-audit"]) {
    const response = await get(path);
    assert.equal(response.status, 200, path);
    const html = await response.text();
    assert.match(html, /<h1/);
    assert.doesNotMatch(html, /approve a fix/i, `${path} must not promise fixes that are switched off`);
  }
  const key = { FIX_APPLY_ENCRYPTION_KEY: Buffer.alloc(32, 3).toString("base64") };
  assert.match(await (await get("/wordpress-seo-audit", key)).text(), /SEO Fix Kit Connector/);
  const refunds = await get("/refunds");
  assert.equal(refunds.status, 301);
  assert.equal(
    new URL(refunds.headers.get("location"), "https://seofixkit.com").href,
    "https://seofixkit.com/terms#refunds"
  );
  assert.match(await (await get("/terms")).text(), /id="refunds"/);
});
