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

/** @description A dataset with a published document and the owner's draft of it. Queries hide drafts unless the perspective is raw, and a patch is refused when its revision has moved on. */
function dataset(doc) {
  const state = { doc, draft: { ...structuredClone(doc), _id: "drafts.about", title: "Unpublished" } };
  let revision = 1;
  const adapter = createSanityAdapter({
    request: async (url, init = {}) => {
      if (url.includes("/data/query/")) {
        const params = new URL(url).searchParams;
        const groq = params.get("query");
        if (groq.includes("language)")) return Response.json({ result: [] });
        if (!groq.startsWith("*[_id")) return Response.json({ result: structuredClone([state.doc].filter(Boolean)) });
        const id = JSON.parse(params.get("$id"));
        const rows = [state.doc, params.get("perspective") === "raw" ? state.draft : null];
        return Response.json({ result: structuredClone(rows.find((row) => row?._id === id) || null) });
      }
      const patches = JSON.parse(init.body).mutations.map(({ patch }) => ({
        patch,
        row: [state.doc, state.draft].find((row) => row?._id === patch.id)
      }));
      if (patches.some(({ patch, row }) => !row || (patch.ifRevisionID && patch.ifRevisionID !== row._rev)))
        return Response.json({ message: "revision mismatch" }, { status: 409 });
      const transactionId = `r${(revision += 1)}`;
      for (const { patch, row } of patches) {
        for (const [path, value] of Object.entries(patch.set || {})) {
          const parts = path.split(".");
          const last = parts.pop();
          parts.reduce((node, part) => (node[part] ||= {}), row)[last] = value;
        }
        for (const path of patch.unset || []) {
          const parts = path.split(".");
          const last = parts.pop();
          delete parts.reduce((node, part) => node?.[part], row)?.[last];
        }
        row._rev = transactionId;
      }
      return Response.json({ transactionId });
    }
  });
  return { adapter, state };
}

const content = (row) => ({ ...row, _rev: "" });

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
    assert.deepEqual(content(state.doc), content(before.doc), `seed ${seed}`);
    assert.deepEqual(content(state.draft), content(before.draft), `seed ${seed}: the draft keeps the owner's edits`);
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

const title = [{ pageUrl: PAGE, key: "title", value: "New" }];
const withTitle = () => {
  const doc = makeDoc(seeded(2));
  doc.seo.metaTitle = "Old";
  return dataset(doc);
};
const publish = (state) => Object.assign(state, { doc: { ...structuredClone(state.draft), _id: "about" } });

test("Sanity: publishing a draft that was already open keeps our fix, and undo still reaches the live document", async () => {
  const { adapter, state } = withTitle();
  const applied = await applyFixes(adapter, connection, title);
  publish(state);
  assert.equal(state.doc.seo.metaTitle, "New");
  assert.equal(state.doc.title, "Unpublished");
  const back = await rollbackFixes(adapter, connection, applied.changes);
  assert.equal(back.ok, true, JSON.stringify(back));
  assert.equal(state.doc.seo.metaTitle, "Old");
});

test("Sanity: a field the owner changed in their draft is left alone by the fix and by undo", async () => {
  const { adapter, state } = withTitle();
  state.draft.seo.metaTitle = "New";
  const applied = await applyFixes(adapter, connection, title);
  const back = await rollbackFixes(adapter, connection, applied.changes);
  assert.equal(back.ok, true, JSON.stringify(back));
  assert.equal(state.doc.seo.metaTitle, "Old");
  assert.equal(state.draft.seo.metaTitle, "New");
});

test("Sanity: an edit between our read and our write is refused before anything is written", async () => {
  const { adapter, state } = withTitle();
  const result = await applyFixes(adapter, connection, title, {
    saveSnapshot: () => Object.assign(state.doc, { _rev: "owner", title: "Just now" })
  });
  assert.equal(result.code, "CMS_CHANGED_SINCE_PREVIEW");
  assert.equal(state.doc.seo.metaTitle, "Old");
  assert.equal(state.draft.seo.metaTitle, "Old");
});
