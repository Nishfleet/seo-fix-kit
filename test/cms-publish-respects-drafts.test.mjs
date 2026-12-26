import assert from "node:assert/strict";
import test from "node:test";
import { applyFixes, rollbackFixes } from "../shared/fix-apply/engine.js";
import { createDudaAdapter } from "../shared/fix-apply/headless.js";
import { validateOp } from "../shared/fix-apply/ops.js";
import { createWebflowAdapter } from "../shared/fix-apply/webflow.js";
import { buildAutopilotEmail } from "../worker/lib/autopilot-emails.js";

const SITE = "https://acme-widgets.example";
const PAGE = `${SITE}/about`;
const EARLIER = "2026-12-01T10:00:00.000Z";
const LATER = "2026-12-20T10:00:00.000Z";

function fakeWebflow({ lastUpdated, lastPublished }) {
  const page = { id: "p1", publishedPath: "/about", title: "About", seo: { title: "Our title", description: "" } };
  const state = { calls: [], page };
  const adapter = createWebflowAdapter({
    request: async (url, init = {}) => {
      const { pathname } = new URL(url);
      const method = init.method || "GET";
      state.calls.push(`${method} ${pathname}`);
      if (pathname === "/v2/sites/site1" && method === "GET")
        return Response.json({ id: "site1", lastUpdated, lastPublished, customDomains: [{ id: "d1" }] });
      if (pathname === "/v2/sites/site1/publish") return Response.json({ queued: true });
      if (pathname === "/v2/pages/p1") {
        if (method === "PUT") Object.assign(page.seo, JSON.parse(init.body).seo);
        return Response.json(page);
      }
      return Response.json({}, { status: 404 });
    }
  });
  return { adapter, state };
}

function fakeDuda(site) {
  const page = { uuid: "u1", path: "about", title: "About", seo: { title: "Our title", description: "" } };
  const state = { calls: [], page };
  const adapter = createDudaAdapter({
    request: async (url, init = {}) => {
      const { pathname } = new URL(url);
      const method = init.method || "GET";
      state.calls.push(`${method} ${pathname}`);
      const base = "/api/sites/multiscreen/acme";
      if (pathname === base && method === "GET") return Response.json(site);
      if (pathname === `${base}/pages`) return Response.json({ results: [page] });
      if (pathname === `${base}/pages/u1`) {
        if (method === "PATCH") Object.assign(page.seo, JSON.parse(init.body).seo);
        return Response.json(page);
      }
      if (pathname === `${base}/publish`) return Response.json({});
      return Response.json({}, { status: 404 });
    }
  });
  return { adapter, state };
}

const WEBFLOW = { id: "c1", meta: { siteId: "site1" }, credentials: { accessToken: "t" } };
const DUDA = { id: "c2", meta: { siteName: "acme" }, credentials: { user: "u", password: "p" } };
const titleChange = (target) => [{ pageUrl: PAGE, key: "title", before: "Old title", after: "Our title", target }];
const titleOp = () => {
  const checked = validateOp({ pageUrl: PAGE, key: "title", value: "Better title" }, "acme-widgets.example");
  assert.equal(checked.ok, true, checked.error);
  return checked.op;
};
const publishedSite = (overrides = {}) => ({
  publish_status: "PUBLISHED",
  last_published_date: "2026-12-20T10:00:00",
  modification_date: "2026-12-20T10:00:00",
  ...overrides
});

test("undo on Webflow with unpublished Designer changes restores the field and does not publish the site", async () => {
  const { adapter, state } = fakeWebflow({ lastUpdated: LATER, lastPublished: EARLIER });
  const result = await rollbackFixes(adapter, WEBFLOW, titleChange({ id: "p1", kind: "page" }), { publish: true });
  assert.equal(result.ok, false);
  assert.equal(result.stillLive?.length, 1);
  assert.equal(state.page.seo.title, "Old title");
  assert.ok(!state.calls.includes("POST /v2/sites/site1/publish"), "the site is not published");
  assert.match(result.publishHeld, /not published/);
  assert.match(result.publishHeld, /unpublished changes/);
  assert.deepEqual(result.afterApply, { ok: true, published: false, held: true });
});

test("undo on Webflow with nothing else unpublished restores the field and publishes as the change did", async () => {
  const { adapter, state } = fakeWebflow({ lastUpdated: EARLIER, lastPublished: LATER });
  const result = await rollbackFixes(adapter, WEBFLOW, titleChange({ id: "p1", kind: "page" }), { publish: true });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.publishHeld, undefined);
  assert.ok(state.calls.includes("POST /v2/sites/site1/publish"));
});

test("undo never reuses an old confirmation to publish everything", async () => {
  const { adapter, state } = fakeWebflow({ lastUpdated: LATER, lastPublished: EARLIER });
  const result = await rollbackFixes(adapter, WEBFLOW, titleChange({ id: "p1", kind: "page" }), {
    publish: true,
    publishAll: true
  });
  assert.equal(result.ok, false);
  assert.equal(result.stillLive?.length, 1);
  assert.ok(!state.calls.includes("POST /v2/sites/site1/publish"));
  assert.ok(result.publishHeld);
});

