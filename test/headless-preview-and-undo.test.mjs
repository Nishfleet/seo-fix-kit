import assert from "node:assert/strict";
import test from "node:test";
import { applyFixes, checkUndo, previewFixes, rollbackFixes } from "../shared/fix-apply/engine.js";
import {
  createDatoCmsAdapter,
  createDudaAdapter,
  createPayloadAdapter,
  createStoryblokAdapter,
  createStrapiAdapter
} from "../shared/fix-apply/headless.js";
import { existing, put, roundTrip, seeded, SITE, words } from "./support/preview-and-undo-kit.mjs";

const PAGE = `${SITE}/about`;
const connection = (meta) => ({ id: "k3-headless", siteHost: "acme.com", meta, credentials: { token: "t" } });
const SEEDS = 120;
const ldText = (random) => JSON.stringify({ "@type": "WebPage", name: words(random) });
const opsFor = (random, keys) =>
  keys.map((key) => ({ pageUrl: PAGE, key, value: key === "jsonLd" ? ldText(random) : words(random) }));
const json = (init) => JSON.parse(init.body);
const notFound = () => Response.json({}, { status: 404 });

const STRAPI = { title: "metaTitle", description: "metaDescription", jsonLd: "structuredData" };
const IMAGE = { id: 7, documentId: "img7", mime: "image/png", url: "/a.png" };

/** @description Strapi 5 REST: components are replaced whole, unpopulated members are not returned, PUT publishes unless status=draft. */
function strapi(seo, { published = true } = {}) {
  const state = { draft: { documentId: "d1", slug: "about", title: "About", updatedAt: 1000, seo }, published: null };
  if (published) state.published = structuredClone(state.draft);
  let clock = 1000;
  const stamp = () => new Date((clock += 1000)).toISOString();
  state.draft.updatedAt = stamp();
  if (published) state.published.updatedAt = state.draft.updatedAt;
  const view = (row, params) => {
    const out = structuredClone(row);
    const deep = params.has("populate[seo][populate]");
    for (const [name, value] of Object.entries(out.seo)) {
      if (!value || typeof value !== "object" || name === "structuredData") continue;
      const asked = deep || [...params.keys()].some((key) => key.startsWith(`populate[seo][populate][${name}]`));
      if (!asked) delete out.seo[name];
      else if (name === "metaSocial" && !params.has(`populate[seo][populate][${name}][populate]`))
        for (const item of value) delete item.image;
    }
    return out;
  };
  const media = (value) => (value === 7 ? structuredClone(IMAGE) : value);
  const adapter = createStrapiAdapter({
    request: async (url, init = {}) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname.endsWith("/i18n/locales")) return Response.json([]);
      if (pathname === "/api/pages") return Response.json({ data: [view(state.published, searchParams)] });
      if (init.method === "PUT") {
        const sent = structuredClone(json(init).data.seo);
        if ("metaImage" in sent) sent.metaImage = media(sent.metaImage);
        for (const item of sent.metaSocial || []) item.image = media(item.image);
        state.draft.seo = sent;
        state.draft.updatedAt = stamp();
        if (searchParams.get("status") !== "draft") state.published = structuredClone(state.draft);
        return Response.json({ data: state.draft });
      }
      const row = searchParams.get("status") === "published" ? state.published : state.draft;
      return row ? Response.json({ data: view(row, searchParams) }) : notFound();
    }
  });
  const editDraft = () => {
    state.draft.title = "Unpublished headline";
    state.draft.updatedAt = stamp();
  };
  return {
    adapter,
    state,
    editDraft,
    connection: connection({ baseUrl: "https://c.example", collections: ["pages"] })
  };
}

function makeSeo(random, names) {
  const seo = {};
  for (const [key, name] of Object.entries(names)) {
    const value =
      key === "jsonLd" ? random.pick([null, { "@type": "Thing" }, '{ "@type": "Thing" }']) : existing(random);
    seo[name] = value === undefined ? null : value;
  }
  return seo;
}

