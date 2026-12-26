import assert from "node:assert/strict";
import test from "node:test";
import { applyFixes, checkUndo, previewFixes, rollbackFixes } from "../shared/fix-apply/engine.js";
import { createContentfulAdapter } from "../shared/fix-apply/contentful.js";
import { existing, roundTrip, seeded, SITE, words } from "./support/preview-and-undo-kit.mjs";

const IDS = { title: "seoTitle", description: "seoDescription", "og:title": "ogTitle", jsonLd: "structuredData" };
const PAGE = `${SITE}/about`;
const connection = { siteHost: "acme.com", meta: { spaceId: "s1" }, credentials: { token: "t" } };
let connections = 0;

/** @description A space with one entry, versioned and published the way the Management API does it. */
function space(entry, { failPublish = false } = {}) {
  const state = { entry, published: null };
  if (entry.sys.publishedVersion) state.published = structuredClone(entry.fields);
  const adapter = createContentfulAdapter({
    request: async (url, init = {}) => {
      const { pathname } = new URL(url);
      if (pathname.endsWith("/content_types"))
        return Response.json({
          items: [
            {
              sys: { id: "page" },
              fields: [
                { id: "slug", type: "Symbol" },
                { id: "seoTitle", type: "Symbol" },
                { id: "seoDescription", type: "Text" },
                { id: "ogTitle", type: "Symbol" },
                { id: "structuredData", type: "Object" },
                { id: "body", type: "RichText" }
              ]
            }
          ]
        });
      if (pathname.endsWith("/locales"))
        return Response.json({ items: [{ code: "en-US", default: true }, { code: "de-DE" }] });
      if (pathname.endsWith("/public/entries")) {
        const live = state.published && { sys: { id: state.entry.sys.id }, fields: structuredClone(state.published) };
        return Response.json({ items: live ? [live] : [] });
      }
      if (pathname.endsWith("/entries")) return Response.json({ items: [structuredClone(state.entry)] });
      if (init.method === "PUT") {
        if (init.headers["x-contentful-version"] !== String(state.entry.sys.version))
          return Response.json({ message: "VersionMismatch" }, { status: 409 });
        if (pathname.endsWith("/published")) {
          if (failPublish) return Response.json({ message: "Validation error" }, { status: 422 });
          state.published = structuredClone(state.entry.fields);
          state.entry.sys.publishedVersion = state.entry.sys.version;
        } else {
          const body = JSON.parse(init.body);
          state.entry.fields = body.fields;
          state.entry.metadata = body.metadata || { tags: [] };
        }
        state.entry.sys.version += 1;
      }
      return Response.json(structuredClone(state.entry));
    }
  });
  return { adapter, state, connection: { ...connection, id: `k3-${(connections += 1)}` } };
}

function makeEntry(random) {
  const fields = {
    slug: { "en-US": "about" },
    body: { "en-US": { nodeType: "document", data: {}, content: [{ nodeType: "text", value: words(random) }] } }
  };
  for (const [key, id] of Object.entries(IDS)) {
    const value =
      key === "jsonLd" ? random.pick([undefined, { "@type": "Thing", name: words(random) }]) : existing(random);
    const other = random.pick([undefined, key === "jsonLd" ? { "@type": "Thing" } : words(random)]);
    const locales = {};
    if (value !== undefined && value !== null) locales["en-US"] = value;
    if (other !== undefined) locales["de-DE"] = other;
    if (Object.keys(locales).length) fields[id] = locales;
  }
  const version = 5;
  const publishedVersion = random.pick([undefined, 4, 2]);
  return {
    sys: { id: "page0001", version, publishedVersion, contentType: { sys: { id: "page" } } },
    metadata: { tags: [{ sys: { type: "Link", linkType: "Tag", id: "nature" } }] },
    fields
  };
}

const ops = (random) =>
  Object.keys(IDS).map((key) => ({
    pageUrl: PAGE,
    key,
    value: key === "jsonLd" ? JSON.stringify({ "@type": "WebPage", name: words(random) }) : words(random)
  }));

test("Contentful: preview is what gets stored and undo puts the entry back exactly, for random entries", async () => {
  for (let seed = 1; seed <= 150; seed += 1) {
    const random = seeded(seed);
    const { adapter, state, connection } = space(makeEntry(random));
    const before = structuredClone(state);
    const live = before.entry.sys.publishedVersion === before.entry.sys.version - 1;
    await roundTrip(adapter, connection, ops(random), {
      stored: (key) => state.entry.fields[IDS[key]]?.["en-US"],
      applied: () => {
        if (!live) assert.deepEqual(state.published, before.published, `seed ${seed}: a draft stays unpublished`);
      }
    });
    assert.deepEqual(state.entry.fields, before.entry.fields, `seed ${seed}`);
    assert.deepEqual(state.entry.metadata, before.entry.metadata, `seed ${seed}: tags are kept`);
    assert.deepEqual(state.published, before.published, `seed ${seed}`);
  }
});

