import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { wantsNewAccount } from "../src/lib/site-paths.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const get = (path, cookie = "") =>
  app.fetch(
    new Request(`https://seofixkit.com${path}`, { headers: cookie ? { cookie } : {} }),
    { WAITLIST_DB: createTestD1() },
    ctx
  );

/** @param {string} html */
const createAccountHrefs = (html) =>
  [
    ...html.matchAll(
      /<a\b[^>]*\bhref="([^"]*)"[^>]*>\s*(?:Create a free account|Create an account)(?:\s*<span[^>]*>[^<]*<\/span>)?\s*<\/a>/g
    )
  ].map((match) => match[1]);

for (const path of ["/check", "/demo", "/pricing"]) {
  test(`every create-account link on ${path} opens the home page's sign-up form, the one entry the whole site uses`, async () => {
    for (const cookie of ["", "sfk_look=new"]) {
      const response = await get(path, cookie);
      assert.equal(response.status, 200);
      const hrefs = createAccountHrefs(await response.text());
      assert.ok(hrefs.length > 0, `${path} ${cookie} shows a create-account link`);
      for (const href of hrefs) {
        const url = new URL(href, "https://seofixkit.com");
        assert.equal(`${url.pathname}${url.search}${url.hash}`, "/#get-started", `${path} ${cookie} ${href}`);
      }
    }
  });
}

test("only signup=1 asks the app for the create-account page", () => {
  assert.equal(wantsNewAccount("?signup=1"), true);
  assert.equal(wantsNewAccount("?signup=1&look=new"), true);
  assert.equal(wantsNewAccount(""), false);
  assert.equal(wantsNewAccount("?signup=0"), false);
  assert.equal(wantsNewAccount("?signup=true"), false);
});
