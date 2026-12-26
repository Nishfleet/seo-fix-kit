import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const FULL_DATE =
  "\\d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) \\d{4}";

const gap = (domain) => ({ domain, authority: 40, linksTo: ["globex.example"] });

test("a paid report spells out its dates, and its link list fits the screen", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "record-dates");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const linkProfile = {
    status: "ready",
    builtAt: new Date().toISOString(),
    source: "Common Crawl web graph",
    target: { domain: "acme-widgets.example", authority: 20, referringDomains: 4, rank: 0, topReferringDomains: [] },
    competitors: [],
    linkGap: [gap("widget-reviews.example"), gap("makers-weekly.example")]
  };
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, linkProfile } })).json();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id, withPayment: true } });

  await page.goto(`/beta/reports/${id}?look=new`);
  await page
    .getByRole("button", { name: "Skip tour" })
    .click({ timeout: 3_000 })
    .catch(() => {});
  await expect(page.locator(".report-header-meta")).toContainText(new RegExp(`Checked ${FULL_DATE}`));
  await expect(page.locator(".fix-status-panel dd").first()).toHaveText(new RegExp(`^${FULL_DATE}, \\d\\d:\\d\\d$`));

  await page.locator(".report-header").getByLabel("More actions").click();
  await page
    .locator(".report-menu-panel")
    .first()
    .getByRole("button", { name: /^Insights/ })
    .click();
  const links = page.locator(".link-engine-panel");
  const first = links.locator(".keyword-rank-row").filter({ hasText: "widget-reviews.example" });
  await first.scrollIntoViewIfNeeded();
  const box = await first.boundingBox();
  expect(box.x + box.width, "the prospect card ends inside the screen").toBeLessThanOrEqual(page.viewportSize().width);
  await first.getByRole("button", { name: "Contacted", exact: true }).click();
  await expect(links.getByRole("heading", { name: "In conversation" })).toBeVisible();
  await expect(links.getByText(new RegExp(`^Contacted ${FULL_DATE}$`))).toBeVisible();
});
