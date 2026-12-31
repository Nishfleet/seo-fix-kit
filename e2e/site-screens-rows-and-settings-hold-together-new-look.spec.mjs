import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

const HOST = "rows.example";

/** @param {import("@playwright/test").Page} page @param {string | RegExp} url */
async function hold(page, url) {
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await page.route(url, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label */
async function account(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: HOST } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: `https://${HOST}/` } });
  return email;
}

/** @param {import("@playwright/test").Page} page @param {string} path */
async function failUntilHealed(page, path) {
  const state = { broken: true };
  await page.route(
    (url) => (path.endsWith("/") ? url.pathname.startsWith(path) : url.pathname === path),
    (route) =>
      state.broken
        ? route.fulfill({ status: 500, json: { ok: false, error: "The server had a problem." } })
        : route.fallback()
  );
  return () => (state.broken = false);
}

test("removing a teammate keeps Confirm remove and Cancel on the screen", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "team-confirm");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await page.route("**/api/team", (route) =>
    route.fulfill({
      json: {
        ok: true,
        sites: [],
        members: [
          {
            id: "member-1",
            email: "a.very.long.teammate.address@a-long-agency-domain.example",
            role: "editor",
            status: "invited",
            hosts: []
          }
        ]
      }
    })
  );
  await page.goto("/beta/settings/team?look=new");
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 860 });
    const row = page.locator(".settings-list li").filter({ hasText: "a.very.long" });
    const remove = row.getByRole("button", { name: "Remove", exact: true });
    await remove.click();
    for (const name of ["Confirm remove", "Cancel"]) {
      const button = row.getByRole("button", { name });
      await expect(button).toBeVisible();
      const box = await button.boundingBox();
      expect(box.x, `${name} starts on screen at ${width}`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${name} ends on screen at ${width}`).toBeLessThanOrEqual(width);
    }
    await row.getByRole("button", { name: "Cancel" }).click();
  }
});

for (const { tab, content } of [
  { tab: "overview", content: ".crawl-map" },
  { tab: "pages", content: ".nl-site-pages" }
]) {
  test(`a failed latest report says so on the site’s ${tab} tab and can be retried`, async ({
    page,
    request
  }, testInfo) => {
    await account(page, request, testInfo, `latest-fails-${tab}`);
    const heal = await failUntilHealed(page, "/api/reports/");
    await page.goto(`/beta/sites/${HOST}?look=new${tab === "overview" ? "" : `#${tab}`}`);
    const alert = page.getByRole("alert").filter({ hasText: "The latest report didn’t load." });
    await expect(alert).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("The page list is in")).toHaveCount(0);
    heal();
    await alert.getByRole("button", { name: "Try again" }).click();
    await expect(alert).toHaveCount(0);
    await expect(page.locator(content).first()).toBeVisible();
  });
}

test("the latest report link in an empty page list looks like a link", async ({ page, request }, testInfo) => {
  await account(page, request, testInfo, "empty-link");
  await page.route(/\/api\/reports\/[^/?]+$/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    for (const report of [json, json.report]) if (report) Object.assign(report, { pages: [], pageSummaries: [] });
    await route.fulfill({ response, json });
  });
  await page.goto(`/beta/sites/${HOST}?look=new#pages`);
  const link = page.getByRole("link", { name: "the latest report" });
  await expect(link).toBeVisible();
  await expect(link).toHaveCSS("text-decoration-line", "underline");
  const [own, around] = await link.evaluate((node) => [
    getComputedStyle(node).color,
    getComputedStyle(node.parentElement).color
  ]);
  expect(own).not.toBe(around);
});

/** @param {import("@playwright/test").Locator} row @returns the right edge of the ring on the row's last visible cell,
 *   and the room between that cell's text and the edge */
const ringEnd = (row) =>
  row.evaluate((node) => {
    const cell = [...node.querySelectorAll("td")].filter((td) => td.getClientRects().length).at(-1);
    return {
      shadow: getComputedStyle(cell).boxShadow,
      room: parseFloat(getComputedStyle(cell).paddingInlineEnd)
    };
  });

for (const [list, path, name] of /** @type {const} */ ([
  ["Sites", "/beta/sites?look=new", "Sites"],
  ["a site’s Reports", `/beta/sites/${HOST}?look=new#reports`, "Reports for this site"],
  ["Clients", "/beta/agency?look=new", "Clients, needing attention first"]
])) {
  test(`the focus ring on ${list} rows closes at the end, clear of the last figure`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    const email = await account(page, request, testInfo, "ring-end");
    await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
    await page.goto(path);
    const row = page.getByRole("table", { name }).locator("tbody tr").first();
    await expect(row).toBeVisible();
    const link = row.locator("[data-row-link]");
    await link.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(link).toBeFocused();
    const end = await ringEnd(row);
    expect(end.shadow, "right edge of the ring").toContain("-2px 0px 0px 0px inset");
    if (!isMobile) expect(end.room).toBeGreaterThanOrEqual(8);
  });
}

test("Language and region loads as its three choices and Save button", async ({ page, request }, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "regional-shape"), { look: "new" });
  const release = await hold(page, "**/api/account/regional");
  await page.goto("/beta/settings/general?look=new");
  const loading = page.getByRole("status", { name: "Loading language and region" });
  await expect(loading).toBeVisible();
  await expect(loading.locator("select")).toHaveCount(3);
  for (const real of ["form.regional-form", "#regional-zone", "#regional-locale"])
    await expect(page.locator(real), "the shape is not mistaken for the form").toHaveCount(0);
  await expect(page.getByLabel("Date format in emails")).toHaveCount(0);
  const before = await loading.locator(".regional-actions .app-button").boundingBox();
  release();
  await expect(loading).toHaveCount(0);
  const save = page.getByRole("button", { name: "Save language and region" });
  await expect(save).toBeVisible();
  const after = await save.boundingBox();
  expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(8);
});

test("a failed developer request is reported on Keys and Webhooks only", async ({ page, request }, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "developer-fails"), { look: "new" });
  await failUntilHealed(page, "/api/developer");
  const alert = page.getByRole("alert").filter({ hasText: "Your API keys and webhooks didn’t load." });
  for (const tab of ["keys", "webhooks"]) {
    await page.goto(`/beta/developers/${tab}?look=new`);
    await expect(alert).toBeVisible({ timeout: 15_000 });
  }
  for (const [tab, name] of [
    ["Integrations", "integrations"],
    ["Audit widget", "widget"],
    ["Docs", "docs"]
  ]) {
    await page.getByRole("tab", { name: tab }).click();
    await expect(page).toHaveURL(new RegExp(`/developers/${name}`));
    await expect(page.locator("#developers-panel")).toBeVisible();
    await expect(alert).toHaveCount(0);
  }
});

test("on a phone the Sites breadcrumb is a full-size target", async ({ page, request, isMobile }, testInfo) => {
  test.skip(!isMobile, "the 40px target applies to phones");
  await account(page, request, testInfo, "crumb-target");
  await page.goto(`/beta/sites/${HOST}?look=new`);
  const crumb = page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Sites" });
  await expect(crumb).toBeVisible();
  const box = await crumb.boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(40);
  expect(box.height).toBeGreaterThanOrEqual(40);
});
