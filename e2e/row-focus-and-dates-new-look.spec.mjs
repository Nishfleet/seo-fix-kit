import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look focus coming back from a client's panel rings the whole row, not the name alone", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the ring is checked once, on the desktop table");
  const email = uniqueEmail(testInfo, "row-focus");
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 70, daysAgo: 1, reportUrl: "https://ring.example/" }
  });
  await page.goto("/beta/agency?look=new");
  const row = page.getByRole("table", { name: "Clients, needing attention first" }).getByRole("row").filter({
    hasText: "ring.example"
  });
  const open = row.getByRole("button", { name: /ring\.example/ });
  await open.click();
  await expect(page.getByRole("dialog", { name: "ring.example" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await expect
    .poll(() =>
      row
        .locator("td")
        .first()
        .evaluate((element) => getComputedStyle(element).boxShadow)
    )
    .toContain("inset");
  await expect
    .poll(() =>
      row
        .locator("td")
        .last()
        .evaluate((element) => getComputedStyle(element).boxShadow)
    )
    .toContain("inset");
  expect(await open.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("none");
  await page.keyboard.press("Tab");
  await expect
    .poll(() =>
      row
        .locator("td")
        .first()
        .evaluate((element) => getComputedStyle(element).boxShadow)
    )
    .toBe("none");
});

test("in the new look the Reports list shows each report's time, under the day on phones, so same-day rows read in order", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "report-times");
  await signIn(page, request, email);
  for (const host of ["alpha.example", "beta.example"])
    await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 80, reportUrl: `https://${host}/` } });
  await page.goto("/beta/reports?look=new");
  const dates = page.locator(".rl-table tbody td.rl-date time");
  await expect(dates).toHaveCount(2);
  for (const date of await dates.all()) {
    await expect(date).toHaveAttribute("title", /, \d\d:\d\d$/);
    await expect(date.locator(".rl-time")).toHaveCount(1);
    await expect(date.locator(".rl-time")).toBeVisible();
    await expect(date.locator(".rl-time")).toHaveText(/^, \d\d:\d\d$/);
    if (isMobile) {
      await expect(date).toHaveText(/^\d{1,2} \w{3}, \d\d:\d\d$/);
      await expect(date.locator(".rl-sep")).toBeHidden();
      const [day, time] = await Promise.all([date.boundingBox(), date.locator(".rl-time").boundingBox()]);
      expect(time.y).toBeGreaterThan(day.y);
    }
  }
  await expect(page.locator(".rl-table tbody tr").first()).toContainText("beta.example");
});
