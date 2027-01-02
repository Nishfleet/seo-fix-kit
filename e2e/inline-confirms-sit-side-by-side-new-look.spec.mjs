import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { busyReport } from "./support/report-session.mjs";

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

async function sideBySide(confirm, cancel) {
  await expect(confirm).toBeVisible();
  const [first, second] = [await confirm.boundingBox(), await cancel.boundingBox()];
  expect(Math.abs(first.y + first.height / 2 - (second.y + second.height / 2)), "on one line").toBeLessThanOrEqual(1);
  expect(second.x - (first.x + first.width), "apart").toBeGreaterThanOrEqual(8);
}

/** @param {import("@playwright/test").Locator} confirm @param {import("@playwright/test").Locator} cancel */
async function apart(confirm, cancel) {
  const [first, second] = await Promise.all([confirm.boundingBox(), cancel.boundingBox()]);
  return Math.max(second.x - first.x - first.width, second.y - first.y - first.height);
}

test("removing a portal login asks with both buttons side by side", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "confirm-panel");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://client.example/" } });
  const added = await page.request.post("/api/agency/clients/client.example/portal-users", {
    data: { email: "owner@client.example" }
  });
  expect(added.ok()).toBe(true);
  await page.goto("/beta/agency?look=new&client=client.example");
  const panel = page.getByRole("dialog", { name: "client.example" });
  await panel.locator("summary").filter({ hasText: "Portal logins" }).click();
  await panel.getByRole("button", { name: "Remove", exact: true }).click();
  await sideBySide(
    panel.getByRole("button", { name: "Confirm remove" }),
    panel.getByRole("button", { name: "Cancel" })
  );
});

test("revoking a client link asks with both buttons side by side", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "confirm-share");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://client.example/" } })
  ).json();
  await page.goto(`/beta/reports/${id}?look=new#share`);
  await page.getByRole("button", { name: "Create link" }).click();
  const row = page.locator(".client-share-row");
  await row.getByRole("button", { name: "Revoke" }).click();
  await sideBySide(row.getByRole("button", { name: "Revoke link" }), row.getByRole("button", { name: "Cancel" }));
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
