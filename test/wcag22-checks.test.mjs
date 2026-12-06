import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import worker from "../worker/index.js";
import { auditUrl } from "../server/audit/engine.js";
import { coverageFindings } from "../shared/coverage-rules.js";
import { sha256Hex } from "../worker/lib/security.js";
import { createTestD1 } from "./support/d1.mjs";

const filler = "<p>Widgets for every workshop, made to last and easy to repair.</p>".repeat(40);
const links = Array.from({ length: 30 }, (_, i) => `<p><a href="/item-${i}">Item ${i}</a></p>`).join("");

async function serve(html) {
  const server = http.createServer((request, response) => {
    response.writeHead(request.url === "/" ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
    response.end(request.url === "/" ? html : "Not found");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

const page = (head, body) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
  <title>Workshop widgets | Acme</title>${head}</head><body>${body}</body></html>`;

test("rendered audits flag focus hidden behind sticky bars, paste-blocked sign-in and drag-only lists", async () => {
  const { server, origin } = await serve(
    page(
      `<style>body{margin:0} .bar{position:fixed;left:0;right:0;height:80px;background:#fff}
        .top{top:0} .bottom{bottom:0}</style>`,
      `<header class="bar top"><a href="/">Acme</a></header><main><h1>Workshop widgets</h1>${filler}${links}
        <form action="/login" method="post"><label>Email <input type="email" name="email" autocomplete="username"></label>
        <label>Password <input type="password" name="password" onpaste="return false"></label><button>Sign in</button></form>
        <h2>Your wish list</h2><ul id="wish"><li draggable="true">Hammer</li><li draggable="true">Saw</li></ul>
        ${filler}</main><footer class="bar bottom"><a href="/help">Help</a></footer>`
    )
  );
  try {
    const report = await auditUrl(`${origin}/`, { maxPages: 1, pageSpeed: false, renderedCrawlTarget: 0 });
    const facts = report.pages[0].rendered?.accessibility || report.pages[0].accessibility;
    assert.ok(facts, "the start page was rendered");
    assert.ok(facts.focusObscured.count > 0, "a focused link can hide behind the fixed bars");
    assert.match(facts.focusObscured.examples[0], /hides behind <(header|footer)\.bar/);
    assert.equal(facts.pasteBlocked.count, 1);
    assert.match(facts.pasteBlocked.examples[0], /type="password"/);
    assert.deepEqual(facts.dragOnly.examples, ["<ul#wish>"]);
    const barriers = report.findings.find((item) => item.title.startsWith("Accessibility barriers on"));
    assert.match(barriers.evidence, /WCAG 2\.4\.11/);
    assert.match(barriers.evidence, /WCAG 3\.3\.8/);
    assert.match(barriers.evidence, /WCAG 2\.5\.7/);
  } finally {
    server.close();
  }
});

test("scroll padding, pasteable passwords and move buttons pass the same checks", async () => {
  const { server, origin } = await serve(
    page(
      `<style>html{scroll-padding:90px 0} body{margin:0} .bar{position:fixed;left:0;right:0;height:80px;background:#fff}
        .top{top:0} .bottom{bottom:0}</style>`,
      `<header class="bar top"><a href="/">Acme</a></header><main><h1>Workshop widgets</h1>${filler}${links}
        <form action="/login" method="post"><label>Password <input type="password" name="password"></label>
        <button>Sign in</button></form>
        <div><ul><li draggable="true">Hammer</li><li draggable="true">Saw</li></ul>
        <button type="button">Move up</button><button type="button">Move down</button></div>
        ${filler}</main><footer class="bar bottom"><a href="/help">Help</a></footer>`
    )
  );
  try {
    const report = await auditUrl(`${origin}/`, { maxPages: 1, pageSpeed: false, renderedCrawlTarget: 0 });
    const facts = report.pages[0].rendered?.accessibility || report.pages[0].accessibility;
    assert.deepEqual([facts.focusObscured.count, facts.pasteBlocked.count, facts.dragOnly.count], [0, 0, 0]);
  } finally {
    server.close();
  }
});

test("the EAA statement check asks for business size and honours the micro-enterprise exemption", () => {
  const shop = {
    url: "https://shop.example/",
    renderMode: "rendered",
    rendered: { schemaTypes: ["Product"], accessibility: { statementLink: false } }
  };
  const titled = (size) =>
    coverageFindings({ pages: [shop], businessSize: size }).filter(
      (item) => item.title === "No accessibility statement"
    );
  const [unknown] = titled("");
  assert.deepEqual(
    [unknown.severity, unknown.confidence, unknown.question],
    ["notice", "needs-review", "eaa-business-size"]
  );
  const [larger] = titled("larger");
  assert.deepEqual([larger.severity, larger.confidence, larger.question], ["warning", "verified", undefined]);
  assert.deepEqual(titled("micro"), []);
  assert.deepEqual(titled("no-eu"), []);
});

test("business size is saved per site in the app and the API", async () => {
  const env = { WAITLIST_DB: createTestD1() };
  const token = `session-${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  env.WAITLIST_DB.insert("beta_sessions", {
    token_hash: await sha256Hex(token),
    owner_email: "owner@example.com",
    access_mode: "self-serve",
    created_at: now,
    last_seen_at: now,
    expires_at: new Date(Date.now() + 3_600_000).toISOString()
  });
  const call = async (method, body) => {
    const response = await worker.fetch(
      new Request("https://seofixkit.test/api/sites/www.shop.example/profile", {
        method,
        headers: { cookie: `__Host-sfk_session=${token}`, "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {})
      }),
      env,
      { waitUntil() {}, passThroughOnException() {} }
    );
    return { status: response.status, json: await response.json() };
  };
  assert.equal((await call("GET")).json.business_size, "");
  assert.equal((await call("PUT", { business_size: "huge" })).status, 400);
  const saved = await call("PUT", { business_size: "micro" });
  assert.deepEqual([saved.status, saved.json.site, saved.json.business_size], [200, "shop.example", "micro"]);
  assert.equal((await call("GET")).json.business_size, "micro");
});
