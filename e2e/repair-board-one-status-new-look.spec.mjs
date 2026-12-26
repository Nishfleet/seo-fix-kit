import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const LAYOUT_SHIFTS = () => {
  window.__layoutShift = 0;
  window.__shiftLog = [];
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.hadRecentInput) continue;
      window.__layoutShift += entry.value;
      window.__shiftLog.push(
        `${Math.round(entry.startTime)}ms ${entry.value.toFixed(4)} ` +
          (entry.sources || [])
            .map(
              (source) =>
                `${source.node?.nodeName}.${String(source.node?.className || "").split(" ")[0]} ${Math.round(source.previousRect.y)}/${Math.round(source.previousRect.height)}->${Math.round(source.currentRect.y)}/${Math.round(source.currentRect.height)}`
            )
            .join(", ")
      );
    }
  }).observe({ type: "layout-shift", buffered: true });
};

/** @param {import("@playwright/test").APIRequestContext} request
 * @param {string} email
 */
async function seedBusyFixPack(request, email) {
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" }
    })
  ).json();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  return id;
}

/** @param {import("@playwright/test").TestInfo} testInfo
 * @param {string} label
 */
function wordPressSite(testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  const site = `https://${email
    .split("@")[0]
    .replace(/[^a-z0-9-]/g, "-")
    .slice(-50)}.wp.example`;
  return { email, site };
}

/** @param {import("@playwright/test").APIRequestContext} request
 * @param {string} email
 * @param {string} site
 */
async function seedWordPressFixPack(request, email, site) {
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: {
        ownerEmail: email,
        reportUrl: `${site}/`,
        pages: [{ url: `${site}/`, static: { generator: "WordPress 6.5.2" } }]
      }
    })
  ).json();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id, siteUrl: `${site}/` } });
  return id;
}

/** @param {import("@playwright/test").Page} page
 * @param {string} site
 */
async function fakeWordPressApproval(page, site) {
  await page.route(`${site}/wp-admin/authorize-application.php*`, (route) => {
    const success = new URL(new URL(route.request().url()).searchParams.get("success_url"));
    success.searchParams.set("site_url", site);
    success.searchParams.set("user_login", "editor");
    success.searchParams.set("password", "abcd efgh ijkl");
    const local = new URL(success.pathname + success.search, page.url());
    return route.fulfill({ status: 302, headers: { location: local.href } });
  });
}

const board = (page) => page.locator("#report-panel-repair .team-repair-panel");
const metric = (page, label) =>
  board(page).locator(".team-board-summary > div").filter({ hasText: label }).locator("strong");
const queueRow = (page, title, path) =>
  board(page)
    .locator(".issue-board-row")
    .filter({ has: page.locator("h3", { hasText: title }) })
    .filter({ has: page.locator("small", { hasText: path }) });
const queueStatus = (row) => row.locator(".issue-board-meta .status-pill");
const proposalRow = (page, title) =>
  page.locator("#report-panel-repair .repair-proposal-row").filter({ hasText: title });

test("approving a proposed fix updates the queue row and the board's Approved count", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "approve-one");
  await signIn(page, request, email, { look: "new" });
  const id = await seedBusyFixPack(request, email);
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  const title = "Product schema has no price on /products/oak-shelf-1";
  const row = queueRow(page, "Product schema has no price", "/products/oak-shelf-1");
  await expect(queueStatus(row)).toHaveText("Open");
  await expect(metric(page, "Approved")).toHaveText("0");

  const proposal = proposalRow(page, title);
  await proposal.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(queueStatus(row), "the queue row shows the approval").toHaveText("Approved");
  await expect(metric(page, "Approved"), "the board counts it").toHaveText("1");
  await expect(proposal.locator("summary .status-pill").last()).toHaveText("Approved");
  await expect(
    proposal.getByRole("button", { name: "Approve", exact: true }),
    "an approved row shows its status, not a disabled Approve"
  ).toHaveCount(0);
  await expect(page.locator("#report-panel-repair .proposal-summary")).toContainText("1 approved");

  await page.reload();
  await expect(queueStatus(row), "the approval survives a reload").toHaveText("Approved");
  await expect(metric(page, "Approved")).toHaveText("1");
});

