import assert from "node:assert/strict";
import { test } from "node:test";
import { extractStaticFacts, tagAttributes } from "../shared/audit-engine.js";

const HUGO_MINIFIED =
  '<!doctype html><html lang=en-gb><head><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Acme</title><meta name=description content=Hand-made-tools><meta name=robots content=noindex><link rel=canonical href=https://acme.example/tools/><link rel=stylesheet href=/main.min.css media=all><link rel=alternate hreflang=de href=/de/tools/><script async src=/js/a.js></script><script defer src=/js/b.js></script><script type=module src=/js/c.js></script><script src=/js/d.js></script><script type=application/ld+json>{"@context":"https://schema.org","@type":"Organization"}</script></head><body><nav><a href=/>Home</a><a href=/about/ rel=nofollow>About</a><a href=tel:+441234>Call</a></nav><img src=/a.png alt><img src=/b.png alt=""><img src=/c.png alt=Logo><img src=/d.png><iframe src=https://www.youtube.com/embed/x1></iframe></body></html>';

test("unquoted, boolean and empty attributes in minified HTML are read like a browser reads them", () => {
  const facts = extractStaticFacts(HUGO_MINIFIED, "https://acme.example/tools/");
  assert.equal(facts.lang, "en-gb");
  assert.equal(facts.charset, "utf-8");
  assert.equal(facts.viewport, "width=device-width,initial-scale=1");
  assert.equal(facts.description, "Hand-made-tools");
  assert.equal(facts.robots, "noindex");
  assert.equal(facts.canonical, "https://acme.example/tools/");
  assert.deepEqual(
    facts.links.map((link) => [link.href, link.rel]),
    [
      ["https://acme.example/", ""],
      ["https://acme.example/about/", "nofollow"]
    ]
  );
  assert.deepEqual(facts.phoneHrefs, ["+441234"]);
  assert.deepEqual(
    facts.scripts.map(({ src, type, async, defer }) => [src.replace("https://acme.example", ""), type, async, defer]),
    [
      ["/js/a.js", "", true, false],
      ["/js/b.js", "", false, true],
      ["/js/c.js", "module", false, false],
      ["/js/d.js", "", false, false]
    ]
  );
  assert.deepEqual(facts.stylesheets, [{ href: "https://acme.example/main.min.css", media: "all" }]);
  assert.deepEqual(facts.hreflangs, [
    { hreflang: "de", href: "https://acme.example/de/tools/", rawHref: "/de/tools/" }
  ]);
  assert.deepEqual(facts.schemaTypes, ["Organization"]);
  assert.deepEqual(
    facts.images.map((image) => [image.src.replace("https://acme.example", ""), image.hasAlt, image.alt]),
    [
      ["/a.png", true, ""],
      ["/b.png", true, ""],
      ["/c.png", true, "Logo"],
      ["/d.png", false, ""]
    ]
  );
  assert.equal(facts.imagesMissingAlt.length, 1);
  assert.deepEqual(facts.videoEmbeds, ["https://www.youtube.com/embed/x1"]);
});

test("the attribute reader keeps quoted values whole and takes the first of repeated names", () => {
  const attributes = tagAttributes(
    `<meta content="a=b, c='d'" NAME = 'twitter:title' data-x=1/2 hidden name=ignored data-empty="">`
  );
  assert.deepEqual(Object.fromEntries(attributes), {
    content: "a=b, c='d'",
    name: "twitter:title",
    "data-x": "1/2",
    hidden: "",
    "data-empty": ""
  });
  assert.deepEqual(Object.fromEntries(tagAttributes("<a href=/>")), { href: "/" });
});
