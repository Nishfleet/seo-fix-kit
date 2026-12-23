import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const COMBOBOX = "Jump to a client, site, report or page";

async function seedReports(request, ownerEmail, count = 3) {
  for (let index = 0; index < count; index += 1) {
    await request.post("/__e2e/reports", {
      data: { ownerEmail, score: 60 + index, daysAgo: (count - index) * 7, reportUrl: `https://shop${index}.example/` }
    });
  }
}

async function chatButton(page) {
  const toggle = page.locator("#sfk-chat .sfk-chat-toggle");
  await expect(toggle).toBeVisible();
  return toggle;
}

function overlaps(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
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

test("in the new look the Chat button never covers the last report row", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "chat-clear");
  await signIn(page, request, email, { look: "new" });
  await seedReports(request, email, 14);
  await page.goto("/beta/reports");
  const rows = page.locator(".rl-table tbody tr");
  await expect(rows).toHaveCount(14);
  const toggle = await chatButton(page);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect(await page.evaluate(() => window.scrollY), "the list is long enough to scroll").toBeGreaterThan(0);
  const last = await rows.last().boundingBox();
  const chat = await toggle.boundingBox();
  expect(overlaps(last, chat), "the last row is clear of the Chat button").toBe(false);
  if (!testInfo.project.name.includes("mobile")) {
    const table = await page.locator(".rl-table").boundingBox();
    expect(chat.x, "on a computer the Chat button sits right of the table").toBeGreaterThanOrEqual(
      table.x + table.width
    );
  } else {
    const tabs = await page.getByRole("navigation", { name: "App tabs" }).boundingBox();
    expect(chat.y + chat.height, "the Chat button sits above the tab bar").toBeLessThanOrEqual(tabs.y);
  }
});

test("in the new look search covers the Chat button and the tab bar with its scrim", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "scrim-hit");
  await signIn(page, request, email, { look: "new" });
  await seedReports(request, email, 1);
  await page.goto("/beta/reports");
  const toggle = await chatButton(page);
  const chat = await toggle.boundingBox();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("combobox", { name: COMBOBOX })).toBeFocused();
  const points = [{ x: chat.x + chat.width / 2, y: chat.y + chat.height / 2 }];
  const tabs = page.getByRole("navigation", { name: "App tabs" });
  if (await tabs.isVisible()) {
    const bar = await tabs.boundingBox();
    points.push({ x: bar.x + 24, y: bar.y + bar.height / 2 });
  }
  const hits = await page.evaluate(
    (spots) => spots.map(({ x, y }) => document.elementFromPoint(x, y)?.matches("dialog.command-menu") || false),
    points
  );
  expect(hits, "the scrim, not the Chat button or the tab bar, takes the tap").toEqual(points.map(() => true));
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