test("after Approve or Ignore, focus lands on the proposed fix's row, whose status uses the button's word", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "decide-focus");
  await signIn(page, request, email, { look: "new" });
  const id = await seedBusyFixPack(request, email);
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  const approved = proposalRow(page, "Product schema has no price on /products/ash-shelf-2");
  await approved.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(approved.locator("summary")).toBeFocused();
  await expect(approved.locator("summary")).toContainText("Approved");

  const ignored = proposalRow(page, "Product schema has no price on /products/walnut-shelf-3");
  await ignored.getByRole("button", { name: "Ignore", exact: true }).click();
  await expect(ignored.locator("summary")).toBeFocused();
  await expect(ignored.locator("summary")).toContainText("Ignored");
  await expect(page.getByText("Repair ignored.")).toBeVisible();
  await expect(
    page
      .locator("#report-panel-repair")
      .getByText(/Dismiss/)
      .locator("visible=true")
  ).toHaveCount(0);
  await board(page).getByRole("combobox", { name: "View" }).selectOption("ignored");
  await expect(
    queueStatus(queueRow(page, "Product schema has no price", "/products/walnut-shelf-3")),
    "an ignored fix reads the same in the queue"
  ).toHaveText("Ignored");
});

test("proposal pills sit on the title's line", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "pills-line");
  await signIn(page, request, email, { look: "new" });
  const id = await seedBusyFixPack(request, email);
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  const summary = page.locator("#report-panel-repair .repair-proposal-row summary").first();
  await expect(summary).toBeVisible();
  const { title, pill } = await summary.evaluate((element) => {
    const box = (node) => {
      const rect = node.getClientRects()[0];
      return { top: rect.top, bottom: rect.bottom, left: rect.left, middle: rect.top + rect.height / 2 };
    };
    return {
      title: box(element.querySelector(".proposal-row-title")),
      pill: box(element.querySelector(".status-pill"))
    };
  });
  if (pill.top >= title.bottom - 1)
    expect(Math.abs(pill.left - title.left), "a pill wrapped under the title starts where the title does").toBeLessThan(
      2
    );
  else expect(Math.abs(pill.middle - title.middle), "the pill's centre meets the title's line").toBeLessThan(1.5);
});

test("applying fixes through the CMS refreshes the queue, the Applied count and the proposals without a reload", async ({
  page,
  request
}, testInfo) => {
  const { email, site } = wordPressSite(testInfo, "apply-refresh");
  await signIn(page, request, email, { look: "new" });
  const id = await seedWordPressFixPack(request, email, site);
  await fakeWordPressApproval(page, site);
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  const panel = page.getByRole("region", { name: "Apply fixes in your CMS" });
  await panel.getByRole("button", { name: "Connect WordPress" }).click();
  await panel.getByRole("button", { name: /^Preview \d+ fix/ }).click();
  await expect(metric(page, "Applied")).toHaveText("0");
  let loads = 0;
  page.on("load", () => {
    loads += 1;
  });
  await panel.getByRole("button", { name: /^Apply \d+ change/ }).click();
  const line = panel.locator(".cms-application > p").first();
  await expect(line).toContainText(/^Applied/);
  await expect(line, "focus lands on what was applied, not the page").toBeFocused();

  await expect(metric(page, "Applied"), "the board counts the applied fixes").not.toHaveText("0");
  const appliedCount = Number(await metric(page, "Applied").textContent());
  const allView = board(page).getByRole("combobox", { name: "View" });
  await allView.selectOption("applied");
  await expect(board(page).locator(".issue-board-row")).toHaveCount(appliedCount);
  await expect(board(page).locator(".issue-board-meta .status-pill").first()).toHaveText("Applied");
  const appliedTitles = await board(page)
    .locator(".issue-board-row")
    .evaluateAll((rows) =>
      rows.map((row) => `${row.querySelector("h3").textContent} on ${row.querySelector("small").textContent}`)
    );
  for (const title of appliedTitles) {
    const proposal = proposalRow(page, title.replace(/ on home$/, ""));
    if ((await proposal.count()) !== 1) continue;
    await expect(
      proposal.getByRole("button", { name: "Approve", exact: true }),
      `${title} is live, so it isn't offered for approval`
    ).toHaveCount(0);
  }
  expect(loads, "all of it without a reload").toBe(0);
});

