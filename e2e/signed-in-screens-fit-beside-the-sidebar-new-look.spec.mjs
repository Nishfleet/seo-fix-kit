import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { openView, trackedSite } from "./support/ai-visibility-site.mjs";
import { checkMidWidths, faultList } from "./support/layout-faults.mjs";

const HOST = "outdoor.example";
const LONG_HOST = "a-very-long-shop-name.outdoor-equipment-collective.example";
const LONG_EMAIL = "a.rather.long.teammate.name@acme-widgets-international.example";

test.use({ viewport: { width: 1280, height: 900 } });
test.beforeEach(({ isMobile }) => {
  test.skip(isMobile, "these are the widths of a narrow computer window");
  test.setTimeout(240_000);
});

/** @param {import("@playwright/test").Page} page @param {string} method @param {string} url @param {object} [body] */
async function api(page, method, url, body) {
  const answer = await page.evaluate(
    async (call) => {
      const response = await fetch(call.url, {
        method: call.method,
        headers: { "content-type": "application/json" },
        body: call.body ? JSON.stringify(call.body) : undefined
      });
      return { ok: response.ok, status: response.status, text: await response.text() };
    },
    { method, url, body }
  );
  expect(answer.ok, `${method} ${url} answered ${answer.status} ${answer.text}`).toBe(true);
  return JSON.parse(answer.text);
}

/** @description Signs in to an agency account holding sites with a few weeks of reports and one site with no audit yet. */
async function workspace(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  let reportId = "";
  for (const [host, score] of [
    ["fernway-supply.example", 64],
    [HOST, 53],
    [LONG_HOST, 78]
  ]) {
    await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
    for (const daysAgo of [15, 8, 1]) {
      const seeded = await request.post("/__e2e/reports", {
        data: { ownerEmail: email, score: score - daysAgo, daysAgo, busy: true, reportUrl: `https://${host}/` }
      });
      if (host === HOST) reportId = (await seeded.json()).id;
    }
  }
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "unaudited.example" } });
  const pages = ["alpine", "harbour", "meadow"].map((name, index) => ({
    url: `https://fernway-supply.example/products/${name}-shell-${index + 1}`
  }));
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 66, reportUrl: "https://fernway-supply.example/", pages }
  });
  await api(page, "POST", "/api/sites/claim", { host: "unverified.example", url: "https://unverified.example/" });
  return { email, reportId };
}

