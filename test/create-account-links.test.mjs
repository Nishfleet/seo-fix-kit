import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { wantsNewAccount } from "../src/lib/site-paths.js";

test("every Create a free account link to the app opens the create-account page, not plain sign-in", () => {
  const files = ["worker/routes/public-check.js", "worker/routes/demo-report.js", "worker/routes/pages.js"];
  for (const file of files) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    const plain = source.match(
      /\/beta["'`][^\n]{0,40}Create a free account|Create a free account[^\n]{0,40}href=["'`][^"'`]*\/beta["'`]/g
    );
    assert.equal(plain, null, `${file} sends Create a free account to the sign-in page`);
  }
  assert.equal(wantsNewAccount("?signup=1"), true);
  assert.equal(wantsNewAccount("?signup=1&look=new"), true);
  assert.equal(wantsNewAccount(""), false);
  assert.equal(wantsNewAccount("?signup=0"), false);
});
