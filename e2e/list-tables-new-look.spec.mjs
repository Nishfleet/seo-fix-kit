import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look Sites, Clients and Reports share column order, sort arrows after the label and name weight", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the phone tables hide these columns");
  const email = uniqueEmail(testInfo, "tables");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "tables.example" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 80, reportUrl: "https://tables.example/" }
  });

  const heads = (table) =>
    table.locator("thead th").evaluateAll((cells) => cells.map((cell) => cell.textContent.replace(/[↑↓]/g, "").trim()));
  const arrowAfterLabel = (table) =>
    table.locator("thead th[aria-sort] button").evaluateAll((buttons) =>
      buttons.map((button) => {
        const mark = button.querySelector("[aria-hidden='true']");
        const text = document.createRange();
        text.selectNodeContents(button.firstChild);
        return mark.getBoundingClientRect().left >= text.getBoundingClientRect().right - 0.5;
      })
    );
  const nameWeight = (cell) => cell.evaluate((node) => getComputedStyle(node).fontWeight);

  await page.goto("/beta/sites");
  const sites = page.getByRole("table").first();
  await expect(sites).toContainText("tables.example");
  const siteHeads = await heads(sites);
  expect(siteHeads.indexOf("Change")).toBeLessThan(siteHeads.indexOf("Trend"));
  expect(await arrowAfterLabel(sites)).not.toContain(false);
  const siteWeight = await nameWeight(sites.locator("tbody tr").first().getByRole("link", { name: "tables.example" }));

  await page.goto("/beta/agency");
  const clients = page.getByRole("table", { name: "Clients, needing attention first" });
  await expect(clients).toContainText("tables.example");
  const clientHeads = await heads(clients);
  expect(clientHeads.indexOf("Change")).toBe(clientHeads.indexOf("Score") + 1);
  expect(clientHeads.indexOf("Trend")).toBe(clientHeads.indexOf("Change") + 1);
  expect(await arrowAfterLabel(clients)).not.toContain(false);
  expect(await nameWeight(clients.locator(".agency-nl-name").first())).toBe(siteWeight);

  await page.goto("/beta/reports");
  const reports = page.getByRole("table").first();
  await expect(reports).toContainText("tables.example");
  expect(await arrowAfterLabel(reports)).not.toContain(false);
  expect(await nameWeight(reports.locator(".rl-host").first())).toBe(siteWeight);
});

test("in the new look the Sites and Reports lists name their tables after the page", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "table-names");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "named.example" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 80, reportUrl: "https://named.example/" }
  });

  await page.goto("/beta/sites");
  await expect(page.getByRole("heading", { level: 1, name: "Sites" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Sites", exact: true })).toContainText("named.example");

  await page.goto("/beta/reports");
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Reports", exact: true })).toContainText("named.example");
});
