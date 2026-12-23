import assert from "node:assert/strict";
import test from "node:test";
import { robotsAccess } from "../shared/robots-access.js";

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
