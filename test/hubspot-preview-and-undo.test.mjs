import assert from "node:assert/strict";
import test from "node:test";
import { applyFixes, checkUndo, previewFixes, rollbackFixes } from "../shared/fix-apply/engine.js";
import { createHubSpotAdapter } from "../shared/fix-apply/hubspot.js";

const SITE = "https://acme.example";
const CONNECTION = { id: "c1", siteHost: "acme.example", meta: { portalId: "1" }, credentials: { accessToken: "t" } };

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
const block = (json) =>
  `<!-- seofixkit:json-ld --><script type="application/ld+json">${json}</script><!-- /seofixkit:json-ld -->`;

/** @description HubSpot: a PATCH changes only the properties sent, on pages and on URL redirects. A page PATCH
 * changes the live page and its draft; state.draft holds what the draft has that is not yet published. */
function fakeHubSpot(state) {
  const adapter = createHubSpotAdapter({
    request: async (url, init = {}) => {
      const { pathname, searchParams } = new URL(url);
      const method = init.method || "GET";
      const body = init.body ? JSON.parse(init.body) : null;
      if (state.fail?.(method, pathname)) return Response.json({ message: "boom" }, { status: 500 });
      if (pathname.startsWith("/cms/v3/url-redirects")) {
        const id = pathname.split("/")[4];
        const index = state.redirects.findIndex((each) => each.id === id);
        if (method === "POST") state.redirects.push({ id: "new", ...body });
        if (method === "PATCH") Object.assign(state.redirects[index], body);
        if (method === "DELETE") state.redirects.splice(index, 1);
        return Response.json({ results: state.redirects, paging: {} });
      }
      if (searchParams.has("slug")) {
        const found =
          pathname.endsWith("/site-pages") && state.page?.url.endsWith(encodeURI(`/${searchParams.get("slug")}`));
        return Response.json({ results: found ? [state.page] : [] });
      }
      if (pathname.endsWith("/draft")) return Response.json({ ...state.page, ...state.draft });
      if (method === "PATCH") {
        Object.assign(state.page, body);
        for (const field of Object.keys(body)) delete state.draft?.[field];
      }
      return Response.json(state.page);
    }
  });
  return { adapter };
}

const page = (extra = {}) => ({
  id: "7",
  url: `${SITE}/about`,
  htmlTitle: "About",
  metaDescription: "",
  linkRelCanonicalUrl: "",
  headHtml: "",
  ...extra
});

test("HubSpot: a page with a non-English address is found and gets its title", async () => {
  const state = { page: page({ url: `${SITE}/%C3%BCber-uns` }), redirects: [] };
  const { adapter } = fakeHubSpot(state);
  const applied = await applyFixes(adapter, CONNECTION, [
    { pageUrl: `${SITE}/über-uns`, key: "title", value: "Über uns" }
  ]);
  assert.equal(applied.ok, true, applied.error);
  assert.equal(state.page.htmlTitle, "Über uns");
});

test("HubSpot: undoing a changed redirect keeps the customer's temporary (302) redirect type", async () => {
  const redirect = { id: "5", routePrefix: "/gone", destination: `${SITE}/old`, redirectStyle: 302 };
  const state = { page: null, redirects: [{ ...redirect }] };
  const { adapter } = fakeHubSpot(state);
  const applied = await applyFixes(adapter, CONNECTION, [
    { pageUrl: `${SITE}/gone`, key: "redirect", value: `${SITE}/new` }
  ]);
  assert.equal(applied.ok, true, applied.error);
  assert.equal((await rollbackFixes(adapter, CONNECTION, applied.changes)).ok, true);
  assert.deepEqual(state.redirects, [redirect]);
});

test("HubSpot: a redirect that only matches a query string is left alone", async () => {
  const redirect = { id: "5", routePrefix: "/gone?ref=ad", destination: `${SITE}/ad`, redirectStyle: 301 };
  const state = { page: null, redirects: [{ ...redirect }] };
  const { adapter } = fakeHubSpot(state);
  await applyFixes(adapter, CONNECTION, [{ pageUrl: `${SITE}/gone`, key: "redirect", value: `${SITE}/new` }]);
  assert.deepEqual(state.redirects[0], redirect);
});

test("HubSpot: changing structured data keeps the customer's head code in its place", async () => {
  const headHtml = `<meta name="first">\n${block('{"@type":"WebPage"}')}\n<style>.a::after{content:"$&"}</style>`;
  const state = { page: page({ headHtml }), redirects: [] };
  const { adapter } = fakeHubSpot(state);
  const applied = await applyFixes(adapter, CONNECTION, [
    { pageUrl: `${SITE}/about`, key: "jsonLd", value: '{"@type":"AboutPage"}' }
  ]);
  assert.equal(applied.ok, true, applied.error);
  assert.equal((await rollbackFixes(adapter, CONNECTION, applied.changes)).ok, true);
  assert.equal(state.page.headHtml, headHtml);
});

