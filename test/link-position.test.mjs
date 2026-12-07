import assert from "node:assert/strict";
import test from "node:test";

test("pages reached only through menus and footers are flagged; link positions come from the HTML", async () => {
  const { contentLinkFindings, internalLinkScores } = await import("../shared/site-audit-rules.js");
  const { extractStaticFacts } = await import("../shared/audit-engine.js");
  const html = (body) =>
    `<!doctype html><html><head><title>t</title></head><body><nav><a href="/services/audit">Audit</a><a href="/about">About</a></nav><main>${body}</main><footer><a href="/guides/old">Old guide</a></footer></body></html>`;
  const make = (path, body = "") => {
    const url = `https://s.example${path}`;
    const facts = extractStaticFacts(html(body), url, { status: 200 });
    return { url, finalUrl: url, status: 200, isHtml: true, static: facts, rendered: facts };
  };
  const pages = [
    make("/", '<p><a href="/blog/a">A</a></p>'),
    make("/blog/a", '<p><a href="/blog/b">B</a></p>'),
    make("/blog/b"),
    make("/services/audit"),
    make("/about"),
    make("/guides/old")
  ];
  const positions = Object.fromEntries(
    pages[0].rendered.internalLinks.map((link) => [new URL(link.href).pathname, link.position])
  );
  assert.deepEqual(positions, {
    "/services/audit": "nav",
    "/about": "nav",
    "/blog/a": "content",
    "/guides/old": "footer"
  });
  const scores = internalLinkScores(pages);
  assert.equal(scores[3].contentInlinks, 0);
  assert.equal(scores[2].contentInlinks, 1);
  const [finding] = contentLinkFindings(pages);
  assert.equal(finding.title, "Pages linked only from menus and footers");
  assert.match(finding.evidence, /^2 pages/);
  assert.match(finding.evidence, /services\/audit/);
  assert.match(finding.evidence, /guides\/old/);
  assert.doesNotMatch(finding.evidence, /about/);
});
