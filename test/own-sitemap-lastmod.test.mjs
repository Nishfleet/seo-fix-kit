import assert from "node:assert/strict";
import test from "node:test";

test("every public page in our own sitemap has a valid lastmod", async () => {
  const { ROOT_PUBLIC_PATHS, ROOT_PUBLIC_LASTMODS, rootSitemap } = await import("../shared/audit-engine.js");
  const missing = ROOT_PUBLIC_PATHS.filter((path) => !Number.isFinite(Date.parse(ROOT_PUBLIC_LASTMODS[path] || "")));
  assert.deepEqual(missing, [], "run npm run sitemap:refresh");
  assert.ok(!rootSitemap("https://seofixkit.com").includes("undefined"));
});
