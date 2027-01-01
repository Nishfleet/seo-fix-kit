import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const LISTS = [
  { name: "Sites", path: "/beta/sites", seed: "sites" },
  { name: "one site’s reports", path: "/beta/sites/paged.example#reports", seed: "reports" },
  { name: "Clients", path: "/beta/agency", seed: "clients" },
  { name: "Reports", path: "/beta/reports", seed: "all-reports" }
];

/** @param {import("@playwright/test").APIRequestContext} request @param {string} email @param {string} seed */
async function seedRows(request, email, seed) {
  if (seed === "clients")
    await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  for (let index = 0; index < 50; index += 1) {
    if (seed === "sites")
      await request.post("/__e2e/site", { data: { ownerEmail: email, host: `site${index}.example` } });
    else
      await request.post("/__e2e/reports", {
        data: {
          ownerEmail: email,
          daysAgo: index,
          reportUrl: seed === "reports" ? "https://paged.example/" : `https://site${index}.example/`
        }
      });
  }
}

for (const list of LISTS) {
  test(`Next on ${list.name}, opened by its address, leaves the page where the reader pressed`, async ({
    page,
    request
  }, testInfo) => {
    test.slow();
    const email = uniqueEmail(testInfo, `stays-${list.seed}`);
    await signIn(page, request, email, { look: "new" });
    await seedRows(request, email, list.seed);
    await page.goto(list.path);
    const range = page.locator(".rl-range");
    const next = page.getByRole("button", { name: "Next", exact: true });
    await expect(range).toContainText("of 50");
    await page.reload();
    await expect(range).toContainText("of 50");
    await next.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await next.focus();
    expect(await page.evaluate(() => window.scrollY), "the pager sits below the first screen").toBeGreaterThan(200);
    const at = async () => (await next.boundingBox()).y;
    const before = await at();
    await page.keyboard.press("Enter");
    await expect(range).toContainText(/^26 – 50/);
    await expect(next).toBeFocused();
    await expect(next).toBeInViewport();
    await expect
      .poll(async () => Math.abs((await at()) - before), "the pager stays where it was pressed")
      .toBeLessThanOrEqual(24);
  });
}
