import assert from "node:assert/strict";
import test from "node:test";
import { applyFixes, checkUndo, previewFixes, rollbackFixes } from "../shared/fix-apply/engine.js";
import { createWebflowAdapter } from "../shared/fix-apply/webflow.js";

const SITE = "https://acme.example";
const CONNECTION = { id: "c1", siteHost: "acme.example", meta: { siteId: "s1" }, credentials: { accessToken: "t" } };
const IMAGE = "https://cdn.example/a/hero.png";
const TWIN = "https://cdn.example/b/hero.png";
const T0 = "2026-12-01T10:00:00.000Z";
const T1 = "2026-12-20T10:00:00.000Z";

/** @description A seeded generator, so a failure repeats. */
const random = (seed) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = (next, list) => list[Math.floor(next() * list.length)];
const TEXTS = [
  "Widgets",
  "À propos – “Ünïcode” & more",
  "出荷は無料です",
  'Tom\'s "best" &amp; &#39;quoted&#39;',
  "$& $1 costs $$",
  "Long ".repeat(40).trim()
];

/** @description
 * Webflow as the Data API behaves here: page metadata is updated field by field, a secondary locale
 * inherits what it has not set, and an item PATCH merges fieldData and takes isDraft false when omitted.
 * Writes change the staged copy; only publishing changes what visitors get (state.live, state.livePage).
 */
function fakeWebflow(state) {
  const calls = [];
  let clock = Date.parse(T1);
  const tick = () => new Date((clock += 5000)).toISOString();
  const site = (state.site ||= { lastUpdated: T0, lastPublished: T1 });
  state.live ??= state.item?.lastPublished ? structuredClone(state.item) : null;
  state.livePage ??= structuredClone(state.page);
  const adapter = createWebflowAdapter({
    request: async (url, init = {}) => {
      const { pathname, searchParams } = new URL(url);
      const method = init.method || "GET";
      const body = init.body ? JSON.parse(init.body) : null;
      calls.push({ method, pathname, body });
      if (state.fail?.(method, pathname)) return Response.json({ message: "boom" }, { status: 500 });
      if (pathname === "/v2/sites/s1/pages")
        return Response.json({ pages: [{ id: "p1", publishedPath: "/about", title: "About" }] });
      if (pathname === "/v2/sites/s1/publish") {
        site.lastPublished = site.lastUpdated = tick();
        state.livePage = structuredClone(state.page);
        return Response.json({});
      }
      if (pathname === "/v2/sites/s1")
        return Response.json({
          ...site,
          locales: { secondary: [{ id: "fr", subdirectory: "fr", tag: "fr" }] }
        });
      if (pathname === "/v2/sites/s1/collections") return Response.json({ collections: [{ id: "c", slug: "post" }] });
      if (pathname === "/v2/collections/c")
        return Response.json({
          fields: [
            { slug: "seo-title", type: "PlainText" },
            { slug: "meta-description", type: "PlainText" },
            { slug: "gallery", type: "MultiImage" }
          ]
        });
      if (pathname === "/v2/collections/c/items") return Response.json({ items: [state.item] });
      if (pathname === "/v2/collections/c/items/publish") {
        Object.assign(state.item, { isDraft: false, lastPublished: state.item.lastUpdated });
        state.live = structuredClone(state.item);
        return Response.json({});
      }
      if (pathname === "/v2/collections/c/items/i1/live")
        return state.live ? Response.json(state.live) : Response.json({ message: "Not published" }, { status: 404 });
      if (pathname === "/v2/collections/c/items/i1") {
        if (method === "PATCH") {
          Object.assign(state.item.fieldData, body.fieldData);
          state.item.isDraft = body.isDraft ?? false;
          state.item.lastUpdated = tick();
        }
        return Response.json(state.item);
      }
      if (pathname === "/v2/pages/p1") {
        const locale = searchParams.get("localeId");
        const own = locale ? state.fr : state.page;
        if (method === "PUT") {
          for (const group of ["seo", "openGraph"]) if (body[group]) Object.assign((own[group] ||= {}), body[group]);
          site.lastUpdated = tick();
          return Response.json(own);
        }
        return Response.json({
          id: "p1",
          seo: { ...state.page.seo, ...own.seo },
          openGraph: { ...state.page.openGraph, ...own.openGraph }
        });
      }
      return Response.json({ message: "Not found" }, { status: 404 });
    }
  });
  return { adapter, calls };
}

