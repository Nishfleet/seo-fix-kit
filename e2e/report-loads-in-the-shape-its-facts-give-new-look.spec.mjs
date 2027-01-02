import { expect, test } from "./fixtures.mjs";
import { seed, signIn } from "./support/report-session.mjs";

test.use({ reducedMotion: "reduce" });

/** @param {boolean} isMobile */
const widths = (isMobile) => (isMobile ? [390] : [900, 1101, 1180, 1440]);

/** @param {import("@playwright/test").Page} page @param {string} id */
async function hold(page, id) {
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route(`**/api/reports/${id}`, async (route) => {
    await held;
    await route.fallback();
  });
  return async () => {
    release();
    await page.unrouteAll({ behavior: "wait" });
  };
}

/** @param {import("@playwright/test").Locator} locator */
const box = (locator) =>
  locator.evaluate((node) => {
    const { top, height } = node.getBoundingClientRect();
    return { top: Math.round(top + window.scrollY), height: Math.round(height) };
  });

/** @param {import("@playwright/test").Page} page @param {string} id @param {number} width @param {string} how */
async function expectSmallReportShape(page, id, width, how) {
  const release = await hold(page, id);
  await page.goto(`/beta/reports/${id}?look=new`);
  const loading = page.locator(".nl-skel-report");
  await expect(loading.locator(".nl-skel-tabs")).toBeVisible();
  await expect(loading.locator(".nl-skel-map")).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  const before = {
    card: await box(loading.locator(".nl-skel-hero")),
    tabs: await box(loading.locator(".nl-skel-tabs"))
  };
  await release();
  await expect(loading).toHaveCount(0);
  await expect(page.locator(".rnl-hero")).toBeVisible();
  await expect(page.locator(".rnl-bands")).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  const after = { card: await box(page.locator(".rnl-hero")), tabs: await box(page.locator(".report-tabs")) };
  expect
    .soft(Math.abs(after.card.height - before.card.height), `${how} score card at ${width}`)
    .toBeLessThanOrEqual(40);
  expect.soft(Math.abs(after.tabs.top - before.tabs.top), `${how} tabs at ${width}`).toBeLessThanOrEqual(40);
}

/** @param {import("@playwright/test").Page} page */
const forget = async (page) => {
  await page.goto("/robots.txt");
  await page.evaluate(() => localStorage.clear());
};

test("a small report not opened here before loads with a short score card and no section map", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "small-shape");
  const id = await seed(request, { ownerEmail: email, reportUrl: "https://orbitbikes.example/" });
  for (const width of widths(isMobile)) {
    await page.setViewportSize({ width, height: 900 });
    await forget(page);
    await expectSmallReportShape(page, id, width, "direct link");
    await forget(page);
    await page.goto("/beta/reports?look=new");
    await expect(page.getByRole("link", { name: /orbitbikes/ }).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expectSmallReportShape(page, id, width, "from the list");
  }
});

test("a report the browser knows nothing about loads in the small report's shape", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "unknown-shape");
  const id = await seed(request, { ownerEmail: email, reportUrl: "https://orbitbikes.example/" });
  let answer = () => {};
  const asked = new Promise((resolve) => (answer = () => resolve(undefined)));
  await page.route("**/api/account/summary", async (route) => {
    await asked;
    await route.fallback();
  });
  await page.route("**/beta/reports/**", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      /<script type="application\/json" id="sfk-account-summary">.*?<\/script>/s,
      ""
    );
    await route.fulfill({ response, body });
  });
  await page.setViewportSize({ width: isMobile ? 390 : 1101, height: 900 });
  await forget(page);
  const release = await hold(page, id);
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.locator(".nl-skel-report .nl-skel-tabs")).toBeVisible();
  await expect(page.locator(".nl-skel-report .nl-skel-map")).toHaveCount(0);
  answer();
  await release();
  await expect(page.locator(".nl-skel-report")).toHaveCount(0);
});

