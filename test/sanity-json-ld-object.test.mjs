import assert from "node:assert/strict";
import test from "node:test";
import { applyFixes, rollbackFixes } from "../shared/fix-apply/engine.js";
import { createSanityAdapter } from "../shared/fix-apply/sanity.js";

const SITE = "https://acme-widgets.example";

function fakeSanity(doc) {
  return createSanityAdapter({
    request: async (url, init = {}) => {
      if (url.includes("/data/query/")) {
        const params = new URL(url).searchParams;
        return Response.json({ result: params.get("query").startsWith("*[_id") ? doc : [doc] });
      }
      const [mutation] = JSON.parse(init.body).mutations;
      for (const [path, value] of Object.entries(mutation.patch.set || {})) {
        const [head, tail] = path.split(".");
        if (tail) doc[head] = { ...doc[head], [tail]: value };
        else doc[head] = value;
      }
      for (const path of mutation.patch.unset || []) delete doc.seo[path.split(".")[1]];
      return Response.json({ results: [] });
    }
  });
}

test("Sanity keeps an object JSON-LD field an object when a fix is applied and undone", async () => {
  const original = { "@context": "https://schema.org", "@type": "Organization", name: "Acme Widgets" };
  const doc = {
    _id: "about",
    _type: "page",
    slug: { current: "about-us" },
    seo: { metaTitle: "Old", jsonLd: structuredClone(original) }
  };
  const sanity = fakeSanity(doc);
  const connection = {
    id: "sanity-json-ld-object",
    siteHost: "acme-widgets.example",
    meta: { projectId: "abc123de", dataset: "production" },
    credentials: { token: "t" }
  };
  const result = await applyFixes(sanity, connection, [
    { pageUrl: `${SITE}/about-us`, key: "jsonLd", value: '{"@context":"https://schema.org","@type":"AboutPage"}' }
  ]);
  assert.equal(result.ok, true, result.error);
  assert.equal(typeof doc.seo.jsonLd, "object", "the field stays an object, not a JSON string");
  assert.equal(doc.seo.jsonLd["@type"], "AboutPage");

  const back = await rollbackFixes(sanity, connection, result.changes);
  assert.equal(back.ok, true);
  assert.deepEqual(doc.seo.jsonLd, original, "undo puts the original object back");
});

test("Sanity still writes a string JSON-LD field as a string", async () => {
  const doc = {
    _id: "about",
    _type: "page",
    slug: { current: "about-us" },
    seo: { metaTitle: "Old", jsonLd: '{"@type":"Organization"}' }
  };
  const sanity = fakeSanity(doc);
  const connection = {
    id: "sanity-json-ld-string",
    siteHost: "acme-widgets.example",
    meta: { projectId: "abc123de", dataset: "production" },
    credentials: { token: "t" }
  };
  const result = await applyFixes(sanity, connection, [
    { pageUrl: `${SITE}/about-us`, key: "jsonLd", value: '{"@type":"AboutPage"}' }
  ]);
  assert.equal(result.ok, true, result.error);
  assert.equal(typeof doc.seo.jsonLd, "string");
  assert.equal(JSON.parse(doc.seo.jsonLd)["@type"], "AboutPage");
});
