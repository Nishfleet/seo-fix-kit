import { expect, signIn as signInAs, test, uniqueEmail } from "./fixtures.mjs";
import { busyReport, reportMenu, seed, signIn } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Locator} locator */
const box = async (locator) => {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("not on screen");
  return rect;
};

/** @param {import("@playwright/test").Locator} control @returns {Promise<number>} how far its words sit off centre */
const offCentre = (control) =>
  control.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const words = range.getBoundingClientRect();
    const outer = element.getBoundingClientRect();
    return Math.abs(words.top + words.height / 2 - (outer.top + outer.height / 2));
  });

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo */
async function bulkForm(page, request, testInfo) {
  const email = uniqueEmail(testInfo, "bulk-add-form");
  await signInAs(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  await page.goto("/beta/sites?look=new");
  await page.getByRole("radio", { name: "Add many sites at once" }).check();
  return page.locator(".bulk-sites-form");
}

test("the upload button's words sit in the middle of the button", async ({ page, request }, testInfo) => {
  const form = await bulkForm(page, request, testInfo);
  const upload = form.locator("label", { hasText: "Upload a CSV or text file" });
  await expect(upload).toBeVisible();
  expect(await offCentre(upload)).toBeLessThanOrEqual(1.5);
});

test("an empty list of domains asks for one and takes the last success line away", async ({
  page,
  request
}, testInfo) => {
  const form = await bulkForm(page, request, testInfo);
  const domains = form.getByLabel("Domains, one per line");
  await domains.fill("orbitbikes.example\nnot a domain");
  await form.getByRole("button", { name: "Add all" }).click();
  const summary = form.getByText(/1 added, 1 not valid/);
  await expect(summary).toBeVisible();
  await domains.fill("");
  await form.getByRole("button", { name: "Add all" }).click();
  await expect(domains).toHaveAccessibleDescription("Add at least one domain.");
  await expect(summary).toHaveCount(0);
});

test("on a phone an applied fix keeps no empty row of buttons", async ({ page, request, isMobile }, testInfo) => {
  test.skip(!isMobile, "the buttons stack under the row only on a phone");
  const email = await signIn(page, request, testInfo, "applied-row");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  await page.route(`**/api/reports/${id}/repair-queue`, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    for (const item of body.items) item.status = "applied";
    await route.fulfill({ response, json: body });
  });
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  const row = page.locator("#report-panel-repair .repair-proposal-row.applied").first();
  await expect(row).toBeVisible();
  await expect(row.getByRole("button", { name: /Approve|Ignore/ })).toHaveCount(0);
  await expect(row.locator(".proposal-actions")).toBeHidden();
});

test("on a phone the Repair board's filters and Export share one row, and the empty note leaves no blank", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "one row is the phone layout");
  await page.setViewportSize({ width: 390, height: 844 });
  await busyReport(page, request, testInfo, "board-one-row");
  await reportMenu(page, "Repair board");
  const filters = page.locator(".repair-filters");
  const exportButton = filters.locator("summary.table-export-summary");
  await expect(exportButton).toBeVisible();
  const view = await box(filters.getByLabel("View"));
  const button = await box(exportButton);
  expect(Math.abs(view.y + view.height - (button.y + button.height))).toBeLessThan(4);
  const summary = page.locator(".team-board-summary[data-empty]");
  await expect(summary).toBeVisible();
  const note = await box(summary.locator(".team-board-zero"));
  expect((await box(summary)).height - note.height).toBeLessThanOrEqual(20);
});

test("on a phone the button that shows all of a code block is 40px tall", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "40px is the phone target");
  const email = await signIn(page, request, testInfo, "show-all-lines");
  const url = "https://orbitbikes.example/products/oak-stool";
  const id = await seed(request, {
    ownerEmail: email,
    reportUrl: "https://orbitbikes.example/",
    findings: [
      {
        id: "long-snippet",
        severity: "critical",
        title: "Product schema has no price on /products/oak-stool",
        pageUrl: url,
        finalUrl: url,
        pageLabel: "/products/oak-stool",
        type: "issue",
        confidence: "verified",
        why: "Seen in the crawl.",
        evidence: "Seen on the page.",
        fix: "Add the price.",
        snippet: Array.from({ length: 16 }, (_, line) => `<meta name="line-${line}">`).join("\n")
      }
    ]
  });
  await page.goto(`/beta/reports/${id}?look=new`);
  await page.locator(".rnl-row .finding-row-button").first().click();
  const more = page.locator(".problem-panel").getByRole("button", { name: "Show all 16 lines" });
  await expect(more).toBeVisible();
  expect((await box(more)).height).toBeGreaterThanOrEqual(40);
});
