import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { openTool } from "./insights-tools.mjs";
import { trackedSite } from "./support/ai-visibility-site.mjs";
import * as session from "./support/report-session.mjs";

/** @param {import("@playwright/test").Page} page @param {string | RegExp} url the writes to hold until release is called */
async function holdWrites(page, url) {
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route(url, async (route) => {
    if (route.request().method() === "GET") return route.fallback();
    await held;
    await route.fallback();
  });
  return () => release();
}

/** @description While its save is out, a field takes no typing, pick or tick.
 * @param {import("@playwright/test").Locator[]} fields */
async function expectHeld(...fields) {
  for (const field of fields) await expect(field).toHaveAttribute("aria-disabled", "true");
  const typed = fields[0];
  const before = await typed.inputValue();
  await typed.focus();
  await typed.press("End");
  await typed.pressSequentially("late");
  await expect(typed).toHaveValue(before);
}

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 *  @param {import("@playwright/test").TestInfo} testInfo @param {string} name
 *  @param {{ offerKey?: string, look?: string, report?: object }} [options] */
async function owner(page, request, testInfo, name, { offerKey = "agency_workspace", look, report } = {}) {
  const email = uniqueEmail(testInfo, name);
  await signIn(page, request, email, look ? { look } : undefined);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey, subscription: true } });
  const id = report
    ? (await (await request.post("/__e2e/reports", { data: { ownerEmail: email, ...report } })).json()).id
    : "";
  return { email, id };
}

test("the team invite takes no typing while it sends", async ({ page, request }, testInfo) => {
  await owner(page, request, testInfo, "held-invite", { look: "new" });
  await page.goto("/beta/settings/team?look=new");
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  const email = page.locator("#settings-team-email");
  await email.fill(uniqueEmail(testInfo, "held-mate"));
  const release = await holdWrites(page, "**/api/team/members");
  await page.getByRole("button", { name: "Send invite" }).click();
  await expectHeld(email, page.locator("#settings-team-name"), page.locator("#settings-team-role"));
  await expect(page.getByRole("radio", { name: "All sites" })).toHaveAttribute("aria-disabled", "true");
  release();
  await expect(email).toHaveCount(0);
});

test("adding a teammate in Team settings takes no typing while it saves", async ({ page, request }, testInfo) => {
  await owner(page, request, testInfo, "held-add");
  await page.goto("/beta/settings/team");
  await page.getByRole("button", { name: "Add a teammate" }).click();
  const email = page.locator("#settings-team-email");
  await email.fill(uniqueEmail(testInfo, "held-add-mate"));
  const release = await holdWrites(page, "**/api/team/members");
  await page.getByRole("button", { name: "Add teammate" }).click();
  await expectHeld(email, page.locator("#settings-team-name"), page.locator("#settings-team-role"));
  release();
  await expect(email).toHaveCount(0);
});

test("editing a teammate takes no new role or sites while it saves", async ({ page, request }, testInfo) => {
  const { id } = await owner(page, request, testInfo, "held-member", { report: {} });
  await request.post("/__e2e/paid-fix-pack", {
    data: { ownerEmail: uniqueEmail(testInfo, "held-member"), reportId: id }
  });
  await page.goto(`/beta/reports/${id}`);
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: "Repair board" }).click();
  await page.locator("#team-email").fill(uniqueEmail(testInfo, "held-member-mate"));
  await page.locator(".team-member-form").getByRole("button", { name: "Add" }).click();
  const row = page.locator(".team-member-list .team-member-row").first();
  await row.getByRole("button", { name: "Edit" }).click();
  const role = page.locator(".team-member-edit select");
  const release = await holdWrites(page, /\/api\/team\/members\/[^/]+$/);
  await page.locator(".team-member-edit").getByRole("button", { name: "Save" }).click();
  await expect(role).toHaveAttribute("aria-disabled", "true");
  await role.press("v");
  await expect(role).toHaveValue("editor");
  await expect(page.locator(".team-member-edit").getByRole("radio", { name: "All sites" })).toHaveAttribute(
    "aria-disabled",
    "true"
  );
  release();
  await expect(role).toHaveCount(0);
});

test("a view being saved takes no new name or sharing", async ({ page, request }, testInfo) => {
  const { id } = await owner(page, request, testInfo, "held-view", { report: {} });
  await page.goto(`/beta/reports/${id}`);
  await page.locator(".report-filter > summary").click();
  await page.getByRole("combobox", { name: "Severity" }).selectOption("critical");
  await page.getByRole("button", { name: "Save view" }).click();
  const name = page.getByPlaceholder("Name this view");
  await name.fill("Critical");
  const release = await holdWrites(page, "**/api/saved-views");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expectHeld(name, page.getByLabel("Share with the team"));
  await expect(page.getByLabel("Share with the team")).not.toBeChecked();
  release();
  await expect(name).toHaveCount(0);
});