const strapiSeo = (random) => ({
  ...makeSeo(random, STRAPI),
  keywords: words(random),
  metaImage: random.pick([null, structuredClone(IMAGE)]),
  metaSocial: random.pick([[], [{ socialNetwork: "Facebook", title: words(random), image: structuredClone(IMAGE) }]])
});

test("Strapi: preview is stored, undo restores, images and nested components survive, drafts stay drafts", async () => {
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const random = seeded(seed);
    const site = strapi(strapiSeo(random));
    const pending = random.next() < 0.5;
    if (pending) site.editDraft();
    const before = structuredClone(site.state);
    const content = (row) => row && { ...row, updatedAt: "" };
    await roundTrip(site.adapter, site.connection, opsFor(random, Object.keys(STRAPI)), {
      stored: (key) => site.state.draft.seo[STRAPI[key]],
      applied: () => {
        if (pending) assert.deepEqual(site.state.published, before.published, `seed ${seed}: the draft was published`);
      }
    });
    assert.deepEqual(content(site.state.draft), content(before.draft), `seed ${seed}`);
    assert.deepEqual(content(site.state.published), content(before.published), `seed ${seed}`);
  }
});

const STORYBLOK = { title: "title", description: "description" };

function storyblok(content, { published = true, changes = false } = {}) {
  const story = { id: 9, name: "About", published, unpublished_changes: changes, content };
  const state = { story, live: published ? structuredClone(content) : null };
  const adapter = createStoryblokAdapter({
    request: async (url, init = {}) => {
      if (new URL(url).pathname.endsWith("/stories")) return Response.json({ stories: [story] });
      if (new URL(url).pathname.endsWith("/story_versions")) {
        const live = state.live && { status: "published", created_at: "2026-12-01", content: state.live };
        const saved = { status: "saved", created_at: "2026-12-02", content: story.content };
        return Response.json({ story_versions: structuredClone([saved, live].filter(Boolean)) });
      }
      if (init.method === "PUT") {
        story.content = json(init).story.content;
        if (json(init).publish) state.live = structuredClone(story.content);
        else story.unpublished_changes = true;
      }
      return Response.json({ story: structuredClone(story) });
    }
  });
  return { adapter, state, connection: connection({ spaceId: "1" }) };
}

test("Storyblok: preview is stored and undo restores the content, translations and unpublished changes", async () => {
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const random = seeded(seed);
    const content = {
      component: "page",
      body: [{ _uid: "1", component: "text", text: words(random) }],
      seo: { ...makeSeo(random, STORYBLOK), title__i18n__de: words(random), _uid: "s" }
    };
    const changes = random.next() < 0.5;
    const site = storyblok(content, { published: random.next() < 0.8, changes });
    const before = structuredClone(site.state);
    await roundTrip(site.adapter, site.connection, opsFor(random, Object.keys(STORYBLOK)), {
      stored: (key) => site.state.story.content.seo[STORYBLOK[key]],
      applied: () => {
        if (changes) assert.deepEqual(site.state.live, before.live, `seed ${seed}`);
      }
    });
    assert.deepEqual(site.state.story.content, before.story.content, `seed ${seed}`);
    assert.deepEqual(site.state.live, before.live, `seed ${seed}`);
  }
});

test("Storyblok and Payload: a headline is not treated as the SEO title, and a link value is left alone", async () => {
  const headline = storyblok({ component: "page", title: "Visible headline" });
  const result = await applyFixes(headline.adapter, headline.connection, opsFor(seeded(1), ["title"]));
  assert.equal(result.ok, false);
  assert.equal(headline.state.story.content.title, "Visible headline");

  const link = { linktype: "url", url: "https://acme.com/a" };
  const linked = storyblok({ component: "page", seo: { title: "T", canonical: link } });
  const refused = await applyFixes(linked.adapter, linked.connection, [
    { pageUrl: PAGE, key: "canonical", value: `${SITE}/b` }
  ]);
  assert.equal(refused.ok, false);
  assert.deepEqual(linked.state.story.content.seo.canonical, link);

  const doc = payload({ id: 1, slug: "about", title: "Visible headline", _status: "published" });
  const kept = await applyFixes(doc.adapter, doc.connection, opsFor(seeded(1), ["title"]));
  assert.equal(kept.ok, false);
  assert.equal(doc.state.latest.title, "Visible headline");
});

