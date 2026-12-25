import assert from "node:assert/strict";
import test from "node:test";
import { contactsFromHtml, pageLanguage, siteKindSigns } from "../shared/link-outreach.js";
import { contactsFor } from "../worker/lib/link-outreach.js";

const at = (href) => new URL(href);

test("shops, forums and directories are named with what showed it", () => {
  assert.deepEqual(
    siteKindSigns(
      '<script src="https://cdn.shopify.com/s/x.js"></script><button>Add to cart</button>',
      at("https://shoes.com/")
    ),
    [{ kind: "shop", proof: "built on shopify", href: "https://shoes.com/" }]
  );
  assert.equal(
    siteKindSigns('<script type="application/ld+json">{"@type": "Product"}</script>', at("https://a.com/"))[0].proof,
    "product markup"
  );
  assert.deepEqual(
    siteKindSigns('<meta name="generator" content="Discourse 3.2">', at("https://talk.dev/")).map((row) => row.kind),
    ["forum"]
  );
  assert.deepEqual(siteKindSigns("<p>Add your business to our list today.</p>", at("https://dir.org/")), [
    { kind: "directory", proof: '"Add your business"', href: "https://dir.org/" }
  ]);
});

test("an ordinary blog that mentions a cart or a forum in passing is not flagged", () => {
  assert.deepEqual(
    siteKindSigns(
      '<p>We compared shopping cart plugins and forum software for small teams.</p><a href="/forum-guide">Guide</a>',
      at("https://blog.dev/")
    ),
    []
  );
});

test("the page language is the html lang's primary subtag", () => {
  assert.equal(pageLanguage('<html lang="de-DE">'), "de");
  assert.equal(pageLanguage("<html class=x lang=EN>"), "en");
  assert.equal(pageLanguage("<html>"), "");
  assert.equal(contactsFromHtml('<html lang="fr">', "https://a.fr/").language, "fr");
});

test("the contact lookup says when the prospect writes in another language than the site", async () => {
  const fetcher = async (url) =>
    String(url).endsWith("/robots.txt")
      ? new Response("", { status: 404 })
      : new Response('<html lang="de"><body><a href="mailto:redaktion@blog.de">Mail</a></body></html>', {
          headers: { "content-type": "text/html" }
        });
  const options = { fetcher, privateAddressResolver: () => false };
  const other = await contactsFor({}, "blog.de", { ...options, siteLanguage: "en-GB" });
  assert.equal(other.language, "de");
  assert.equal(other.siteLanguage, "en");
  assert.equal(other.languageMismatch, true);
  assert.equal((await contactsFor({}, "blog.de", { ...options, siteLanguage: "de" })).languageMismatch, false);
  assert.equal(
    (await contactsFor({}, "blog.de", options)).languageMismatch,
    false,
    "unknown site language never warns"
  );
});