test("the Repair board doesn't jump on a phone while it loads (CLS under 0.05)", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "the phone is where the board's columns stack");
  const { email, site } = wordPressSite(testInfo, "board-cls");
  await signIn(page, request, email, { look: "new" });
  const id = await seedWordPressFixPack(request, email, site);
  await page.addInitScript(LAYOUT_SHIFTS);
  let release = () => {};
  const held = new Promise((resolve) => {
    release = resolve;
  });
  await page.route(`**/api/reports/${id}/repair-queue`, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  await expect(page.getByRole("heading", { level: 1, name: "Repair board" })).toBeVisible();
  await expect(page.locator("#report-panel-repair .issue-board-loading")).toBeVisible();
  await expect(
    page.getByText("No fixes with this status."),
    "an empty-filter message never shows while the queue loads"
  ).toHaveCount(0);
  const loadingTop = (await page.locator("#report-panel-repair .issue-board-loading").boundingBox()).y;
  expect(
    (await page.locator("#report-panel-repair .team-member-card").boundingBox()).y,
    "teammates sit under the queue, never in its place while it loads"
  ).toBeGreaterThan(loadingTop);
  release();
  await expect(board(page).locator(".issue-board-row:not(.issue-board-row-loading)").first()).toBeVisible();
  await expect(page.locator("#report-panel-repair .cms-fix-panel")).toBeVisible();
  await page.waitForTimeout(600);
  const [shift, log] = await page.evaluate(() => [window.__layoutShift, window.__shiftLog]);
  expect(shift, `cumulative layout shift ${shift.toFixed(3)}: ${log.join(" | ")}`).toBeLessThan(0.05);
});

test("the Fix Pack strip has no eyebrow, and the tabs don't move when it arrives on checkout return", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "strip-return");
  await signIn(page, request, email, { look: "new" });
  const id = await seedBusyFixPack(request, email);
  await page.addInitScript(LAYOUT_SHIFTS);
  await page.addInitScript(() => {
    window.__tabMoves = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        for (const source of entry.sources || [])
          if (source.node?.classList?.contains("report-tabs-row"))
            window.__tabMoves.push(source.currentRect.y - source.previousRect.y);
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto(`/beta/reports/${id}?look=new&checkout=return`);
  const strip = page.locator(".fix-status-panel");
  await expect(strip.getByRole("button", { name: "Open the Repair board" })).toBeVisible();
  await expect(strip.locator(".beta-eyebrow"), "the strip's heading needs no eyebrow").toHaveCount(0);
  await page.waitForTimeout(800);
  const log = await page.evaluate(() => window.__shiftLog.join(" | "));
  expect(await page.evaluate(() => window.__tabMoves), `the tabs row stays put: ${log}`).toEqual([]);
});

test("teammates are invited from an Invite button that opens the form", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "invite-button");
  await signIn(page, request, email, { look: "new" });
  const id = await seedBusyFixPack(request, email);
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  const card = page.locator("#report-panel-repair .team-member-card");
  const invite = card.getByRole("button", { name: "Invite", exact: true });
  await expect(invite).toBeVisible();
  await expect(card.getByLabel("Email"), "the form stays folded until asked for").toHaveCount(0);
  const queueTop = (await board(page).locator(".issue-board-column").boundingBox()).y;
  expect((await card.boundingBox()).y, "the queue comes first").toBeGreaterThan(queueTop);
  await invite.click();
  await expect(card.getByLabel("Email")).toBeFocused();
  await card.getByRole("button", { name: "Cancel" }).click();
  await expect(card.getByLabel("Email")).toHaveCount(0);
  await expect(invite).toBeFocused();
});

test("on a phone, Next steps in Hand it off uses the full width", async ({ page, request, isMobile }, testInfo) => {
  test.skip(!isMobile, "a phone's single column is the case");
  const email = uniqueEmail(testInfo, "next-steps");
  await signIn(page, request, email, { look: "new" });
  const id = await seedBusyFixPack(request, email);
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  const steps = page.locator("#report-panel-repair .remediation-next-actions");
  await expect(steps).toBeVisible();
  const box = await steps.boundingBox();
  const column = await page.locator("#report-panel-repair .remediation-brief-panel").evaluate((element) => {
    const style = getComputedStyle(element);
    return { width: element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) };
  });
  expect(Math.abs(box.width - column.width), "Next steps spans the column").toBeLessThan(2);
});