/** @description Payload REST: draft=true reads the newest version, and every PATCH builds on it. */
function payload(doc) {
  const state = { published: doc._status === "draft" ? null : doc, latest: structuredClone(doc), patches: [] };
  const adapter = createPayloadAdapter({
    request: async (url, init = {}) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname === "/api/pages") return Response.json({ docs: [state.published || state.latest] });
      if (init.method === "PATCH") {
        const data = json(init);
        state.patches.push(data);
        const merged = { ...state.latest, ...data };
        if (data.meta) merged.meta = { ...state.latest.meta, ...data.meta };
        state.latest = merged;
        if (searchParams.get("draft") !== "true") state.published = structuredClone(merged);
        return Response.json({ doc: merged });
      }
      return Response.json(searchParams.get("draft") === "true" ? state.latest : state.published || state.latest);
    }
  });
  return { adapter, state, connection: connection({ baseUrl: "https://c.example", collections: ["pages"] }) };
}

const PAYLOAD = { title: "title", description: "description" };

test("Payload: preview is stored, undo restores, and a newer draft is never published", async () => {
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const random = seeded(seed);
    const meta = { image: 3 };
    for (const name of Object.values(PAYLOAD)) put(meta, name, existing(random));
    const doc = { id: 1, slug: "about", title: "About", _status: random.pick(["published", "draft"]), meta };
    const site = payload(structuredClone(doc));
    const pending = doc._status === "published" && random.next() < 0.5;
    if (pending) Object.assign(site.state.latest, { _status: "draft", title: "Unpublished headline" });
    const before = structuredClone(site.state);
    const live = () => assert.deepEqual(site.state.published, before.published, `seed ${seed}`);
    await roundTrip(site.adapter, site.connection, opsFor(random, Object.keys(PAYLOAD)), {
      stored: (key) => site.state.latest.meta[PAYLOAD[key]],
      applied: () => {
        if (pending) live();
      }
    });
    /** @description Payload cannot unset a member, so one that was absent comes back null. */
    const nulls = (row) => row && { ...row, meta: { title: null, description: null, ...row.meta } };
    assert.deepEqual(nulls(site.state.latest), nulls(before.latest), `seed ${seed}`);
    assert.deepEqual(nulls(site.state.published), nulls(before.published), `seed ${seed}`);
  }
});

test("Payload: with no SEO group, only the changed fields are sent", async () => {
  const site = payload({ id: 1, slug: "about", canonical: "", body: [{ text: "Hi" }], _status: "published" });
  const result = await applyFixes(site.adapter, site.connection, [
    { pageUrl: PAGE, key: "canonical", value: `${SITE}/about` }
  ]);
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(site.state.patches, [{ canonical: `${SITE}/about`, _status: "published" }]);
});

const DATO = { title: "title", description: "description" };

