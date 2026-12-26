import assert from "node:assert/strict";
import test from "node:test";
import { previewFixes } from "../shared/fix-apply/engine.js";
import { createGhostAdapter } from "../shared/fix-apply/ghost.js";

const post = {
  id: "p1",
  slug: "spring-sale",
  title: "Spring sale",
  meta_title: "Old title",
  feature_image: "https://acme.com/content/images/hero.jpg",
  feature_image_alt: null,
  updated_at: "2026-12-01T00:00:00.000Z"
};

const adapter = createGhostAdapter({
  request: async (url) => {
    const { pathname } = new URL(url);
    if (pathname === "/ghost/api/admin/posts/slug/spring-sale/") return Response.json({ posts: [post] });
    if (pathname === "/ghost/api/admin/posts/p1/") return Response.json({ posts: [post] });
    return Response.json({ errors: [{ message: "Resource not found" }] }, { status: 404 });
  }
});

const connection = {
  id: "g1",
  siteHost: "acme.com",
  meta: { adminUrl: "https://acme.ghost.io" },
  credentials: { adminKey: `${"a".repeat(24)}:${"b".repeat(64)}` }
};

const pageUrl = "https://acme.com/spring-sale/";

test("Ghost: a body image's alt fix is a hand edit and the page's title fix still previews", async () => {
  const result = await previewFixes(adapter, connection, [
    { pageUrl, key: "title", value: "Spring sale on every Acme widget" },
    { pageUrl, key: "alt:https://acme.com/content/images/body.jpg", value: "Steel widget on a bench" }
  ]);
  assert.deepEqual(
    result.rows.map((row) => [row.key, row.before]),
    [["title", "Old title"]]
  );
  assert.deepEqual(
    result.unsupported.map((op) => op.key),
    ["alt:https://acme.com/content/images/body.jpg"]
  );
  assert.match(result.unsupported[0].reason, /feature image only/);
});

test("Ghost: the feature image's alt fix still previews beside the title", async () => {
  const result = await previewFixes(adapter, connection, [
    { pageUrl, key: "title", value: "Spring sale on every Acme widget" },
    { pageUrl, key: "alt:https://ACME.com/content/images/hero.jpg", value: "Acme widgets in spring light" }
  ]);
  assert.deepEqual(
    result.rows.map((row) => row.key),
    ["title", "alt:https://acme.com/content/images/hero.jpg"]
  );
  assert.deepEqual(result.unsupported, []);
});