test("undo holds publishing when the site can't be checked for unpublished changes", async () => {
  const { adapter, state } = fakeWebflow({ lastUpdated: LATER, lastPublished: EARLIER });
  adapter.precheck = async () => {
    throw new Error("Webflow: HTTP 500");
  };
  const result = await rollbackFixes(adapter, WEBFLOW, titleChange({ id: "p1", kind: "page" }), { publish: true });
  assert.equal(state.page.seo.title, "Old title");
  assert.ok(!state.calls.includes("POST /v2/sites/site1/publish"));
  assert.match(result.publishHeld, /couldn't check/);
});

test("Duda apply with publishing asked does not call /publish when the site has unpublished changes", async () => {
  const { adapter, state } = fakeDuda(publishedSite({ modification_date: "2026-12-21T09:00:00" }));
  const result = await applyFixes(adapter, DUDA, [titleOp()], { publish: true });
  assert.equal(result.ok, false);
  assert.equal(result.status, 409);
  assert.equal(result.code, "DUDA_UNPUBLISHED_CHANGES");
  assert.equal(result.publishHeld, true);
  assert.equal(state.page.seo.title, "Our title", "nothing is written");
  assert.ok(!state.calls.some((call) => call.endsWith("/publish")));
});

test("Duda apply does not publish a site that was never published", async () => {
  const { adapter, state } = fakeDuda(publishedSite({ publish_status: "NOT_PUBLISHED_YET" }));
  const result = await applyFixes(adapter, DUDA, [titleOp()], { publish: true });
  assert.equal(result.code, "DUDA_UNPUBLISHED_CHANGES");
  assert.ok(!state.calls.some((call) => call.endsWith("/publish")));
});

test("Duda apply without publishing asked saves the change and leaves publishing to the customer", async () => {
  const { adapter, state } = fakeDuda(publishedSite({ modification_date: "2026-12-21T09:00:00" }));
  const result = await applyFixes(adapter, DUDA, [titleOp()]);
  assert.equal(result.ok, true, result.error);
  assert.equal(state.page.seo.title, "Better title");
  assert.deepEqual(result.afterApply, { ok: true, published: false });
  assert.ok(!state.calls.some((call) => call.endsWith("/publish")));
});

test("Duda apply publishes a site with nothing else unpublished, or when the owner confirms publishing everything", async () => {
  const clean = fakeDuda(publishedSite());
  assert.equal((await applyFixes(clean.adapter, DUDA, [titleOp()], { publish: true })).ok, true);
  assert.ok(clean.state.calls.includes("POST /api/sites/multiscreen/acme/publish"));

  const confirmed = fakeDuda(publishedSite({ modification_date: "2026-12-21T09:00:00" }));
  const result = await applyFixes(confirmed.adapter, DUDA, [titleOp()], { publish: true, publishAll: true });
  assert.equal(result.ok, true, result.error);
  assert.ok(confirmed.state.calls.includes("POST /api/sites/multiscreen/acme/publish"));
});

test("Duda undo with unpublished changes restores the field without publishing", async () => {
  const { adapter, state } = fakeDuda(publishedSite({ modification_date: "2026-12-21T09:00:00" }));
  const result = await rollbackFixes(adapter, DUDA, titleChange({ id: "u1", kind: "page" }), { publish: true });
  assert.equal(result.ok, false);
  assert.equal(result.stillLive?.length, 1);
  assert.equal(state.page.seo.title, "Old title");
  assert.ok(!state.calls.some((call) => call.endsWith("/publish")));
  assert.match(result.publishHeld, /Undone in Duda, but not published/);
});

test("Autopilot's email says when an undo was left unpublished to protect the site's drafts", () => {
  const mail = buildAutopilotEmail(
    {
      site: "acme.example",
      applied: 2,
      kept: 1,
      rolledBack: 1,
      detail: { kept: [], rolledBack: [], publishHeld: "Undone in Webflow, but not published" },
      reportUrl: "https://x/r"
    },
    { unsubscribeUrl: "https://x/u" }
  );
  assert.match(mail.text, /didn't publish them, because the site has other unpublished changes/);
});

test("Duda undo of an unpublished change says the site may need publishing", async () => {
  const { adapter } = fakeDuda(publishedSite());
  const result = await rollbackFixes(adapter, DUDA, titleChange({ id: "u1", kind: "page" }));
  assert.equal(result.ok, false);
  assert.match(result.stillLive?.[0].reason || "", /publish the site in Duda/);
});

test("Duda undo of an unpublished change is complete when the site wasn't published since", async () => {
  const { adapter } = fakeDuda(publishedSite());
  const changes = titleChange({ id: "u1", kind: "page", sitePublishedAt: "2026-12-20T10:00:00" });
  const result = await rollbackFixes(adapter, DUDA, changes);
  assert.equal(result.ok, true, result.error);
});