/** @param {number} count @returns the pages of a site too small to fill its section map */
const mediumPages = (count) =>
  Array.from({ length: count }, (_, index) => ({
    url: `https://orbitbikes.example/${index < 8 ? "shop" : "blog"}/page-${index}`,
    score: 70,
    critical: 1,
    warnings: 0,
    notices: 0
  }));

test("a medium report not opened here before draws its section map as tall as its few pages make it", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "medium-shape");
  const id = await seed(request, {
    ownerEmail: email,
    reportUrl: "https://orbitbikes.example/",
    pageSummaries: mediumPages(14)
  });
  for (const width of isMobile ? [390] : [1101, 1180, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await forget(page);
    const release = await hold(page, id);
    await page.goto(`/beta/reports/${id}?look=new`);
    const held = page.locator(".nl-skel-report .nl-skel-map");
    await expect(held.locator(".nl-skel-map-row")).toHaveCount(2);
    await page.evaluate(() => document.fonts.ready);
    const before = await box(held);
    await release();
    const drawn = page.locator(".rnl-bands");
    await expect(drawn).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect.soft(Math.abs((await box(drawn)).height - before.height), `map at ${width}`).toBeLessThanOrEqual(20);
  }
});

for (const [kind, extra] of /** @type {const} */ ([
  ["small", {}],
  ["full", { busy: true }]
])) {
  test(`a ${kind} report loads its side cards as tall as they are drawn, before and after a visit`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(isMobile, "a phone draws no side column while loading");
    const email = await signIn(page, request, testInfo, `side-cards-${kind}`);
    const id = await seed(request, { ownerEmail: email, reportUrl: "https://orbitbikes.example/", ...extra });
    for (const width of [900, 1101, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await forget(page);
      for (const visit of ["first", "second"]) {
        const release = await hold(page, id);
        await page.goto(`/beta/reports/${id}?look=new`);
        const loading = page.locator(".nl-skel-report");
        await expect(loading.locator(".nl-skel-offer")).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const areas = await box(loading.locator(".nl-skel-side > :first-child"));
        const offer = await box(loading.locator(".nl-skel-offer"));
        await release();
        const side = page.locator(".report-layout .nl-side > .nl-card");
        await expect(side.nth(1)).toBeVisible();
        await page.waitForLoadState("networkidle");
        const limit = visit === "second" ? 2 : 10;
        expect
          .soft(Math.abs((await box(side.nth(0))).height - areas.height), `${visit} visit areas at ${width}`)
          .toBeLessThanOrEqual(limit);
        expect
          .soft(Math.abs((await box(side.nth(1))).height - offer.height), `${visit} visit offer at ${width}`)
          .toBeLessThanOrEqual(visit === "second" ? 2 : 40);
      }
    }
  });
}

test("a small report that stopped at its page limit loads with that line in its header", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "limit-shape");
  const id = await seed(request, { ownerEmail: email, reportUrl: "https://orbitbikes.example/", pageLimit: 3 });
  await page.setViewportSize({ width: isMobile ? 390 : 1101, height: 900 });
  for (const how of ["direct link", "from the list"]) {
    await forget(page);
    if (how === "from the list") {
      await page.goto("/beta/reports?look=new");
      await expect(page.getByRole("link", { name: /orbitbikes/ }).first()).toBeVisible();
      await page.waitForLoadState("networkidle");
    }
    const release = await hold(page, id);
    await page.goto(`/beta/reports/${id}?look=new`);
    const loading = page.locator(".nl-skel-report");
    await expect(loading.locator(".nl-skel-tabs")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const before = await box(loading.locator(".nl-skel-hero"));
    await release();
    await expect(page.locator(".report-header-meta")).toContainText("stopped at the 3-page limit");
    await page.waitForLoadState("networkidle");
    const after = await box(page.locator(".rnl-hero"));
    expect.soft(Math.abs(after.top - before.top), `${how} score card top`).toBeLessThanOrEqual(8);
  }
});
