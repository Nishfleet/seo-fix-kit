import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { openView, trackedSite } from "./support/ai-visibility-site.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

const WIDTHS = [320, 390, 768, 1024, 1440];
const TRIGGERS = [
  'summary[aria-label="More client options"]',
  ".agency-nl-more > summary",
  ".report-menu > summary",
  ".rnl-pill-menu > summary",
  ".table-export-menu summary",
  ".menu-button-trigger",
  ".nl-account-button",
  ".nl-help > button",
  ".settings-hint > summary"
].join(", ");
const PANELS = [
  ".menu-button-menu",
  ".nl-account-menu",
  ".nl-help-menu",
  "details[open] > .report-menu-panel",
  "details[open] > .agency-menu-list",
  "details[open] > .agency-nl-menu",
  "details[open].settings-hint > .settings-hint-text"
]
  .map((panel) => `${panel}:visible`)
  .join(", ");

test.skip(({ isMobile }) => isMobile, "the test sets its own widths, 320px upwards");
test.describe.configure({ timeout: 180_000 });

/** @param {import("@playwright/test").Locator} panel @returns {Promise<string[]>} the items a person could not press */
function unreachable(panel) {
  return panel.evaluate((menu) => {
    const items = [...menu.querySelectorAll("a[href], button, select, input, [role='menuitem']")].filter(
      (item) => item.getClientRects().length > 0
    );
    const targets = items.length ? items : [menu];
    return targets.flatMap((item) => {
      if (menu.scrollHeight > menu.clientHeight && /auto|scroll/.test(getComputedStyle(menu).overflowY)) {
        const inside = item.getBoundingClientRect().top - menu.getBoundingClientRect().top;
        menu.scrollTop += inside - menu.clientHeight / 2;
      }
      const box = item.getBoundingClientRect();
      const y = box.top + box.height / 2;
      const missed = [box.left + 3, box.left + box.width / 2, box.right - 3].filter((x) => {
        const hit = document.elementFromPoint(x, y);
        return !hit || !(item === hit || item.contains(hit));
      });
      return missed.length
        ? [`"${item.textContent.trim().slice(0, 40)}" at ${Math.round(box.left)},${Math.round(box.top)}`]
        : [];
    });
  });
}

/** @param {import("@playwright/test").Page} page @param {string} where @param {import("@playwright/test").Locator} trigger */
async function checkMenu(page, where, trigger) {
  await trigger.evaluate((node) => node.scrollIntoView({ block: "center", inline: "nearest" }));
  await trigger.click();
  const panel = page.locator(PANELS).last();
  await expect(panel, where).toBeVisible();
  expect.soft(await unreachable(panel), where).toEqual([]);
  await trigger.dispatchEvent("click");
  await expect(page.locator(PANELS), `${where} closes`).toHaveCount(0);
}

/** @param {import("@playwright/test").Page} page @param {string} where
 * @param {import("@playwright/test").Locator} [root] @returns {Promise<number>} how many menus were opened */
async function checkMenus(page, where, root = page.locator("body")) {
  const triggers = root.locator(TRIGGERS).filter({ visible: true });
  const count = await triggers.count();
  for (let at = 0; at < count; at += 1) await checkMenu(page, `${where}, menu ${at + 1}`, triggers.nth(at));
  return count;
}

/** @param {import("@playwright/test").Page} page @param {number} width */
const resize = (page, width) => page.setViewportSize({ width, height: 800 });

test("every menu on Clients and in the top bar can be pressed at any width", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "menus-agency");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://orbit.example/" } });
  const proposals = ["Spring plan", "Autumn plan"].map((title, at) => ({
    id: `p${at}`,
    title,
    host: "orbit.example",
    price: "$500",
    billing: "once",
    items: 3,
    createdAt: "2026-12-01T00:00:00.000Z",
    url: `https://seofixkit.example/p/${at}`
  }));
  await page.route("**/api/agency/proposals", (route) => route.fulfill({ json: { ok: true, proposals } }));
  const prospects = ["north.example", "south.example"].map((host, at) => ({
    id: `s${at}`,
    host,
    status: "done",
    need: 70,
    score: 40,
    critical: 2,
    top: []
  }));
  await page.route("**/api/agency/prospects", (route) => route.fulfill({ json: { ok: true, prospects } }));

  for (const width of WIDTHS) {
    await resize(page, width);
    await page.goto("/beta/agency?look=new");
    await expect(page.getByLabel("More client options")).toBeVisible();
    expect(await checkMenus(page, `Clients at ${width}`), `menus on Clients at ${width}`).toBe(width > 860 ? 3 : 1);

    await page.goto("/beta/agency?look=new&tab=proposals");
    const table = page.getByRole("table", { name: "Proposals" });
    await expect(table.getByRole("row", { name: /Autumn plan/ })).toBeVisible();
    expect(await checkMenus(page, `Proposals at ${width}`, table)).toBe(2);

    await page.goto("/beta/agency?look=new&tab=prospects");
    await expect(page.getByRole("table", { name: "Prospects ranked by need" })).toBeVisible();
    await checkMenu(page, `Prospects export at ${width}`, page.locator(".agency-nl-toolbar summary"));
  }
});

