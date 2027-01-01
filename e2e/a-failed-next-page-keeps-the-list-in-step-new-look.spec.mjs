import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

const LISTS = [
  { name: "the Reports list", path: "/beta/reports", table: "Reports", host: (index) => `site${index}.example` },
  {
    name: "one site’s reports",
    path: "/beta/sites/paged.example#reports",
    table: "Reports for this site",
    host: () => "paged.example"
  }
];

/** @param {import("@playwright/test").Page} page fails every request for a later batch of reports
 * @returns {Promise<() => void>} lets the next ones through */
async function failNextBatch(page) {
  let failing = true;
  await page.route(/\/api\/reports\?[^#]*cursor=/, (route) =>
    failing ? route.fulfill({ status: 500, json: { error: "boom" } }) : route.continue()
  );
  return () => (failing = false);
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
  test(`a next page of ${list.name} that fails says so at the pager, and Next asks for it again`, async ({
    page,
    request
  }, testInfo) => {
    test.slow();
    const email = uniqueEmail(testInfo, "failed-next");
    await signIn(page, request, email, { look: "new" });
    await seedReports(request, email, list.host);
    const recover = await failNextBatch(page);
    await page.goto(list.path);
    const rows = page.getByRole("table", { name: list.table }).locator("tbody tr");
    const range = page.locator(".rl-range");
    const next = page.getByRole("button", { name: "Next", exact: true });
    const previous = page.getByRole("button", { name: "Previous", exact: true });
    const failure = page.getByRole("alert").filter({ hasText: "That page didn’t load." });
    await expect(range).toContainText("of 30");
    await next.scrollIntoViewIfNeeded();
    await next.focus();
    await page.keyboard.press("Enter");
    await page.clock.runFor(5000);

    await expect(failure).toBeInViewport();
    await expect(page.getByRole("alert")).toHaveCount(1);
    await expect(rows).toHaveCount(25);
    await expect(range).toContainText(/^1 – 25 of 30/);
    await expect(next).toBeFocused();
    await expect(next).not.toHaveAttribute("aria-disabled", "true");
    await expect(page).toHaveURL(/page=2/);

    await page.keyboard.press("Enter");
    await page.clock.runFor(5000);
    await expect(failure).toBeVisible();
    await expect(page, "Next asks for the same page again").toHaveURL(/page=2/);

    await previous.click();
    await expect(page, "Previous goes back to the rows on screen").not.toHaveURL(/page=/);
    await expect(failure).toHaveCount(0);
    await expect(rows).toHaveCount(25);

    recover();
    await next.click();
    await expect(range).toContainText(/^26 – 30/);
    await expect(rows).toHaveCount(5);
    await expect(failure).toHaveCount(0);
  });

  test(`a link to page 2 of ${list.name} that fails offers to try again`, async ({ page, request }, testInfo) => {
    test.slow();
    const email = uniqueEmail(testInfo, "failed-link");
    await signIn(page, request, email, { look: "new" });
    await seedReports(request, email, list.host);
    const recover = await failNextBatch(page);
    await page.goto(list.path.replace(/(#|$)/, "?page=2$1"));
    const failure = page.getByRole("alert").filter({ hasText: "That page didn’t load." });
    await page.clock.runFor(5000);
    await expect(failure).toBeVisible();
    recover();
    await failure.getByRole("button", { name: "Try again" }).click();
    await expect(page.locator(".rl-range")).toContainText(/^26 – 30/);
    await expect(page.getByRole("table", { name: list.table }).locator("tbody tr")).toHaveCount(5);
    await expect(failure).toHaveCount(0);
  });
}

test("older account activity that fails to load keeps the entries already shown", async ({
  page,
  request
}, testInfo) => {
  test.slow();
  await signIn(page, request, uniqueEmail(testInfo, "failed-activity"), { look: "new" });
  const event = (id) => ({ id, label: `Change ${id}`, target: "", at: "2026-12-01T10:00:00.000Z" });
  let failing = true;
  await page.route("**/api/account/audit-log*", (route) => {
    if (!new URL(route.request().url()).searchParams.has("before"))
      return route.fulfill({ json: { ok: true, events: [event("one")], nextBefore: "2026-12-01" } });
    if (failing) return route.fulfill({ status: 500, json: { error: "boom" } });
    return route.fulfill({ json: { ok: true, events: [event("two")] } });
  });
  await page.goto("/beta/settings/security?look=new");
  const more = page.getByRole("button", { name: "Show older activity" });
  await more.click();
  await page.clock.runFor(5000);
  const failure = page.getByRole("alert").filter({ hasText: "That page didn’t load." });
  await expect(failure).toBeVisible();
  await expect(page.getByRole("cell", { name: "Change one" })).toBeVisible();
  failing = false;
  await more.click();
  await expect(page.getByRole("cell", { name: "Change two" })).toBeVisible();
  await expect(failure).toHaveCount(0);
});
