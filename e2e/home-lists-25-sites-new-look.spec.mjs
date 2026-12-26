import { expect, test } from "./fixtures.mjs";
import { seed, signIn } from "./support/report-session.mjs";

test("new look Home lists 25 sites, counts them all and links to the rest on Sites", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "home-many-sites");
  for (let index = 0; index < 27; index += 1)
    await seed(request, {
      ownerEmail: email,
      score: 70,
      daysAgo: 30 - index,
      reportUrl: `https://site-${index}.example/`
    });
  await page.goto("/beta?look=new");
  await expect(page.locator(".nl-home-focal .nl-band-row")).toHaveCount(25);
  await expect(page.locator(".nl-home-focal").getByText("site-0.example")).toHaveCount(0);
  const figure = page.locator(".nl-home-focal .nl-figure", { hasText: "To fix" }).locator(".nl-figure-value");
  const listed = await page
    .locator(".nl-home-focal .nl-band-row .nl-home-rowmeta > span:nth-child(3)")
    .evaluateAll((cells) => cells.reduce((sum, cell) => sum + Number(cell.textContent?.replace(/\D/g, "")), 0));
  expect(listed).toBeGreaterThan(0);
  expect(Number.parseInt((await figure.innerText()).replace(/,/g, ""), 10)).toBeGreaterThan(listed);
  await page.evaluate(() => (window.__sameDocument = true));
  await page.getByRole("link", { name: "See all 27 sites" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Sites" })).toBeVisible();
  expect(await page.evaluate(() => window.__sameDocument)).toBe(true);
});
