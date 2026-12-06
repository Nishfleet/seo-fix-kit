import assert from "node:assert/strict";
import test from "node:test";
import { writingSlips } from "../shared/writing-rules.js";
import { robotsAccess } from "../shared/robots-access.js";
import { isSessionPath } from "../shared/audit-engine.js";

test("letter grades and product codes are not article slips", () => {
  assert.deepEqual(writingSlips("Take vitamin A and C. A USB-A adapter. Plan A or B."), []);
  assert.equal(writingSlips("This is a apple.").length, 1);
});

test("Googlebot-Image follows the Googlebot group when it has none of its own", () => {
  const access = robotsAccess(
    {
      ok: true,
      url: "https://s.example/robots.txt",
      body: "User-agent: *\nDisallow: /\n\nUser-agent: Googlebot\nAllow: /\n"
    },
    "https://s.example/"
  );
  assert.ok(!access.blockedGoogleProducts.some((bot) => bot.agent === "Googlebot-Image"));
  const own = robotsAccess(
    {
      ok: true,
      url: "https://s.example/robots.txt",
      body: "User-agent: Googlebot\nAllow: /\n\nUser-agent: Googlebot-Image\nDisallow: /\n"
    },
    "https://s.example/"
  );
  assert.ok(own.blockedGoogleProducts.some((bot) => bot.agent === "Googlebot-Image"));
});

test("account, login and cart links are session pages, not content redirects", () => {
  assert.equal(isSessionPath("https://shop.example/account"), true);
  assert.equal(isSessionPath("https://shop.example/en-gb/cart"), true);
  assert.equal(isSessionPath("https://shop.example/products/lamp"), false);
});
