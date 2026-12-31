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
  return release;
}

/** @param {import("@playwright/test").Page} page */
const forgetAiShape = (page) =>
  page.evaluate(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith("seofixkit_aiv_shape")) localStorage.removeItem(key);
  });

/** @param {import("@playwright/test").Locator} locator */
const box = (locator) => locator.evaluate((node) => node.getBoundingClientRect().toJSON());

test("in the new look AI visibility with tracked sites loads as the dashboard on a browser that never opened it", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "ai-new-browser");
  await forgetAiShape(page);
  const release = await hold(page, "**/api/ai-visibility");
  await page.reload();
  const loading = page.getByRole("status", { name: "Loading AI visibility" });
  await expect(loading.locator(".aiv-nl-loading-row")).toHaveCount(5);
  await expect(loading.locator(".app-empty-art")).toHaveCount(0);
  release();
  await expect(loading).toHaveCount(0);
});

test("in the new look AI visibility claims neither first use nor a dashboard until it knows which the account is", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "ai-unknown");
  await forgetAiShape(page);
  await hold(page, "**/api/ai-visibility");
  await hold(page, "**/api/beta/session");
  await page.reload();
  const loading = page.getByRole("status", { name: "Loading AI visibility" });
  await expect(loading.locator(".aiv-nl-loading-unknown")).toBeVisible();
  await expect(loading.locator(".app-empty-art, .aiv-nl-loading-card")).toHaveCount(0);
});

for (const width of [412, 360, 320]) {
  test(`in the new look the report's first loading card is as tall as the drawn one at ${width} px`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(!isMobile, "the card's words wrap onto extra lines on a phone");
    await page.setViewportSize({ width, height: 860 });
    const email = uniqueEmail(testInfo, "score-note-shape");
    await signIn(page, request, email, { look: "new" });
    await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
    await request.post("/__e2e/site", { data: { ownerEmail: email, host: "orbitbikes.example" } });
    let id = "";
    for (const [index, score] of [61, 58, 58, 53].entries()) {
      const busy = index >= 2 ? { busy: true, busyDrop: { "Breadcrumb schema is invalid": 9999 } } : {};
      const data = { ownerEmail: email, score, daysAgo: (3 - index) * 7 + 1, reportUrl: "https://orbitbikes.example/" };
      ({ id } = await (await request.post("/__e2e/reports", { data: { ...data, ...busy } })).json());
    }
    await page.goto(`/beta/reports/${id}?look=new`);
    await expect(page.getByRole("tablist", { name: "Report sections" })).toBeVisible();
    await expect(page.locator(".rnl-why")).toBeVisible();
    const drawn = await box(page.locator(".rnl-hero"));
    await hold(page, `**/api/reports/${id}`);
    await page.reload();
    const card = page.getByRole("status", { name: "Loading report" }).locator(".nl-skel-card").first();
    await expect(card).toBeVisible();
    const held = await page.evaluate(
      () => document.querySelector('[aria-label="Loading report"] .nl-skel-card').getBoundingClientRect().height
    );
    expect(Math.abs(held - drawn.height)).toBeLessThanOrEqual(3);
  });
}

test("in the new look a Repair board with nothing moving loads with two lines, not five count tiles", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "board-zero-shape");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" }
    })
  ).json();
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  await expect(page.getByText("Nothing in progress yet")).toBeVisible();
  const summary = await box(page.locator("#report-panel-repair .team-board-summary"));
  await hold(page, `**/api/reports/${id}`);
  await page.reload();
  const board = page.getByRole("status", { name: "Loading Repair board" }).locator(".nl-skel-board");
  await expect(board.locator(".nl-skel-board-zero-line")).toHaveCount(2);
  await expect(board.locator(".nl-skel-board-count")).toHaveCount(0);
  expect(Math.abs((await box(board.locator(".nl-skel-board-counts"))).height - summary.height)).toBeLessThanOrEqual(4);
});