const emptyPage = () => ({
  seo: { title: "", description: "" },
  openGraph: { title: "", titleCopied: true, description: "", descriptionCopied: true }
});
const publishedItem = (fieldData = {}) => ({
  id: "i1",
  isDraft: false,
  isArchived: false,
  lastUpdated: T0,
  lastPublished: T0,
  fieldData: { name: "Post", slug: "hello", ...fieldData }
});

/** @description Stored values, where a key that was never there and one set to null read the same to Webflow. */
const stored = (value) => JSON.parse(JSON.stringify(value, (key, each) => (each === null ? undefined : each)));

test("Webflow: a French fix leaves the fields that inherit from the main language inheriting", async () => {
  const state = { page: emptyPage(), fr: { seo: {}, openGraph: {} } };
  state.page.seo = { title: "About", description: "Who we are" };
  const { adapter } = fakeWebflow(state);
  const applied = await applyFixes(adapter, CONNECTION, [
    { pageUrl: `${SITE}/fr/about`, key: "title", value: "À propos" }
  ]);
  assert.equal(applied.ok, true, applied.error);
  assert.deepEqual(state.fr.openGraph, {}, "social fields still follow the main language");
});

test("Webflow: undo leaves an empty social title empty instead of switching on copying", async () => {
  const state = { page: emptyPage() };
  state.page.openGraph.titleCopied = false;
  const original = structuredClone(state.page);
  const { adapter } = fakeWebflow(state);
  const applied = await applyFixes(adapter, CONNECTION, [
    { pageUrl: `${SITE}/about`, key: "og:title", value: "Social" }
  ]);
  assert.equal(applied.ok, true, applied.error);
  assert.equal((await rollbackFixes(adapter, CONNECTION, applied.changes)).ok, true);
  assert.deepEqual(state.page, original);
});

test("Webflow: a fix to a draft CMS item leaves it a draft", async () => {
  const state = { item: { ...publishedItem(), isDraft: true, lastPublished: null } };
  const { adapter } = fakeWebflow(state);
  const applied = await applyFixes(adapter, CONNECTION, [{ pageUrl: `${SITE}/post/hello`, key: "title", value: "T" }]);
  assert.equal(applied.ok, true, applied.error);
  assert.equal(state.item.isDraft, true);
});

test("Webflow: publishing is held for a CMS item with the customer's own unpublished edits or a draft", async () => {
  for (const pending of [{ lastUpdated: T1 }, { isDraft: true }, { lastPublished: null }]) {
    const state = { item: { ...publishedItem(), ...pending } };
    const { adapter, calls } = fakeWebflow(state);
    const op = { pageUrl: `${SITE}/post/hello`, key: "title", value: "T" };
    const applied = await applyFixes(adapter, CONNECTION, [op], { publish: true });
    assert.equal(applied.code, "WEBFLOW_UNPUBLISHED_CHANGES", JSON.stringify(pending));
    assert.ok(!calls.some((call) => call.method !== "GET"), "nothing is written or published");
  }
});

test("Webflow: undo does not publish a CMS item the customer edited after the fix", async () => {
  const state = { item: publishedItem() };
  const { adapter, calls } = fakeWebflow(state);
  const op = { pageUrl: `${SITE}/post/hello`, key: "title", value: "T" };
  const applied = await applyFixes(adapter, CONNECTION, [op], { publish: true });
  assert.equal(applied.ok, true, applied.error);
  state.item.fieldData.name = "Customer's unfinished rename";
  state.item.lastUpdated = "2026-12-25T10:00:00.000Z";
  const before = calls.length;
  const undone = await rollbackFixes(adapter, CONNECTION, applied.changes, { publish: true });
  assert.equal(undone.ok, false);
  assert.match(undone.stillLive[0].reason, /still live/);
  assert.ok(undone.publishHeld);
  assert.ok(!calls.slice(before).some((call) => call.pathname.endsWith("/publish")));
});

