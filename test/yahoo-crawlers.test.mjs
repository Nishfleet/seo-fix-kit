import assert from "node:assert/strict";
import test from "node:test";
import { robotsAccess } from "../shared/robots-access.js";
import { classifyCrawler } from "../shared/log-file-analysis.js";

const robots = (body) => ({ ok: true, status: 200, url: "https://shop.example/robots.txt", body });

test("a robots.txt block on Yahoo's Slurp is reported while Googlebot and Bingbot are allowed", () => {
  const access = robotsAccess(
    robots("User-agent: Slurp\nDisallow: /\n\nUser-agent: *\nAllow: /\n"),
    "https://shop.example/"
  );
  assert.deepEqual(
    access.blockedRegionalSearch.map((bot) => bot.agent),
    ["Slurp"]
  );
  assert.equal(access.blockedSearch.length, 0);
  const open = robotsAccess(robots("User-agent: *\nAllow: /\n"), "https://shop.example/");
  assert.equal(open.blockedRegionalSearch.length, 0);
});

test("log analysis names Yahoo's crawler from the user agent Yahoo documents", () => {
  const bot = classifyCrawler("Mozilla/5.0 (compatible; Yahoo! Slurp; http://help.yahoo.com/help/us/ysearch/slurp)");
  assert.equal(bot?.name, "Slurp");
  assert.equal(bot?.purpose, "search");
});
