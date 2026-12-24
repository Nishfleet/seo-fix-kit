import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look Sites, Reports and Clients rows open the same way: pointer, one hover fill, no chevron", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "hover is a pointer behaviour");
  const email = uniqueEmail(testInfo, "row-feel");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "rows.example" } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 80, reportUrl: "https://rows.example/" } });

  const fills = [];
  for (const [path, table] of [
    ["/beta/sites", page.getByRole("table").first()],
    ["/beta/reports", page.getByRole("table").first()],
    ["/beta/agency", page.getByRole("table", { name: "Clients, needing attention first" })]
  ]) {
    await page.goto(path);
    const row = table.locator("tbody tr").filter({ hasText: "rows.example" }).first();
    await expect(row, path).toBeVisible();
    await row.locator("td").nth(1).hover();
    const look = await row.evaluate((node) => ({
      cursor: getComputedStyle(node).cursor,
      fill: getComputedStyle(node.querySelector("td")).backgroundColor,
      chevrons: node.querySelectorAll(".rl-chevron, [data-icon='chevron']").length
    }));
    expect(look.cursor, path).toBe("pointer");
    expect(look.chevrons, path).toBe(0);
    fills.push(look.fill);
  }
  expect(new Set(fills).size).toBe(1);
  expect(fills[0]).not.toBe("rgba(0, 0, 0, 0)");

  await page.goto("/beta/sites");
  await page
    .getByRole("table")
    .first()
    .locator("tbody tr")
    .filter({ hasText: "rows.example" })
    .locator("td")
    .nth(1)
    .click();
  await expect(page).toHaveURL(/\/beta\/sites\/rows\.example$/);
});