test("Contentful: an edit after the preview stops the apply, and an edit after the apply is not undone over", async () => {
  const { adapter, state, connection } = space(makeEntry(seeded(1)));
  const change = [{ pageUrl: PAGE, key: "title", value: "New" }];
  const preview = await previewFixes(adapter, connection, change);
  state.entry.fields.seoTitle = { "en-US": "Owner's edit" };
  state.entry.sys.version += 1;
  const refused = await applyFixes(adapter, connection, change, { expectedBefore: preview.rows });
  assert.equal(refused.code, "CMS_CHANGED_SINCE_PREVIEW");
  const applied = await applyFixes(adapter, connection, change);
  state.entry.fields.seoTitle = { "en-US": "Second edit" };
  state.entry.sys.version += 1;
  const back = await rollbackFixes(adapter, connection, applied.changes);
  assert.equal(back.changedSince.length, 1);
  assert.equal(state.entry.fields.seoTitle["en-US"], "Second edit");
});

test("Contentful: a publish that fails after the save leaves the entry's fields and live copy as they were", async () => {
  const entry = makeEntry(seeded(3));
  entry.sys.publishedVersion = 4;
  const { adapter, state, connection } = space(entry, { failPublish: true });
  const before = structuredClone(state);
  const result = await applyFixes(adapter, connection, ops(seeded(3)));
  assert.equal(result.ok, false);
  assert.equal(result.rolledBack, true);
  assert.deepEqual(state.entry.fields, before.entry.fields);
  assert.deepEqual(state.published, before.published);
});

const title = [{ pageUrl: PAGE, key: "title", value: "New" }];
const liveEntry = () => {
  const entry = makeEntry(seeded(3));
  entry.sys.publishedVersion = 4;
  entry.fields.seoTitle = { "en-US": "Old" };
  return space(entry);
};
const publish = (state) => {
  state.published = structuredClone(state.entry.fields);
  state.entry.sys.publishedVersion = state.entry.sys.version;
  state.entry.sys.version += 1;
};

test("Contentful: undo never publishes the owner's newer draft, and says our change is still live until it isn't", async () => {
  const { adapter, state, connection } = liveEntry();
  const applied = await applyFixes(adapter, connection, title);
  assert.equal(state.published.seoTitle["en-US"], "New");
  assert.deepEqual(await checkUndo(adapter, connection, applied.changes), { limits: [] });
  state.entry.fields.slug = { "en-US": "about", "de-DE": "draft-only" };
  state.entry.sys.version += 1;
  for (const attempt of [1, 2]) {
    const back = await rollbackFixes(adapter, connection, applied.changes);
    assert.equal(back.ok, false, `attempt ${attempt}`);
    assert.match(back.stillLive[0].reason, /still live.*Publish changes/);
    assert.equal(state.entry.fields.seoTitle["en-US"], "Old");
    assert.equal(state.entry.fields.slug["de-DE"], "draft-only");
    assert.equal(state.published.seoTitle["en-US"], "New");
    assert.equal(state.published.slug["de-DE"], undefined);
  }
  publish(state);
  const done = await rollbackFixes(adapter, connection, applied.changes);
  assert.equal(done.ok, true, JSON.stringify(done));
});

test("Contentful: a fix that only reached a draft has nothing live to warn about", async () => {
  const { adapter, state, connection } = liveEntry();
  state.entry.sys.version += 3;
  const applied = await applyFixes(adapter, connection, title);
  assert.equal(state.published.seoTitle["en-US"], "Old");
  assert.equal((await rollbackFixes(adapter, connection, applied.changes)).ok, true);
});

test("Contentful: an edit between our read and our write is refused before anything is written", async () => {
  const { adapter, state, connection } = liveEntry();
  const result = await applyFixes(adapter, connection, title, {
    saveSnapshot: () => {
      state.entry.fields.seoDescription = { "en-US": "Owner, just now" };
      state.entry.sys.version += 1;
    }
  });
  assert.equal(result.code, "CMS_CHANGED_SINCE_PREVIEW");
  assert.equal(state.entry.fields.seoTitle["en-US"], "Old");
  assert.equal(state.entry.fields.seoDescription["en-US"], "Owner, just now");
});
