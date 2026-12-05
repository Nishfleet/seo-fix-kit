import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { auditUrl } from "../server/audit/engine.js";
import { AXE_COVERED_ELSEWHERE, axeFindings, wcagCriteria, wcagLevel } from "../shared/axe-rules.js";

test("axe results merge into one finding per rule across pages, worst impact first, with WCAG criteria", () => {
  const violation = (id, impact, tags, count = 1) => ({
    id,
    impact,
    help: `${id} help.`,
    helpUrl: `https://dequeuniversity.com/rules/axe/4.14/${id}`,
    tags,
    count,
    targets: [`#${id}`]
  });
  const pages = [
    { url: "https://a.example/", rendered: { axe: [violation("list", "serious", ["wcag2a", "wcag131"], 2)] } },
    {
      url: "https://a.example/b",
      rendered: {
        axe: [
          violation("list", "critical", ["wcag2a", "wcag131"]),
          violation("region", "moderate", ["best-practice"]),
          violation("color-contrast", "serious", ["wcag2aa", "wcag143"])
        ]
      }
    },
    { url: "https://a.example/c", rendered: {} }
  ];
  const findings = axeFindings({ pages });
  assert.deepEqual(
    findings.map((finding) => finding.title),
    ["Accessibility: list help", "Accessibility: region help"]
  );
  assert.equal(findings[0].severity, "warning");
  assert.match(findings[0].evidence, /^3 elements on 2 of 2 checked pages \(axe rule list, impact critical\)/);
  assert.match(findings[0].why, /level A \(1\.3\.1\)/);
  assert.equal(findings[1].severity, "notice", "best-practice rules are notices");
  assert.ok(AXE_COVERED_ELSEWHERE.has("color-contrast"), "our own contrast check owns that rule");
  assert.deepEqual(wcagCriteria(["wcag2aa", "wcag1411", "wcag412"]), ["1.4.11", "4.1.2"]);
  assert.equal(wcagLevel(["wcag21aa"]), "AA");
});

test("a real rendered audit runs axe-core in the page and reports what it finds", async () => {
  const server = http.createServer((request, response) => {
    if (request.url !== "/") {
      response.writeHead(404, { "content-type": "text/html" });
      return response.end("<!doctype html><title>Not found</title>");
    }
    response.writeHead(200, { "content-type": "text/html" });
    response.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Widgets | Acme</title></head>
      <body><main><h1>Widgets</h1><p>${"Acme makes sturdy widgets for every home. ".repeat(30)}</p>
      <ul><div>Not a list item</div></ul>
      <input type="image" src="/go.png">
      <div aria-hidden="true"><a href="/hidden">Hidden but focusable</a></div></main></body></html>`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const report = await auditUrl(`${origin}/`, { maxPages: 1, pageSpeed: false, renderedCrawlTarget: 0 });
    const titles = report.findings.map((item) => item.title).filter((title) => title.startsWith("Accessibility: "));
    for (const rule of ["list", "input-image-alt", "aria-hidden-focus"]) {
      assert.ok(
        report.findings.some((item) => item.evidence?.includes(`axe rule ${rule},`)),
        `axe ${rule} is reported (got ${titles.join(" | ")})`
      );
    }
  } finally {
    server.close();
  }
});
