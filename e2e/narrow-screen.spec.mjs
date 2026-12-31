import { ROOT_PUBLIC_PATHS } from "../shared/audit-engine.js";
import { APP_SECTIONS } from "../src/lib/app-sections.js";
import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const NARROW = { width: 320, height: 640 };

test.use({ viewport: NARROW });
test.skip(({ isMobile }) => !isMobile, "one phone run is enough");

function offScreenElements(page) {
  return page.evaluate(() => {
    const screenWidth = document.documentElement.clientWidth;
    const scrollsSideways = (element) => {
      const style = getComputedStyle(element);
      return ["auto", "scroll"].includes(style.overflowX) && element.scrollWidth > element.clientWidth;
    };
    const loopsForever = (element) => getComputedStyle(element).animationIterationCount === "infinite";
    const meantToLeaveTheScreen = (element) => {
      for (let node = element; node && node !== document.body; node = node.parentElement) {
        if (loopsForever(node) || (node !== element && scrollsSideways(node))) return true;
      }
      return false;
    };
    const describe = (element) => {
      const id = element.id ? `#${element.id}` : "";
      const classes = [...element.classList].map((name) => `.${name}`).join("");
      const text = (element.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40);
      return `${element.tagName.toLowerCase()}${id}${classes} "${text}"`;
    };
    const offenders = [];
    for (const element of document.body.querySelectorAll("*")) {
      const rect = element.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) continue;
      if (rect.right <= screenWidth + 1 && rect.left >= -1) continue;
      if (rect.right <= 0) continue;
      if (getComputedStyle(element).visibility === "hidden") continue;
      if (element.closest("[inert], [aria-hidden='true']")) continue;
      if (meantToLeaveTheScreen(element)) continue;
      offenders.push(`${describe(element)} spans ${Math.round(rect.left)}..${Math.round(rect.right)}px`);
    }
    return {
      screenWidth,
      pageWidth: document.documentElement.scrollWidth,
      offenders: offenders.slice(0, 10)
    };
  });
}

/** @description waits until nothing on screen is still loading. Tab panels the person can't see may still be
 *   fetching in the background (Share, history, repair board); those don't change the layout being measured, so a
 *   slow request there must not fail a check about what fits on screen @param {import("@playwright/test").Page} page */
async function expectNothingLoadingOnScreen(page) {
  await expect(page.locator(".app-loading, [aria-busy='true']").filter({ visible: true })).toHaveCount(0);
}

async function expectFitsOnScreen(page) {
  const { screenWidth, pageWidth, offenders } = await offScreenElements(page);
  expect(pageWidth, "the page scrolls sideways").toBeLessThanOrEqual(screenWidth);
  expect(offenders, "elements reach past the screen edge, so they are cut off").toEqual([]);
}

for (const path of ROOT_PUBLIC_PATHS) {
  test(`${path} fits a 320px screen`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response.status()).toBe(200);
    await expect(page.locator("h1")).toBeVisible();
    await expectFitsOnScreen(page);
  });
}

test("/docs/api fits a 320px screen in the new look, request language tabs included", async ({ page }) => {
  const response = await page.goto("/docs/api?look=new");
  expect(response.status()).toBe(200);
  await expect(page.locator("html")).toHaveAttribute("data-look", "new");
  await expect(page.locator("#createAudit").getByRole("tablist", { includeHidden: true })).toBeAttached();
  await expectFitsOnScreen(page);
});

test("an integration page with a long source name fits a 320px screen in the new look", async ({ page }) => {
  const response = await page.goto("/integrations/server-logs?look=new");
  expect(response.status()).toBe(200);
  await expect(page.locator("html")).toHaveAttribute("data-look", "new");
  await expect(page.locator(".art-connect")).toBeVisible();
  await expectFitsOnScreen(page);
});

test("every signed-in section and a report fit a 320px screen", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "narrow");
  await signIn(page, request, email);

  await page.route("**/api/pricing-preview", (route) =>
    route.fulfill({ json: { pricing: { displayPrice: "$49", currency: "USD" } } })
  );
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();

  for (const path of [...APP_SECTIONS.map((section) => section.path), `/beta/reports/${id}`]) {
    await test.step(path, async () => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectNothingLoadingOnScreen(page);
      await expectFitsOnScreen(page);
    });
  }
});

test("in the new look a report's filter menus stay on a 320px screen, closed and open", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "narrow-menus");
  await signIn(page, request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectNothingLoadingOnScreen(page);
  await expectFitsOnScreen(page);

  for (const label of ["Severity", "Sort"]) {
    await test.step(label, async () => {
      await page.locator(".rnl-pill-summary", { hasText: label }).click();
      const panel = page.getByRole("group", { name: label });
      await expect(panel).toBeVisible();
      await expectFitsOnScreen(page);
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
    });
  }
});

function afterNextPaint(page) {
  return page.evaluate(
    () => new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)))
  );
}

test("in the new look the Sort menu opens inside a 320px screen and stays inside when the screen narrows", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "narrow-sort");
  await signIn(page, request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectNothingLoadingOnScreen(page);

  const opened = await page.evaluate(async () => {
    const summary = [...document.querySelectorAll(".rnl-pill-summary")].find((node) =>
      node.textContent.includes("Sort")
    );
    summary.click();
    await Promise.resolve();
    const box = summary.parentElement.querySelector("[role='group']").getBoundingClientRect();
    return { left: Math.round(box.left), right: Math.round(box.right), screen: document.documentElement.clientWidth };
  });
  expect(opened.left, "the Sort menu starts past the left edge as it opens").toBeGreaterThanOrEqual(0);
  expect(opened.right, "the Sort menu runs past the right edge as it opens").toBeLessThanOrEqual(opened.screen);
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 480, height: 640 });
  await page.locator(".rnl-pill-summary", { hasText: "Sort" }).click();
  await expect(page.getByRole("group", { name: "Sort" })).toBeVisible();
  await page.setViewportSize(NARROW);
  await afterNextPaint(page);
  await expectFitsOnScreen(page);
});

test("on a phone the Chat pill stays off the page and opens from the More menu @old-look", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "chat");
  await signIn(page, request, email);
  await expect(page.locator("#sfk-chat")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Questions? Chat with us" })).toBeHidden();

  await page.getByRole("navigation", { name: "App tabs" }).getByRole("button", { name: "More" }).click();
  await page.getByRole("navigation", { name: "More pages" }).getByRole("button", { name: "Chat with us" }).click();
  await expect(page.getByRole("dialog", { name: "Ask us anything" })).toBeVisible();
  await expectFitsOnScreen(page);
});
