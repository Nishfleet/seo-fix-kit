import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { vendorRequest } from "../worker/lib/fix-connections.js";
import { SHOPIFY_EGRESS_REGION, shopifyEgressFetch, useShopifyEgress } from "../worker/lib/shopify-egress.js";
import { ShopifyEgress } from "../worker/shopify-egress-object.js";

function fakeNamespace() {
  const calls = [];
  return {
    calls,
    idFromName: (name) => ({ name }),
    get(id, options) {
      return {
        fetch: async (url, init) => {
          calls.push({ shard: id.name, options, url, method: init.method || "GET", redirect: init.redirect });
          return Response.json({ via: "egress" });
        }
      };
    }
  };
}

test("every Shopify Admin API call leaves from the pinned egress object, and other vendors don't", async (t) => {
  const namespace = fakeNamespace();
  const direct = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    direct.push(String(url));
    return Response.json({ via: "direct" });
  });
  useShopifyEgress({ SHOPIFY_EGRESS: namespace });
  t.after(() => useShopifyEgress({}));

  const graphql = await vendorRequest("https://acme.myshopify.com/admin/api/2026-10/graphql.json", {
    method: "POST",
    body: "{}"
  });
  assert.deepEqual(await graphql.json(), { via: "egress" });
  await vendorRequest("https://acme.myshopify.com/admin/oauth/access_token", { method: "POST" });
  await vendorRequest("https://other-shop.myshopify.com/admin/api_permissions/current.json", {
    method: "DELETE",
    signal: AbortSignal.timeout(5000)
  });
  assert.deepEqual(
    namespace.calls.map((call) => [call.shard, call.options.locationHint, call.method, call.redirect]),
    [
      ["acme.myshopify.com", SHOPIFY_EGRESS_REGION, "POST", "manual"],
      ["acme.myshopify.com", SHOPIFY_EGRESS_REGION, "POST", "manual"],
      ["other-shop.myshopify.com", SHOPIFY_EGRESS_REGION, "DELETE", "manual"]
    ]
  );
  assert.equal(SHOPIFY_EGRESS_REGION, "enam");
  assert.deepEqual(direct, [], "no Shopify call goes out directly while the egress object is bound");

  await vendorRequest("https://api.webflow.com/v2/sites");
  assert.deepEqual(direct, ["https://api.webflow.com/v2/sites"]);
  assert.equal(namespace.calls.length, 3);
  await assert.rejects(shopifyEgressFetch("https://evil.example/admin/api"), /Refusing to call evil\.example/);
});

test("the egress object only relays to *.myshopify.com", async (t) => {
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    seen.push([String(url), init.method, init.redirect]);
    return new Response("ok");
  });
  const egress = new ShopifyEgress({}, {});
  const refused = await egress.fetch(new Request("https://evil.example/steal"));
  assert.equal(refused.status, 403);
  const relayed = await egress.fetch(
    new Request("https://acme.myshopify.com/admin/api/2026-10/graphql.json", { method: "POST", body: "{}" })
  );
  assert.equal(await relayed.text(), "ok");
  assert.deepEqual(seen, [["https://acme.myshopify.com/admin/api/2026-10/graphql.json", "POST", "manual"]]);
});

test("no worker or shared module calls Shopify with a raw fetch outside the egress helper", async () => {
  const files = [];
  for (const dir of ["worker", "shared"])
    for (const entry of await readdir(dir, { recursive: true }))
      if (entry.endsWith(".js")) files.push(`${dir}/${entry}`);
  const shopifyUrl = /myshopify\.com|\/admin\/(?:api|oauth\/access_token|api_permissions)/;
  const rawFetch = /(?<![.\w])fetch\(/;
  const allowed = new Set(["worker/lib/shopify-egress.js", "worker/lib/fix-connections.js"]);
  assert.ok(
    !(await readFile("worker/lib/shopify-egress.js", "utf8")).includes("cloudflare:workers"),
    "the helper stays importable outside the Workers runtime"
  );
  const offenders = [];
  for (const file of files) {
    const source = await readFile(file, "utf8");
    if (shopifyUrl.test(source) && rawFetch.test(source) && !allowed.has(file)) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
  const connections = await readFile("worker/lib/fix-connections.js", "utf8");
  assert.match(connections, /if \(SHOPIFY_HOST\.test\(host\)\) return shopifyEgressFetch\(url, init\);/);
});
