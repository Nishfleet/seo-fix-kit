import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { expectAtListStart } from "./support/list-start.mjs";

const LISTS = [
  { name: "the Reports list", path: "/beta/reports", seed: "reports" },
  { name: "the Sites list", path: "/beta/sites", seed: "sites" },
  { name: "one site’s reports", path: "/beta/sites/paged.example#reports", seed: "site-reports" },
  { name: "the Clients list", path: "/beta/agency", seed: "clients" }
];

for (const list of LISTS) {
  test(`Previous from a short last page of ${list.name} shows the start of the list, with focus on screen`, async ({
    page,
    request
  }, testInfo) => {
    test.slow();
    const email = uniqueEmail(testInfo, `short-${list.seed}`);
    await signIn(page, request, email, { look: "new" });
    if (list.seed === "clients")
      await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
    for (let index = 0; index < 30; index += 1) {
      if (list.seed === "sites")
        await request.post("/__e2e/site", { data: { ownerEmail: email, host: `site${index}.example` } });
      else
        await request.post("/__e2e/reports", {
          data: {
            ownerEmail: email,
            daysAgo: index,
            reportUrl: list.seed === "site-reports" ? "https://paged.example/" : `https://site${index}.example/`
          }
        });
    }
    await page.goto(list.path);
    const range = page.locator(".rl-range");
    await expect(range).toContainText("of 30");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(range).toContainText(/^26 – 30/);
    const previous = page.getByRole("button", { name: "Previous", exact: true });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await previous.focus();
    await page.keyboard.press("Enter");
    await expect(range).toContainText(/^1 – 25/);
    await expectAtListStart(page);
  });
}
