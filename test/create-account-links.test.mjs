import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { wantsNewAccount } from "../src/lib/site-paths.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const get = (path) => app.fetch(new Request(`https://seofixkit.com${path}`), { WAITLIST_DB: createTestD1() }, ctx);

/** @param {string} html */
const createAccountHrefs = (html) =>
  [
    ...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>\s*Create a free account(?:\s*<span[^>]*>[^<]*<\/span>)?\s*<\/a>/g)
  ].map((match) => match[1]);

for (const path of ["/check", "/demo"]) {
  test(`every Create a free account link on ${path} opens the create-account page`, async () => {
    const response = await get(path);
    assert.equal(response.status, 200);
    const hrefs = createAccountHrefs(await response.text());
    assert.ok(hrefs.length > 0, `${path} shows a Create a free account link`);
    for (const href of hrefs) assert.equal(new URL(href, "https://seofixkit.com").search, "?signup=1", href);
  });
}

test("only signup=1 asks the app for the create-account page", () => {
  assert.equal(wantsNewAccount("?signup=1"), true);
  assert.equal(wantsNewAccount("?signup=1&look=new"), true);
  assert.equal(wantsNewAccount(""), false);
  assert.equal(wantsNewAccount("?signup=0"), false);
  assert.equal(wantsNewAccount("?signup=true"), false);
});