test("Webflow: alt text goes on the exact image, and undo puts back a missing alt as missing", async () => {
  for (const alt of [null, ""]) {
    const state = {
      item: publishedItem({
        gallery: [
          { fileId: "1", url: IMAGE, alt: "Other picture" },
          { fileId: "2", url: TWIN, alt }
        ]
      })
    };
    const original = structuredClone(state.item.fieldData);
    const { adapter } = fakeWebflow(state);
    const op = { pageUrl: `${SITE}/post/hello`, key: `alt:${TWIN}`, value: "A widget" };
    const applied = await applyFixes(adapter, CONNECTION, [op]);
    assert.equal(applied.ok, true, applied.error);
    assert.equal(state.item.fieldData.gallery[1].alt, "A widget");
    assert.equal(state.item.fieldData.gallery[0].alt, "Other picture");
    assert.equal((await rollbackFixes(adapter, CONNECTION, applied.changes)).ok, true);
    assert.deepEqual(state.item.fieldData, original);
  }
});

test("Webflow: preview, apply and undo round-trip for any page state (seeded)", async () => {
  for (let seed = 1; seed <= 150; seed += 1) {
    const next = random(seed);
    const maybe = () => pick(next, ["", pick(next, TEXTS)]);
    const flag = () => next() < 0.5;
    const openGraph = () => {
      const titleCopied = flag();
      const descriptionCopied = flag();
      return {
        title: titleCopied ? "" : maybe(),
        titleCopied,
        description: descriptionCopied ? "" : maybe(),
        descriptionCopied
      };
    };
    const kind = pick(next, ["static", "locale", "cms"]);
    const state = {
      page: { seo: { title: maybe(), description: maybe() }, openGraph: openGraph() },
      fr: { seo: next() < 0.5 ? {} : { title: maybe() }, openGraph: {} },
      item: publishedItem(
        Object.fromEntries(
          ["seo-title", "meta-description"].flatMap((slug) =>
            next() < 0.3 ? [] : [[slug, pick(next, [null, "", pick(next, TEXTS)])]]
          )
        )
      )
    };
    const keys = kind === "cms" ? ["title", "description"] : ["title", "description", "og:title", "og:description"];
    const pageUrl = `${SITE}${{ static: "/about", locale: "/fr/about", cms: "/post/hello" }[kind]}`;
    const chosen = keys.filter(flag);
    const ops = (chosen.length ? chosen : ["title"]).map((key) => ({ pageUrl, key, value: pick(next, TEXTS) }));
    const view = () =>
      stored({
        page: state.page,
        fr: {
          seo: { ...state.page.seo, ...state.fr.seo },
          openGraph: { ...state.page.openGraph, ...state.fr.openGraph }
        },
        fields: state.item.fieldData
      });
    let original = view();
    const { adapter } = fakeWebflow(state);
    const note = `seed ${seed} ${kind}`;

    const preview = await previewFixes(adapter, CONNECTION, ops);
    assert.deepEqual(preview.unsupported, [], note);
    const rows = preview.rows.filter((row) => row.changed);

    let writes = 0;
    const scenario = pick(next, ["clean", "fails", "edited-before", "edited-after"]);
    const editTitle = () => {
      if (kind === "cms") state.item.fieldData["seo-title"] = "Customer edit";
      else (kind === "locale" ? state.fr : state.page).seo.title = "Customer edit";
    };
    if (scenario === "fails") state.fail = (method) => method !== "GET" && writes++ === 0;
    if (scenario === "edited-before") {
      editTitle();
      original = view();
    }
    const applied = await applyFixes(adapter, CONNECTION, ops, { expectedBefore: preview.rows });
    state.fail = null;
    if (scenario === "edited-before" && ops.some((op) => op.key === "title")) {
      assert.equal(applied.code, "CMS_CHANGED_SINCE_PREVIEW", note);
      continue;
    }
    if (scenario === "fails" && rows.length) {
      assert.equal(applied.rolledBack, true, note);
      assert.deepEqual(view(), original, note);
      continue;
    }
    assert.equal(applied.ok, true, `${note}: ${applied.error}`);
    for (const change of applied.changes)
      assert.equal(change.after, preview.rows.find((row) => row.key === change.key).after, note);
    const read = await previewFixes(adapter, CONNECTION, ops);
    for (const row of read.rows) assert.equal(row.before, row.after, `${note}: the preview is what is stored`);

    if (scenario === "edited-after") editTitle();
    const edited = view();
    const undone = await rollbackFixes(adapter, CONNECTION, applied.changes);
    const conflict = scenario === "edited-after" && applied.changes.some((change) => change.key === "title");
    assert.equal(undone.changedSince.length, conflict ? 1 : 0, note);
    if (conflict) {
      const title = (data) =>
        kind === "cms" ? data.fields["seo-title"] : data[kind === "locale" ? "fr" : "page"].seo.title;
      assert.equal(title(view()), title(edited), `${note}: the customer's edit stays`);
    } else if (scenario !== "edited-after") assert.deepEqual(view(), original, note);
  }
});

