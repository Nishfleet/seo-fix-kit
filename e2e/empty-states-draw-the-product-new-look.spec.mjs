import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Locator} art */
const shapesOf = (art) =>
  art.evaluate((svg) => [...svg.children].map((shape) => `${shape.tagName}.${shape.getAttribute("class")}`).join(" "));

test("each empty list draws a small picture of its own product surface", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "empty-art");
  await signIn(page, request, email, { look: "new" });

  await page.goto("/beta/reports?look=new");
  const report = page.locator(".app-empty-state").filter({ hasText: "Run your first audit" }).locator(".app-empty-art");
  await expect(report).toBeVisible();
  await expect(report).toHaveAttribute("data-kind", "report");
  await expect(report.locator(".ev-ring"), "a report card has its score ring").toHaveCount(1);
  await expect(report.locator(".ev-bad, .ev-warn"), "and its ranked problems").toHaveCount(3);
  const pictures = [await shapesOf(report)];

  await page.goto("/beta/sites?look=new");
  await expect(page.getByRole("textbox").first(), "the add form shows on an empty Sites page").toBeVisible();
  const site = page.locator(".app-empty-state").filter({ hasText: "No sites yet" }).locator(".app-empty-art");
  await expect(site, "beside the add form, the empty list still shows what a site row looks like").toBeVisible();
  await expect(site).toHaveAttribute("data-kind", "site");
  await expect(site.locator(".ev-good"), "a site row has its status dot").toHaveCount(1);
  pictures.push(await shapesOf(site));

  await page.goto("/beta/developers/keys?look=new");
  const key = page.locator(".app-empty-state").filter({ hasText: "No API keys yet" }).locator(".app-empty-art");
  await expect(key).toBeVisible();
  await expect(key).toHaveAttribute("data-kind", "key");
  await expect(key.locator(".ev-key").first()).toBeAttached();
  pictures.push(await shapesOf(key));

  await page.goto("/beta/agency?look=new");
  const client = page.locator(".agency-locked-visual .app-empty-art");
  await expect(client).toBeVisible();
  await expect(client).toHaveAttribute("data-kind", "client");
  await expect(client.locator(".ev-card")).toBeAttached();
  pictures.push(await shapesOf(client));

  expect(new Set(pictures).size, "no two surfaces share one picture").toBe(4);
});

test("an empty list's picture is drawn in the theme's own card colours, light and dark", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "empty-art-theme");
  await signIn(page, request, email, { look: "new" });
  const fills = async () => {
    await page.goto("/beta/reports?look=new");
    const card = page.locator(".app-empty-art .ev-card");
    await expect(card).toBeVisible();
    return card.evaluate((shape) => {
      const shell = getComputedStyle(document.querySelector(".app-shell"));
      return { fill: getComputedStyle(shape).fill, card: shell.getPropertyValue("--surface-card").trim() };
    });
  };
  await page.emulateMedia({ colorScheme: "light" });
  await page.evaluate(() => localStorage.setItem("seofixkit-appearance", "light"));
  const light = await fills();
  await page.emulateMedia({ colorScheme: "dark" });
  await page.evaluate(() => localStorage.setItem("seofixkit-appearance", "dark"));
  const dark = await fills();
  expect(light.fill).not.toBe(dark.fill);
  expect(light.fill).not.toBe("rgb(0, 0, 0)");
  expect(dark.fill).not.toBe("rgb(0, 0, 0)");
});
