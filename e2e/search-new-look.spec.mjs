import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look search opens with starting points and offers an audit of a typed domain", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "search-look");
  await signIn(page, request, email);
  for (const [score, daysAgo] of [
    [58, 15],
    [60, 8],
    [64, 1]
  ]) {
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score, daysAgo, reportUrl: "https://fernway.example/" }
    });
  }

  await page.goto("/beta/reports?look=new");
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  const list = page.getByRole("listbox");
  await expect(list.getByRole("group", { name: "Actions" }).getByRole("option", { name: /New audit/ })).toBeVisible();
  await expect(list.getByRole("group", { name: "Reports" })).toContainText("fernway.example");

  await page.getByRole("combobox", { name: "Jump to a client, site, report or page" }).fill("fernway");
  const typedSite = list.getByRole("group", { name: "Sites" }).getByRole("option");
  await expect(typedSite).toHaveCount(2);
  const latest = typedSite.filter({ hasText: "Latest report" });
  await expect(latest).toContainText("score 64");
  await latest.click();
  await expect(page).toHaveURL(/\/beta\/reports\/[^/?]+/);

  await page.keyboard.press("ControlOrMeta+k");
  await expect(list.getByRole("group", { name: "Recent" })).toContainText("fernway.example");
  await page.getByRole("combobox", { name: "Jump to a client, site, report or page" }).fill("zzzz");
  await expect(page.getByText("No results for “zzzz”.")).toBeVisible();
  await page.getByRole("button", { name: "Clear" }).click();
  await page.getByRole("combobox", { name: "Jump to a client, site, report or page" }).fill("newclient.example");
  await expect(page.getByRole("option", { name: /Run an audit of newclient\.example/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/beta#new-audit$/);
  await expect(page.locator("#audit-url")).toHaveValue("newclient.example");
});

test("in the new look search drops down from the search box, lists each site, and Esc returns to the box", async ({
  page,
  request
}, testInfo) => {
  test.skip(testInfo.project.name.includes("mobile"), "phones open search from the bottom bar");
  const email = uniqueEmail(testInfo, "search-sites");
  await signIn(page, request, email);
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 64, reportUrl: "https://fernway.example/" }
  });

  await page.goto("/beta/reports?look=new");
  const title = page.getByRole("heading", { level: 1, name: "Reports" });
  await expect(title).toBeVisible();
  const search = page.getByRole("button", { name: /Search sites, reports and pages/ });
  await search.click();
  const box = page.getByRole("combobox", { name: "Jump to a client, site, report or page" });
  await expect(box).toBeFocused();
  const trigger = await search.boundingBox();
  const input = await box.boundingBox();
  expect(Math.abs(input.y - trigger.y)).toBeLessThan(12);

  await box.fill("fernway");
  const sites = page
    .getByRole("listbox")
    .getByRole("group", { name: "Sites" })
    .getByRole("option", { name: /^fernway\.example, Site/ });
  await expect(sites).toHaveCount(1);
  await expect(sites).toContainText("fernway.example");
  await expect(sites).toContainText("score 64");

  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  await expect(search).toBeFocused();

  await page.keyboard.press("ControlOrMeta+k");
  await expect(box).toBeFocused();
  await box.fill("fernway");
  await sites.click();
  await expect(page).toHaveURL(/\/beta\/sites\/fernway\.example/);
});

test("in the new look a typed site name is one result with its report and client under it, and real pages follow", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "search-objects");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 53, busy: true, reportUrl: "https://orbitbikes.example/" }
  });

  await page.goto("/beta/reports?look=new");
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  const box = page.getByRole("combobox", { name: "Jump to a client, site, report or page" });
  await box.fill("orbit");
  const list = page.getByRole("listbox");
  await expect(list.getByRole("group", { name: "Clients" })).toHaveCount(0);
  await expect(list.getByRole("group", { name: "Reports" })).toHaveCount(0);
  const site = list.getByRole("group", { name: "Sites" });
  await expect(site.getByRole("option")).toHaveText([/^orbitbikes\.example/, /^Latest report/, /^Client/]);
  const host = site.locator(".command-nl-label").first();
  expect(await host.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);

  const pages = list.getByRole("group", { name: "Pages" }).getByRole("option");
  await expect(pages.first()).toContainText("orbitbikes.example");
  expect(await pages.count()).toBeLessThanOrEqual(8);
  await expect(list).not.toContainText("orbitbikes.example pages");

  await box.fill("collections/oak-shelf-1");
  const oak = list.getByRole("group", { name: "Pages" }).getByRole("option").first();
  await expect(oak).toContainText("/collections/oak-shelf-1");
  await oak.click();
  await expect(page).toHaveURL(/\/beta\/reports\/[^/?]+\?page=%2Fcollections%2Foak-shelf-1#pages$/);
  await expect(
    page
      .locator('.page-table-row[aria-current="true"], .page-summary-card[aria-current="true"]')
      .filter({ visible: true })
  ).toContainText("oak-shelf-1");
});
