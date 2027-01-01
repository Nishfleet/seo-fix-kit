import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const LISTS = [
  { name: "the Reports list", path: "/beta/reports", table: "Reports", host: (index) => `site${index}.example` },
  {
    name: "one site’s reports",
    path: "/beta/sites/paged.example#reports",
    table: "Reports for this site",
    host: () => "paged.example"
  }
];

/** @param {import("@playwright/test").Page} page holds every request for a later batch of reports
 * @returns {Promise<() => void>} lets them through */
async function holdNextBatch(page) {
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route(/\/api\/reports\?[^#]*cursor=/, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

/** @param {import("@playwright/test").APIRequestContext} request @param {string} email
 * @param {(index: number) => string} host */
async function seedReports(request, email, host) {
  for (let index = 0; index < 30; index += 1)
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, daysAgo: index, reportUrl: `https://${host(index)}/` }
    });
}

for (const list of LISTS) {
  test(`${list.name} keeps its rows and its pager in place while the next page loads`, async ({
    page,
    request
  }, testInfo) => {
    test.slow();
    const email = uniqueEmail(testInfo, "held-rows");
    await signIn(page, request, email, { look: "new" });
    await seedReports(request, email, list.host);
    const release = await holdNextBatch(page);
    await page.goto(list.path);
    const table = page.getByRole("table", { name: list.table });
    const rows = table.locator("tbody tr");
    const range = page.locator(".rl-range");
    const next = page.getByRole("button", { name: "Next", exact: true });
    await expect(range).toContainText("of 30");
    await next.scrollIntoViewIfNeeded();
    await next.focus();
    const at = async () => Math.round((await next.boundingBox()).y);
    const before = await at();

    await page.keyboard.press("Enter");
    await expect(range).toHaveText("Loading…");
    await expect(rows).toHaveCount(25);
    expect(await at(), "the pager stays where it was pressed").toBe(before);
    await expect(next).toBeFocused();
    await expect(next).toBeInViewport();
    await expect(next).toHaveAttribute("aria-disabled", "true");

    release();
    await expect(range).toContainText(/^26 – 30/);
    await expect(rows).toHaveCount(5);
    await expect(next).toBeFocused();
  });

  test(`a link to page 2 of ${list.name} shows loading rows, never page 1, until they arrive`, async ({
    page,
    request
  }, testInfo) => {
    test.slow();
    const email = uniqueEmail(testInfo, "held-link");
    await signIn(page, request, email, { look: "new" });
    await seedReports(request, email, list.host);
    const release = await holdNextBatch(page);
    await page.goto(list.path.replace(/(#|$)/, "?page=2$1"));
    await expect(page.getByRole("status", { name: /Loading (older )?reports/ })).toBeVisible();
    await expect(page.getByRole("table", { name: list.table })).toHaveCount(0);
    release();
    await expect(page.locator(".rl-range")).toContainText(/^26 – 30/);
    await expect(page.getByRole("table", { name: list.table }).locator("tbody tr")).toHaveCount(5);
  });
}
