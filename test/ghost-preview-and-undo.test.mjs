import assert from "node:assert/strict";
import test from "node:test";
import { applyFixes, rollbackFixes } from "../shared/fix-apply/engine.js";
import { createGhostAdapter } from "../shared/fix-apply/ghost.js";
import { jsonLdFromHead } from "../shared/fix-apply/head-html.js";
import { existing, roundTrip, seeded, SITE, words } from "./support/preview-and-undo-kit.mjs";

const PAGE = `${SITE}/about/`;
const HERO = `${SITE}/content/images/hero.jpg`;
const FIELDS = {
  title: "meta_title",
  description: "meta_description",
  "og:title": "og_title",
  "og:description": "og_description",
  [`alt:${HERO}`]: "feature_image_alt"
};
const connection = {
  id: "k3-ghost",
  siteHost: "acme.com",
  meta: { adminUrl: "https://acme.ghost.io" },
  credentials: { adminKey: `${"a".repeat(24)}:${"b".repeat(64)}` }
};

/** @description A post behind the Admin API, with its updated_at collision check. */
function ghost(post, { failWrite = false } = {}) {
  const state = { post };
  let clock = 0;
  const adapter = createGhostAdapter({
    request: async (url, init = {}) => {
      if (init.method === "PUT") {
        const [update] = JSON.parse(init.body).posts;
        if (update.updated_at !== state.post.updated_at)
          return Response.json({ errors: [{ message: "Saving failed!" }] }, { status: 409 });
        if (failWrite) return Response.json({ errors: [{ message: "Validation failed" }] }, { status: 422 });
        Object.assign(state.post, update, { updated_at: `2026-12-02T00:00:0${(clock += 1) % 10}.000Z` });
      }
      return new URL(url).pathname.includes("/pages/")
        ? Response.json({ errors: [] }, { status: 404 })
        : Response.json({ posts: [structuredClone(state.post)] });
    }
  });
  return { adapter, state };
}

function makePost(random) {
  const post = {
    id: "p1",
    slug: "about",
    title: words(random),
    status: random.pick(["draft", "published", "scheduled"]),
    lexical: JSON.stringify({ root: { children: [{ text: words(random) }] } }),
    feature_image: HERO,
    updated_at: "2026-12-01T00:00:00.000Z",
    codeinjection_head: random.pick([null, `<meta name="x" content="${words(random).replace(/["<>]/g, "")}">\n`])
  };
  for (const name of Object.values(FIELDS)) post[name] = existing(random) || null;
  return post;
}

const without = (post) => ({ ...post, updated_at: "" });

test("Ghost: preview is what gets stored and undo puts the post back exactly, for random posts", async () => {
  for (let seed = 1; seed <= 150; seed += 1) {
    const random = seeded(seed);
    const { adapter, state } = ghost(makePost(random));
    const before = structuredClone(state.post);
    const ops = [...Object.keys(FIELDS), "jsonLd"].map((key) => ({
      pageUrl: PAGE,
      key,
      value: key === "jsonLd" ? JSON.stringify({ "@type": "WebPage", name: words(random) }) : words(random)
    }));
    await roundTrip(adapter, connection, ops, {
      stored: (key) => (key === "jsonLd" ? jsonLdFromHead(state.post.codeinjection_head) : state.post[FIELDS[key]])
    });
    assert.deepEqual(without(state.post), without(before), `seed ${seed}`);
  }
});

test("Ghost: undo leaves the owner's code where it was when they added some above our block", async () => {
  const { adapter, state } = ghost(makePost(seeded(1)));
  const op = (name) => [{ pageUrl: PAGE, key: "jsonLd", value: JSON.stringify({ "@type": "Thing", name }) }];
  assert.equal((await applyFixes(adapter, connection, op("first $&"))).ok, true);
  state.post.codeinjection_head = `<meta name="above">\n${state.post.codeinjection_head}`;
  const before = state.post.codeinjection_head;
  const second = await applyFixes(adapter, connection, op("second $1"));
  assert.equal(second.ok, true, second.error);
  assert.equal(jsonLdFromHead(state.post.codeinjection_head), second.changes[0].after);
  await rollbackFixes(adapter, connection, second.changes);
  assert.equal(state.post.codeinjection_head, before);
});

test("Ghost: swapping the feature image after a fix does not block undo of the title", async () => {
  const { adapter, state } = ghost({ ...makePost(seeded(1)), meta_title: "Old", feature_image_alt: "Old alt" });
  const applied = await applyFixes(adapter, connection, [
    { pageUrl: PAGE, key: "title", value: "New" },
    { pageUrl: PAGE, key: `alt:${HERO}`, value: "New alt" }
  ]);
  assert.equal(applied.ok, true, applied.error);
  state.post.feature_image = `${SITE}/content/images/other.jpg`;
  state.post.feature_image_alt = "Other image";
  const back = await rollbackFixes(adapter, connection, applied.changes);
  assert.equal(state.post.meta_title, "Old");
  assert.equal(state.post.feature_image_alt, "Other image", "the new image's alt text is not overwritten");
  assert.deepEqual(
    back.changedSince.map((change) => change.key),
    [`alt:${HERO}`]
  );
});

test("Ghost: a refused write leaves the post as it was", async () => {
  const { adapter, state } = ghost(makePost(seeded(5)), { failWrite: true });
  const before = structuredClone(state.post);
  const result = await applyFixes(adapter, connection, [{ pageUrl: PAGE, key: "title", value: "New" }]);
  assert.equal(result.ok, false);
  assert.deepEqual(state.post, before);
});

test("Ghost: an edit between our read and our write is refused before anything is written", async () => {
  const { adapter, state } = ghost({ ...makePost(seeded(1)), meta_title: "Old" });
  const result = await applyFixes(adapter, connection, [{ pageUrl: PAGE, key: "title", value: "New" }], {
    saveSnapshot: () => Object.assign(state.post, { title: "Just now", updated_at: "2026-12-03T00:00:00.000Z" })
  });
  assert.equal(result.code, "CMS_CHANGED_SINCE_PREVIEW");
  assert.equal(state.post.meta_title, "Old");
  assert.equal(state.post.title, "Just now");
});
