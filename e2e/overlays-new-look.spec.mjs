import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const COMBOBOX = "Jump to a client, site, report or page";

async function seedReports(request, ownerEmail, count = 3) {
  for (let index = 0; index < count; index += 1) {
    await request.post("/__e2e/reports", {
      data: { ownerEmail, score: 60 + index, daysAgo: (count - index) * 7, reportUrl: `https://shop${index}.example/` }
    });
  }
}

/** Mean luminance (0 to 255) of a page region, read from a screenshot drawn on a canvas in the page. */
async function luminance(page, clip) {
  const shot = await page.screenshot({ clip, animations: "disabled" });
  return page.evaluate(async (data) => {
    const image = new window.Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    let total = 0;
    for (let index = 0; index < pixels.length; index += 4)
      total += 0.2126 * pixels[index] + 0.7152 * pixels[index + 1] + 0.0722 * pixels[index + 2];
    return total / (pixels.length / 4);
  }, shot.toString("base64"));
}

test("in the new look Chat has no floating button over the page, and Contact us in Help opens it", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "chat-clear");
  await signIn(page, request, email, { look: "new" });
  await seedReports(request, email, 14);
  await page.goto("/beta/reports");
  await expect(page.locator(".rl-table tbody tr")).toHaveCount(14);
  await page.waitForFunction(() => document.querySelector("#sfk-chat"));
  await expect(page.locator("#sfk-chat .sfk-chat-toggle")).toBeHidden();
  if (testInfo.project.name.includes("mobile")) return;
  await page.getByRole("button", { name: "Help" }).first().click();
  await page.getByRole("dialog", { name: "Help" }).getByRole("button", { name: "Contact us" }).click();
  await expect(page.locator("#sfk-chat .sfk-chat-panel")).toBeVisible();
});

test("in the new look search covers the tab bar with its scrim", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "scrim-hit");
  await signIn(page, request, email, { look: "new" });
  await seedReports(request, email, 1);
  await page.goto("/beta/reports");
  await expect(page.locator(".rl-table tbody tr")).toHaveCount(1);
  await page.waitForFunction(() => document.querySelector("#sfk-chat"));
  const viewport = page.viewportSize();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("combobox", { name: COMBOBOX })).toBeFocused();
  const points = [{ x: viewport.width - 24, y: viewport.height - 24 }];
  const tabs = page.getByRole("navigation", { name: "App tabs" });
  if (testInfo.project.name.includes("mobile")) {
    const bar = await tabs.boundingBox();
    points.push({ x: bar.x + 24, y: bar.y + bar.height / 2 });
  }
  const hits = await page.evaluate(
    (spots) => spots.map(({ x, y }) => document.elementFromPoint(x, y)?.matches("dialog.command-menu") || false),
    points
  );
  expect(hits, "the scrim, not the tab bar or the page, takes the tap").toEqual(points.map(() => true));
});

test("in the new look the search scrim darkens the page in dark mode", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "scrim-dark");
  await page.addInitScript(() => localStorage.setItem("seofixkit-appearance", "dark"));
  await signIn(page, request, email, { look: "new" });
  await seedReports(request, email, 1);
  await page.goto("/beta/reports");
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  const viewport = page.viewportSize();
  const clip = { x: 0, y: viewport.height - 160, width: 24, height: 80 };
  const before = await luminance(page, clip);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("combobox", { name: COMBOBOX })).toBeFocused();
  const after = await luminance(page, clip);
  expect(after, "the page behind the scrim is darker than before").toBeLessThan(before * 0.8);
});

test("in the new look every breadcrumb is grey", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "crumbs");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "crumbs.example" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 70, daysAgo: 1, reportUrl: "https://crumbs.example/" }
  });
  await page.goto("/beta/sites/crumbs.example");
  const siteCrumb = page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Sites" });
  await expect(siteCrumb).toBeVisible();
  const siteColour = await siteCrumb.evaluate((link) => getComputedStyle(link).color);
  await page.goto("/beta/reports");
  await page.locator(".rl-table tbody tr a").first().click();
  const reportCrumb = page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Reports" });
  await expect(reportCrumb).toBeVisible();
  await expect(reportCrumb).toHaveCSS("color", siteColour);
  const ink3 = await page.evaluate(() =>
    getComputedStyle(document.querySelector(".app-shell")).getPropertyValue("--ink-3").trim()
  );
  expect(ink3).toBe("#627189");
  expect(siteColour).toBe("rgb(98, 113, 137)");
});
