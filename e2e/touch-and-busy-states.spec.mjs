import { expect, test } from "./fixtures.mjs";

const TABLET = { hasTouch: true, isMobile: true, viewport: { width: 820, height: 1180 } };

async function shortTargets(page, selector) {
  return page
    .locator(selector)
    .evaluateAll((nodes) =>
      nodes
        .filter((node) => node.getClientRects().length && node.getBoundingClientRect().height < 40)
        .map((node) => `${node.textContent.trim().slice(0, 40)} ${Math.round(node.getBoundingClientRect().height)}`)
    );
}

test("on a touch tablet the logo, help sidebar links and check-area headers are at least 40px tall", async ({
  browser
}) => {
  const context = await browser.newContext(TABLET);
  const page = await context.newPage();
  await page.goto("/docs/first-audit?look=new");
  await page.waitForFunction(() => document.querySelector("main .side-nav a"));
  expect(await shortTargets(page, ".site-header .brand, main .side-nav a")).toEqual([]);
  await page.goto("/checks?look=new");
  expect(await shortTargets(page, "main .check-area > summary")).toEqual([]);
  await context.close();
});

test("a tap anywhere on a check row opens that check's issue page", async ({ browser }) => {
  const context = await browser.newContext(TABLET);
  const page = await context.newPage();
  await page.goto("/checks?look=new");
  const row = page.locator("main .check-list li:has(> a)").first();
  await row.evaluate((node) => node.closest("details")?.setAttribute("open", ""));
  const href = await row.locator("a").getAttribute("href");
  const box = await row.boundingBox();
  await page.mouse.click(box.x + box.width - 8, box.y + box.height / 2);
  await expect(page).toHaveURL(href);
  await context.close();
});

test("the chat button is hidden while the phone menu is open", async ({ browser }) => {
  const context = await browser.newContext(TABLET);
  const page = await context.newPage();
  await page.goto("/support?look=new");
  await page.locator(".site-menu-button").click();
  await expect(page.locator("#site-nav[data-open]")).toBeVisible();
  await expect(page.locator("#sfk-chat")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.locator("#site-nav[data-open]")).toHaveCount(0);
  await context.close();
});

test("the home inbox card keeps a very long email inside the card on a 320px phone", async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 700 } });
  const page = await context.newPage();
  await page.route("**/api/access/request", (route) => route.fulfill({ json: { ok: true, status: "sent" } }));
  await page.goto("/?look=new");
  await page.waitForFunction(() => document.querySelector(".nh") && document.querySelector("#site-nav[data-keys]"));
  await page.locator("#email").fill(`averyveryverylongmailboxname.forthetest@${"sub".repeat(6)}.shop.example`);
  await page.locator("#get-started").getByRole("button", { name: "Start free" }).click();
  const card = page.locator(".access-sent");
  await expect(card).toBeVisible();
  const overflow = await card.evaluate((node) =>
    [...node.querySelectorAll("strong, a, button")].some(
      (child) => child.getBoundingClientRect().right > node.getBoundingClientRect().right + 1
    )
  );
  expect(overflow).toBe(false);
  expect(await card.evaluate((node) => node.getBoundingClientRect().right)).toBeLessThanOrEqual(320);
  await context.close();
});

test.describe("failed and slow checks", () => {
  test.use({ allowFailedRequests: true });

  test("a live tool says the check didn't run when the server fails without a message", async ({ page }) => {
    await page.route("**/api/tools/live", (route) => route.fulfill({ status: 502, json: {} }));
    await page.goto("/tools/redirect-checker");
    await page.getByLabel("Page URL").fill("http://shop.example/old");
    await page.getByRole("button", { name: "Check", exact: true }).click();
    const output = page.locator("[data-tool-output]");
    await expect(output.getByText(/didn’t run/).first()).toBeVisible();
    await expect(output).not.toContainText("undefined");
  });

  test("the page check keeps focus on its button while a check runs", async ({ page }) => {
    let release;
    const held = new Promise((resolve) => (release = resolve));
    await page.route("**/api/public-check", async (route) => {
      await held;
      await route.fulfill({ status: 500, json: { error: "Rendering timed out.", code: "RENDER_TIMEOUT" } });
    });
    await page.goto("/check?look=new");
    await page.locator("#url-input").fill("https://example.com");
    await page.locator("#check-button").focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#check-button")).toHaveAttribute("aria-disabled", "true");
    await expect(page.locator("#check-button")).toBeFocused();
    await page.keyboard.press("Enter");
    release();
    await expect(page.locator("#check-button")).not.toHaveAttribute("aria-disabled", "true");
  });
});
