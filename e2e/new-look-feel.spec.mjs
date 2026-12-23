import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

async function busyReport(page, request, testInfo, tag) {
  const email = uniqueEmail(testInfo, tag);
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, busy: true } })).json();
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.locator(".finding-row-button").first()).toBeVisible();
  return id;
}

test("in the new look an open side panel keeps the page behind it still", async ({ page, request }, testInfo) => {
  await busyReport(page, request, testInfo, "feel-panel");
  await page.locator(".finding-row-button").first().click();
  const panel = page.locator("dialog.side-panel");
  await expect(panel).toBeVisible();
  const behind = await page.evaluate(() => getComputedStyle(document.documentElement).overflow);
  expect(behind).toBe("hidden");
  const contain = await panel
    .locator(".side-panel-body")
    .evaluate((element) => getComputedStyle(element).overscrollBehaviorY);
  expect(contain).toBe("contain");
  const before = await page.evaluate(() => window.scrollY);
  await panel.locator(".side-panel-body").hover();
  await page.mouse.wheel(0, 2400);
  await page.mouse.wheel(0, 2400);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe("hidden");
});

test("in the new look section names show in full and fold-outs use the quiet arrow", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await busyReport(page, request, testInfo, "feel-names");
  const names = page.locator(".rnl-area-name");
  await expect(names.first()).toBeVisible();
  const cut = await names.evaluateAll((elements) =>
    elements.filter((element) => element.scrollWidth > element.clientWidth + 1).map((element) => element.textContent)
  );
  expect(cut).toEqual([]);
  if (!isMobile) {
    const areas = page.locator(".rnl-row-area");
    await expect(areas.first()).toBeVisible();
    const cutAreas = await areas.evaluateAll((elements) =>
      elements.filter((element) => element.scrollWidth > element.clientWidth + 1).map((element) => element.textContent)
    );
    expect(cutAreas).toEqual([]);
  }
  const summary = page.locator(".paid-panel-more > summary").first();
  await expect(summary).toBeVisible();
  const marker = await summary.evaluate((element) => ({
    listStyle: getComputedStyle(element).listStyleType,
    arrow: getComputedStyle(element, "::after").content,
    extra: getComputedStyle(element, "::before").content
  }));
  expect(marker).toEqual({ listStyle: "none", arrow: '""', extra: "none" });
});

test.describe("first report tour", () => {
  test.use({ showTour: true });

  test("in the new look the tour card matches the new cards and buttons", async ({ page, request }, testInfo) => {
    const email = uniqueEmail(testInfo, "feel-tour");
    await page.goto("/beta");
    await page.getByLabel("Email").fill(email);
    await typeLikeAPerson(page);
    await page.getByRole("button", { name: "Email me a sign-in link" }).click();
    await page.goto(await signInLinkFor(request, email));
    await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
    const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
    await page.goto(`/beta/reports/${id}?look=new`);
    const card = page.locator(".coach-card");
    await expect(card).toBeVisible();
    const look = await card.evaluate((element) => {
      const style = getComputedStyle(element);
      const next = element.querySelector(".app-button");
      return {
        radius: style.borderRadius,
        background: style.backgroundColor,
        nextRadius: next ? getComputedStyle(next).borderRadius : "",
        nextHeight: next ? Math.round(next.getBoundingClientRect().height) : 0
      };
    });
    expect(look).toEqual({ radius: "8px", background: "rgb(255, 255, 255)", nextRadius: "6px", nextHeight: 32 });
    await testInfo.attach("tour-new-look", { body: await page.screenshot(), contentType: "image/png" });
  });
});

test("in the new look the problem panel has one fold-out mark and one green button", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "feel-panel-marks");
  await page.locator(".finding-row-button").first().click();
  const panel = page.locator("dialog.side-panel");
  await expect(panel).toBeVisible();
  const more = panel.locator(".finding-more > summary");
  await expect(more).toBeVisible();
  const marks = await more.evaluate((element) => [
    getComputedStyle(element, "::before").content,
    getComputedStyle(element, "::after").content,
    getComputedStyle(element).listStyleType
  ]);
  expect(marks).toEqual(["none", '""', "none"]);
  await expect(panel.locator(".app-button")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Copy AI fix prompt" })).toHaveClass(/app-button-secondary/);
});

test("in the new look a small report's score card fits its content and the breadcrumb names only the parent", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the side column only sits beside the score card on desktop");
  const email = uniqueEmail(testInfo, "feel-focal");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto(`/beta/reports/${id}?look=new`);
  const focal = page.locator(".rnl-focal");
  await expect(focal).toBeVisible();
  const fit = await focal.evaluate((element) => {
    const card = element.querySelector(".rnl-hero");
    const last = card.lastElementChild.getBoundingClientRect().bottom;
    return {
      border: getComputedStyle(element).borderTopWidth,
      spare: Math.round(card.getBoundingClientRect().bottom - last)
    };
  });
  expect(fit.border).toBe("0px");
  expect(fit.spare).toBeLessThanOrEqual(32);
  const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(crumbs.getByRole("link", { name: "Reports" })).toBeVisible();
  expect(await crumbs.evaluate((element) => element.innerText.trim())).toBe("Reports");
});

test("in the new look tables export from one menu and chart labels stay small on wide screens", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "feel-export");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const day = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
  const keyword = (name, position, history) => ({
    keyword: name,
    position,
    url: "https://acme-widgets.example/",
    competitors: {},
    difficulty: 30,
    top: [{ position: 1, domain: "rival.example", authority: 40 }],
    history,
    previousPosition: history.at(-2)?.[1] ?? null
  });
  const rankTracking = {
    status: "ready",
    market: "US",
    domain: "acme-widgets.example",
    competitors: [],
    checkedAt: new Date().toISOString(),
    keywords: [
      keyword("widget pricing", 3, [
        [day(45), 14],
        [day(21), 8],
        [day(0), 3]
      ]),
      keyword("buy widgets", 5, [
        [day(45), 9],
        [day(21), 7],
        [day(0), 5]
      ])
    ],
    summary: { tracked: 2, top10: 2, top3: 1, averageDifficulty: 30 },
    devices: "desktop",
    device: "desktop",
    warnings: []
  };
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, rankTracking } })).json();
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(`/beta/reports/${id}?look=new`);
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: "Insights", exact: true }).click();
  const panel = page.getByRole("region", { name: "Where acme-widgets.example ranks on Google" });
  await expect(panel).toBeVisible();

  await expect(panel.getByRole("button", { name: "Download CSV" })).toHaveCount(0);
  const exportMenu = panel.locator(".table-export-summary").first();
  await expect(exportMenu).toHaveText("Export");
  await exportMenu.click();
  await expect(panel.getByRole("button", { name: "Download CSV" }).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel.getByRole("button", { name: "Download CSV" }).first()).toBeHidden();

  const label = panel.locator(".aiv-trend-svg text").first();
  await expect(label).toBeVisible();
  const size = await label.evaluate((element) => Math.round(element.getBoundingClientRect().height));
  expect(size).toBeLessThanOrEqual(16);
});
