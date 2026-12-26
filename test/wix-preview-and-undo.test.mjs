import assert from "node:assert/strict";
import test from "node:test";
import { applyFixes, checkUndo, previewFixes, rollbackFixes } from "../shared/fix-apply/engine.js";
import { createWixAdapter } from "../shared/fix-apply/wix.js";

const SITE = "https://acme.example";
const CONNECTION = { id: "c1", siteHost: "acme.example", meta: {}, credentials: { accessToken: "t" } };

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
const title = (children, flags = { custom: false, disabled: false }) => ({ type: "title", children, ...flags });
const description = (content, flags = { custom: false, disabled: false }) => ({
  type: "meta",
  props: { name: "description", content },
  ...flags
});

/** @description Wix: a draft post PATCH changes only the draft, publishing pushes the whole draft, V3 products need a revision. */
function fakeWix(state) {
  const calls = [];
  const adapter = createWixAdapter({
    request: async (url, init = {}) => {
      const { pathname } = new URL(url);
      const method = init.method || "GET";
      const body = init.body ? JSON.parse(init.body) : null;
      calls.push(`${method} ${pathname}`);
      if (state.fail?.(method, pathname)) return Response.json({ message: "boom" }, { status: 500 });
      if (pathname === "/stores/v3/provision/version") return Response.json({ catalogVersion: "V3_CATALOG" });
      if (pathname === "/stores/v3/products/query") return Response.json({ products: [state.product] });
      if (pathname === "/stores/v3/products/p1") {
        if (method === "PATCH") {
          state.beforePatch?.();
          if (body.product.revision !== state.product.revision)
            return Response.json({ message: "stale revision" }, { status: 409 });
          state.product.seoData = body.product.seoData;
          state.product.revision = String(Number(state.product.revision) + 1);
        }
        return Response.json({ product: state.product });
      }
      if (pathname.startsWith("/blog/v3/posts/slugs/")) return Response.json({ post: { id: "b1", title: "Post" } });
      if (pathname === "/blog/v3/posts/b1")
        return state.live
          ? Response.json({ post: state.live })
          : Response.json({ message: "Not found" }, { status: 404 });
      if (pathname === "/blog/v3/draft-posts/b1") {
        if (method === "PATCH") {
          state.draft.seoData = body.draftPost.seoData;
          state.draft.hasUnpublishedChanges = true;
        }
        return Response.json({ draftPost: state.draft });
      }
      if (pathname === "/blog/v3/draft-posts/b1/publish") {
        state.live = structuredClone({ seoData: state.draft.seoData, content: state.draft.content });
        state.draft.hasUnpublishedChanges = false;
        return Response.json({ postId: "b1" });
      }
      return Response.json({ message: "Not found" }, { status: 404 });
    }
  });
  return { adapter, calls };
}

const blog = (tags, extra = {}) => {
  const seoData = { tags, settings: { preventAutoRedirect: true } };
  return {
    draft: { id: "b1", content: "Published text", seoData, hasUnpublishedChanges: false, ...extra },
    live: structuredClone({ seoData, content: "Published text" })
  };
};
const POST = `${SITE}/post/hello`;

test("Wix: a post with unpublished edits is never published by a fix", async () => {
  const state = blog([], { content: "Half-written paragraph", hasUnpublishedChanges: true });
  const { adapter, calls } = fakeWix(state);
  const applied = await applyFixes(adapter, CONNECTION, [{ pageUrl: POST, key: "title", value: "New" }]);
  assert.equal(applied.ok, false);
  assert.match(applied.error, /unpublished/);
  assert.equal(state.live.content, "Published text");
  assert.ok(!calls.some((call) => call.startsWith("PATCH") || call.endsWith("/publish")));
});

test("Wix: undo does not publish edits the customer made after the fix", async () => {
  const state = blog([title("Old")]);
  const { adapter } = fakeWix(state);
  const applied = await applyFixes(adapter, CONNECTION, [{ pageUrl: POST, key: "title", value: "New" }]);
  assert.equal(applied.ok, true, applied.error);
  Object.assign(state.draft, { content: "Half-written paragraph", hasUnpublishedChanges: true });
  const undone = await rollbackFixes(adapter, CONNECTION, applied.changes);
  assert.equal(undone.ok, false);
  assert.match(undone.stillLive[0].reason, /still live.*publish/);
  assert.equal(state.live.content, "Published text");
  assert.equal(state.live.seoData.tags[0].children, "New");
  assert.equal(state.draft.seoData.tags[0].children, "Old");
  assert.equal(state.draft.content, "Half-written paragraph");
  assert.equal((await checkUndo(adapter, CONNECTION, applied.changes)).limits.length, 1);
  state.live = structuredClone({ seoData: state.draft.seoData, content: state.draft.content });
  assert.deepEqual((await checkUndo(adapter, CONNECTION, applied.changes)).limits, []);
});

test("Wix: undo does not republish a post the customer has since unpublished", async () => {
  const state = blog([title("Old")]);
  const { adapter } = fakeWix(state);
  const applied = await applyFixes(adapter, CONNECTION, [{ pageUrl: POST, key: "title", value: "New" }]);
  state.draft.status = "UNPUBLISHED";
  state.live = null;
  const undone = await rollbackFixes(adapter, CONNECTION, applied.changes);
  assert.equal(undone.ok, true, JSON.stringify(undone));
  assert.equal(state.live, null);
  assert.equal(state.draft.seoData.tags[0].children, "Old");
});

