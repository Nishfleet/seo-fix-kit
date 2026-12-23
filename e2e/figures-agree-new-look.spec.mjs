import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const SITE = "https://figures.example";
const finding = (id, title, severity, path = "/") => ({
  id,
  title,
  severity,
  pageUrl: `${SITE}${path}`,
  evidence: "Seen in the rendered page.",
  fix: "Fix it on the page."
});
const NEWEST = [
  finding("slow-1", "Slow rendered load on /", "warning"),
  finding("slow-2", "Slow rendered load on /pricing", "warning", "/pricing"),
  finding("a11y", "Accessibility barriers", "warning"),
  finding("meta", "Thin meta description", "notice")
];
const PROBLEMS = ["Slow rendered load", "Accessibility barriers", "Thin meta description"];

test("Home, Sites, the site page and the report agree on two checks in one week", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "figures");
  await signIn(page, request, email);

  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "figures.example" } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 75, daysAgo: 1, reportUrl: `${SITE}/` } });
  const newest = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 73, daysAgo: 0, reportUrl: `${SITE}/`, findings: NEWEST }
    })
  ).json();

  await page.goto("/beta?look=new");
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toContainText("figures.example fell at the last check.");
  await expect(title).not.toContainText("first check");
  await expect(page.getByText("One check so far", { exact: false })).toHaveCount(0);
  const fixNext = page.locator(".nl-home-fixes li strong");
  await expect(fixNext).toHaveText(PROBLEMS);
  await expect(page.locator(".nl-home-fixes")).not.toContainText("Missing meta description");
  const homeRow = page.locator(".nl-home-rowmeta .nl-bad").first();
  await expect(homeRow).toContainText("−2");

  await page.goto("/beta/sites?look=new");
  await expect(page.getByRole("heading", { level: 1, name: "Sites" })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: "figures.example" });
  const change = row.getByRole("cell").nth(2);
  await expect(change).toHaveText("−2");
  await expect(change).toHaveClass(/nl-bad/);
  const red = await change.evaluate((cell) => getComputedStyle(cell).color);
  const ink = await row
    .getByRole("cell")
    .nth(1)
    .evaluate((cell) => getComputedStyle(cell).color);
  expect(red).not.toBe(ink);

  await page.goto("/beta/sites/figures.example?look=new");
  await expect(page.locator(".nl-site-overview .nl-figure").first()).toContainText("−2");

  await page.goto(`/beta/reports/${newest.id}?look=new`);
  const listed = page.locator(".finding-list > li");
  await expect(listed).toHaveCount(PROBLEMS.length);
  for (const [index, problem] of PROBLEMS.entries()) await expect(listed.nth(index)).toContainText(problem);
  if (!isMobile) await expect(page.getByRole("tab", { name: /To fix\s*3/ })).toBeVisible();
});

test("a problem on one page shows the same points on Home's pages, Fix next and the report", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "one-page-points");
  await signIn(page, request, email, { look: "new" });
  const origin = "https://onepage.example";
  const canonical = "Canonical tag points to the staging site";
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "onepage.example" } });
  const seeded = await (
    await request.post("/__e2e/reports", {
      data: {
        ownerEmail: email,
        daysAgo: 0,
        reportUrl: `${origin}/`,
        busy: true,
        digest: true,
        ignore: [{ pattern: canonical, pageUrl: `${origin}/collections/ash-shelf-2`, note: "" }]
      }
    })
  ).json();

  await page.goto("/beta");
  const fix = page.locator(".nl-home-fix", { hasText: canonical });
  const points = (await fix.locator(".nl-home-gain").innerText()).replace(/\s*points.*/s, "").trim();
  expect(points).toMatch(/^\+\d+$/);
  const row = page.getByRole("row").filter({ hasText: "/collections/oak-shelf-1" });
  await expect(row.locator(".nl-home-gain-cell")).toHaveText(new RegExp(`^\\${points}\\s*points$`));
  await expect(page.getByRole("row").filter({ hasText: "/collections/ash-shelf-2" })).toHaveCount(0);

  await page.goto(`/beta/reports/${seeded.id}`);
  const reportRow = page.getByRole("button", { name: new RegExp(`^\\d+ ${canonical} `) });
  await expect(reportRow).toHaveAccessibleName(new RegExp(` \\${points}( |$)`));
});
