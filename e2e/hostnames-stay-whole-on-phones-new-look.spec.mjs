import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const HOSTS = ["harborandpine.example", "fernway-supply.example", "northlightdental.com"];

/** @param {import("@playwright/test").Page} page @returns {Promise<string[]>} the host names cut short in the list */
const cutNames = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main table tbody tr")].flatMap((row) => {
      const cell = row.querySelector("td, th");
      const cut = [cell, ...cell.querySelectorAll("*")].filter(
        (element) => getComputedStyle(element).textOverflow === "ellipsis" && element.scrollWidth > element.clientWidth
      );
      return cut.map((element) => `${element.textContent.trim()} ${element.scrollWidth - element.clientWidth}px`);
    })
  );

test("ordinary hostnames stay whole in the Reports and Sites lists on 360 to 390px phones", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "phone widths");
  test.slow();
  const email = uniqueEmail(testInfo, "whole-hosts");
  await signIn(page, request, email, { look: "new" });
  for (const host of HOSTS) {
    await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
    for (const daysAgo of [1, 8])
      await request.post("/__e2e/reports", { data: { ownerEmail: email, daysAgo, reportUrl: `https://${host}/` } });
  }
  for (const path of ["/beta/reports", "/beta/sites"]) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(path);
    await expect(page.locator("main table tbody")).toContainText(HOSTS[0]);
    for (const width of [360, 375, 390]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await cutNames(page), `${path} at ${width}px`).toEqual([]);
    }
  }
});
