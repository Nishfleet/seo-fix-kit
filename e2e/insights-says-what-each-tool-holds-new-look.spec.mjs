import { expect, test } from "./fixtures.mjs";
import { seed, signIn } from "./support/report-session.mjs";

/**
 * @param {import("@playwright/test").Page} page
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo
 * @param {string} label
 * @returns {Promise<string>} a busy report, without Search Console, on a plan with content grades, signed in as its owner
 */
async function planReport(page, request, testInfo, label) {
  const email = await signIn(page, request, testInfo, label);
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  return id;
}

/** @param {import("@playwright/test").Page} page @param {string} name */
function insight(page, name) {
  const section = page
    .locator("#report-panel-insights .nl-insight")
    .filter({ has: page.locator("> summary > .nl-insight-label").getByText(name, { exact: true }) });
  return { section, summary: section.locator("> summary") };
}

const overview = (/** @type {import("@playwright/test").Page} */ page) =>
  page.getByRole("navigation", { name: "Insights overview" });

test("an Insights tool that needs Search Console says so in a warning tone, never Ready, and its row says the same as its tile", async ({
  page,
  request
}, testInfo) => {
  const id = await planReport(page, request, testInfo, "insights-tool-states");
  await page.goto(`/beta/reports/${id}?look=new#insights`);
  await expect(overview(page)).toBeVisible({ timeout: 15_000 });
  await expect(overview(page)).not.toContainText("Ready");
  for (const [name, text, tone] of [
    ["Content inventory", "Connect Search Console", "warning"],
    ["Proof of results", "Connect Search Console", "warning"],
    ["Site migration", "Not set up", "neutral"],
    ["Content rules", "No rules yet", "neutral"]
  ]) {
    const tile = overview(page).getByRole("link", { name: new RegExp(`^${name}`) });
    await expect(tile.locator(".nl-insight-state")).toHaveText(text);
    await expect(tile.locator(".nl-insight-state")).toHaveAttribute("data-tone", tone);
    const row = insight(page, name).summary.locator(".nl-insight-state");
    await expect(row, `the ${name} row shows the state its tile shows`).toHaveText(text);
    await expect(row).toHaveAttribute("data-tone", tone);
  }
});

test("a shared link to one Insights tool opens Insights on a cold load, with that tool open, focused and on screen", async ({
  page,
  request
}, testInfo) => {
  const id = await planReport(page, request, testInfo, "insights-tool-link");
  await page.goto(`/beta/reports/${id}?look=new#insight-content-policy`);
  await expect(page.getByRole("heading", { level: 1, name: "Insights", exact: true })).toBeVisible();
  const rules = insight(page, "Content rules");
  await expect(rules.section).toHaveAttribute("open", "", { timeout: 15_000 });
  await expect(rules.summary).toBeFocused();
  await expect(rules.summary).toBeInViewport();
  await expect(rules.section.getByRole("textbox", { name: "Rules", exact: true })).toBeVisible();
});

test("Back to a link to one Insights tool opens Insights again, with that tool focused and on screen", async ({
  page,
  request
}, testInfo) => {
  const id = await planReport(page, request, testInfo, "insights-tool-back");
  await page.goto(`/beta/reports/${id}?look=new#insight-content-policy`);
  const rules = insight(page, "Content rules");
  await expect(rules.summary).toBeFocused({ timeout: 15_000 });
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Reports" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#insight-content-policy$/);
  await expect(page.getByRole("heading", { level: 1, name: "Insights", exact: true })).toBeVisible();
  await expect(rules.section).toHaveAttribute("open", "");
  await expect(rules.summary).toBeFocused();
  await expect(rules.summary).toBeInViewport();
});

