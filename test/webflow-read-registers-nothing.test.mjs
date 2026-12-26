import assert from "node:assert/strict";
import test from "node:test";
import { previewFixes } from "../shared/fix-apply/engine.js";
import { createWebflowAdapter } from "../shared/fix-apply/webflow.js";

const SITE = "https://shop.example";

const fakeWebflow = () => {
  const calls = [];
  const adapter = createWebflowAdapter({
    request: async (url, init = {}) => {
      const { pathname } = new URL(url);
      const method = init.method || "GET";
      calls.push(`${method} ${pathname}`);
      if (pathname === "/beta/pages/p1/schema-markup") return Response.json({ message: "Not found" }, { status: 404 });
      if (pathname === "/v2/sites/site1/pages")
        return Response.json({ pages: [{ id: "p1", publishedPath: "/about", title: "About" }] });
      if (pathname === "/v2/sites/site1/registered_scripts") return Response.json({ registeredScripts: [] });
      if (pathname === "/v2/sites/site1/registered_scripts/inline")
        return Response.json({ id: "seofixkitjsonld", displayName: "SEOFixKitJsonLd", version: "1.0.0" });
      if (pathname === "/v2/pages/p1/custom_code") return Response.json({ scripts: [] });
      return Response.json({ seo: {}, openGraph: {} });
    }
  });
  return { adapter, calls };
};

const connection = { id: "c1", meta: { siteId: "site1" }, credentials: { accessToken: "t" } };

test("Webflow: reading structured data before any fix registers no script on the customer's site", async () => {
  const { adapter, calls } = fakeWebflow();
  const resolved = await adapter.resolve(connection, `${SITE}/about`);
  assert.deepEqual(await adapter.read(connection, resolved.target, ["jsonLd"]), { jsonLd: null });
  assert.deepEqual(
    calls.filter((call) => !call.startsWith("GET ")),
    [],
    "a read only reads"
  );
});

test("Webflow: previewing a structured data fix changes nothing on the site", async () => {
  const { adapter, calls } = fakeWebflow();
  const op = {
    pageUrl: `${SITE}/about`,
    key: "jsonLd",
    value: '{"@context":"https://schema.org","@type":"AboutPage","name":"About"}'
  };
  await previewFixes(adapter, connection, [op]);
  assert.deepEqual(
    calls.filter((call) => !call.startsWith("GET ")),
    [],
    "a preview only reads"
  );
});
