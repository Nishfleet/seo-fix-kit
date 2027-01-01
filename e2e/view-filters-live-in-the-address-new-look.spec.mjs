import { expect, test } from "./fixtures.mjs";
import { openView, unnamedSite } from "./support/ai-visibility-site.mjs";
import { busyReport } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Locator} scope
 * @param {string} group
 * @param {string} name */
const choice = (scope, group, name) =>
  scope.getByRole("group", { name: group }).getByRole("button", { name, exact: true });

test("the Scores drawer's filters are in the address, so a reload shows the same view and closing drops them", async ({
  page,
  request
}, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-view-address");
  const scores = await openView(page, "Scores and trend");
  await choice(scores, "Branded or not", "Non-branded").click();
  await choice(scores, "Intent", "Transactional").click();
  await expect(page).toHaveURL(/[?&]branding=nonbranded/);
  await expect(page).toHaveURL(/[?&]intent=transactional/);

  await page.reload();
  await expect(choice(scores, "Branded or not", "Non-branded")).toHaveAttribute("aria-pressed", "true");
  await expect(choice(scores, "Intent", "Transactional")).toHaveAttribute("aria-pressed", "true");

  await scores.getByRole("button", { name: "Close" }).click();
  await expect(scores).toHaveCount(0);
  await expect(page).not.toHaveURL(/branding=|intent=/);
});

test("a report tool's month filter is in the address, so a reload shows the same month", async ({
  page,
  request
}, testInfo) => {
  await page.route("**/content-inventory*", async (route) => {
    const month = new URL(route.request().url()).searchParams.get("month") || "2026-12";
    await route.fulfill({
      json: {
        ok: true,
        inventory: {
          available: true,
          site: "orbitbikes.example",
          pagesPerMonth: 10,
          month,
          months: ["2026-12", "2026-11"],
          summary: { average: 70, strong: 0, close: 1, behind: 0, pending: 0, dropped: 0, previousAverage: null },
          rows: [
            {
              url: "https://orbitbikes.example/",
              keyword: "bikes",
              clicks: 3,
              impressions: 40,
              score: 70,
              previousScore: null,
              change: null,
              status: "ready"
            }
          ]
        }
      }
    });
  });
  const id = await busyReport(page, request, testInfo, "inventory-month-address");
  await page.goto(`/beta/reports/${id}?look=new#insight-content-inventory`);
  const months = page.getByRole("group", { name: "Inventory month" });
  const november = months.getByRole("button", { name: /November/ });
  await november.click();
  await expect(page).toHaveURL(/[?&]inventory-month=2026-11/);
  await page.reload();
  await expect(november).toHaveAttribute("aria-pressed", "true");
});
