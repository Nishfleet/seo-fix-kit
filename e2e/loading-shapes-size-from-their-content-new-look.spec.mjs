import { expect, test } from "./fixtures.mjs";
import { trackedSite } from "./support/ai-visibility-site.mjs";
import { seed, signIn } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Page} page @param {string} url */
async function hold(page, url) {
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  const handler = async (route) => {
    await held;
    await route.continue();
  };
  await page.route(url, handler);
  return async () => {
    release();
    await page.unrouteAll({ behavior: "wait" });
  };
}

/** @param {import("@playwright/test").Locator} locator */
async function box(locator) {
  await expect(locator).toBeVisible();
  return locator.evaluate((node) => node.getBoundingClientRect().toJSON());
}

/** @param {import("@playwright/test").Locator} held @param {{ top: number, height: number }} drawn
 * @param {number} room @param {string} what */
async function sameRoom(held, drawn, room, what) {
  const shape = await box(held);
  expect(Math.abs(shape.height - drawn.height), `${what}: ${shape.height} held, ${drawn.height} drawn`).toBeLessThan(
    room
  );
  expect(Math.abs(shape.top - drawn.top), `${what} top: ${shape.top} held, ${drawn.top} drawn`).toBeLessThan(room);
}

test("AI visibility holds the room of its notice and summary cards on a browser's first visit", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-first-room");
  const cards = page.locator(".aiv-body .nl-cols .nl-card");
  const note = await box(page.locator(".aiv-single-run"));
  const named = await box(cards.nth(0));
  const side = await box(cards.nth(1));
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith("seofixkit_aiv_shape")) localStorage.removeItem(key);
  });
  await hold(page, "**/api/ai-visibility");
  await page.reload();
  const loading = page.getByRole("status", { name: "Loading AI visibility" });
  await sameRoom(loading.locator(".nl-ghost-block"), note, 5, "notice");
  await sameRoom(loading.locator(".aiv-nl-loading-card").nth(0), named, 28, "named card");
  await sameRoom(loading.locator(".aiv-nl-loading-card").nth(1), side, 28, "side card");
});

test("AI visibility reuses the card heights of a window nearly as wide", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-near-width");
  const width = isMobile ? 412 : 1440;
  const card = page.locator(".aiv-body .nl-cols .nl-card").first();
  await expect(card).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => Object.keys(localStorage).some((key) => key.endsWith(":heights"))))
    .toBe(true);
  await page.goto("/api/health");
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => name.endsWith(":heights")) || "";
    const heights = JSON.parse(localStorage.getItem(key) || "{}");
    for (const seen of Object.values(heights)) seen.named = 444;
    localStorage.setItem(key, JSON.stringify(heights));
  });
  await page.setViewportSize({ width: width - 24, height: 860 });
  await hold(page, "**/api/ai-visibility");
  await page.goto("/beta/ai-visibility?look=new");
  const held = page.getByRole("status", { name: "Loading AI visibility" }).locator(".aiv-nl-loading-card").first();
  await expect(held).toBeVisible();
  expect((await box(held)).height).toBeCloseTo(444, 0);
});

test("AI visibility waits in a centred shape while it doesn't know what the account tracks", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, testInfo, "aiv-unknown-shape");
  await hold(page, "**/api/ai-visibility");
  await hold(page, "**/api/beta/session");
  await page.goto("/beta/ai-visibility?look=new");
  const loading = page.getByRole("status", { name: "Loading AI visibility" });
  const art = await box(loading.locator(".aiv-nl-loading-art"));
  const frame = await box(loading);
  expect(Math.abs(art.left + art.width / 2 - (frame.left + frame.width / 2)), "drawing is centred").toBeLessThan(2);
  await expect(page.locator(".aiv-head .aiv-nl-loading-lede"), "the heading line has its place").toBeVisible();
});

test("the report's loading shape holds the header's buttons where they are drawn", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "report-head-actions");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  const release = await hold(page, `**/api/reports/${id}`);
  await page.goto(`/beta/reports/${id}?look=new`);
  const loading = page.getByRole("status", { name: "Loading report" });
  const menu = await box(loading.locator(".nl-skel-action-menu"));
  const main = await box(loading.locator(".nl-skel-action-main"));
  const card = await box(loading.locator(".nl-skel-card").first());
  await release();
  const header = page.locator(".report-header-actions");
  const drawnMenu = await box(header.getByLabel("More actions"));
  const drawnMain = await box(header.locator(".app-button"));
  for (const [what, held, drawn] of [
    ["menu", menu, drawnMenu],
    ["primary button", main, drawnMain]
  ]) {
    for (const side of ["left", "top", "width", "height"])
      expect(Math.abs(held[side] - drawn[side]), `${what} ${side}: ${held[side]} / ${drawn[side]}`).toBeLessThan(14);
  }
  expect(Math.abs((await box(page.locator(".rnl-hero"))).top - card.top), "first card").toBeLessThan(14);
});

test("Insights' loading tiles are as tall as the drawn tiles, on a first visit and after", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "insight-tile-heights");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const overview = page.getByRole("navigation", { name: "Insights overview" });
  const tiles = page.locator("#report-panel-insights .nl-skel-insights-tile");
  const heights = (locator) =>
    locator.evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().height)));
  for (const visit of ["first", "second"]) {
    const release = await hold(page, "**/content-inventory*");
    if (visit === "first") await page.goto(`/beta/reports/${id}?look=new#insights`);
    else await page.reload();
    await expect(tiles.first()).toBeVisible();
    const held = await heights(tiles);
    const panel = await box(page.locator("#report-panel-insights .nl-skel-insights-overview"));
    await release();
    await expect(overview).toBeVisible({ timeout: 15_000 });
    await expect(overview).toContainText("No rules yet");
    const drawn = await heights(overview.locator("li"));
    expect(held, `${visit} visit tiles`).toEqual(drawn);
    const landed = await box(overview);
    expect(Math.abs(landed.height - panel.height), `${visit} visit panel`).toBeLessThan(3);
  }
});