test("HubSpot: preview, apply and undo round-trip for pages (seeded)", async () => {
  const FIELD = { title: "htmlTitle", description: "metaDescription", canonical: "linkRelCanonicalUrl" };
  for (let seed = 1; seed <= 200; seed += 1) {
    const next = random(seed);
    const maybe = () => pick(next, ["", pick(next, TEXTS)]);
    const head = pick(next, [
      "",
      "<style>.x{}</style>",
      block('{"@type":"WebPage"}') + "\n",
      `<meta a>${block('{"@type":"WebPage"}')}<meta b>`
    ]);
    const state = {
      page: page({
        htmlTitle: maybe(),
        metaDescription: maybe(),
        linkRelCanonicalUrl: pick(next, ["", `${SITE}/about`]),
        headHtml: head,
        language: "de"
      }),
      redirects: []
    };
    let original = structuredClone(state.page);
    const values = {
      title: pick(next, TEXTS),
      description: pick(next, TEXTS),
      canonical: `${SITE}/canonical`,
      jsonLd: JSON.stringify({ "@type": "AboutPage", name: pick(next, [...TEXTS, "</script>"]) })
    };
    const chosen = Object.keys(values).filter(() => next() < 0.5);
    const ops = (chosen.length ? chosen : ["title"]).map((key) => ({
      pageUrl: `${SITE}/about`,
      key,
      value: values[key]
    }));
    const note = `seed ${seed}`;
    const { adapter } = fakeHubSpot(state);
    const preview = await previewFixes(adapter, CONNECTION, ops);
    assert.deepEqual(preview.unsupported, [], note);
    const scenario = pick(next, ["clean", "fails", "edited-before", "edited-after"]);
    if (scenario === "edited-before") {
      state.page.htmlTitle = "Customer edit";
      original = structuredClone(state.page);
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
      assert.equal(applied.rolledBack, true, note);
      assert.deepEqual(state.page, original, note);
      continue;
    }
    assert.equal(applied.ok, true, `${note}: ${applied.error}`);
    for (const change of applied.changes)
      if (FIELD[change.key]) assert.equal(state.page[FIELD[change.key]], change.after, note);
    for (const row of (await previewFixes(adapter, CONNECTION, ops)).rows) assert.equal(row.changed, false, note);
    if (scenario === "edited-after") state.page.htmlTitle = "Customer edit";
    const undone = await rollbackFixes(adapter, CONNECTION, applied.changes);
    const conflict = scenario === "edited-after" && applied.changes.some((change) => change.key === "title");
    assert.equal(undone.changedSince.length, conflict ? 1 : 0, note);
    if (scenario === "edited-after") assert.equal(state.page.htmlTitle, "Customer edit", note);
    else assert.deepEqual(state.page, original, note);
  }
});

const TITLE_OP = { pageUrl: `${SITE}/about`, key: "title", value: "Ours" };

test("HubSpot: undo keeps the customer's unpublished title and says our title is still live", async () => {
  const state = { page: page(), redirects: [] };
  const { adapter } = fakeHubSpot(state);
  const applied = await applyFixes(adapter, CONNECTION, [TITLE_OP]);
  state.draft = { htmlTitle: "Their next title" };
  const undone = await rollbackFixes(adapter, CONNECTION, applied.changes);
  assert.equal(undone.ok, false);
  assert.match(undone.failed[0].error, /unpublished/);
  assert.equal(state.page.htmlTitle, "Ours");
  assert.equal(state.draft.htmlTitle, "Their next title");
  assert.match((await checkUndo(adapter, CONNECTION, applied.changes)).limits[0].reason, /set the .* to "About"/);
  state.page.htmlTitle = "About";
  assert.deepEqual((await checkUndo(adapter, CONNECTION, applied.changes)).limits, []);
});

test("HubSpot: undo restores the live page and leaves unpublished edits to other settings", async () => {
  const state = { page: page(), redirects: [] };
  const { adapter } = fakeHubSpot(state);
  const applied = await applyFixes(adapter, CONNECTION, [TITLE_OP]);
  state.draft = { metaDescription: "Not published yet" };
  assert.equal((await rollbackFixes(adapter, CONNECTION, applied.changes)).ok, true);
  assert.equal(state.page.htmlTitle, "About");
  assert.equal(state.draft.metaDescription, "Not published yet");
});

test("HubSpot: a fix does not overwrite an unpublished edit to the same setting", async () => {
  const state = { page: page(), draft: { htmlTitle: "Their next title" }, redirects: [] };
  const { adapter } = fakeHubSpot(state);
  const applied = await applyFixes(adapter, CONNECTION, [TITLE_OP]);
  assert.equal(applied.ok, false);
  assert.equal(state.page.htmlTitle, "About");
  assert.equal(state.draft.htmlTitle, "Their next title");
});
