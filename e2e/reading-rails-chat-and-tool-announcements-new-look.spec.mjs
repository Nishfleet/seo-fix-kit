import { expect, test } from "./fixtures.mjs";

const wide = async ({ page }, testInfo, height = 900) => {
  test.skip(testInfo.project.name !== "desktop", "sets its own window size");
  await page.setViewportSize({ width: 1440, height });
};

const openChat = async (page) => {
  await expect(page.locator("#sfk-chat")).toBeAttached();
  await page.getByRole("main").getByRole("link", { name: "Chat with us" }).click();
};

test("the link builder announces its first problem after Clear", async ({ page }) => {
  await page.goto("/tools/utm-builder?look=new");
  await page.locator("[data-tool-clear]").click();
  await page.getByLabel("Page URL").pressSequentially("abc");
  await expect(page.locator("main [data-tool-live]")).toHaveText("Updated. 1 thing to fix.");
});

test("the open chat adds no second banner", async ({ page }) => {
  await page.goto("/support?look=new");
  await openChat(page);
  await expect(page.getByRole("dialog", { name: "Ask us anything" })).toBeVisible();
  await expect(page.locator("#sfk-chat header")).toHaveCount(0);
  await expect(page.getByRole("banner")).toHaveCount(1);
});

test("scrolling past the end of the chat leaves the page behind it still", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "sets its own window size");
  await page.setViewportSize({ width: 667, height: 375 });
  await page.goto("/support?look=new");
  await openChat(page);
  const form = page.locator("#sfk-chat form");
  await form.hover();
  const before = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, 600);
  await expect
    .poll(() => form.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop))
    .toBeLessThan(2);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
});

const RAILS = [
  "/privacy",
  "/terms",
  "/dpa",
  "/security",
  "/seo-myths",
  "/shopify-seo-audit",
  "/blog/soft-404-errors",
  "/docs/first-audit"
];

for (const path of RAILS) {
  test(`the contents list on ${path} marks the section being read`, async ({ page }, testInfo) => {
    await wide({ page }, testInfo);
    await page.goto(`${path}?look=new`);
    const links = page.locator("main nav.legal-toc a");
    const current = page.locator("main nav.legal-toc a[aria-current]");
    for (const at of [1, 2]) {
      const href = await links.nth(at).getAttribute("href");
      await page.evaluate((id) => document.getElementById(id).scrollIntoView(), href.slice(1));
      await expect(current).toHaveCount(1);
      await expect(current).toHaveAttribute("href", href);
    }
    await links.nth(1).click();
    await expect(current).toHaveAttribute("href", await links.nth(1).getAttribute("href"));
    const [marked, plain] = await Promise.all(
      [current, links.nth(0)].map((link) => link.evaluate((node) => getComputedStyle(node).color))
    );
    expect(marked).not.toBe(plain);
  });
}

for (const width of [320, 390, 820]) {
  test(`the Shopify audit page offers its contents at ${width}px`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "sets its own window size");
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/shopify-seo-audit?look=new");
    const jump = page.locator("main details.toc-jump");
    await jump.locator("summary", { hasText: "On this page" }).click();
    await jump.getByRole("link", { name: "What was rare in this sample" }).click();
    await expect(page.getByRole("heading", { name: "What was rare in this sample" })).toBeInViewport();
  });
}

for (const width of [1024, 1440]) {
  test(`SEO myths lists its headings once at ${width}px`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "sets its own window size");
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/seo-myths?look=new");
    await expect(page.locator("main nav.legal-toc")).toBeVisible();
    await expect(page.locator("main .myth-index")).toBeHidden();
  });
}

test("SEO myths keeps its list of myths under the headline on a phone", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "sets its own window size");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/seo-myths?look=new");
  await expect(page.locator("main .myth-index")).toBeVisible();
});
