import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { trackedSite } from "./support/ai-visibility-site.mjs";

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

/** @param {import("@playwright/test").Locator} locator @returns {Promise<{ top: number, height: number, width: number }>} */
const room = (locator) =>
  locator.evaluate((node) => {
    const { top, height, width } = node.getBoundingClientRect();
    return { top: top + window.scrollY, height, width };
  });

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} tag @param {string} host */
async function busyReport(page, request, testInfo, tag, host = "orbitbikes.example") {
  const email = uniqueEmail(testInfo, tag);
  await signIn(page, request, email, { look: "new" });
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, busy: true, reportUrl: `https://${host}/` } })
  ).json();
  return { email, id };
}

/** @param {import("@playwright/test").Page} page */
const spaceLetters = (page) =>
  page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "body * { letter-spacing: 0.04em !important; }";
      document.head.append(style);
    });
  });

test("in the new look AI visibility loads with cards as tall as the drawn ones", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await trackedSite(page, request, testInfo, "ai-card-room");
  for (const width of isMobile ? [412, 360, 320] : [1440]) {
    await page.setViewportSize({ width, height: 860 });
    await page.goto("/beta/ai-visibility?look=new");
    const cards = page.locator(".nl-cols .nl-card");
    const table = page.getByRole("table", { name: "Each question, per engine" });
    await expect(table).toBeVisible();
    await page.waitForLoadState("networkidle");
    const drawn = [await room(cards.nth(0)), await room(cards.nth(1))];
    const release = await hold(page, "**/api/ai-visibility");
    await page.reload();
    const loading = page.getByRole("status", { name: "Loading AI visibility" });
    for (const [index, card] of drawn.entries()) {
      const held = loading.locator(".aiv-nl-loading-card").nth(index);
      await expect(held).toBeVisible();
      expect(Math.abs((await room(held)).height - card.height), `card ${index} at ${width}`).toBeLessThanOrEqual(3);
    }
    await release();
    await expect(loading).toHaveCount(0);
  }
});

test("in the new look the Repair board loads with its filters across the row", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const { id } = await busyReport(page, request, testInfo, "board-filter-room");
  for (const width of isMobile ? [412, 360, 320] : [1440, 800]) {
    await page.setViewportSize({ width, height: 860 });
    await page.goto(`/beta/reports/${id}?look=new#repair`);
    const filters = page.locator("#report-panel-repair .repair-filters .repair-filter");
    await expect(filters.first()).toBeVisible();
    await expect(page.locator("#report-panel-repair .issue-board-row-loading")).toHaveCount(0);
    await page.waitForLoadState("networkidle");
    const drawn = [await room(filters.nth(0)), await room(filters.nth(1))];
    const release = await hold(page, `**/api/reports/${id}`);
    await page.reload();
    const held = page.getByRole("status", { name: "Loading Repair board" }).locator(".nl-skel-board-filter");
    await expect(held.first()).toBeAttached();
    for (const [index, filter] of drawn.entries()) {
      const box = await room(held.nth(index));
      expect(Math.abs(box.width - filter.width), `filter ${index} width at ${width}`).toBeLessThanOrEqual(3);
      expect(Math.abs(box.top - filter.top), `filter ${index} top at ${width}`).toBeLessThanOrEqual(3);
    }
    await release();
  }
});

for (const [view, title] of /** @type {const} */ ([
  ["share", "Share"],
  ["repair", "Repair board"]
])) {
  test(`in the new look the ${title} view loads with the header it draws`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    await spaceLetters(page);
    const { id } = await busyReport(page, request, testInfo, `${view}-header-room`, "orbit-bicycle-works.example");
    for (const width of isMobile ? [412, 360, 320] : [1440]) {
      await page.setViewportSize({ width, height: 860 });
      await page.goto(`/beta/reports/${id}?look=new#${view}`);
      const head = page.locator(".rr5-view-head");
      await expect(head).toBeVisible();
      if (view === "share") await expect(head.locator(".rr5-view-actions:not([data-loading])")).toBeVisible();
      await page.waitForLoadState("networkidle");
      const buttons = await head.locator(".app-button-secondary").count();
      const drawn = await room(head);
      const release = await hold(page, `**/api/reports/${id}`);
      await page.reload();
      const held = page.getByRole("status", { name: `Loading ${title}` }).locator(".nl-skel-view-head");
      await expect(held).toBeVisible();
      await expect(held.locator(".app-button-secondary")).toHaveCount(buttons);
      expect(Math.abs((await room(held)).height - drawn.height), `header at ${width}`).toBeLessThanOrEqual(3);
      await release();
    }
  });
}

for (const paid of [false, true]) {
  test(`in the new look the ${paid ? "paid " : ""}report loads with its tabs where the report draws them`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(!isMobile, "the blocks above the tabs stack on a phone");
    await spaceLetters(page);
    const host = "orbit-bicycle-works-and-repairs.example";
    const { email, id } = await busyReport(page, request, testInfo, `tabs-room-${paid}`, host);
    if (paid) await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
    for (const width of [412, 360, 320]) {
      await page.setViewportSize({ width, height: 860 });
      await page.goto(`/beta/reports/${id}?look=new`);
      const tabs = page.getByRole("tablist", { name: "Report sections" });
      await expect(page.locator(".rnl-bands")).toBeVisible();
      await expect(page.getByRole("link", { name: "Download fix files" }).or(page.locator("#fix-pack"))).toBeVisible();
      await page.waitForLoadState("networkidle");
      const drawn = await room(tabs);
      const next = await page.context().newPage();
      await spaceLetters(next);
      await next.setViewportSize({ width, height: 860 });
      const release = await hold(next, `**/api/reports/${id}`);
      await next.goto(`/beta/reports/${id}?look=new`);
      const skeleton = next.getByRole("status", { name: "Loading report" });
      await expectTop(skeleton.locator(".nl-skel-tabs"), drawn.top, `tabs at ${width}`);
      await release();
      await next.close();
    }
  });
}

/** @param {import("@playwright/test").Locator} held @param {number} top @param {string} name */
async function expectTop(held, top, name) {
  await expect(held).toBeVisible();
  expect(Math.abs((await room(held)).top - top), name).toBeLessThanOrEqual(4);
}