function dato(seo, status) {
  const record = { id: "r1", attributes: { slug: "about", seo }, meta: { status, current_version: "1" } };
  const state = { record, live: status === "draft" ? null : structuredClone(seo) };
  const adapter = createDatoCmsAdapter({
    request: async (url, init = {}) => {
      const { pathname, searchParams } = new URL(url);
      if (searchParams.get("version") === "published") {
        const attributes = { ...record.attributes, seo: state.live };
        return state.live ? Response.json({ data: { ...record, attributes } }) : notFound();
      }
      if (pathname === "/site") return Response.json({ data: { attributes: { locales: ["en", "de"] } } });
      if (pathname.endsWith("/publish")) {
        state.live = structuredClone(record.attributes.seo);
        record.meta.status = "published";
      } else if (init.method === "PUT") {
        const lock = json(init).data.meta?.current_version;
        if (lock && lock !== record.meta.current_version)
          return Response.json({ data: [{ attributes: { code: "STALE_ITEM_VERSION" } }] }, { status: 422 });
        Object.assign(record.attributes, json(init).data.attributes);
        record.meta.current_version = `${Number(record.meta.current_version) + 1}`;
        if (record.meta.status === "published") record.meta.status = "updated";
      }
      return Response.json({ data: pathname === "/items" ? [record] : structuredClone(record) });
    }
  });
  const models = [{ id: "m", name: "Page", slug: "slug", seo: "seo", localized: true }];
  return { adapter, state, connection: connection({ locale: "en", models }) };
}

test("DatoCMS: preview is stored and undo restores the record's SEO field, other locales and publish state", async () => {
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const random = seeded(seed);
    const en = random.pick([null, { ...makeSeo(random, DATO), image: "upload1", twitter_card: null }]);
    if (en && en.title === null && en.description === null) en.title = "";
    const status = random.pick(["draft", "published", "updated"]);
    const site = dato({ en, de: { title: words(random), description: null } }, status);
    const before = structuredClone(site.state);
    await roundTrip(site.adapter, site.connection, opsFor(random, Object.keys(DATO)), {
      stored: (key) => site.state.record.attributes.seo.en[DATO[key]],
      applied: () => {
        if (status !== "published") assert.deepEqual(site.state.live, before.live, `seed ${seed}`);
      }
    });
    assert.deepEqual(site.state.record.attributes, before.record.attributes, `seed ${seed}`);
    assert.deepEqual(site.state.live, before.live, `seed ${seed}`);
  }
});

test("Duda: preview is stored and undo restores the page's SEO", async () => {
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const random = seeded(seed);
    const seo = { no_index: false, title: existing(random) || "", description: existing(random) || "" };
    const page = { uuid: "u1", path: "about", title: "About", seo };
    const adapter = createDudaAdapter({
      request: async (url, init = {}) => {
        if (new URL(url).pathname.endsWith("/pages")) return Response.json({ results: [page] });
        if (init.method === "PATCH") page.seo = json(init).seo;
        return Response.json(structuredClone(page));
      }
    });
    const before = structuredClone(page);
    await roundTrip(adapter, connection({ siteName: "a" }), opsFor(random, ["title", "description"]), {
      stored: (key) => page.seo[key]
    });
    assert.deepEqual(page, before, `seed ${seed}`);
  }
});

test("Headless: a second page's failed write puts the first page back, and an edit after preview stops apply", async () => {
  const site = storyblok({ component: "page", seo: { title: "Old", description: "" } });
  const change = [{ pageUrl: PAGE, key: "title", value: "New" }];
  const preview = await previewFixes(site.adapter, site.connection, change);
  site.state.story.content.seo.title = "Owner's edit";
  const refused = await applyFixes(site.adapter, site.connection, change, { expectedBefore: preview.rows });
  assert.equal(refused.code, "CMS_CHANGED_SINCE_PREVIEW");
  const applied = await applyFixes(site.adapter, site.connection, change);
  site.state.story.content.seo.title = "Second edit";
  const back = await rollbackFixes(site.adapter, site.connection, applied.changes);
  assert.equal(back.changedSince.length, 1);
  assert.equal(site.state.story.content.seo.title, "Second edit");

  const pages = { a: { uuid: "a", path: "a", seo: { title: "A" } }, b: { uuid: "b", path: "b", seo: { title: "B" } } };
  const adapter = createDudaAdapter({
    request: async (url, init = {}) => {
      const id = new URL(url).pathname.split("/").at(-1);
      if (id === "pages") return Response.json({ results: Object.values(pages) });
      if (init.method === "PATCH" && id === "b") return Response.json({ message: "down" }, { status: 500 });
      if (init.method === "PATCH") pages[id].seo = json(init).seo;
      return Response.json(pages[id]);
    }
  });
  const result = await applyFixes(
    adapter,
    connection({ siteName: "a" }),
    ["a", "b"].map((path) => ({ pageUrl: `${SITE}/${path}`, key: "title", value: "New" }))
  );
  assert.equal(result.ok, false);
  assert.equal(result.rolledBack, true);
  assert.equal(pages.a.seo.title, "A");
});

