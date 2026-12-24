import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { buildBusyReport } from "./fixtures/busy-report.mjs";
import { scoreFindings } from "../shared/fix-patterns.js";

const CANONICAL = "Canonical tag points to the staging site";
const IGNORED = "/collections/ash-shelf-2";
const TITLED = "/collections/oak-shelf-1";

function rescored(ignored = IGNORED) {
  const kept = buildBusyReport({}).findings.filter((item) => !String(item.pageUrl).endsWith(ignored));
  const open = kept.filter((item) => item.severity !== "good");
  return scoreFindings(open.filter((item) => !item.title.startsWith(CANONICAL))) - scoreFindings(open);
}

test("after one page of a problem is ignored, Home and the report give it the same rescored points", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "points-after-ignore");
  await signIn(page, request, email, { look: "new" });
  const origin = "https://ignored-points.example";
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "ignored-points.example" } });
  const seeded = await (
    await request.post("/__e2e/reports", {
      data: {
        ownerEmail: email,
        daysAgo: 0,
        reportUrl: `${origin}/`,
        busy: true,
        digest: true,
        ignore: [{ pattern: CANONICAL, pageUrl: `${origin}${IGNORED}`, note: "" }]
      }
    })
  ).json();
  const points = rescored();
  expect(points).toBeGreaterThan(0);
  expect(points).toBeLessThan(16);

  await page.goto("/beta");
  const fix = page.locator(".nl-home-fix", { hasText: CANONICAL });
  await expect(fix.locator(".nl-home-gain")).toHaveText(new RegExp(`^\\+${points}\\s*points?`));
  const row = page.getByRole("row").filter({ hasText: "/collections/oak-shelf-1" });
  await expect(row.locator(".nl-home-gain-cell")).toHaveText(new RegExp(`^\\+${points}\\s*points?$`));

  await page.goto(`/beta/reports/${seeded.id}`);
  const first = page.locator(".rnl-steps .rnl-step-1");
  await expect(first).toHaveAttribute("title", new RegExp(CANONICAL));
  await expect(first).toHaveText(`Fix 1 +${points}`);
  const reportRow = page.getByRole("button", { name: new RegExp(`^\\d+ ${CANONICAL} `) });
  await expect(reportRow).toHaveAccessibleName(new RegExp(` \\+${points}( |$)`));
});

test("ignoring the page a fix is titled after keeps the fix, titled after the page left", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "titled-page-ignored");
  await signIn(page, request, email, { look: "new" });
  const origin = "https://titled-ignored.example";
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "titled-ignored.example" } });
  const seeded = await (
    await request.post("/__e2e/reports", {
      data: {
        ownerEmail: email,
        daysAgo: 0,
        reportUrl: `${origin}/`,
        busy: true,
        digest: true,
        ignore: [{ pattern: CANONICAL, pageUrl: `${origin}${TITLED}`, note: "" }]
      }
    })
  ).json();
  const points = rescored(TITLED);
  expect(points).toBeGreaterThan(0);

  await page.goto("/beta");
  const fix = page.locator(".nl-home-fix", { hasText: CANONICAL });
  await expect(fix.locator(".nl-home-gain")).toHaveText(new RegExp(`^\\+${points}\\s*points?`));

  await page.goto(`/beta/reports/${seeded.id}`);
  const first = page.locator(".rnl-steps .rnl-step-1");
  await expect(first).toHaveAttribute("title", `${CANONICAL} on ${IGNORED}`);
  await expect(first).toHaveText(`Fix 1 +${points}`);
});
