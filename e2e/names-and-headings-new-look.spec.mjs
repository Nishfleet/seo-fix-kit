import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures.mjs";
import { trackedSite } from "./support/ai-visibility-site.mjs";
import { seed, signIn } from "./support/report-session.mjs";

const RULES = ["label-content-name-mismatch", "heading-order", "scrollable-region-focusable"];

async function violations(page) {
  const result = await new AxeBuilder({ page }).withRules(RULES).analyze();
  return result.violations.map(
    (violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(" | ")}`
  );
}

test("Home names each site row by the words on it and steps its headings down in order", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "home-row-names");
  for (const host of ["first-rows.example", "second-rows.example"]) {
    await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
    for (const [daysAgo, score] of [
      [8, 70],
      [1, 72]
    ])
      await seed(request, { ownerEmail: email, score, daysAgo, reportUrl: `https://${host}/` });
  }
  await page.goto("/beta?look=new");
  await expect(page.locator(".nl-home-focal .nl-band-row")).toHaveCount(2);
  await expect(page.getByRole("heading", { name: "Fix next" })).toBeVisible();
  expect.soft(await violations(page)).toEqual([]);
  await expect(
    page.getByRole("main").getByRole("link", { name: /^first-rows\.example Score 72 Change \+2 To fix \d+/ })
  ).toBeVisible();
});

test("a report names its section rows by their words, keeps board headings in order and lets the keyboard reach code", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "report-names");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.locator(".rnl-band-row").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /pages? ?, [\d,]+ losing points?$/ }).first()).toBeVisible();
  expect.soft(await violations(page), "summary").toEqual([]);

  await page.locator(".rnl-row .finding-row-button", { hasText: "Product schema" }).click();
  const code = page.locator(".problem-panel .code-block pre").first();
  await expect(code).toBeVisible();
  await code.focus();
  await expect(code).toBeFocused();
  expect.soft(await violations(page), "problem drawer").toEqual([]);

  await page.goto(`/beta/reports/${id}?look=new#repair`);
  await expect(page.locator(".issue-board-card").first()).toBeVisible();
  expect.soft(await violations(page), "repair board").toEqual([]);
});

test("AI visibility's card headings step down in order", async ({ page, request }, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-headings");
  await expect(page.getByRole("heading", { name: "Cited as a source" })).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test("the Lead widget tab's headings step down in order", async ({ page, request }, testInfo) => {
  const email = await signIn(page, request, testInfo, "widget-headings");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await page.goto("/beta/agency?look=new&tab=widget");
  await expect(page.getByRole("heading", { name: "Widget", exact: true })).toBeVisible();
  expect(await violations(page)).toEqual([]);
});
