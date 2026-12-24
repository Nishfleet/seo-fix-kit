import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gzipSync } from "node:zlib";
import test from "node:test";

const dist = new URL("../.cloudflare/output/v1/workers/default/assets/", import.meta.url).pathname;

const BUDGETS = [
  { label: "Homepage HTML (prerendered)", match: /^index\.html$/, kb: 10 },
  { label: "Shared design tokens and components", match: /^tokens\.css$/, kb: 6 },
  { label: "Entry JavaScript and its static imports", match: /^assets\/index-[\w-]+\.js$/, kb: 104, withImports: true },
  { label: "Entry CSS", match: /^assets\/index-[\w-]+\.css$/, kb: 22 },
  { label: "Signed-in app JavaScript", match: /^assets\/BetaApp-[\w-]+\.js$/, kb: 51.2 },
  { label: "Not-found page", match: /^404\.html$/, kb: 4 },
  { label: "Free tools script", match: /^tools\.js$/, kb: 28 },
  { label: "Free page check script", match: /^check\.js$/, kb: 6 },
  { label: "API reference script", match: /^api-reference\.js$/, kb: 3 }
];

/** @returns {string[]} the file and every chunk it statically imports: all the JavaScript a first visit downloads, however the bundler splits it */
function withStaticImports(file) {
  const seen = new Set();
  const queue = [file];
  while (queue.length > 0) {
    const next = queue.pop();
    if (seen.has(next)) continue;
    seen.add(next);
    const source = readFileSync(join(dist, next), "utf8");
    for (const match of source.matchAll(/(?:^|[;\n}])\s*import\s*(?:[\w${},*\s]+from\s*)?["']\.\/([\w.-]+\.js)["']/g))
      queue.push(join(dirname(next), match[1]));
  }
  return [...seen];
}

function files(dir, prefix = "") {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name), `${prefix}${entry.name}/`) : [`${prefix}${entry.name}`]
  );
}

test("no shipped file exceeds its performance budget", () => {
  if (!existsSync(dist))
    throw new Error("the built assets are missing; npm run build must run before npm run test:budget");
  const shipped = files(dist);
  for (const budget of BUDGETS) {
    const matches = shipped.filter((file) => budget.match.test(file));
    assert.ok(matches.length > 0, `${budget.label}: no built file matched ${budget.match}`);
    for (const file of matches) {
      const counted = budget.withImports ? withStaticImports(file) : [file];
      const kb = counted.reduce((sum, part) => sum + gzipSync(readFileSync(join(dist, part))).length / 1024, 0);
      assert.ok(
        kb <= budget.kb,
        `${budget.label} (${file}): ${kb.toFixed(1)} KB gzip exceeds the ${budget.kb} KB budget; trim the change or raise the budget deliberately in review`
      );
    }
  }
});
