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

test("link score passes less through menu and footer links than through links in the text", async () => {
  const { internalLinkScores } = await import("../shared/site-audit-rules.js");
  const page = (path, links) => ({
    url: `https://s.example${path}`,
    rendered: { internalLinks: links.map(([to, position]) => ({ href: `https://s.example${to}`, position })) }
  });
  const pages = [
    page("/", [
      ["/menu", "nav"],
      ["/text", "content"]
    ]),
    page("/menu", []),
    page("/text", [])
  ];
  const [, menu, text] = internalLinkScores(pages);
  assert.equal(menu.inlinks, 1);
  assert.equal(text.inlinks, 1);
  assert.ok(text.score > menu.score, `text ${text.score} should beat menu ${menu.score}`);
});

test("a broken link on most pages is reported once as a sitewide fix", async () => {
  const { sitewideBrokenLinks } = await import("../shared/audit-engine.js");
  const dead = "https://s.example/old-offer";
  const page = (path, extra = []) => ({
    url: `https://s.example${path}`,
    rendered: { links: [{ href: dead, position: "footer" }] },
    linkChecks: [{ url: dead, kind: "internal", status: 404, ok: false }, ...extra]
  });
  const once = { url: "https://s.example/typo", kind: "internal", status: 404, ok: false };
  const pages = [page("/"), page("/a", [once]), page("/b"), page("/c")];
  const broken = (check) => !check.ok;
  const groups = sitewideBrokenLinks(pages, broken);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].check.url, dead);
  assert.equal(groups[0].pages, 4);
  assert.equal(groups[0].region, "footer");
  assert.deepEqual(sitewideBrokenLinks(pages.slice(0, 2), broken), []);
});
