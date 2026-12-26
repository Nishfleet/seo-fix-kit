import assert from "node:assert/strict";
import test from "node:test";
import { listOwnerPitchHint, listOwnerText, listPageOwner } from "../shared/list-page-owner.js";

const url = "https://reviews.example/best-crm";

test("the writer comes from structured data, the author tag, an author link or a byline", () => {
  const ld = `<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Article","author":{"@type":"Person","name":"Jane Doe"}}]}</script>`;
  assert.equal(listPageOwner(ld, url).writer, "Jane Doe");
  assert.equal(listPageOwner(`<meta name="author" content="Sam Lee">`, url).writer, "Sam Lee");
  assert.equal(listPageOwner(`<a rel="author" href="/team/ann">Ann O&#39;Neil</a>`, url).writer, "Ann O'Neil");
  assert.equal(
    listPageOwner(`<h1>The 9 best CRMs</h1><p>By Maria Garcia | Updated 3 Dec 2026</p>`, url).writer,
    "Maria Garcia"
  );
  assert.equal(listPageOwner(`<h1>Best CRMs</h1><p>Picked by our team.</p>`, url).writer, null);
});

test("how the list earns: affiliate links or a disclosure, paid placements, display ads", () => {
  const affiliate = `<a href="https://acme.example/?ref=reviews">Acme</a><a href="https://shareasale.com/r.cfm?b=1">Beta</a>`;
  assert.deepEqual(listPageOwner(affiliate, url).earns, ["affiliate"]);
  assert.deepEqual(listPageOwner(`<p>We may earn a commission when you buy.</p>`, url).earns, ["affiliate"]);
  assert.deepEqual(listPageOwner(`<a href="/go/acme">Acme</a><a href="/go/beta">Beta</a>`, url).earns, ["affiliate"]);
  assert.deepEqual(
    listPageOwner(`<p>Sponsored placement</p><script src="https://pagead2.googlesyndication.com/x.js"></script>`, url)
      .earns,
    ["sponsored", "ads"]
  );
  assert.deepEqual(listPageOwner(`<a href="https://acme.example/">Acme</a><a href="/about">About</a>`, url).earns, []);
});

test("the list row and the pitch job say who writes it and what to offer", () => {
  assert.equal(
    listOwnerText({ writer: "Jane Doe", earns: ["affiliate", "ads"] }),
    "by Jane Doe · earns from affiliate links and display ads"
  );
  assert.equal(listOwnerText({}), "");
  assert.equal(
    listOwnerPitchHint({ writer: "Jane Doe", earns: ["affiliate"] }),
    " Jane Doe writes it, and it earns from affiliate links, so offer your affiliate or partner program if you have one."
  );
  assert.match(listOwnerPitchHint({ earns: ["sponsored"] }), /^ It sells paid placements/);
  assert.equal(listOwnerPitchHint({ earns: ["ads"] }), "");
});

test("the list pitch jobs carry the hint", async () => {
  const { aiVisibilityRecommendations } = await import("../shared/ai-visibility.js");
  const items = aiVisibilityRecommendations(
    {
      answers: 10,
      prompts: [],
      topSources: [],
      byProvider: {},
      listPages: [
        {
          url,
          host: "reviews.example",
          title: "Best CRMs",
          includesYou: false,
          count: 3,
          writer: "Jane Doe",
          earns: ["affiliate"]
        }
      ]
    },
    { brand: { name: "Acme" }, host: "acme.example" }
  );
  const gap = items.find((item) => item.kind === "list_gap");
  assert.match(gap.detail, /Jane Doe writes it, and it earns from affiliate links/);
});

test("a writer's name is decoded once, and only Amazon's own hosts count as Amazon affiliate links", () => {
  const url = "https://reviews.example/best-tools";
  assert.equal(
    listPageOwner(`<meta name="author" content="R&amp;D &amp;lt;Team&amp;gt;">`, url).writer,
    "R&D &lt;Team&gt;"
  );
  const links = (host) =>
    `<a href="https://${host}/dp/B01?tag=reviews-20">one</a><a href="https://${host}/dp/B02?tag=reviews-20">two</a>`;
  assert.deepEqual(listPageOwner(links("www.amazon.com"), url).earns, ["affiliate"]);
  assert.deepEqual(listPageOwner(links("smile.amazon.com"), url).earns, ["affiliate"]);
  assert.deepEqual(listPageOwner(links("notamazon.com"), url).earns, []);
});
