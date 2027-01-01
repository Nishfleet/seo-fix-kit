import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { trackedSite, unnamedSite } from "./support/ai-visibility-site.mjs";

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

/** @param {import("@playwright/test").Page} page @param {string} pattern storage keys to drop, as a fresh browser would
 * Leaves the app first, so the page being left cannot write them again. */
const forget = async (page, pattern) => {
  await page.goto("/robots.txt");
  await page.evaluate((source) => {
    for (const key of Object.keys(localStorage)) if (new RegExp(source).test(key)) localStorage.removeItem(key);
  }, pattern);
};

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} tag
 * A signed-in account with a busy report whose Fix Pack is paid, on a host long enough to wrap on a phone. */
async function paidReport(page, request, testInfo, tag) {
  const email = uniqueEmail(testInfo, tag);
  await signIn(page, request, email, { look: "new" });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, busy: true, reportUrl: "https://orbit-bicycle-works-and-repairs.example/" }
    })
  ).json();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  return { id };
}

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
    await page.goto(`/beta/reports/${id}?look=new`);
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

/** @param {import("@playwright/test").Page} page @param {number} width
 * @param {number} slack how far a card may sit from its placeholder @param {number} [count] how many cards to compare
 * Loads AI visibility as a browser that has not measured it, and compares each card with its placeholder. */
async function expectAiCardsHeld(page, width, slack, count = 2) {
  await page.setViewportSize({ width, height: 860 });
  await page.goto("/beta/ai-visibility?look=new");
  const cards = page.locator(".nl-cols .nl-card");
  await expect(page.getByRole("table", { name: "Each question, per engine" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  const drawn = [await room(cards.nth(0)), await room(cards.nth(1))];
  await forget(page, "^seofixkit_aiv_shape:.*:(heights|lede)$");
  const release = await hold(page, "**/api/ai-visibility");
  await page.goto("/beta/ai-visibility?look=new");
  const loading = page.getByRole("status", { name: "Loading AI visibility" });
  for (const [index, card] of drawn.slice(0, count).entries()) {
    const held = loading.locator(".aiv-nl-loading-card").nth(index);
    await expect(held).toBeVisible();
    expect
      .soft(Math.abs((await room(held)).height - card.height), `card ${index} at ${width}`)
      .toBeLessThanOrEqual(slack);
  }
  await release();
  await expect(loading).toHaveCount(0);
}

test("in the new look AI visibility loads for the first time here with cards as tall as the drawn ones", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await trackedSite(page, request, testInfo, "first-ai-room");
  for (const width of isMobile ? [390] : [1440]) await expectAiCardsHeld(page, width, 3);
});

test("in the new look AI visibility with no brand named loads with cards as tall as the drawn ones", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await unnamedSite(page, request, testInfo, "first-ai-unnamed");
  for (const width of isMobile ? [390] : [1440]) await expectAiCardsHeld(page, width, 5, 1);
});

test("in the new look a paid report not opened here before loads its section map at the drawn height", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "the map stacks above the tabs on a phone");
  const { id } = await paidReport(page, request, testInfo, "first-map-room");
  for (const width of [390]) {
    await page.setViewportSize({ width, height: 860 });
    await page.goto(`/beta/reports/${id}?look=new`);
    const map = page.locator(".rnl-bands-card");
    await expect(map).toBeVisible();
    await expect(page.getByRole("link", { name: "Download fix files" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    const drawn = await room(map);
    await forget(page, "^sfk-report-(shape|heights):");
    const release = await hold(page, `**/api/reports/${id}`);
    await page.goto(`/beta/reports/${id}?look=new`);
    const held = page.getByRole("status", { name: "Loading report" }).locator(".nl-skel-map-card");
    await expect(held).toBeVisible();
    expect.soft(Math.abs((await room(held)).height - drawn.height), `map height at ${width}`).toBeLessThanOrEqual(4);
    await release();
    await expect(held).toHaveCount(0);
  }
});

test("in the new look the Repair board of a listed report loads with the header it draws on a first visit", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const { id } = await paidReport(page, request, testInfo, "first-board-head");
  for (const width of isMobile ? [390, 320] : [1440]) {
    await page.setViewportSize({ width, height: 860 });
    await page.goto(`/beta/reports/${id}?look=new#repair`);
    const head = page.locator(".rr5-view-head");
    await expect(head.getByRole("link", { name: "Download fix files" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    const drawn = await room(head);
    await forget(page, "^sfk-report-(shape|heights):");
    await page.goto("/beta/reports?look=new");
    await expect(page.getByRole("link", { name: /orbit-bicycle-works/ }).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    const release = await hold(page, `**/api/reports/${id}`);
    await page.goto(`/beta/reports/${id}?look=new#repair`);
    const held = page.getByRole("status", { name: "Loading Repair board" }).locator(".nl-skel-view-head");
    await expect(held).toBeVisible();
    await expect(held.locator(".app-button-secondary")).toHaveCount(1);
    expect.soft(Math.abs((await room(held)).height - drawn.height), `header at ${width}`).toBeLessThanOrEqual(3);
    await release();
  }
});

for (const [state, open] of /** @type {const} */ ([
  ["brands named", trackedSite],
  ["no brand named", unnamedSite]
])) {
  test(`in the new look the named-in-answers card and its placeholder are one height with ${state} and a two-line sentence`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    await open(page, request, testInfo, `named-card-${state.replaceAll(" ", "-")}`);
    await page.route("**/api/ai-visibility", async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      for (const site of json.sites)
        for (const row of site.latest.summary.prompts)
          row.providers[Object.keys(row.providers)[0]] = { error: "no answer" };
      await route.fulfill({ response, json });
    });
    for (const width of isMobile ? [390, 320] : [1440]) {
      await page.setViewportSize({ width, height: 860 });
      await page.goto("/beta/ai-visibility?look=new");
      const card = page.locator(".aiv-nl .nl-cols-main .nl-card");
      await expect(card.getByText(/didn't answer this week/)).toBeVisible();
      await page.waitForLoadState("networkidle");
      const drawn = await room(card);
      await forget(page, "^seofixkit_aiv_shape:.*:(heights|lede)$");
      let release = () => {};
      const held = new Promise((resolve) => (release = resolve));
      const gate = async (/** @type {import("@playwright/test").Route} */ route) => {
        await held;
        await route.fallback();
      };
      await page.route("**/api/ai-visibility", gate);
      await page.goto("/beta/ai-visibility?look=new");
      const loading = page.getByRole("status", { name: "Loading AI visibility" });
      const stand = loading.locator(".aiv-nl-loading-card").first();
      await expect(stand).toBeVisible();
      expect.soft(Math.abs((await room(stand)).height - drawn.height), `card at ${width}`).toBeLessThanOrEqual(1);
      release();
      await expect(loading).toHaveCount(0);
      await page.unroute("**/api/ai-visibility", gate);
    }
  });
}
