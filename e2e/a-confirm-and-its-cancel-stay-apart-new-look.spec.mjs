import { expect, test } from "./fixtures.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

const ROWS = [
  "client-share-row",
  "domain-row",
  "team-member-row",
  "resource-row",
  "backlink-row",
  "keyword-rank-row",
  "local-seo-row",
  "platform-seo-row",
  "growth-opportunities-row"
];

/** @param {import("@playwright/test").Locator} confirm @param {import("@playwright/test").Locator} cancel */
async function apart(confirm, cancel) {
  const [first, second] = await Promise.all([confirm.boundingBox(), cancel.boundingBox()]);
  return Math.max(second.x - first.x - first.width, second.y - first.y - first.height);
}

test("Revoke link and Cancel keep a gap between them on a client link's row", async ({ page, request }, testInfo) => {
  await busyReport(page, request, testInfo, "confirm-apart");
  await reportMenu(page, "Share and white-label");
  await page.getByRole("button", { name: "Create link" }).click();
  const row = page.locator(".share-nl .client-share-row").first();
  await row.getByRole("button", { name: "Revoke" }).click();
  const gap = await apart(
    row.getByRole("button", { name: "Revoke link" }),
    row.getByRole("button", { name: "Cancel" })
  );
  expect(gap).toBeGreaterThanOrEqual(8);
});

test("a row that styles its own words never reaches inside a confirm control", async ({ page, request }, testInfo) => {
  await busyReport(page, request, testInfo, "confirm-in-rows");
  for (const row of ROWS) {
    await page.locator(".app-shell").evaluate((shell, name) => {
      document.getElementById("confirm-probe")?.remove();
      const probe = document.createElement("div");
      probe.id = "confirm-probe";
      probe.className = name;
      probe.innerHTML =
        '<div><span class="confirm-inline"><button class="text-button" type="button">Confirm remove</button>' +
        '<button class="text-button" type="button">Cancel</button></span></div>';
      shell.prepend(probe);
    }, row);
    const probe = page.locator("#confirm-probe");
    const gap = await apart(
      probe.getByRole("button", { name: "Confirm remove" }),
      probe.getByRole("button", { name: "Cancel" })
    );
    expect.soft(gap, row).toBeGreaterThanOrEqual(8);
  }
});
