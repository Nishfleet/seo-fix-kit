import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ reducedMotion: "reduce" });

const SITE = "fernway-supply.example";

/** @param {import("@playwright/test").Locator} locator @returns {Promise<{ width: number, height: number }>} the area
 * round the control's middle that takes a press for it */
const pressArea = (locator) =>
  locator.evaluate((node) => {
    node.scrollIntoView({ block: "center" });
    const box = node.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const own = (dx, dy) => node.contains(document.elementFromPoint(x + dx, y + dy));
    const span = (horizontal) => {
      let size = 0;
      for (const direction of [-1, 1]) {
        let step = 0;
        while (step < 40 && own(...(horizontal ? [direction * (step + 1), 0] : [0, direction * (step + 1)]))) step += 1;
        size += step;
      }
      return size + 1;
    };
    return { width: span(true), height: span(false) };
  });

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label */
async function audited(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: SITE } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, busy: true, reportUrl: `https://${SITE}/` } });
  return email;
}

test("an unverified site's Verify link stays whole and takes a 40px press on a narrow phone", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "phone widths");
  await signIn(page, request, uniqueEmail(testInfo, "verify-whole"), { look: "new" });
  const claim = await page.request.post("/api/sites/claim", {
    data: { host: "unverified.example", url: "https://unverified.example/" }
  });
  expect(claim.ok()).toBe(true);
  for (const width of [320, 335, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/beta/sites?look=new");
    const link = page.locator(".nl-sites-name .nl-sites-verify");
    await expect(link).toBeVisible();
    const spill = await link.evaluate(
      (node) => node.getBoundingClientRect().right - node.closest("td").getBoundingClientRect().right
    );
    expect(spill, `Verify past its cell at ${width}px`).toBeLessThanOrEqual(0);
    const scrolls = await link.evaluate((node) => {
      const wrap = node.closest(".nl-table-wrap");
      return wrap.scrollHeight - wrap.clientHeight;
    });
    expect(scrolls, `the list scrolls inside itself at ${width}px`).toBeLessThanOrEqual(0);
    const area = await pressArea(link);
    expect(area.width, `press width at ${width}px`).toBeGreaterThanOrEqual(40);
    expect(area.height, `press height at ${width}px`).toBeGreaterThanOrEqual(40);
  }
});

for (const width of [390, 1440]) {
  test(`the site Pages loading shape at ${width}px has named columns, path-length bars and rows in place`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(isMobile !== width < 860, "one project per width");
    await audited(page, request, testInfo, `pages-names-${width}`);
    await page.setViewportSize({ width, height: 900 });
    let release = () => {};
    const held = new Promise((resolve) => (release = () => resolve(undefined)));
    await page.route(/\/api\/reports\/[^/?]+$/, async (route) => {
      await held;
      await route.fallback();
    });
    await page.goto(`/beta/sites/${SITE}?look=new#pages`);
    const shape = () =>
      page.locator(".nl-site-pages").evaluate((table) => {
        const head = table.querySelector("thead th");
        return {
          headHeight: head.getBoundingClientRect().height,
          firstRow: table.querySelector("tbody tr").getBoundingClientRect().top,
          headFill: getComputedStyle(head).backgroundColor,
          headInk: getComputedStyle(head.querySelector(".rl-sort") || head).color,
          pathWidth: table.querySelector("tbody td > span").getBoundingClientRect().width
        };
      });
    const status = page.getByRole("status", { name: "Loading pages" });
    await expect(status).toBeAttached();
    await page.evaluate(() => document.fonts.ready);
    const loading = await shape();
    release();
    await expect(status).toHaveCount(0);
    await expect(page.getByRole("table", { name: "Pages in the latest audit" })).toBeVisible();
    const loaded = await shape();
    expect(loading.headInk, "column names are drawn").toBe(loaded.headInk);
    expect(loading.headFill).toBe(loaded.headFill);
    expect(loading.pathWidth).toBeGreaterThanOrEqual(100);
    expect(Math.abs(loading.headHeight - loaded.headHeight)).toBeLessThanOrEqual(1);
    expect(Math.abs(loading.firstRow - loaded.firstRow)).toBeLessThanOrEqual(2);
  });
}

