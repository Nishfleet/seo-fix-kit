import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { holdRequests, settle, shiftSinceStart, startCounting, watchLayoutShifts } from "./layout-shift.mjs";

test.use({ reducedMotion: "reduce" });

/** @description Where the element matching `selector` is on the page right now. The element is looked up and measured
 * in one step, so a stand-in swapped for the real thing between a lookup and a measurement can't read as a zero box.
 * @param {import("@playwright/test").Page} page @param {string} selector */
const placeOf = (page, selector) =>
  page.evaluate((query) => {
    const box = document.querySelector(query)?.getBoundingClientRect();
    return box ? { x: Math.round(box.left + window.scrollX), y: Math.round(box.top + window.scrollY) } : null;
  }, selector);

/** @description Counts the frames, after `selector` is first drawn, in which nothing matching it is drawn.
 * @param {import("@playwright/test").Page} page @param {string} selector */
const watchForGaps = (page, selector) =>
  page.addInitScript((query) => {
    const watch = { drawn: false, gaps: 0 };
    Object.defineProperty(window, "drawGaps", { value: watch });
    const frame = () => {
      const shown = [...document.querySelectorAll(query)].some((node) => node.getBoundingClientRect().width > 0);
      if (shown) watch.drawn = true;
      else if (watch.drawn) watch.gaps += 1;
      window.requestAnimationFrame(frame);
    };
    window.requestAnimationFrame(frame);
  }, selector);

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
  await watchForGaps(page, ".crawl-map");
  const release = await holdRequests(page, /\/assets\/SparkNotes-[^/]+\.js$/);
  await page.goto("/beta/sites/notes-still.example");
  await expect(page.getByLabel("Score at each check")).toBeVisible();
  await expect(page.locator(".crawl-map")).toBeVisible();
  await settle(page);
  const before = await placeOf(page, ".crawl-map");
  await startCounting(page);
  release();
  await expect(page.locator(".nl-site-overview .spark-notes-details summary")).toHaveText(/notes? on this trend/);
  await expect(page.locator(".nl-site-overview .chart-note").first()).toBeAttached();
  await expect(page.locator(".crawl-map:not(.nl-map-placeholder)")).toBeVisible();
  await settle(page);
  expect(await placeOf(page, ".crawl-map"), "the page map stays where it was first drawn").toEqual(before);
  expect(
    await page.evaluate(() => /** @type {any} */ (window).drawGaps.gaps),
    "frames with no page map once it was drawn"
  ).toBe(0);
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
  await settle(page);
  const before = await placeOf(page, ".developer-key-bar .app-button");
  await startCounting(page);
  release();
  await expect(page.getByText("0 of 5 keys")).toBeVisible();
  await expect(create).toBeEnabled();
  await settle(page);
  expect(
    await placeOf(page, ".developer-key-bar .app-button"),
    "Create API key stays where it was first drawn"
  ).toEqual(before);
  expect(await shiftSinceStart(page), "nothing on the page moves when the keys finish loading").toBe(0);
});