test("AI visibility site settings take no typing while they save", async ({ page, request }, testInfo) => {
  await trackedSite(page, request, testInfo, "held-aiv");
  await page.goto("/beta/ai-visibility?look=new&view=settings");
  const drawer = page.getByRole("dialog");
  const brand = drawer.getByLabel("Brand name", { exact: true });
  await expect(brand).toBeVisible();
  const release = await holdWrites(page, /\/api\/ai-visibility\/sites\/[^/]+$/);
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expectHeld(
    brand,
    drawer.getByLabel("Questions to ask (one per line, up to 25)"),
    drawer.getByLabel("Facts answers should get right (optional)")
  );
  release();
  await expect(brand).toHaveCount(0);
});

test("Amazon search settings take no typing while they save", async ({ page, request }, testInfo) => {
  const { id } = await owner(page, request, testInfo, "held-amazon", { report: {} });
  await page.route(new RegExp(`/api/reports/${id}$`), async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    (json.report || json).storeMarkup = {
      status: "ready",
      score: 80,
      grade: "B",
      products: 1,
      parts: [],
      feedProducts: 0
    };
    await route.fulfill({ response, json });
  });
  const search = {
    ok: true,
    available: true,
    keywords: [],
    asins: [],
    brands: [],
    suggested: { brands: ["Acme"] },
    marketplace: "US",
    marketplaces: ["US", "UK"],
    weekly: false,
    limits: { keywords: 10, costPerKeywordUsd: 0.01 },
    summary: { checked: 0 },
    results: []
  };
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route(/\/amazon-search$/, async (route) => {
    if (route.request().method() === "PUT") await held;
    await route.fulfill({ json: search });
  });
  await page.goto(`/beta/reports/${id}`);
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: "Insights" }).click();
  await openTool(page, "Amazon search");
  await page.getByRole("button", { name: "Add Amazon keywords" }).click();
  const keywords = page.getByLabel(/^Amazon keywords/);
  await keywords.fill("widgets");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expectHeld(keywords, page.getByLabel("Your brand names on Amazon"), page.getByLabel("Check every week"));
  release();
  await expect(keywords).toHaveCount(0);
});

test("page segments take no typing while they save", async ({ page, request }, testInfo) => {
  await session.busyReport(page, request, testInfo, "held-segments");
  await page.getByRole("tab", { name: /^Pages/ }).click();
  await page.getByRole("button", { name: /Group pages into your own segments/ }).click();
  const editor = page.locator(".segment-editor");
  const name = editor.getByRole("textbox", { name: "Name" }).first();
  const release = await holdWrites(page, /\/segments$/);
  await editor.getByRole("button", { name: "Save segments" }).click();
  await expectHeld(name, editor.getByRole("textbox", { name: "Pattern" }).first());
  await expect(editor.getByRole("button", { name: "Add segment" })).toHaveAttribute("aria-disabled", "true");
  release();
  await expect(name).toHaveCount(0);
});

test("the allowed-networks list takes no typing while it saves", async ({ page, request }, testInfo) => {
  await owner(page, request, testInfo, "held-networks");
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route("**/api/account/ip-allowlist", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { ok: true, unlocked: true, cidrs: [], currentIp: "203.0.113.7" } });
    await held;
    return route.fulfill({ json: { ok: true, cidrs: ["203.0.113.7"], currentAllowed: true } });
  });
  await page.goto("/beta/settings/security");
  await page.getByRole("button", { name: "Set up" }).last().click();
  const list = page.getByLabel("Allowed IP addresses or ranges (one per line)");
  await list.fill("203.0.113.7");
  await page.locator(".ip-allowlist").getByRole("button", { name: /^Save/ }).click();
  await expectHeld(list);
  release();
  await expect(list).not.toHaveAttribute("aria-disabled", "true");
});

test("the client email sender takes no typing while it saves", async ({ page, request }, testInfo) => {
  await owner(page, request, testInfo, "held-sender");
  await page.goto("/beta/agency?tab=settings");
  const sender = page.getByLabel("Sender name");
  await sender.fill("Northwind");
  const release = await holdWrites(page, "**/api/agency/sender");
  await page.locator("#sender-name").locator("xpath=ancestor::form").getByRole("button", { name: "Save" }).click();
  await expectHeld(sender, page.getByLabel("Replies go to"));
  release();
  await expect(sender).not.toHaveAttribute("aria-disabled", "true");
});

test("a goal takes no typing while it saves", async ({ page, request }, testInfo) => {
  const { id } = await owner(page, request, testInfo, "held-goal", {
    offerKey: "proof_monitoring",
    report: { busy: true }
  });
  await page.goto(`/beta/reports/${id}#insights`);
  const target = page.getByLabel("Target");
  await target.fill("100");
  const release = await holdWrites(page, /\/goals$/);
  await page.getByRole("button", { name: "Save goal" }).click();
  await expectHeld(target, page.getByLabel(/^By/));
  release();
});
