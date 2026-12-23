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
    arrow: getComputedStyle(element, "::before").content
  }));
  expect(marker).toEqual({ listStyle: "none", arrow: '""' });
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
