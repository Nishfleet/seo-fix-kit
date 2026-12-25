import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { holdRequests, settle, shiftSinceStart, startCounting, watchLayoutShifts } from "./layout-shift.mjs";

test.use({ reducedMotion: "reduce" });

/** @param {import("@playwright/test").Locator} locator */
const placeOf = (locator) =>
  locator.evaluate((node) => {
    const box = node.getBoundingClientRect();
    return { x: Math.round(box.left + window.scrollX), y: Math.round(box.top + window.scrollY) };
  });

test("in the new look the site overview draws its trend notes line with the card, so the page map below never moves down", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
  const email = uniqueEmail(testInfo, "site-notes-still");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "notes-still.example" } });
  const scores = [61, 61, 60, 61, 60, 60, 59, 59, 58, 58, 58, 53];
  for (const [index, score] of scores.entries())
    await request.post("/__e2e/reports", {
      data: {
        ownerEmail: email,
        score,
        daysAgo: (scores.length - 1 - index) * 7 + 1,
        reportUrl: "https://notes-still.example/"
      }
    });
  await watchLayoutShifts(page);
  const release = await holdRequests(page, /\/assets\/SparkNotes-[^/]+\.js$/);
  await page.goto("/beta/sites/notes-still.example");
  await expect(page.getByLabel("Score at each check")).toBeVisible();
  const map = page.locator(".crawl-map");
  await expect(map).toBeVisible();
  const before = await placeOf(map);
  await startCounting(page);
  release();
  await expect(page.locator(".nl-site-overview .spark-notes-details summary")).toHaveText(/notes? on this trend/);
  await expect(page.locator(".nl-site-overview .chart-note").first()).toBeAttached();
  await settle(page);
  expect(await placeOf(map), "the page map stays where it was first drawn").toEqual(before);
  expect(await shiftSinceStart(page), "nothing on the page moves when the trend notes finish loading").toBe(0);
});

test("in the new look Developers draws Create API key in its place before the keys load, so it never slides across", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "dev-key-still"), { look: "new" });
  await watchLayoutShifts(page);
  const release = await holdRequests(page, "**/api/developer");
  await page.goto("/beta/developers");
  const create = page.getByRole("button", { name: "Create API key" });
  await expect(create).toBeVisible();
  const before = await placeOf(create);
  await startCounting(page);
  release();
  await expect(page.getByText("0 of 5 keys")).toBeVisible();
  await expect(create).toBeEnabled();
  await settle(page);
  expect(await placeOf(create), "Create API key stays where it was first drawn").toEqual(before);
  expect(await shiftSinceStart(page), "nothing on the page moves when the keys finish loading").toBe(0);
});