const NEW = [{ pageUrl: PAGE, key: "title", value: "New" }];

/** @description A live page is fixed, the owner starts a draft, and undo may only touch that draft until they publish it. */
async function ownerDrafts({ adapter, connection }, { edit, publish, live, draft }) {
  const applied = await applyFixes(adapter, connection, NEW);
  assert.equal(applied.ok, true, applied.error);
  assert.equal(live(), "New");
  assert.deepEqual(await checkUndo(adapter, connection, applied.changes), { limits: [] });
  edit();
  for (const attempt of [1, 2]) {
    const back = await rollbackFixes(adapter, connection, applied.changes);
    assert.equal(back.ok, false, `attempt ${attempt}`);
    assert.match(back.stillLive[0].reason, /still live.*Publish/);
    assert.equal(draft(), "Old");
    assert.equal(live(), "New");
  }
  publish();
  assert.equal(live(), "Old");
  const done = await rollbackFixes(adapter, connection, applied.changes);
  assert.equal(done.ok, true, JSON.stringify(done));
}

test("Strapi: undo warns while the owner's draft keeps our change live", async () => {
  const site = strapi({ metaTitle: "Old", metaDescription: "d" });
  await ownerDrafts(site, {
    edit: site.editDraft,
    publish: () => (site.state.published = structuredClone(site.state.draft)),
    live: () => site.state.published.seo.metaTitle,
    draft: () => site.state.draft.seo.metaTitle
  });
  assert.equal(site.state.published.title, "Unpublished headline");
});

test("Payload: undo warns while the owner's draft keeps our change live", async () => {
  const site = payload({ id: 1, slug: "about", _status: "published", meta: { title: "Old", description: "d" } });
  await ownerDrafts(site, {
    edit: () => Object.assign(site.state.latest, { _status: "draft", title: "Unpublished headline" }),
    publish: () => (site.state.published = { ...structuredClone(site.state.latest), _status: "published" }),
    live: () => site.state.published.meta.title,
    draft: () => site.state.latest.meta.title
  });
});

test("Storyblok: undo warns while the owner's unpublished changes keep our change live", async () => {
  const site = storyblok({ component: "page", seo: { title: "Old", description: "d" } });
  await ownerDrafts(site, {
    edit: () => (site.state.story.unpublished_changes = true),
    publish: () => {
      site.state.live = structuredClone(site.state.story.content);
      site.state.story.unpublished_changes = false;
    },
    live: () => site.state.live.seo.title,
    draft: () => site.state.story.content.seo.title
  });
});

test("DatoCMS: undo warns while the owner's draft keeps our change live", async () => {
  const site = dato({ en: { title: "Old", description: "d" } }, "published");
  await ownerDrafts(site, {
    edit: () => (site.state.record.meta.status = "updated"),
    publish: () => {
      site.state.live = structuredClone(site.state.record.attributes.seo);
      site.state.record.meta.status = "published";
    },
    live: () => site.state.live.en.title,
    draft: () => site.state.record.attributes.seo.en.title
  });
});

test("DatoCMS: an edit between our read and our write is refused before anything is written", async () => {
  const site = dato({ en: { title: "Old", description: "d" } }, "published");
  const result = await applyFixes(site.adapter, site.connection, NEW, {
    saveSnapshot: () => (site.state.record.meta.current_version = "9")
  });
  assert.equal(result.code, "CMS_CHANGED_SINCE_PREVIEW");
  assert.equal(site.state.record.attributes.seo.en.title, "Old");
  assert.equal(site.state.live.en.title, "Old");
});