test("ordinary page paths stay on one line on a 390px phone", async ({ page, request, isMobile }, testInfo) => {
  test.skip(!isMobile, "a phone width");
  await audited(page, request, testInfo, "paths-one-line");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/beta/sites/${SITE}?look=new&q=beech-board-1#pages`);
  const paths = page.locator(".nl-site-page-path");
  await expect(paths.first()).toContainText("beech-board");
  await page.evaluate(() => document.fonts.ready);
  const wrapped = await paths.evaluateAll((nodes) =>
    nodes
      .filter((node) => node.textContent.length <= 26)
      .filter((node) => {
        const words = document.createRange();
        words.selectNodeContents(node);
        return new Set([...words.getClientRects()].map((line) => Math.round(line.top))).size > 1;
      })
      .map((node) => node.textContent)
  );
  expect(wrapped).toEqual([]);
  const clipped = await page.locator(".nl-site-pages th .rl-sort").evaluateAll((nodes) =>
    nodes
      .filter((node) => node.getClientRects().length)
      .filter((node) => {
        const cell = node.closest("th").getBoundingClientRect();
        return node.getBoundingClientRect().right > cell.right + 0.5;
      })
      .map((node) => node.textContent)
  );
  expect(clipped, "column names past their column").toEqual([]);
});

test("the focus ring of a link inside a sentence stays off the line above and its press stays 40px", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "a phone width");
  const email = uniqueEmail(testInfo, "sentence-link-ring");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  const made = await page.request.post(`/api/reports/${id}/proposals`, {
    data: { title: "Repair plan", clientName: "Orbit Bikes", price: 900, currency: "USD", billing: "once" }
  });
  expect(made.ok()).toBe(true);
  await request.post("/__e2e/proposal-due", { data: { ownerEmail: email } });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/beta?look=new");
  const link = page.getByRole("region", { name: "Proposals to follow up" }).getByRole("link", { name: "Follow up" });
  await expect(link).toBeVisible();
  const extra = await link.evaluate((node) => {
    const words = document.createRange();
    words.selectNodeContents(node);
    return node.getBoundingClientRect().height - words.getBoundingClientRect().height;
  });
  expect(extra, "the link's box beyond its own words").toBeLessThanOrEqual(1);
  await link.focus();
  const clearance = await link.evaluate((node) => {
    const style = getComputedStyle(node);
    const ringTop = node.getClientRects()[0].top - parseFloat(style.outlineOffset) - parseFloat(style.outlineWidth);
    const words = document.createRange();
    words.selectNodeContents(node.parentElement.firstChild);
    const above = [...words.getClientRects()].filter((line) => line.top < node.getClientRects()[0].top - 5);
    return ringTop - Math.max(...above.map((line) => line.bottom));
  });
  expect(clearance, "room between the words above and the focus ring").toBeGreaterThanOrEqual(0);
  expect((await pressArea(link)).height).toBeGreaterThanOrEqual(39);
});

test("Home keeps an ordinary host whole just above the phone layout", async ({ page, request, isMobile }, testInfo) => {
  test.skip(isMobile, "a narrow desktop width");
  const email = uniqueEmail(testInfo, "home-861");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: SITE } });
  for (const daysAgo of [15, 8, 1])
    await request.post("/__e2e/reports", { data: { ownerEmail: email, daysAgo, reportUrl: `https://${SITE}/` } });
  for (const width of [861, 862]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/beta?look=new");
    const host = page.locator(".nl-home-focal .nl-host-cell").first();
    await expect(host).toHaveText(SITE);
    expect(await host.evaluate((node) => node.scrollWidth - node.clientWidth), `at ${width}px`).toBeLessThanOrEqual(0);
  }
});
