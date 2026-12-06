import assert from "node:assert/strict";
import test from "node:test";
import { edgeFixMap, edgeWorkerScript } from "../shared/fix-apply/edge.js";
import { applyFixes, rollbackFixes, verifyLive } from "../shared/fix-apply/engine.js";
import { validateOp } from "../shared/fix-apply/ops.js";
import { SHOPIFY_INDEX_NOW_PREFIX, createShopifyAdapter } from "../shared/fix-apply/shopify.js";
import { createWordPressAdapter } from "../shared/fix-apply/wordpress.js";
import { siteIndexNowPayload } from "../shared/index-now.js";
import { indexNowKeyFor, indexNowOps, pingIndexNow } from "../worker/lib/index-now-sites.js";
import { app } from "../worker/index.js";
import { fakeWordPress } from "./support/fake-wordpress.mjs";

const SITE = "https://acme-widgets.example";
const ROBOTS_URL = `${SITE}/robots.txt`;
const KEY = "0123456789abcdef0123456789abcdef";
const env = { FIX_APPLY_ENCRYPTION_KEY: "test-secret-for-index-now" };
const check = (op) => validateOp(op, "acme-widgets.example");
const WP = {
  meta: { restRoot: `${SITE}/wp-json/`, pluginInstalled: true },
  credentials: { userLogin: "editor", appPassword: "abcd efgh ijkl" }
};

test("IndexNow key ops are checked, and the payload only lists this site's changed pages", async () => {
  assert.equal(check({ pageUrl: ROBOTS_URL, key: "indexNowKey", value: ` ${KEY} ` }).op.value, KEY);
  assert.equal(check({ pageUrl: ROBOTS_URL, key: "indexNowKey", value: "short" }).ok, false);
  assert.equal(check({ pageUrl: `${SITE}/about`, key: "indexNowKey", value: KEY }).ok, false);
  const key = await indexNowKeyFor(env, "acme-widgets.example");
  assert.match(key, /^[0-9a-f]{32}$/);
  assert.equal(key, await indexNowKeyFor(env, "ACME-widgets.example"), "one stable key per site");
  assert.notEqual(key, await indexNowKeyFor(env, "other.example"));
  assert.deepEqual(siteIndexNowPayload(SITE, KEY, [`${SITE}/a`, `${SITE}/a`, ROBOTS_URL, "https://evil.example/x"]), {
    host: "acme-widgets.example",
    key: KEY,
    keyLocation: `${SITE}/${KEY}.txt`,
    urlList: [`${SITE}/a`]
  });
});

test("WordPress serves the key file from site settings, verifies live and undoes", async () => {
  const wp = fakeWordPress(SITE);
  const adapter = createWordPressAdapter({ request: wp.handle });
  const op = check({ pageUrl: ROBOTS_URL, key: "indexNowKey", value: KEY }).op;
  const result = await applyFixes(adapter, WP, [op]);
  assert.equal(result.ok, true, result.error);
  assert.equal(wp.site.indexNowKey, KEY);
  const text = async (url) => (await wp.handle(url, {})).text();
  const verified = await verifyLive(text, result.changes);
  assert.equal(verified.ok, true, JSON.stringify(verified.results));
  const back = await rollbackFixes(adapter, WP, result.changes);
  assert.equal(back.ok, true, back.error);
  assert.equal(wp.site.indexNowKey, "");
  const stale = await verifyLive(async () => "something else", result.changes);
  assert.equal(stale.ok, false, "a key file that doesn't match fails the check");
});

test("Shopify points /<key>.txt at the key file with a URL redirect, and undo removes it", async () => {
  const redirects = [];
  const adapter = createShopifyAdapter({
    request: async (url, init) => {
      const { query, variables } = JSON.parse(init.body);
      if (/urlRedirects\(/.test(query)) return Response.json({ data: { urlRedirects: { nodes: redirects } } });
      if (/urlRedirectDelete/.test(query))
        redirects.splice(
          redirects.findIndex((r) => r.id === variables.id),
          1
        );
      if (/urlRedirectCreate/.test(query)) redirects.push({ id: `r${redirects.length + 1}`, ...variables.urlRedirect });
      return Response.json({ data: { result: { userErrors: [] } } });
    }
  });
  const connection = { meta: { shop: "acme.myshopify.com" }, credentials: { accessToken: "t" } };
  const op = check({ pageUrl: ROBOTS_URL, key: "indexNowKey", value: KEY }).op;
  const result = await applyFixes(adapter, connection, [op]);
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(redirects, [{ id: "r1", path: `/${KEY}.txt`, target: `${SHOPIFY_INDEX_NOW_PREFIX}${KEY}.txt` }]);
  assert.equal(result.changes[0].before, null);
  const back = await rollbackFixes(adapter, connection, result.changes);
  assert.equal(back.ok, true, back.error);
  assert.equal(redirects.length, 0);

  const served = await app.fetch(new Request(`https://seofixkit.com/indexnow/${KEY}.txt`), {}, {});
  assert.equal(served.status, 200);
  assert.equal(await served.text(), KEY);
  assert.equal((await app.fetch(new Request("https://seofixkit.com/indexnow/x.txt"), {}, {})).status, 404);
});

test("Edge worker serves the key file", () => {
  const ops = [{ pageUrl: ROBOTS_URL, key: "indexNowKey", value: KEY }];
  assert.deepEqual(edgeFixMap(ops, "acme-widgets.example").pages["/robots.txt"], { indexNowKey: KEY });
  assert.match(edgeWorkerScript(ops, { siteHost: "acme-widgets.example" }), /indexNowKey \+ "\.txt"/);
});

test("A missing key file becomes a fix, and a live one sends changed pages to IndexNow", async () => {
  const key = await indexNowKeyFor(env, "acme-widgets.example");
  let served = "";
  const siteRequest = async (url) =>
    url === `${SITE}/${key}.txt` && served ? new Response(served) : new Response("nope", { status: 404 });
  const report = { origin: SITE };
  const [op] = await indexNowOps(env, report, "acme-widgets.example", { siteRequest });
  assert.deepEqual(op, { pageUrl: ROBOTS_URL, key: "indexNowKey", value: key, issueIds: ["suggest-indexnow"] });
  const sent = [];
  const fetcher = async (url, init) => {
    sent.push({ url, body: JSON.parse(init.body) });
    return new Response(null, { status: 202 });
  };
  const urls = [`${SITE}/about`, ROBOTS_URL];
  assert.deepEqual(
    await pingIndexNow(env, { origin: SITE, siteHost: "acme-widgets.example", urls }, { siteRequest, fetcher }),
    {
      sent: 0,
      state: "missing"
    }
  );
  served = `${key}\n`;
  assert.deepEqual(await indexNowOps(env, report, "acme-widgets.example", { siteRequest }), []);
  const ping = await pingIndexNow(
    env,
    { origin: SITE, siteHost: "acme-widgets.example", urls },
    { siteRequest, fetcher }
  );
  assert.equal(ping.sent, 1);
  assert.equal(sent[0].url, "https://api.indexnow.org/indexnow");
  assert.deepEqual(sent[0].body.urlList, [`${SITE}/about`]);
  served = "another-key-from-another-plugin";
  const [replace] = await indexNowOps(env, report, "acme-widgets.example", { siteRequest });
  assert.equal(replace.value, key, "a key file that doesn't match is replaced");
});
