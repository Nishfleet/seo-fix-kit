import { expect, test } from "./fixtures.mjs";

const firstOp = (page) => page.locator("article.api-op").first();

const PHONE_WIDTH = 760;

const servedNewLook = async (page) => (await page.locator("html").getAttribute("data-look")) === "new";

test("request language tabs follow the arrow keys and the chosen language holds across the page", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/docs/api");
  const op = firstOp(page);
  const tabs = op.getByRole("tablist", { name: "Request language" });
  const panel = op.getByRole("tabpanel");
  await expect(tabs.getByRole("tab")).toHaveText(["curl", "JavaScript", "Python"]);
  const curl = tabs.getByRole("tab", { name: "curl" });
  await expect(curl).toHaveAttribute("aria-selected", "true");
  await expect(panel).toContainText("curl ");
  await expect(panel).toHaveAccessibleName("curl");

  await curl.focus();
  await page.keyboard.press("ArrowRight");
  const javascript = tabs.getByRole("tab", { name: "JavaScript" });
  await expect(javascript).toBeFocused();
  await expect(javascript).toHaveAttribute("aria-selected", "true");
  await expect(curl).toHaveAttribute("tabindex", "-1");
  await expect(panel).toContainText("await fetch(");
  await page.keyboard.press("ArrowRight");
  await expect(tabs.getByRole("tab", { name: "Python" })).toBeFocused();
  await expect(panel).toContainText("import requests");
  await page.keyboard.press("ArrowRight");
  await expect(curl).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(tabs.getByRole("tab", { name: "Python" })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(curl).toBeFocused();
  await page.keyboard.press("End");
  await expect(tabs.getByRole("tab", { name: "Python" })).toHaveAttribute("aria-selected", "true");

  const last = page.locator("article.api-op").last();
  await expect(last.getByRole("tab", { name: "Python" })).toHaveAttribute("aria-selected", "true");
  await expect(last.getByRole("tabpanel")).toContainText("import requests");
  await page.reload();
  await expect(firstOp(page).getByRole("tab", { name: "Python" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".code-wrap .code-copy")).toHaveCount(await page.locator("pre.api-code").count());
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });

  for (const look of ["", "?look=new"]) {
    test(`each request shows its curl command and no fold keeps its content out of reach${look ? " in the new look" : ""}`, async ({
      page
    }) => {
      await page.goto(`/docs/api${look}`);
      await expect(page.getByRole("tablist")).toHaveCount(0);
      await expect(firstOp(page).locator("pre.api-code").first()).toContainText(
        '-H "Authorization: Bearer $SEOFIXKIT_KEY"'
      );
      const closed = page.locator("details.api-fold:not([open])");
      if (!(await servedNewLook(page))) {
        expect(await closed.count()).toBe(0);
        return;
      }
      const phone = page.viewportSize().width <= PHONE_WIDTH;
      const shut = await closed.evaluateAll((folds) => folds.map((fold) => fold.className));
      expect(shut.length).toBeGreaterThan(100);
      expect(shut.filter((name) => !/\bapi-(response|more)\b/.test(name))).toEqual([]);
      const params = page.locator("#getAudit ul.api-param-list");
      if (phone) {
        await expect(params).toBeHidden();
        await page.locator("#getAudit details.api-more > summary").click();
      }
      await expect(params).toBeVisible();
      await expect(params.getByText("audit_id", { exact: true })).toBeVisible();
      const response = page.locator("#getAudit details.api-response");
      if (page.viewportSize().width < 1200) {
        await expect(response.locator("pre.api-code")).toBeHidden();
        await response.locator("> summary").click();
      }
      await expect(response.locator("pre.api-code")).toBeVisible();
    });
  }
});

for (const look of ["", "?look=new"]) {
  test(`on a phone each operation's parameters and response fold shut and open on a tap${look ? " in the new look" : ""}`, async ({
    page
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/docs/api${look}`);
    await expect(firstOp(page).getByRole("tablist", { includeHidden: true })).toBeAttached();
    const folds = page.locator("details.api-fold");
    expect(await folds.count()).toBeGreaterThan(100);
    const open = await folds.evaluateAll((items) => items.filter((item) => item.open).length);
    expect(open).toBe(0);
    const params = page.locator("#getAudit details.api-fold").first();
    const rows = params.locator("table, ul.api-param-list");
    await expect(rows).toBeHidden();
    await expect(rows).toHaveCount(1);
    await params.locator("> summary").click();
    await expect(rows).toBeVisible();
    await expect(params.getByText("audit_id", { exact: true })).toBeVisible();
    const newLook = await servedNewLook(page);
    const response = newLook
      ? page.locator("#getAudit details.api-examples")
      : page.locator("#getAudit details.api-fold", { hasText: "Response" });
    await response.locator("> summary").click();
    if (newLook) await response.locator("details.api-response > summary").click();
    await expect(response.locator("pre.api-code").last()).toBeVisible();
    const folded = await page.evaluate(() => document.documentElement.scrollHeight);
    const unfolded = await folds.evaluateAll((items) => {
      for (const item of items) item.open = true;
      return document.documentElement.scrollHeight;
    });
    expect(folded).toBeLessThan(unfolded * 0.8);
  });
}

for (const look of ["", "?look=new"]) {
  for (const width of [800, 1280]) {
    test(`on a ${width}px screen each operation's parameters start open${look ? " in the new look" : ""}`, async ({
      page
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/docs/api${look}`);
      await expect(firstOp(page).getByRole("tablist", { includeHidden: true })).toBeAttached();
      const params = page.locator("#getAudit :is(table.api-params, ul.api-param-list)");
      await expect(params).toBeVisible();
      await expect(params.getByText("audit_id", { exact: true })).toBeVisible();
      if (!(await servedNewLook(page))) {
        await expect(page.locator("#getAudit details.api-fold", { hasText: "Response" }).locator("pre")).toBeVisible();
        return;
      }
      await expect(page.locator("#getAudit details.api-more > summary")).toBeHidden();
      await expect(page.locator("#getAudit .api-sdk")).toBeVisible();
      const response = page.locator("#getAudit details.api-response");
      await expect(response).not.toHaveAttribute("open", "");
      if (width >= 1200) {
        await expect(page.locator("#getAudit details.api-examples pre.api-code").first()).toBeVisible();
        await expect(response.locator("> summary")).toBeHidden();
        await expect(response.locator("pre.api-code")).toBeVisible();
      }
    });
  }
}