test("Insights loads in the shape of its overview and folded rows, and the overview lands where its shape was drawn", async ({
  page,
  request
}, testInfo) => {
  const id = await planReport(page, request, testInfo, "insights-loading-shape");
  /** @type {() => void} */
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route("**/content-inventory*", async (route) => {
    await held;
    await route.continue();
  });
  await page.addInitScript(() => {
    Object.assign(window, { layoutShift: 0 });
    new PerformanceObserver((list) => {
      for (const entry of /** @type {any[]} */ (list.getEntries()))
        if (!entry.hadRecentInput)
          Object.assign(window, { layoutShift: /** @type {any} */ (window).layoutShift + entry.value });
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto(`/beta/reports/${id}?look=new#insights`);
  const shape = page.locator("#report-panel-insights .nl-skel-insights-overview");
  await expect(shape).toBeVisible();
  await expect(shape.locator(".nl-skel-insights-tile").first()).toBeVisible();
  await expect(page.locator("#report-panel-insights .nl-skel-insights-row").last()).toBeVisible();
  const drawn = await shape.boundingBox();
  expect(drawn, "the view's own loading shape is on screen while its data is held").not.toBeNull();
  release();
  await expect(overview(page)).toBeVisible({ timeout: 15_000 });
  const landed = await overview(page).boundingBox();
  expect(Math.abs((landed?.y ?? 0) - (drawn?.y ?? -100)), "the overview starts where its shape did").toBeLessThan(1);
  expect(Math.abs((landed?.x ?? 0) - (drawn?.x ?? -100))).toBeLessThan(1);
  expect(Math.abs((landed?.width ?? 0) - (drawn?.width ?? -100))).toBeLessThan(1);
  expect(await page.evaluate(() => /** @type {any} */ (window).layoutShift)).toBe(0);
});

test("a Repair board with nothing in progress says so beside its counts, and the AI-written fixes note keeps clear of the line above it", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "repair-zero-state");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  const summary = page.locator("#report-panel-repair .team-board-summary");
  const zero = summary.locator(".team-board-zero");
  await expect(zero).toContainText("Nothing in progress yet");
  await expect(zero).toContainText("Approve a fix below");
  await expect(zero.locator(".nl-status")).toHaveAttribute("data-tone", "neutral");
  await expect(summary.locator("> div").filter({ hasText: "Approved" }).locator("strong")).toHaveText("0");

  const note = page.locator(".ai-fixes-panel .cms-note").filter({ hasText: "switching on soon" });
  await expect(note).toBeVisible();
  const line = await page.locator(".ai-fixes-panel > .section-heading").boundingBox();
  const text = await note.boundingBox();
  expect((text?.y ?? 0) - ((line?.y ?? 0) + (line?.height ?? 0)), "room below the hairline").toBeGreaterThanOrEqual(16);
});

test("a Repair board with fixes In progress counts them instead of saying nothing is in progress", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "repair-in-progress");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  const summary = page.locator("#report-panel-repair .team-board-summary");
  await expect(summary.locator(".team-board-zero")).toBeVisible();

  await page.locator(".team-repair-panel .issue-board-row input[type='checkbox']").first().check();
  const bar = page.getByRole("toolbar", { name: "1 problem selected" });
  if (testInfo.project.name === "mobile") await bar.getByRole("button", { name: "Actions" }).click();
  await bar.getByRole("combobox", { name: /Status/ }).selectOption("in_progress");

  await expect(summary.locator("> div").filter({ hasText: "In progress" }).locator("strong")).toHaveText("1");
  await expect(summary.locator(".team-board-zero")).toHaveCount(0);
});

test("an empty Fixed tab draws a problem list with fixes ticked off", async ({ page, request }, testInfo) => {
  const email = await signIn(page, request, testInfo, "fixed-empty-art");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new#fixed`);
  const empty = page.locator("#report-panel-fixed .app-empty-state").filter({ hasText: "Nothing fixed yet" });
  await expect(empty).toBeVisible();
  await expect(empty.locator(".app-empty-art[data-kind='fixed']")).toBeVisible();
});
