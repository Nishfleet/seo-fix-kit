import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { checkDeclaredImages, validatePageResources } from "../shared/audit/resources.js";

const okResult = (status = 200, contentType = "text/html") => ({
  ok: status < 400,
  status,
  contentType,
  redirectChain: [],
  error: ""
});

describe("page resource checks", () => {
  test("each link is checked once and marked internal or external by origin", async () => {
    const checked = [];
    const checkUrl = async (url) => (checked.push(url), okResult(url.endsWith("/gone") ? 404 : 200));
    const resources = await validatePageResources(
      {
        finalUrl: "https://example.com/",
        links: [
          { href: "https://example.com/a", text: "A" },
          { href: "https://example.com/a", text: "A again" },
          { href: "https://other.test/gone", text: "Out" }
        ]
      },
      checkUrl,
      async () => false
    );
    assert.deepEqual(checked, ["https://example.com/a", "https://other.test/gone"]);
    assert.deepEqual(
      resources.links.map((link) => [link.url, link.kind, link.status]),
      [
        ["https://example.com/a", "internal", 200],
        ["https://other.test/gone", "external", 404]
      ]
    );
  });

  test("a same-site canonical that loads is asked whether it is noindex, and a self-canonical is not", async () => {
    const asked = [];
    const canonicalNoindex = async (url) => (asked.push(url), true);
    const other = await validatePageResources(
      { finalUrl: "https://example.com/page", canonical: "https://www.example.com/main" },
      async () => okResult(),
      canonicalNoindex
    );
    const self = await validatePageResources(
      { finalUrl: "https://example.com/page", canonical: "https://example.com/page#top" },
      async () => okResult(),
      canonicalNoindex
    );
    assert.equal(other.canonical?.noindex, true);
    assert.equal(self.canonical?.noindex, undefined);
    assert.deepEqual(asked, ["https://www.example.com/main"]);
  });

  test("share images count only when they load as images, and the touch icon is probed once per site", async () => {
    const fetchOnce = async (url) => {
      return url.includes("og.png") ? okResult(200, "image/png") : okResult(200, "text/html");
    };
    const page = (url) => ({ url, rendered: { openGraph: { image: "https://example.com/og.png" } } });
    const results = await checkDeclaredImages([page("https://example.com/"), page("https://example.com/b")], fetchOnce);
    assert.deepEqual(
      results.map((item) => [item.key, item.ok]),
      [
        ["og", true],
        ["apple-touch-icon-probe", false]
      ]
    );
  });
});
