import assert from "node:assert/strict";
import test from "node:test";
import { applyFixes, previewFixes, rollbackFixes } from "../shared/fix-apply/engine.js";
import { createSanityAdapter } from "../shared/fix-apply/sanity.js";
import { existing, put, roundTrip, seeded, SITE, words } from "./support/preview-and-undo-kit.mjs";

const PAGE = `${SITE}/about`;
const connection = {
  id: "k3-sanity",
  siteHost: "acme.com",
  meta: { projectId: "abc123de", dataset: "production" },
  credentials: { token: "t" }
};

/** @description A dataset with one published document and, beside it, the owner's draft. */
function dataset(doc) {
  const state = { doc, draft: { ...structuredClone(doc), _id: "drafts.about", title: "Unpublished" } };
  const adapter = createSanityAdapter({
    request: async (url, init = {}) => {
      if (url.includes("/data/query/")) {
        const groq = new URL(url).searchParams.get("query");
        if (groq.includes("language)")) return Response.json({ result: [] });
        const found = structuredClone(state.doc);
        return Response.json({ result: groq.startsWith("*[_id") ? found : [found].filter(Boolean) });
      }
      const [{ patch }] = JSON.parse(init.body).mutations;
      if (!state.doc || patch.id !== state.doc._id) return Response.json({ message: "not found" }, { status: 409 });
      for (const [path, value] of Object.entries(patch.set || {})) {
        const parts = path.split(".");
        const last = parts.pop();
        parts.reduce((node, part) => (node[part] ||= {}), state.doc)[last] = value;
      }
      for (const path of patch.unset || []) {
        const parts = path.split(".");
        const last = parts.pop();
        delete parts.reduce((node, part) => node?.[part], state.doc)?.[last];
      }
      return Response.json({ results: [] });
    }
  });
  return { adapter, state };
}

const PATHS = { title: "metaTitle", description: "metaDescription", "og:title": "ogTitle", jsonLd: "jsonLd" };

function makeDoc(random) {
  const seo = { _type: "seo" };
  for (const [key, name] of Object.entries(PATHS)) {
    const value =
      key === "jsonLd"
        ? random.pick([undefined, { "@type": "Thing", name: words(random) }, '{ "@type": "Thing" }'])
        : existing(random);
    put(seo, name, value === null ? undefined : value);
  }
  return {
    _id: "about",
    _type: "page",
    _rev: "r1",
    slug: { _type: "slug", current: "about" },
    body: [{ _key: "a", _type: "block", children: [{ _type: "span", text: words(random), marks: [] }] }],
    seo
  };
}

test("Sanity: preview is what gets stored and undo puts the document back exactly, for random documents", async () => {
  for (let seed = 1; seed <= 150; seed += 1) {
    const random = seeded(seed);
    const { adapter, state } = dataset(makeDoc(random));
    const before = structuredClone(state);
    const ops = Object.keys(PATHS).map((key) => ({
      pageUrl: PAGE,
      key,
      value: key === "jsonLd" ? JSON.stringify({ "@type": "WebPage", name: words(random) }) : words(random)
    }));
    await roundTrip(adapter, connection, ops, { stored: (key) => state.doc.seo[PATHS[key]] });
    assert.deepEqual(state.doc, before.doc, `seed ${seed}`);
    assert.deepEqual(state.draft, before.draft, `seed ${seed}: the draft is never touched`);
  }
});

test("Sanity: a localized value is left alone instead of being overwritten with one string", async () => {
  const doc = makeDoc(seeded(2));
  doc.seo.metaTitle = { _type: "localeString", en: "About", de: "Über uns" };
  const { adapter, state } = dataset(doc);
  const result = await applyFixes(adapter, connection, [{ pageUrl: PAGE, key: "title", value: "New" }]);
  assert.equal(result.ok, false);
  assert.match(result.error, /cannot set the title/);
  assert.deepEqual(state.doc.seo.metaTitle, { _type: "localeString", en: "About", de: "Über uns" });
});

test("Sanity: a JSON-LD object kept at the top level is the one fixed, not a new field under seo", async () => {
  const original = { "@type": "Organization", name: "Acme" };
  const { adapter, state } = dataset({ ...makeDoc(seeded(2)), seo: {}, jsonLd: structuredClone(original) });
  const result = await applyFixes(adapter, connection, [{ pageUrl: PAGE, key: "jsonLd", value: '{"@type":"Thing"}' }]);
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(state.doc.jsonLd, { "@type": "Thing" });
  await rollbackFixes(adapter, connection, result.changes);
  assert.deepEqual(state.doc.jsonLd, original);
});

test("Sanity: undo after the document was unpublished says so instead of claiming it is restored", async () => {
  const doc = makeDoc(seeded(2));
  delete doc.seo.metaTitle;
  const { adapter, state } = dataset(doc);
  const applied = await applyFixes(adapter, connection, [{ pageUrl: PAGE, key: "title", value: "New" }]);
  state.doc = null;
  const back = await rollbackFixes(adapter, connection, applied.changes);
  assert.equal(back.ok, false);
  assert.equal(back.alreadyRestored.length, 0);
  assert.equal(back.failed.length, 1);
});

test("Sanity: an edit between preview and apply stops the apply", async () => {
  const { adapter, state } = dataset(makeDoc(seeded(4)));
  const change = [{ pageUrl: PAGE, key: "title", value: "New" }];
  const preview = await previewFixes(adapter, connection, change);
  state.doc.seo.metaTitle = "Owner's edit";
  const refused = await applyFixes(adapter, connection, change, { expectedBefore: preview.rows });
  assert.equal(refused.code, "CMS_CHANGED_SINCE_PREVIEW");
  assert.equal(state.doc.seo.metaTitle, "Owner's edit");
});