test("Wix: a product changed between the read and the write is left as it is", async () => {
  const state = { product: { id: "p1", name: "Widget", revision: "1", seoData: { tags: [title("Old")] } } };
  state.beforePatch = () => (state.product.revision = "2");
  const { adapter } = fakeWix(state);
  const applied = await applyFixes(adapter, CONNECTION, [
    { pageUrl: `${SITE}/product-page/widget`, key: "title", value: "New" }
  ]);
  assert.equal(applied.code, "CMS_CHANGED_SINCE_PREVIEW", applied.error);
  assert.equal(state.product.seoData.tags[0].children, "Old");
});

test("Wix: when publishing a post fails, the draft gets its old SEO back", async () => {
  const state = blog([title("Old")]);
  const original = structuredClone(state.draft.seoData);
  const { adapter } = fakeWix(state);
  state.fail = (method, pathname) => pathname.endsWith("/publish");
  const applied = await applyFixes(adapter, CONNECTION, [{ pageUrl: POST, key: "title", value: "New" }]);
  assert.equal(applied.ok, false);
  assert.equal(applied.rolledBack, true, JSON.stringify(applied.restoreErrors));
  assert.deepEqual(state.draft.seoData, original);
});

test("Wix: apply and undo keep each tag's own flags, order and empty value, and leave switched-off tags alone", async () => {
  for (const tags of [
    [title("Old"), { type: "meta", props: { name: "robots", content: "noindex" } }, description("Why")],
    [title(""), description("", { custom: true, disabled: false })],
    [title("Switched off", { custom: true, disabled: true })]
  ]) {
    const state = blog(structuredClone(tags));
    const { adapter } = fakeWix(state);
    const ops = ["title", "description"].map((key) => ({ pageUrl: POST, key, value: `New ${key}` }));
    const applied = await applyFixes(adapter, CONNECTION, ops);
    assert.equal(applied.ok, true, applied.error);
    assert.equal((await rollbackFixes(adapter, CONNECTION, applied.changes)).ok, true);
    assert.deepEqual(state.draft.seoData.tags, tags);
  }
});

test("Wix: preview, apply and undo round-trip for posts and products (seeded)", async () => {
  for (let seed = 1; seed <= 150; seed += 1) {
    const next = random(seed);
    const flags = () => ({ custom: next() < 0.5, disabled: next() < 0.2 });
    const tags = [
      ...(next() < 0.3 ? [] : [title(pick(next, ["", ...TEXTS]), flags())]),
      { type: "meta", props: { name: "robots", content: "index" }, custom: true },
      ...(next() < 0.3 ? [] : [description(pick(next, ["", ...TEXTS]), flags())])
    ];
    const kind = pick(next, ["post", "product"]);
    const state = {
      ...blog(structuredClone(tags)),
      product: { id: "p1", name: "Widget", revision: "1", seoData: { tags: structuredClone(tags) } }
    };
    const holder = () => (kind === "post" ? state.draft : state.product);
    let original = structuredClone(holder().seoData);
    const pageUrl = kind === "post" ? POST : `${SITE}/product-page/widget`;
    const chosen = ["title", "description"].filter(() => next() < 0.6);
    const ops = (chosen.length ? chosen : ["title"]).map((key) => ({ pageUrl, key, value: pick(next, TEXTS) }));
    const note = `seed ${seed} ${kind}`;
    const { adapter } = fakeWix(state);
    const preview = await previewFixes(adapter, CONNECTION, ops);
    assert.deepEqual(preview.unsupported, [], note);
    const scenario = pick(next, ["clean", "fails", "edited-before", "edited-after"]);
    const edit = () => {
      const current = holder().seoData.tags.find((tag) => tag.type === "title" && !tag.disabled);
      if (current) current.children = "Customer edit";
      else holder().seoData.tags.push(title("Customer edit"));
    };
    if (scenario === "edited-before") {
      edit();
      original = structuredClone(holder().seoData);
    }
    if (scenario === "fails") {
      let failed = false;
      state.fail = (method) => method === "PATCH" && !failed && (failed = true);
    }
    const applied = await applyFixes(adapter, CONNECTION, ops, { expectedBefore: preview.rows });
    state.fail = null;
    const touchesTitle = ops.some((op) => op.key === "title");
    if (scenario === "edited-before" && touchesTitle) {
      assert.equal(applied.code, "CMS_CHANGED_SINCE_PREVIEW", note);
      continue;
    }
    if (scenario === "fails" && preview.rows.some((row) => row.changed)) {
      assert.equal(applied.ok, false, note);
      assert.deepEqual(holder().seoData, original, note);
      continue;
    }
    assert.equal(applied.ok, true, `${note}: ${applied.error}`);
    for (const row of (await previewFixes(adapter, CONNECTION, ops)).rows) assert.equal(row.before, row.after, note);
    if (scenario === "edited-after") edit();
    const undone = await rollbackFixes(adapter, CONNECTION, applied.changes);
    const conflict = scenario === "edited-after" && applied.changes.some((change) => change.key === "title");
    assert.equal(undone.changedSince.length, conflict ? 1 : 0, note);
    if (conflict)
      assert.ok(
        holder().seoData.tags.some((tag) => tag.children === "Customer edit"),
        note
      );
    else if (scenario !== "edited-after") assert.deepEqual(holder().seoData, original, note);
  }
});