/** @param {import("@playwright/test").Page} page @param {string} path @param {Map<string, number[]>} found */
async function visit(page, path, found) {
  await page.goto(path);
  await expect(page.locator("main h1").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  await checkMidWidths(page, path, found);
}

/** @description Opens every folded section on the screen, leaving menus and hints shut. */
async function unfold(page) {
  await page.evaluate(() => {
    for (const details of document.querySelectorAll("main details:not([open])")) {
      const body = [...details.children].filter((child) => child.tagName !== "SUMMARY");
      if (body.some((child) => ["absolute", "fixed"].includes(getComputedStyle(child).position))) continue;
      if (details.matches(".settings-hint, .report-menu, .menu-button")) continue;
      details.open = true;
    }
  });
  await page.waitForLoadState("networkidle");
}

test("Home, Reports, Sites and each site page fit at every width from 721 to 1280", async ({
  page,
  request
}, testInfo) => {
  await workspace(page, request, testInfo, "mid-sites");
  const found = new Map();
  for (const path of ["/beta", "/beta/reports", "/beta/sites", "/beta/connect-ai", "/beta/nothing-here"])
    await visit(page, path, found);
  for (const host of ["fernway-supply.example", HOST, LONG_HOST, "unaudited.example", "unverified.example"])
    for (const hash of ["", "#reports", "#pages", "#connections", "#settings"]) {
      await visit(page, `/beta/sites/${host}${hash}`, found);
      if (hash === "#settings" || hash === "#connections") {
        await unfold(page);
        await checkMidWidths(page, `/beta/sites/${host}${hash} unfolded`, found);
      }
      if (hash === "#settings" && host !== "unverified.example") {
        await page.getByRole("button", { name: "Remove", exact: true }).click();
        await checkMidWidths(page, `removing ${host}`, found);
      }
    }
  expect(faultList(found)).toEqual([]);
});

test("a report, its views and its drawers fit at every width from 721 to 1280", async ({ page, request }, testInfo) => {
  const { reportId } = await workspace(page, request, testInfo, "mid-report");
  const report = `/beta/reports/${reportId}`;
  const found = new Map();
  await visit(page, report, found);
  for (const tab of [/^Fixed/, /^Pages/, /^History/]) {
    await page.getByRole("tab", { name: tab }).click();
    await page.waitForLoadState("networkidle");
    await checkMidWidths(page, `report ${tab.source}`, found);
  }
  await page.getByRole("tab", { name: /^To fix/ }).click();
  await page.locator(".rnl-row .finding-row-button").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await checkMidWidths(page, "report problem drawer", found);

  for (const [view, heading] of [
    ["repair", "Repair board"],
    ["insights", "Insights"],
    ["share", "Share and white-label"]
  ]) {
    await page.goto(`${report}#${view}`);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await checkMidWidths(page, `report ${view} view`, found);
    if (view === "insights") {
      await unfold(page);
      await checkMidWidths(page, "report insights view unfolded", found);
    }
  }
  const rows = page.locator(".share-nl-row");
  await expect(rows.first()).toBeVisible();
  for (let index = 0; index < (await rows.count()); index += 1) {
    const title = await rows.nth(index).locator(".share-nl-row-title").innerText();
    await rows.nth(index).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();
    await page.waitForLoadState("networkidle");
    await checkMidWidths(page, `share drawer ${title}`, found);
    await drawer.getByRole("button", { name: "Close" }).first().click();
    await expect(drawer).toHaveCount(0);
  }
  await page.goto(`${report}#repair`);
  const picks = page.locator(".team-repair-panel .issue-board-row");
  for (const at of [0, 1]) await picks.nth(at).getByRole("checkbox").first().check();
  const bar = page.getByRole("toolbar", { name: "2 problems selected" });
  await expect(bar).toBeVisible();
  await bar.getByLabel("Due date").fill("2027-12-30");
  await checkMidWidths(page, "repair board with rows selected", found);
  expect(faultList(found)).toEqual([]);
});

test("Clients, each of its tabs and its panels fit at every width from 721 to 1280", async ({
  page,
  request
}, testInfo) => {
  const { reportId } = await workspace(page, request, testInfo, "mid-clients");
  await api(page, "POST", `/api/reports/${reportId}/proposals`, {
    title: "Technical fixes and a monthly report for the whole outdoor shop",
    price: 12500,
    currency: "USD",
    bookingUrl: "https://book.example/x"
  });
  await api(page, "POST", "/api/agency/prospects", { list: `one-prospect.example\n${LONG_HOST}` });
  await api(page, "POST", `/api/agency/clients/${HOST}/portal-users`, { email: LONG_EMAIL });
  await api(page, "POST", `/api/agency/clients/${HOST}/log`, { note: "Fixed the missing titles and resubmitted." });
  const found = new Map();
  await visit(page, "/beta/agency", found);
  const names = await page.getByRole("tablist", { name: "Agency tools" }).getByRole("tab").allInnerTexts();
  for (const name of names) {
    await page.getByRole("tab", { name: name.split("\n")[0] }).click();
    await page.waitForLoadState("networkidle");
    await checkMidWidths(page, `Clients ${name.split("\n")[0]} tab`, found);
  }
  await visit(page, "/beta/agency?tab=settings", found);
  await page.goto("/beta/agency");
  await page
    .getByRole("table")
    .getByRole("button", { name: new RegExp(HOST) })
    .first()
    .click();
  await expect(page.getByRole("dialog", { name: HOST })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await checkMidWidths(page, "client panel", found);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Add a client" }).click();
  await expect(page.getByRole("dialog", { name: "Add a client" })).toBeVisible();
  await checkMidWidths(page, "Add a client panel", found);
  expect(faultList(found)).toEqual([]);
});

test("every Settings tab fits at every width from 721 to 1280", async ({ page, request }, testInfo) => {
  await workspace(page, request, testInfo, "mid-settings");
  await api(page, "POST", "/api/team/members", { email: LONG_EMAIL, role: "member" });
  await api(page, "POST", `/api/agency/clients/${HOST}/portal-users`, { email: LONG_EMAIL });
  const found = new Map();
  for (const tab of ["general", "billing", "notifications", "team", "security", "appearance", "privacy"]) {
    await visit(page, `/beta/settings/${tab}`, found);
    await unfold(page);
    await checkMidWidths(page, `/beta/settings/${tab} unfolded`, found);
  }
  await visit(page, "/beta/billing", found);
  for (const [path, action] of [
    ["/beta/settings/team", "Remove"],
    ["/beta/settings/security", "Sign out here"]
  ]) {
    await page.goto(path);
    await page.getByRole("button", { name: action, exact: true }).first().click();
    await expect(page.locator(".confirm-inline")).toBeVisible();
    await checkMidWidths(page, `${path} asking to confirm`, found);
  }
  await page.goto("/beta/settings/privacy");
  await page.getByRole("button", { name: "Delete account" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await checkMidWidths(page, "delete account dialog", found);
  expect(faultList(found)).toEqual([]);
});

test("every Developers tab fits at every width from 721 to 1280", async ({ page, request }, testInfo) => {
  const { email } = await workspace(page, request, testInfo, "mid-developers");
  await api(page, "POST", "/api/developer/tokens", { label: "The key the nightly export job on the build box uses" });
  await request.post("/__e2e/webhook", {
    data: {
      ownerEmail: email,
      url: "https://example.com/hooks/a-rather-long-webhook-endpoint-path/abcdef123456",
      sites: [HOST, LONG_HOST]
    }
  });
  await api(page, "POST", "/api/widget", {});
  const found = new Map();
  for (const tab of ["keys", "webhooks", "widget", "integrations", "docs"]) {
    await visit(page, `/beta/developers/${tab}`, found);
    await unfold(page);
    await checkMidWidths(page, `/beta/developers/${tab} unfolded`, found);
  }
  await page.goto("/beta/developers/keys");
  await page.getByRole("button", { name: "Create API key", exact: true }).click();
  await checkMidWidths(page, "the new API key form", found);
  await page.getByRole("button", { name: "Create API key", exact: true }).click();
  await expect(page.locator(".settings-panel .secret-box")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await checkMidWidths(page, "a new API key shown once", found);
  await page.getByRole("button", { name: "Revoke", exact: true }).first().click();
  await expect(page.getByRole("button", { name: "Revoke key" })).toBeVisible();
  await checkMidWidths(page, "revoking an API key", found);
  expect(faultList(found)).toEqual([]);
});

test("AI visibility and its drawers fit at every width from 721 to 1280", async ({ page, request }, testInfo) => {
  await trackedSite(page, request, testInfo, "mid-ai");
  const found = new Map();
  await visit(page, "/beta/ai-visibility", found);
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Insights" }).click();
  const menu = page.getByRole("dialog", { name: "Insights" });
  await expect(menu).toBeVisible();
  await checkMidWidths(page, "AI visibility Insights drawer", found);
  const views = await menu.locator("ul button, li button").allInnerTexts();
  expect(views.length).toBeGreaterThan(3);
  for (const label of views) {
    const name = label.split("\n")[0];
    await page.goto("/beta/ai-visibility");
    await openView(page, name);
    await page.waitForLoadState("networkidle");
    await checkMidWidths(page, `AI visibility ${name}`, found);
  }
  for (const item of ["Track another site"]) {
    await page.goto("/beta/ai-visibility");
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: item }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await checkMidWidths(page, `AI visibility ${item}`, found);
  }
  expect(faultList(found)).toEqual([]);
});