test("Prospects has one Export button, and it opens the three formats", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "menus-export");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const prospects = ["north.example", "south.example"].map((host, at) => ({
    id: `s${at}`,
    host,
    status: "done",
    need: 70,
    score: 40,
    critical: 2,
    top: []
  }));
  await page.route("**/api/agency/prospects", (route) => route.fulfill({ json: { ok: true, prospects } }));
  await page.goto("/beta/agency?look=new&tab=prospects");
  const toolbar = page.locator(".agency-nl-toolbar");
  await toolbar.locator("summary").click();
  await expect(toolbar.getByRole("button", { name: "Download CSV" })).toBeVisible();
  await expect(toolbar.locator("summary")).toHaveCount(1);
});

test("only withdrawing a proposal is drawn as destructive", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "menus-ink");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const proposals = [
    {
      id: "p",
      title: "Spring plan",
      host: "orbit.example",
      price: "$500",
      billing: "once",
      items: 3,
      createdAt: "2026-12-01T00:00:00.000Z",
      url: "https://seofixkit.example/p/1"
    }
  ];
  await page.route("**/api/agency/proposals", (route) => route.fulfill({ json: { ok: true, proposals } }));
  await page.goto("/beta/agency?look=new&tab=proposals");
  const row = page.getByRole("row", { name: /Spring plan/ });
  await row.locator("summary").click();
  const ink = (name) =>
    row.getByRole("button", { name, exact: true }).evaluate((button) => getComputedStyle(button).color);
  const plain = await row.getByRole("link", { name: "Spring plan" }).evaluate((link) => getComputedStyle(link).color);
  expect(await ink("Client said yes")).toBe(plain);
  expect(await ink("Client said no")).toBe(plain);
  expect(await ink("Withdraw")).not.toBe(plain);
  await row.getByRole("button", { name: "Withdraw", exact: true }).click();
  expect(await ink("Cancel")).toBe(plain);
  expect(await ink("Withdraw proposal")).not.toBe(plain);
  expect(await unreachable(page.locator(PANELS)), "the confirm step").toEqual([]);
});

test("the AI visibility menu and its drawers' menus can be pressed at any width", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "menus-ai");
  for (const width of WIDTHS) {
    await resize(page, width);
    await page.goto("/beta/ai-visibility?look=new");
    await expect(page.getByRole("button", { name: "More actions" })).toBeVisible();
    expect(await checkMenus(page, `AI visibility at ${width}`)).toBeGreaterThan(0);
    const drawer = await openView(page, "Sources AI cites");
    await expect(drawer.locator(".table-export-menu").first()).toBeVisible();
    expect(await checkMenus(page, `Sources drawer at ${width}`, drawer)).toBeGreaterThan(0);
  }
});

test("every menu of a report and its repair board can be pressed at any width", async ({ page, request }, testInfo) => {
  const id = await busyReport(page, request, testInfo, "menus-report");
  for (const width of WIDTHS) {
    await resize(page, width);
    await page.goto(`/beta/reports/${id}?look=new`);
    await expect(page.locator(".rnl-bands .nl-map-key")).toBeVisible();
    expect(await checkMenus(page, `report at ${width}`)).toBeGreaterThan(0);

    await page.goto(`/beta/reports/${id}?look=new#pages`);
    await expect(page.locator("#report-panel-pages details.report-menu > summary").first()).toBeVisible();
    expect(await checkMenus(page, `report pages at ${width}`)).toBeGreaterThan(0);

    await page.goto(`/beta/reports/${id}?look=new`);
    await reportMenu(page, "Repair board");
    const board = page.locator(".team-repair-panel");
    await expect(board.locator(".issue-board-tick").first()).toBeVisible();
    await checkMenus(page, `repair board at ${width}`);
    await board.locator(".issue-board-tick input").first().check();
    const bar = page.getByRole("toolbar", { name: "1 problem selected" });
    const actions = bar.getByRole("button", { name: "Actions", exact: true });
    if (await actions.isVisible()) await actions.click();
    await expect(bar).toBeVisible();
    const inBar = await checkMenus(page, `bulk bar at ${width}`, bar);
    if (width >= 1024) expect(inBar, `bulk bar at ${width}`).toBe(1);
    await board.locator(".issue-board-tick input").first().uncheck();
  }
});

test("a settings hint can be read at any width", async ({ page, request }, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "menus-settings"), { look: "new" });
  for (const width of WIDTHS) {
    await resize(page, width);
    await page.goto("/beta/settings?look=new");
    await expect(page.locator(".settings-hint > summary").first()).toBeVisible();
    expect(await checkMenus(page, `Settings at ${width}`)).toBeGreaterThan(0);
  }
});
