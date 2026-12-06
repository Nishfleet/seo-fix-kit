import assert from "node:assert/strict";
import test from "node:test";
import { edgeFixMap, edgeWorkerScript } from "../shared/fix-apply/edge.js";
import { applyFixes, rollbackFixes, verifyLive } from "../shared/fix-apply/engine.js";
import { normalizeContentSignal, robotsContentSignal, validateOp } from "../shared/fix-apply/ops.js";
import { createWordPressAdapter } from "../shared/fix-apply/wordpress.js";
import { WORDPRESS_PLUGIN_PHP } from "../shared/fix-apply/wordpress-plugin.js";
import { fakeWordPress } from "./support/fake-wordpress.mjs";

const SITE = "https://acme-widgets.example";
const ROBOTS_URL = `${SITE}/robots.txt`;
const WP = {
  meta: { restRoot: `${SITE}/wp-json/`, pluginInstalled: true },
  credentials: { userLogin: "editor", appPassword: "abcd efgh ijkl" }
};

test("Content signals are limited to search, ai-input and ai-train, each yes or no", () => {
  assert.equal(normalizeContentSignal("AI-Train=no; search=YES"), "search=yes, ai-train=no");
  assert.equal(normalizeContentSignal("ai-train=maybe"), "");
  assert.equal(normalizeContentSignal("train-ai=n"), "");
  assert.equal(
    robotsContentSignal("User-agent: *\ncontent-signal: ai-train=no, search=yes\nAllow: /"),
    "search=yes, ai-train=no"
  );
  const op = validateOp(
    { pageUrl: ROBOTS_URL, key: "contentSignal", value: "ai-input=yes,search=yes" },
    "acme-widgets.example"
  );
  assert.equal(op.op.value, "search=yes, ai-input=yes");
  assert.equal(
    validateOp({ pageUrl: `${SITE}/`, key: "contentSignal", value: "search=yes" }, "acme-widgets.example").ok,
    false
  );
});

test("WordPress keeps the content signal in site settings, verify reads it from robots.txt, and undo clears it", async () => {
  const wp = fakeWordPress(SITE);
  const adapter = createWordPressAdapter({ request: wp.handle });
  const op = validateOp(
    { pageUrl: ROBOTS_URL, key: "contentSignal", value: "search=yes, ai-train=no" },
    "acme-widgets.example"
  ).op;
  const result = await applyFixes(adapter, WP, [op]);
  assert.equal(result.ok, true, result.error);
  assert.equal(wp.site.contentSignal, "search=yes, ai-train=no");
  const served = "User-agent: *\nContent-Signal: search=yes, ai-train=no\nDisallow:\n";
  assert.equal((await verifyLive(async () => served, result.changes)).ok, true);
  assert.equal((await verifyLive(async () => "User-agent: *\nDisallow:\n", result.changes)).ok, false);
  const back = await rollbackFixes(adapter, WP, result.changes);
  assert.equal(back.ok, true, back.error);
  assert.equal(wp.site.contentSignal, "");
  assert.match(WORDPRESS_PLUGIN_PHP, /header\('Content-Signal: ' \. \$signal\)/);
  assert.match(WORDPRESS_PLUGIN_PHP, /rel="alternate"; type="text\/markdown"/);
});

test("Edge worker sends the content signal, adds it to robots.txt and links each page's Markdown version", async () => {
  const ops = [{ pageUrl: ROBOTS_URL, key: "contentSignal", value: "search=yes, ai-train=no" }];
  assert.deepEqual(edgeFixMap(ops, "acme-widgets.example").pages["/robots.txt"], {
    contentSignal: "search=yes, ai-train=no"
  });
  const script = edgeWorkerScript(ops, { siteHost: "acme-widgets.example" });
  const fetches = [];
  globalThis.HTMLRewriter = class {
    on() {
      return this;
    }
    transform(response) {
      return response;
    }
  };
  globalThis.originFetch = async (request) => {
    fetches.push(request.url);
    return new URL(request.url).pathname === "/robots.txt"
      ? new Response("User-agent: *\nDisallow: /cart\n", { headers: { "content-type": "text/plain" } })
      : new Response("<html><head><title>x</title></head><body>Hi</body></html>", {
          headers: { "content-type": "text/html" }
        });
  };
  const source = script.replace(/await fetch\(/g, "await globalThis.originFetch(");
  const module = await import(`data:text/javascript,${encodeURIComponent(source)}`);
  const robots = await module.default.fetch(new Request(ROBOTS_URL));
  assert.equal(await robots.text(), "User-agent: *\nContent-Signal: search=yes, ai-train=no\nDisallow: /cart\n");
  const page = await module.default.fetch(new Request(`${SITE}/about`));
  assert.equal(page.headers.get("content-signal"), "search=yes, ai-train=no");
  assert.match(
    page.headers.get("link"),
    /<https:\/\/acme-widgets\.example\/about>; rel="alternate"; type="text\/markdown"/
  );
});
