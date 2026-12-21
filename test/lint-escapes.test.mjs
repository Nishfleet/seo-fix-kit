import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fetchPublicOnce, fetchPublicUrl, isVendorHost, safeFetch } from "../shared/url-safety.js";

const FETCH_RULE_ESCAPE = "eslint-disable[a-z-]*\\s+[^\\n]*no-restricted-(globals|properties|syntax)";

test("no source file switches off the raw-fetch or paid-rule bans: safeFetch, shared/vendor-hosts.js and worker/lib/paid-features.js are the only ways past them", () => {
  let found = "";
  try {
    found = execFileSync("git", ["grep", "-nE", FETCH_RULE_ESCAPE, "--", "worker", "shared", "server", "src"], {
      encoding: "utf8"
    });
  } catch (error) {
    if (error.status !== 1) throw error;
  }
  assert.equal(
    found,
    "",
    `Call safeFetch (add the host to shared/vendor-hosts.js) or a paid-features.js query instead:\n${found}`
  );
});

function stubGlobalFetch(t) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    calls.push(input instanceof Request ? input.url : String(input));
    return new Response("ok", { status: 200 });
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  return calls;
}

test("safeFetch calls a listed vendor host and refuses any other host, scheme or invalid URL", async (t) => {
  const calls = stubGlobalFetch(t);
  assert.equal((await safeFetch("https://api.anthropic.com/v1/messages")).status, 200);
  assert.equal((await safeFetch(new URL("https://store-abc.mybigcommerce.com/x"))).status, 200);
  assert.equal((await safeFetch(new Request("https://oauth2.googleapis.com/token"))).status, 200);
  await assert.rejects(safeFetch("https://evil.example/steal"), /shared\/vendor-hosts\.js/);
  await assert.rejects(safeFetch("http://api.anthropic.com/v1/messages"), /Refusing/);
  await assert.rejects(safeFetch("https://169.254.169.254/latest/meta-data"), /Refusing/);
  await assert.rejects(safeFetch("https://mybigcommerce.com/"), /Refusing/);
  await assert.rejects(safeFetch("not a url"), /invalid URL/);
  assert.deepEqual(calls, [
    "https://api.anthropic.com/v1/messages",
    "https://store-abc.mybigcommerce.com/x",
    "https://oauth2.googleapis.com/token"
  ]);
});

test("safeFetch reaches a customer's public URL only while fetchPublicUrl is checking it", async (t) => {
  const calls = stubGlobalFetch(t);
  const { response } = await fetchPublicUrl(safeFetch, "https://customer-site.example/page");
  assert.equal(response.status, 200);
  assert.equal((await fetchPublicOnce("https://customer-site.example/other")).status, 200);
  await assert.rejects(safeFetch("https://customer-site.example/page"), /Refusing/);
  await assert.rejects(fetchPublicUrl(safeFetch, "http://127.0.0.1/admin"), /private or local/);
  assert.deepEqual(calls, ["https://customer-site.example/page", "https://customer-site.example/other"]);
});

test("fetchPublicOnce returns a redirect instead of following it, and refuses one that points inside", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async (input) =>
    new Response(null, {
      status: 302,
      headers: { location: String(input).includes("inside") ? "http://10.0.0.1/" : "https://elsewhere.example/" }
    });
  assert.equal((await fetchPublicOnce("https://customer-site.example/moved")).status, 302);
  await assert.rejects(fetchPublicOnce("https://customer-site.example/inside"), /public website URL/);
});

test("isVendorHost matches exact hosts and wildcard subdomains, never the bare wildcard parent", () => {
  assert.equal(isVendorHost("api.anthropic.com"), true);
  assert.equal(isVendorHost("API.Anthropic.com"), true);
  assert.equal(isVendorHost("shop.myshopify.com"), true);
  assert.equal(isVendorHost("myshopify.com"), false);
  assert.equal(isVendorHost("evilmyshopify.com"), false);
  assert.equal(isVendorHost("anthropic.com"), false);
});
