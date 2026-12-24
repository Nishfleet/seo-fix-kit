import { expect, test } from "./fixtures.mjs";
import { signIn, seed, busyReport } from "./support/report-session.mjs";

test("a problem row's title leaves the path to the meta, which shows it once and never breaks it", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "r4-meta");
  const finding = (id, severity, title, path) => ({
    id,
    severity,
    title,
    pageUrl: `https://orbitbikes.example${path}`,
    finalUrl: `https://orbitbikes.example${path}`,
    pageLabel: path,
    type: "issue",
    confidence: "verified",
    why: "Seen in the crawl.",
    evidence: "Seen on the page.",
    fix: "Fix it."
  });
  const id = await seed(request, {
    ownerEmail: email,
    reportUrl: "https://orbitbikes.example/",
    findings: [
      finding(
        "r4-canonical",
        "critical",
        "Canonical tag points to the staging site on /collections/ash-shelf-2",
        "/collections/ash-shelf-2"
      ),
      finding("r4-meta", "warning", "Missing meta description", "/collections/ash-shelf-with-a-long-name-2")
    ]
  });
  await page.goto(`/beta/reports/${id}?look=new`);
  const row = page.locator(".rnl-row", { hasText: "Canonical tag points to the staging site" }).first();
  await expect(row).toBeVisible();
  expect(await row.locator(".rnl-row-title").innerText()).not.toContain("/collections/");
  expect((await row.locator(".rnl-row-meta").textContent())?.split("/collections/ash-shelf-2").length).toBe(2);
  const other = page.locator(".rnl-row", { hasText: "Missing meta description" }).first();
  const path = other.locator(".rnl-row-path");
  await expect(path).toHaveText("/collections/ash-shelf-with-a-long-name-2");
  await expect(path).toHaveCSS("white-space", "nowrap");
  await expect(path).toHaveCSS("text-overflow", "ellipsis");
});

test("a filter chip holding a value has a solid edge, an unset one stays dashed", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "r5-chips");
  const chip = (label) =>
    page.locator(".rnl-pill").filter({ has: page.locator(".nl-pill-label", { hasText: new RegExp(`^${label}$`) }) });
  const sort = chip("Sort");
  const severity = chip("Severity");
  await expect(sort).toHaveCSS("border-top-style", "solid");
  await expect(severity).toHaveCSS("border-top-style", "dashed");
});

test("problem titles never carry a path, and the drawer shows the path once", async ({ page, request }, testInfo) => {
  await busyReport(page, request, testInfo, "r5-titles");
  const titles = await page.locator(".rnl-row .rnl-row-title").allInnerTexts();
  expect(titles.length).toBeGreaterThan(1);
  for (const title of titles) expect(title).not.toMatch(/ on \//);
  await page
    .locator(".rnl-row", { hasText: "Canonical tag points to the staging site" })
    .first()
    .locator("button")
    .click();
  const drawer = page.locator(".problem-panel");
  await expect(drawer.locator(".rnl-evidence")).toContainText("/collections/ash-shelf-2");
  await expect(drawer.locator(".side-panel-head")).not.toContainText("/collections/");
  await expect(drawer.locator(".problem-panel-meta")).not.toContainText("/collections/");
});
