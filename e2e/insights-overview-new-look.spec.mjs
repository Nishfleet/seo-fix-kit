import { expect, test } from "./fixtures.mjs";
import { seed, signIn } from "./support/report-session.mjs";

const performance = {
  status: "ready",
  windowDays: 28,
  range: { startDate: "2026-11-01", endDate: "2026-11-28" },
  sources: { searchConsole: "sc-domain:orbitbikes.example" },
  totals: { clicks: 800, impressions: 20000, previousClicks: 700 },
  pages: [{ url: "https://orbitbikes.example/", clicks: 800, impressions: 20000, position: 3.1, previousClicks: 700 }]
};

/**
 * @param {import("@playwright/test").Page} page
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo
 * @param {string} label
 * @returns {Promise<{ id: string, email: string }>} a busy report with search data, open on Insights, and its owner
 */
async function openInsights(page, request, testInfo, label) {
  const email = await signIn(page, request, testInfo, label);
  const id = await seed(request, {
    ownerEmail: email,
    busy: true,
    reportUrl: "https://orbitbikes.example/",
    searchPerformance: performance
  });
  await page.goto(`/beta/reports/${id}?look=new#insights`);
  await expect(page.getByRole("heading", { level: 1, name: "Insights", exact: true })).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Insights overview" }),
    "Insights waits for every tool's data on a cold load"
  ).toBeVisible({ timeout: 15_000 });
  return { id, email };
}

/** @param {import("@playwright/test").Page} page @param {string} name */
function insight(page, name) {
  const section = page
    .locator("#report-panel-insights .nl-insight")
    .filter({ has: page.locator("> summary > .nl-insight-label").getByText(name, { exact: true }) });
  return { section, summary: section.locator("> summary") };
}

test("Insights has one heading named Insights, the view's own, with no second Insights heading under it", async ({
  page,
  request
}, testInfo) => {
  await openInsights(page, request, testInfo, "insights-one-heading");
  await expect(page.locator("#report-panel-insights section").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Insights", exact: true })).toHaveCount(1);
  await expect(page.locator("h1")).toHaveCount(1);
});

test("Insights tools fold under their summary lines, open from the keyboard, and stay as they were left for that report", async ({
  page,
  request
}, testInfo) => {
  const { id, email } = await openInsights(page, request, testInfo, "insights-fold");
  const search = insight(page, "Search performance");
  const rules = insight(page, "Content rules");
  await expect(search.section, "a tool that read this audit starts open").toHaveAttribute("open", "");
  await expect(rules.section, "a tool to set up starts folded").not.toHaveAttribute("open", "");
  await expect(rules.section.getByRole("textbox", { name: "Rules", exact: true })).toBeHidden();

  await rules.summary.focus();
  await page.keyboard.press("Enter");
  await expect(rules.section).toHaveAttribute("open", "");
  await expect(rules.section.getByRole("textbox", { name: "Rules", exact: true })).toBeVisible();
  await search.summary.click();
  await expect(search.section).not.toHaveAttribute("open", "");

  await page.reload();
  await expect(insight(page, "Content rules").section).toHaveAttribute("open", "", { timeout: 15_000 });
  await expect(insight(page, "Search performance").section).not.toHaveAttribute("open", "");

  const other = await seed(request, {
    ownerEmail: email,
    busy: true,
    reportUrl: "https://orbitbikes.example/",
    searchPerformance: performance
  });
  expect(other).not.toBe(id);
  await page.goto(`/beta/reports/${other}?look=new#insights`);
  await expect(page.getByRole("navigation", { name: "Insights overview" })).toBeVisible({ timeout: 15_000 });
  await expect(insight(page, "Search performance").section, "another report keeps its own choices").toHaveAttribute(
    "open",
    ""
  );
  await expect(insight(page, "Content rules").section).not.toHaveAttribute("open", "");
});

test("the Insights overview lists each tool with where it stands, and a tool's link opens its section and moves there", async ({
  page,
  request
}, testInfo) => {
  await openInsights(page, request, testInfo, "insights-overview");
  const overview = page.getByRole("navigation", { name: "Insights overview" });
  await expect(overview.getByRole("link", { name: /^Search performance\s*800 clicks in 28 days$/ })).toBeVisible();
  await expect(overview.getByRole("link", { name: /^Content rules\s*No rules yet$/ })).toBeVisible();
  await expect(overview.getByRole("link", { name: /^Competitor playbook/ })).toBeVisible();

  const rules = insight(page, "Content rules");
  await expect(rules.section).not.toHaveAttribute("open", "");
  await overview.getByRole("link", { name: /^Content rules/ }).click();
  await expect(rules.section).toHaveAttribute("open", "");
  await expect(rules.summary).toBeFocused();
  await expect(rules.section.getByRole("textbox", { name: "Rules", exact: true })).toBeInViewport();
  await expect(page).toHaveURL(/#insights$/);
});

test("below the Repair board, the pull request, questions and hand-off sit as quieter cards after the CMS block", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "repair-ship-cards");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  const board = page.locator("#report-panel-repair");
  const cms = board.getByRole("heading", { name: "Apply the fixes in your CMS" });
  const pull = board.locator("> .fix-kit-code-hosts");
  const handOff = board.locator("> .remediation-brief-panel");
  await expect(cms).toBeVisible();
  await expect(pull).toBeVisible();
  await expect(handOff).toBeVisible();
  const size = async (/** @type {import("@playwright/test").Locator} */ heading) =>
    parseFloat(await heading.evaluate((element) => getComputedStyle(element).fontSize));
  expect(await size(pull.getByRole("heading", { level: 2 }))).toBeLessThan(await size(cms));
  for (const card of [pull, handOff]) {
    await expect(card).toHaveCSS("border-top-style", "solid");
    await expect(card).not.toHaveCSS("border-top-width", "0px");
  }
});

test("Repair board counts take their tone and an empty count recedes, and each row's status is a toned dot", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "repair-board-tones");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  const summary = page.locator("#report-panel-repair .team-board-summary");
  const metric = (/** @type {string} */ label) => summary.locator("> div").filter({ hasText: label });
  await expect(metric("Drafted")).toHaveAttribute("data-tone", "warning");
  await expect(metric("Approved")).toHaveAttribute("data-tone", "warning");
  await expect(metric("Applied")).toHaveAttribute("data-tone", "good");
  await expect(metric("Fixed")).toHaveAttribute("data-tone", "good");
  await expect(metric("Drafted").locator("strong")).toHaveText("0");
  await expect(metric("Drafted")).toHaveAttribute("data-metric", "empty");
  await expect(metric("Drafted").locator("strong")).toHaveCSS("font-weight", "400");
  expect(
    await metric("Drafted")
      .locator("strong")
      .evaluate((element) => getComputedStyle(element).color),
    "an empty count is muted, not the ink of a count"
  ).not.toBe(
    await metric("Drafted")
      .locator("span")
      .evaluate(() => getComputedStyle(document.body).color)
  );

  const status = page.locator("#report-panel-repair .issue-board-meta .status-pill").first();
  await expect(status).toHaveText("Open");
  await expect(status).toHaveAttribute("data-tone", "neutral");
  await expect(status.locator("> i")).toHaveCount(1);
  await expect(status).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
});
