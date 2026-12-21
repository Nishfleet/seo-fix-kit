import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { createAuditEngine, extractStaticFacts } from "../shared/audit-engine.js";
import { SEO_MYTHS } from "../shared/seo-myths.js";

const words = (n) => Array.from({ length: n }, (_, i) => `shed${i % 40}`).join(" ");
const page = (h1s, count) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Garden sheds built to last</title><meta name="description" content="Garden sheds built to last, delivered and installed."><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>${h1s.map((h) => `<h1>${h}</h1>`).join("")}<p>${words(count)}</p><a href="/">Home</a></body></html>`;

let server;
let origin;
const routes = {
  "/": page(["Garden sheds", "Delivery and installation"], 400),
  "/short": page(["Short page"], 40)
};

before(async () => {
  server = http.createServer((request, response) => {
    const body = routes[new URL(request.url, "http://x").pathname];
    response.writeHead(body ? 200 : 404, { "content-type": body ? "text/html; charset=utf-8" : "text/plain" });
    response.end(body || "missing");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  routes["/"] = routes["/"].replace("</body>", `<a href="${origin}/short">Short</a></body>`);
});

after(() => server?.close());

const fakeBrowser = async () => ({
  newPage: async () => {
    let body = "";
    let finalUrl = "";
    return {
      async goto(url) {
        const response = await fetch(url);
        body = await response.text();
        finalUrl = response.url;
        return { status: () => response.status };
      },
      async evaluate(fn, ...args) {
        if (args.length) return true;
        return { source: "rendered-dom", ...extractStaticFacts(body, finalUrl) };
      },
      async close() {}
    };
  },
  close: async () => {}
});

const findings = (report, title) =>
  (report.findings || report.issues || []).filter(
    (item) => item.title === title || String(item.title).startsWith(`${title} on `)
  );

test("several H1s and a short page are review notices, never warnings, and no myth's guard matches them", async () => {
  const engine = createAuditEngine({
    launchBrowser: fakeBrowser,
    pagespeedDisabled: true,
    allowLocalAudits: true,
    renderEveryPageUpTo: 10,
    axeSource: ""
  });
  const report = await engine.auditUrl(`${origin}/`, { maxPages: 5, skipCompetitors: true });
  const h1 = findings(report, "Multiple H1s");
  const thin = findings(report, "Thin rendered content");
  assert.ok(h1.length > 0, "several H1s still get a note for screen-reader users");
  assert.ok(thin.length > 0, "a 40-word page still gets a note to review");
  for (const item of [...h1, ...thin]) {
    assert.equal(item.severity, "notice", `${item.title} is a notice`);
    assert.equal(item.confidence, "needs-review", `${item.title} asks for review`);
  }
  for (const myth of SEO_MYTHS) {
    for (const item of [...h1, ...thin]) {
      const hit = myth.guard.pattern.test(`${item.title} ${item.why || ""} ${item.fix || ""}`);
      assert.ok(!hit || myth.guard.severities.includes(item.severity), `${myth.id} guard vs ${item.title}`);
    }
  }
});
