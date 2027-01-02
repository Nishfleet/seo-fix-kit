import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { expectAtListStart } from "./support/list-start.mjs";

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
  test(`Next on ${list.name}, opened by its address, goes to the start of the list, not the top of the document`, async ({
    page,
    request
  }, testInfo) => {
    test.slow();
    const email = uniqueEmail(testInfo, `reload-${list.seed}`);
    await signIn(page, request, email, { look: "new" });
    await seedRows(request, email, list.seed);
    await page.goto(list.path);
    const range = page.locator(".rl-range");
    const next = page.getByRole("button", { name: "Next", exact: true });
    await expect(range).toContainText("of 50");
    await page.reload();
    await expect(range).toContainText("of 50");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await next.focus();
    expect(await page.evaluate(() => window.scrollY), "the pager sits below the first screen").toBeGreaterThan(200);
    await page.keyboard.press("Enter");
    await expect(range).toContainText(/^26 – 50/);
    await expectAtListStart(page);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  });
}
