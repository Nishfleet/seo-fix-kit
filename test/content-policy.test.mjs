import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { auditUrl } from "../server/audit/engine.js";
import {
  contentPolicyFindings,
  contentPolicyText,
  matchContentPolicy,
  parseContentPolicy
} from "../shared/content-policy.js";

const rules = parseContentPolicy(
  "ban: guaranteed results\nban: /free\\s+forever/i\nrequire /blog/: affiliate links\nbrand: SEO Fix Kit"
).rules;

test("rules parse from plain lines and round-trip to the same text", () => {
  assert.equal(rules.length, 4);
  assert.equal(
    contentPolicyText(rules),
    "ban: guaranteed results\nban: /free\\s+forever/i\nrequire /blog/: affiliate links\nbrand: SEO Fix Kit"
  );
  assert.equal(parseContentPolicy("ban: /(/").ok, false);
  assert.equal(parseContentPolicy("ban: /x/g").ok, false);
  assert.equal(parseContentPolicy("brand: ab").ok, false);
  assert.equal(parseContentPolicy(Array.from({ length: 31 }, (_, n) => `ban: word${n}`).join("\n")).ok, false);
  assert.deepEqual(parseContentPolicy("\n# only a comment\n"), { ok: true, rules: [] });
});

test("banned phrases match whole words, required text only counts inside its section, brand variants exclude the exact name and URLs", () => {
  const text =
    "We offer Guaranteed  results and a plan that is FREE forever. Built by the SEO fix kit team, see seofixkit.com and https://x.example/seo-fix-kit. Ask SEO Fix Kit. Unguaranteed resultsets are fine.";
  const blog = matchContentPolicy(rules, text, "https://a.example/blog/post");
  assert.deepEqual(
    blog.map((hit) => hit.rule),
    [0, 1, 2, 3]
  );
  assert.deepEqual(blog[3].found, ["SEO fix kit"]);
  const home = matchContentPolicy(rules, `${text} affiliate links`, "https://a.example/");
  assert.deepEqual(
    home.map((hit) => hit.rule),
    [0, 1, 3]
  );
  assert.deepEqual(matchContentPolicy(rules, "Clean copy. SEO Fix Kit.", "https://a.example/"), []);
});

test("each broken rule becomes one finding with the pages and evidence", () => {
  const pages = [
    { url: "https://a.example/blog/a", policyHits: [{ rule: 2, found: [] }] },
    {
      url: "https://a.example/blog/b",
      policyHits: [
        { rule: 2, found: [] },
        { rule: 0, found: ["…guaranteed results…"] }
      ]
    },
    { url: "https://a.example/" }
  ];
  const { summary, findings } = contentPolicyFindings(rules, pages);
  assert.equal(summary.pagesChecked, 2);
  assert.equal(summary.broken, 2);
  assert.deepEqual(
    findings.map((finding) => [finding.title, finding.affectedPages.length]),
    [
      ["Content policy: banned phrase on pages", 1],
      ["Content policy: required text missing", 2]
    ]
  );
  assert.match(findings[1].evidence, /missing from 2 pages under \/blog\//);
  for (const finding of findings) assert.ok(finding.why && finding.fix && finding.acceptance);
});

test(
  "a real audit checks the full page text against the policy and reports broken rules",
  { timeout: 120_000 },
  async () => {
    const filler = "<p>Plain helpful words about boilers and repairs.</p>".repeat(400);
    const server = http.createServer((request, response) => {
      if (request.url !== "/") {
        response.writeHead(404, { "content-type": "text/html" });
        return response.end("<!doctype html><title>Not found</title>");
      }
      response.writeHead(200, { "content-type": "text/html" });
      response.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Boilers | Acme</title></head>
      <body><h1>Boilers</h1>${filler}<footer>Guaranteed results from the acme plumbing crew.</footer></body></html>`);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const origin = `http://127.0.0.1:${server.address().port}`;
      const report = await auditUrl(`${origin}/`, {
        maxPages: 1,
        pageSpeed: false,
        renderedCrawlTarget: 0,
        contentPolicy: "ban: guaranteed results\nrequire: Licensed and insured\nbrand: Acme Plumbing"
      });
      assert.deepEqual(
        report.contentPolicy.results.map((item) => item.pages),
        [1, 1, 1]
      );
      const titles = report.findings.map((item) => item.title);
      for (const title of [
        "Content policy: banned phrase on pages",
        "Content policy: required text missing",
        "Content policy: brand name written wrong"
      ])
        assert.ok(titles.includes(title), title);
      assert.ok(report.pages.every((page) => !("policyHits" in page)));
    } finally {
      server.close();
    }
  }
);
