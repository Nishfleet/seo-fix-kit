import assert from "node:assert/strict";
import test from "node:test";

test("removed pages that redirect to the homepage are recognised, normal home links are not", async () => {
  const { redirectsToHomepage } = await import("../shared/audit-engine.js");
  assert.equal(redirectsToHomepage("https://acme.com/old-product", "https://acme.com/"), true);
  assert.equal(redirectsToHomepage("https://acme.com/blog/2019/post/", "https://acme.com/"), true);
  assert.equal(redirectsToHomepage("https://acme.com/index.html", "https://acme.com/"), false);
  assert.equal(redirectsToHomepage("https://acme.com/logout", "https://acme.com/"), false);
  assert.equal(redirectsToHomepage("https://acme.com/en/", "https://acme.com/"), false);
  assert.equal(redirectsToHomepage("https://acme.com/old", "https://acme.com/new"), false);
  assert.equal(redirectsToHomepage("https://acme.com/old", "https://other.com/"), false);
});
