import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const STAYS_IN_INDEX = [
  "get /",
  "get /.well-known/seofixkit-report-domain.txt",
  "get /api/reports",
  "get /beta",
  "get /beta/*",
  "get /fixture/rendered-page",
  "get /fixture/robots.txt",
  "get /fixture/sitemap.xml",
  "get /og/card.png",
  "post /api/public-check",
  "post /api/tools/live"
];

test("worker/index.js registers only its short list of routes, so new routes go in a router", async () => {
  const source = await readFile(new URL("../worker/index.js", import.meta.url), "utf8");
  const registered = [...source.matchAll(/\bapp\.(get|post|put|patch|delete|options|all|on)\(\s*("[^"]*"|\[[^\]]*\])/g)]
    .map(([, method, path]) => `${method} ${path.replace(/^"|"$/g, "")}`)
    .sort();
  assert.deepEqual(
    registered,
    STAYS_IN_INDEX,
    "Add new routes to a router in worker/routers/ and register it from worker/index.js."
  );
});
