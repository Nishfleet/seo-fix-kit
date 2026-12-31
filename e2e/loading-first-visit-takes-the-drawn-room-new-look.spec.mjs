import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { trackedSite } from "./support/ai-visibility-site.mjs";

/** @param {boolean} isMobile */
const widths = (isMobile) => (isMobile ? [320, 390] : [1440]);

/** @param {import("@playwright/test").Page} page @param {string} url */
async function hold(page, url) {
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await page.route(url, async (route) => {
    await held;
    await route.continue();
  });
  return async () => {
    release();
    await page.unrouteAll({ behavior: "wait" });
  };
}

/** @param {import("@playwright/test").Locator} locator @returns {Promise<{ top: number, height: number }>} */
const room = (locator) =>
  locator.evaluate((node) => {
    const { top, height } = node.getBoundingClientRect();
    return { top: top + window.scrollY, height };
  });

/** @param {import("@playwright/test").Page} page @param {string} pattern storage keys to drop, as a fresh browser would */
const forget = (page, pattern) =>
  page.evaluate((source) => {
    for (const key of Object.keys(localStorage)) if (new RegExp(source).test(key)) localStorage.removeItem(key);
  }, pattern);

test("in the new look a report not opened here before loads with its header and score card where it draws them", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "first-report-room");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" }
    })
  ).json();
  for (const width of widths(isMobile)) {
    await page.setViewportSize({ width, height: 860 });
    await page.goto(`/beta/reports/${id}?look=new`);
    const card = page.locator(".rnl-hero");
    await expect(card).toBeVisible();
    await expect(page.locator(".rnl-bands")).toBeVisible();
    await expect(page.getByRole("link", { name: "Download fix files" }).or(page.locator("#fix-pack"))).toBeVisible();
    await page.waitForLoadState("networkidle");
    const drawn = {
      head: await room(page.locator(".report-header")),
      card: await room(card)
    };
    await forget(page, "^sfk-report-(shape|heights):");
    const release = await hold(page, `**/api/reports/${id}`);
    await page.reload();
    const loading = page.getByRole("status", { name: "Loading report" });
    await expect(loading.locator(".nl-skel-hero")).toBeVisible();
    const held = {
      head: await room(loading.locator(".nl-skel-report-head")),
      card: await room(loading.locator(".nl-skel-hero"))
    };
    expect.soft(Math.abs(held.head.height - drawn.head.height), `header height at ${width}`).toBeLessThanOrEqual(2);
    expect.soft(Math.abs(held.card.top - drawn.card.top), `score card top at ${width}`).toBeLessThanOrEqual(2);
    await release();
    await expect(loading).toHaveCount(0);
  }
});

/** @param {import("@playwright/test").Locator} card @returns {Promise<number>} the room of the line that says an engine
 *   didn't answer, which depends on what the check found, so no placeholder can know it beforehand */
const silentEngineRoom = (card) =>
  card
    .getByText(/didn't answer/)
    .evaluate((node) => node.getBoundingClientRect().height + parseFloat(getComputedStyle(node.parentElement).rowGap));

test("in the new look AI visibility loads for the first time here with cards as tall as the drawn ones", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await trackedSite(page, request, testInfo, "first-ai-room");
  for (const width of widths(isMobile)) {
    await page.setViewportSize({ width, height: 860 });
    await page.goto("/beta/ai-visibility?look=new");
    const cards = page.locator(".nl-cols .nl-card");
    await expect(page.getByRole("table", { name: "Each question, per engine" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    const drawn = [await room(cards.nth(0)), await room(cards.nth(1))];
    drawn[0].height -= await silentEngineRoom(cards.nth(0));
    await forget(page, "^seofixkit_aiv_shape:.*:(heights|lede)$");
    const release = await hold(page, "**/api/ai-visibility");
    await page.reload();
    const loading = page.getByRole("status", { name: "Loading AI visibility" });
    for (const [index, card] of drawn.entries()) {
      const held = loading.locator(".aiv-nl-loading-card").nth(index);
      await expect(held).toBeVisible();
      expect
        .soft(Math.abs((await room(held)).height - card.height), `card ${index} height at ${width}`)
        .toBeLessThanOrEqual(3);
    }
    await release();
    await expect(loading).toHaveCount(0);
  }
});
