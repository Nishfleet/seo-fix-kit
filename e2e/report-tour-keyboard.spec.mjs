import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ showTour: true });

async function openReport(page, request, testInfo, tag) {
  const email = uniqueEmail(testInfo, tag);
  await signIn(page, request, email, { look: "new" });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  return id;
}

test("Esc ends the tour and returns focus to where it was", async ({ page, request }, testInfo) => {
  const id = await openReport(page, request, testInfo, "tour-esc-focus");
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await page.route("**/api/tours", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`/beta/reports/${id}?look=new`);
  const tab = page.locator("#report-tab-problems");
  await expect(tab).toBeVisible();
  await tab.focus();
  release();
  const card = page.locator(".coach-card");
  await expect(card.getByRole("button", { name: "Next" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  await expect(tab).toBeFocused();
});

test("Done ends the tour on the report's heading when nothing had focus before it", async ({
  page,
  request
}, testInfo) => {
  const id = await openReport(page, request, testInfo, "tour-done-focus");
  await page.goto(`/beta/reports/${id}?look=new`);
  const card = page.locator(".coach-card");
  await expect(card.getByRole("button", { name: "Next" })).toBeFocused();
  for (let step = 0; step < 8 && (await card.getByRole("button", { name: "Next" }).count()); step += 1)
    await page.keyboard.press("Enter");
  await expect(card.getByRole("button", { name: "Done" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(card).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
});

test("Tab stays inside the tour card", async ({ page, request }, testInfo) => {
  const id = await openReport(page, request, testInfo, "tour-tab");
  await page.goto(`/beta/reports/${id}?look=new`);
  const card = page.locator(".coach-card");
  await expect(card.getByRole("button", { name: "Next" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(card).toContainText("2 of");
  const inside = () => page.evaluate(() => Boolean(document.activeElement?.closest(".coach-card")));
  const seen = new Set();
  for (const key of ["Tab", "Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab"]) {
    await page.keyboard.press(key);
    expect(await inside(), `focus after ${key}`).toBe(true);
    seen.add(await page.evaluate(() => document.activeElement?.textContent));
  }
  expect([...seen].sort()).toEqual(["Back", "Next", "Skip tour"]);
});

test("the tour's problems step sits above the rows it describes", async ({ page, request }, testInfo) => {
  const id = await openReport(page, request, testInfo, "tour-place");
  await page.goto(`/beta/reports/${id}?look=new`);
  const card = page.getByRole("dialog", { name: "Problems, worst first" });
  await expect(card).toBeVisible();
  await expect
    .poll(async () => {
      const box = await card.boundingBox();
      const tab = await page.locator("#report-tab-problems").boundingBox();
      return box && tab && box.y >= 0 && box.y + box.height <= tab.y;
    }, "the card ends above the To fix tab, clear of its rows")
    .toBe(true);
});

for (const [how, end] of [
  ["Esc", (page) => page.keyboard.press("Escape")],
  ["Skip tour", (page) => page.locator(".coach-card").getByRole("button", { name: "Skip tour" }).click()]
])
  test(`${how} ends the tour on a scrolled report without scrolling it back to the top`, async ({
    page,
    request
  }, testInfo) => {
    const id = await openReport(page, request, testInfo, `tour-keeps-scroll-${how === "Esc" ? "esc" : "skip"}`);
    await page.goto(`/beta/reports/${id}?look=new`);
    const card = page.locator(".coach-card");
    await expect(card.getByRole("button", { name: "Next" })).toBeFocused();
    await page.evaluate(() => window.scrollTo(0, 248));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    const before = await page.evaluate(() => window.scrollY);
    await end(page);
    await expect(card).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });
