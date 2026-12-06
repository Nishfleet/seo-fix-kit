import assert from "node:assert/strict";
import test from "node:test";
import { edgeSnippetScript, edgeWorkerScript } from "../shared/fix-apply/edge.js";
import { applyFixes, rollbackFixes, verifyLive } from "../shared/fix-apply/engine.js";
import { readHeadFields, validateOp } from "../shared/fix-apply/ops.js";
import { suggestedSiteOps } from "../shared/fix-apply/site-tools.js";
import { WEBFLOW_JSONLD_ATTR, createWebflowAdapter } from "../shared/fix-apply/webflow.js";
import { createWordPressAdapter } from "../shared/fix-apply/wordpress.js";
import { fakeWordPress } from "./support/fake-wordpress.mjs";

const SITE = "https://acme-widgets.example";
const WP = {
  meta: { restRoot: `${SITE}/wp-json/`, pluginInstalled: true },
  credentials: { userLogin: "editor", appPassword: "abcd efgh ijkl" }
};
const valid = (op) => {
  const checked = validateOp(op, "acme-widgets.example");
  assert.equal(checked.ok, true, checked.error);
  return checked.op;
};

test("WordPress: noindex goes into the page's SEO fields and a redirect on a gone page into the plugin, both undo", async () => {
  const wp = fakeWordPress(SITE);
  const adapter = createWordPressAdapter({ request: wp.handle });
  const ops = [
    valid({ pageUrl: `${SITE}/about`, key: "robots", value: "NOINDEX" }),
    valid({ pageUrl: `${SITE}/old-about-us`, key: "redirect", value: `${SITE}/about` })
  ];
  assert.equal(ops[0].value, "noindex, follow");
  const result = await applyFixes(adapter, WP, ops);
  assert.equal(result.ok, true, result.error);
  assert.equal(wp.posts[12].fields.robots, "noindex, follow");
  assert.deepEqual(wp.site.redirects["/old-about-us"], { to: `${SITE}/about`, code: 301 });
  const verified = await verifyLive(
    async () => "<html><head></head></html>",
    result.changes.filter((c) => c.key === "redirect"),
    {
      redirectTarget: async (url) => (url.endsWith("/old-about-us") ? `${SITE}/about` : "")
    }
  );
  assert.equal(verified.ok, true, JSON.stringify(verified.results));
  const back = await rollbackFixes(adapter, WP, result.changes);
  assert.equal(back.ok, true, back.error);
  assert.equal(wp.posts[12].fields.robots, undefined);
  assert.equal(wp.site.redirects["/old-about-us"], undefined);
});

test("robots and redirect values are checked, read back from live HTML, and served by the edge worker", () => {
  assert.equal(validateOp({ pageUrl: `${SITE}/a`, key: "robots", value: "noarchive" }).ok, false);
  assert.equal(validateOp({ pageUrl: `${SITE}/a`, key: "redirect", value: "https://evil.example/" }).ok, false);
  assert.equal(validateOp({ pageUrl: `${SITE}/a`, key: "redirect", value: `${SITE}/a` }).ok, false);
  assert.equal(valid({ pageUrl: `${SITE}/a`, key: "robots", value: "none" }).value, "noindex, nofollow");
  const live = readHeadFields(
    `<head><meta name="robots" content="noindex,follow"><script ${WEBFLOW_JSONLD_ATTR}="{&quot;@type&quot;:&quot;Organization&quot;}"></script></head>`,
    `${SITE}/a`
  );
  assert.equal(live.robots, "noindex,follow");
  assert.deepEqual(live.jsonLdBlocks, [{ "@type": "Organization" }]);
  const ops = [
    { pageUrl: `${SITE}/old`, key: "redirect", value: `${SITE}/new` },
    { pageUrl: `${SITE}/search`, key: "robots", value: "noindex, follow" }
  ];
  const worker = edgeWorkerScript(ops, { siteHost: "acme-widgets.example" });
  assert.match(worker, /Response\.redirect\(fields\.redirect, 301\)/);
  assert.match(worker, /robots: \["name", "robots"\]/);
  assert.match(edgeSnippetScript(ops, { siteHost: "acme-widgets.example" }), /\["robots", "name"\]/);
});

test("suggested fixes: broken internal links get a redirect to the closest page, search and filter pages get noindex", () => {
  const ops = suggestedSiteOps({
    pages: [
      {
        url: `${SITE}/`,
        ok: true,
        status: 200,
        linkChecks: [
          { kind: "internal", url: `${SITE}/widgets-steel.html`, status: 404 },
          { kind: "internal", url: `${SITE}/zzz`, status: 404 },
          { kind: "external", url: "https://other.example/x", status: 404 }
        ]
      },
      { url: `${SITE}/widgets/steel`, ok: true, status: 200 },
      { url: `${SITE}/?s=widgets`, ok: true, status: 200 },
      { url: `${SITE}/tag/steel/page/3`, ok: true, status: 200, indexability: { indexable: false } }
    ]
  });
  assert.deepEqual(
    ops.map((op) => [op.key, op.pageUrl, op.value]),
    [
      ["redirect", `${SITE}/widgets-steel.html`, `${SITE}/widgets/steel`],
      ["robots", `${SITE}/?s=widgets`, "noindex, follow"]
    ]
  );
});

test("Webflow: structured data goes onto the page as a registered script and keeps the app's other scripts", async () => {
  const state = { registered: [], scripts: [{ id: "other", location: "footer", version: "2.0.0" }], calls: [] };
  const adapter = createWebflowAdapter({
    request: async (url, init = {}) => {
      const { pathname } = new URL(url);
      const method = init.method || "GET";
      state.calls.push(`${method} ${pathname}`);
      if (pathname === "/v2/sites/site1/pages")
        return Response.json({ pages: [{ id: "p1", publishedPath: "/about", title: "About" }] });
      if (pathname === "/v2/sites/site1/registered_scripts")
        return Response.json({ registeredScripts: state.registered });
      if (pathname === "/v2/sites/site1/registered_scripts/inline") {
        const body = JSON.parse(init.body);
        assert.ok(body.sourceCode.length <= 2000);
        const made = { id: "seofixkitjsonld", displayName: body.displayName, version: body.version };
        state.registered.push(made);
        return Response.json(made);
      }
      if (pathname === "/v2/pages/p1/custom_code") {
        if (method === "PUT") state.scripts = JSON.parse(init.body).scripts;
        return Response.json({ scripts: state.scripts });
      }
      return Response.json({ seo: {}, openGraph: {} });
    }
  });
  const connection = { id: "c1", meta: { siteId: "site1" }, credentials: { accessToken: "t" } };
  const op = valid({ pageUrl: `${SITE}/about`, key: "jsonLd", value: '{"@type":"AboutPage","name":"About"}' });
  const result = await applyFixes(adapter, connection, [op]);
  assert.equal(result.ok, true, result.error);
  const ours = state.scripts.find((item) => item.id === "seofixkitjsonld");
  assert.equal(JSON.parse(ours.attributes[WEBFLOW_JSONLD_ATTR]).name, "About");
  assert.ok(
    state.scripts.some((item) => item.id === "other"),
    "other scripts stay on the page"
  );
  const back = await rollbackFixes(adapter, connection, result.changes);
  assert.equal(back.ok, true, back.error);
  assert.deepEqual(
    state.scripts.map((item) => item.id),
    ["other"]
  );
  assert.equal(state.calls.filter((call) => call.endsWith("/inline")).length, 1, "the script is registered once");
});