const ITEM_OP = { pageUrl: `${SITE}/post/hello`, key: "title", value: "Ours" };
const PAGE_OP = { pageUrl: `${SITE}/about`, key: "title", value: "Ours" };
const publishSite = (adapter) => adapter.afterApply(CONNECTION, [], { publish: true, rollback: true });

test("Webflow: undo of a CMS item with later unpublished edits warns until the live item loses our value", async () => {
  const state = { item: publishedItem({ "seo-title": "Old" }) };
  const { adapter } = fakeWebflow(state);
  const applied = await applyFixes(adapter, CONNECTION, [ITEM_OP], { publish: true });
  assert.equal(state.live.fieldData["seo-title"], "Ours");
  state.item.fieldData.name = "Unfinished rename";
  state.item.lastUpdated = "2026-12-25T10:00:00.000Z";
  const undone = await rollbackFixes(adapter, CONNECTION, applied.changes, { publish: true });
  assert.equal(undone.ok, false);
  assert.equal(state.item.fieldData["seo-title"], "Old");
  assert.equal(state.item.fieldData.name, "Unfinished rename");
  assert.equal(state.live.fieldData["seo-title"], "Ours");
  assert.equal((await checkUndo(adapter, CONNECTION, applied.changes)).limits.length, 1);
  state.live = structuredClone(state.item);
  assert.deepEqual((await checkUndo(adapter, CONNECTION, applied.changes)).limits, []);
});

test("Webflow: an unpublished fix warns of nothing, unless the customer then published it", async () => {
  for (const op of [ITEM_OP, PAGE_OP]) {
    for (const published of [false, true]) {
      const state = { page: emptyPage(), item: publishedItem({ "seo-title": "Old" }) };
      const { adapter } = fakeWebflow(state);
      const applied = await applyFixes(adapter, CONNECTION, [op]);
      assert.equal(applied.ok, true, applied.error);
      if (published) {
        if (op === ITEM_OP) state.live = structuredClone(state.item);
        else await publishSite(adapter);
      }
      const undone = await rollbackFixes(adapter, CONNECTION, applied.changes);
      assert.equal(Boolean(undone.stillLive), published, `${op.pageUrl} ${published}`);
    }
  }
});

test("Webflow: undo of a published page fix restores the live page, or says it could not", async () => {
  for (const edited of [false, true]) {
    const state = { page: emptyPage() };
    const { adapter } = fakeWebflow(state);
    const applied = await applyFixes(adapter, CONNECTION, [PAGE_OP], { publish: true });
    assert.equal(state.livePage.seo.title, "Ours");
    if (edited) state.site.lastUpdated = "2027-01-01T00:00:00.000Z";
    const undone = await rollbackFixes(adapter, CONNECTION, applied.changes, { publish: true });
    assert.equal(undone.ok, !edited, JSON.stringify(undone));
    assert.equal(state.livePage.seo.title, edited ? "Ours" : "");
    assert.equal((await checkUndo(adapter, CONNECTION, applied.changes)).limits.length, edited ? 1 : 0);
  }
});

test("Webflow: a change saved without a note of its publishing is not reported live when undo will publish", async () => {
  for (const op of [ITEM_OP, PAGE_OP]) {
    const state = { page: emptyPage(), item: publishedItem({ "seo-title": "Old" }) };
    const { adapter } = fakeWebflow(state);
    const applied = await applyFixes(adapter, CONNECTION, [op], { publish: true });
    const saved = JSON.parse(JSON.stringify(applied.changes));
    delete saved[0].target.published;
    const undone = await rollbackFixes(adapter, CONNECTION, saved, { publish: true });
    assert.equal(undone.ok, true, JSON.stringify(undone));
    assert.equal(
      op === ITEM_OP ? state.live.fieldData["seo-title"] : state.livePage.seo.title,
      op === ITEM_OP ? "Old" : ""
    );
  }
});
