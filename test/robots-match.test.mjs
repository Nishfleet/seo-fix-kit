import assert from "node:assert/strict";
import test from "node:test";

import { robotsTest } from "../shared/free-tools/generators.js";
import { rewriteRobots } from "../shared/robots-rewrite.js";
import { robotsRuleMatches } from "../shared/robots-match.js";

const MANY_WILDCARDS = `/${"a*".repeat(10)}b`;
const NEAR_MISS = `/${"a".repeat(2000)}`;

const elapsed = (run) => {
  const start = performance.now();
  const value = run();
  return { value, ms: performance.now() - start };
};

test("a robots rule with many wildcards is decided in linear time by the free robots tester", () => {
  const { value, ms } = elapsed(() =>
    robotsTest({ robots: `User-agent: *\nDisallow: ${MANY_WILDCARDS}`, userAgent: "Googlebot", path: NEAR_MISS })
  );
  assert.equal(value.preview.ok, true);
  assert.ok(ms < 50, `took ${ms.toFixed(1)} ms`);
});

test("a robots rule with many wildcards is decided in linear time when the Fix Kit rewrites robots.txt", () => {
  const body = `User-agent: *\nDisallow: ${MANY_WILDCARDS}\n`;
  const missed = elapsed(() => rewriteRobots(body, { unblock: ["GPTBot"], path: NEAR_MISS }));
  assert.match(missed.value, new RegExp(`User-agent: GPTBot\\nDisallow: ${MANY_WILDCARDS.replace(/\*/g, "\\*")}`));
  assert.ok(missed.ms < 50, `took ${missed.ms.toFixed(1)} ms`);
  const hit = elapsed(() => rewriteRobots(body, { unblock: ["GPTBot"], path: `${NEAR_MISS}b` }));
  assert.match(hit.value, /User-agent: GPTBot\nAllow: \/\n/);
  assert.ok(hit.ms < 50, `took ${hit.ms.toFixed(1)} ms`);
});

const CASES = [
  ["", "/", false],
  ["/", "/anything", true],
  ["/fish", "/fish", true],
  ["/fish", "/fish.html", true],
  ["/fish", "/Fish", false],
  ["/fish", "/catfish", false],
  ["/fish/", "/fish", false],
  ["/*", "/", true],
  ["*", "/x", true],
  ["/fish*", "/fishheads/yummy.html", true],
  ["/*.php", "/index.php", true],
  ["/*.php", "/folder/filename.php?parameters", true],
  ["/*.php", "/windows.PHP", false],
  ["/*.php$", "/filename.php", true],
  ["/*.php$", "/filename.php?parameters", false],
  ["/*.php$", "/filename.php5", false],
  ["/fish*.php", "/fishheads/catfish.php?parameters", true],
  ["/fish*.php", "/Fish.PHP", false],
  ["/a*b*c", "/abc", true],
  ["/a*b*c", "/acb", false],
  ["/a*b$", "/ab", true],
  ["/ab*b$", "/ab", false],
  ["/a**b", "/axb", true],
  ["/a*", "/a", true],
  ["/a$", "/a", true],
  ["/a$", "/ab", false],
  ["$", "", true],
  ["$", "/", false],
  ["/*$", "/anything", true],
  ["/a$b", "/a$b", true],
  ["/a$b", "/a", false],
  ["/search?", "/search?q=1", true],
  ["/search?", "/search", false],
  ["/*?", "/page?id=1", true],
  ["/*?", "/page", false],
  ["/a.b", "/axb", false],
  ["/a+b", "/a+b", true],
  ["/(x)", "/(x)", true],
  ["/%E2%9C%93", "/%E2%9C%93", true],
  ["/%E2%9C%93", "/✓", false],
  ["/a%20b", "/a b", false]
];

test("robots rules keep their matching for prefixes, *, a trailing $, a literal ? and raw percent-encoding", () => {
  for (const [rule, path, expected] of CASES)
    assert.equal(robotsRuleMatches(rule, path), expected, `${JSON.stringify(rule)} vs ${JSON.stringify(path)}`);
});

test("robots rules match exactly what the anchored wildcard regex matched, over every short rule and path", () => {
  const regexMatch = (rule, path) => {
    const anchored = rule.endsWith("$");
    const body = (anchored ? rule.slice(0, -1) : rule)
      .split("*")
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*");
    return new RegExp(`^${body}${anchored ? "$" : ""}`).test(path);
  };
  const words = (alphabet, max) => {
    const out = [""];
    for (let i = 0; out[i].length < max; i += 1) for (const ch of alphabet) out.push(out[i] + ch);
    return out;
  };
  const rules = words("ab*$", 4).filter(Boolean);
  const paths = words("ab$", 4);
  for (const rule of rules)
    for (const path of paths) assert.equal(robotsRuleMatches(rule, path), regexMatch(rule, path), `${rule} vs ${path}`);
});
