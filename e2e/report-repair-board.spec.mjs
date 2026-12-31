import { expect, test } from "./fixtures.mjs";
import { signIn, seed, busyReport, reportMenu } from "./support/report-session.mjs";

test("the repair board lists only this site's pages, shows one count and keeps Export on the toolbar", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "r3-board");
  const finding = (id, severity, title, pageUrl) => ({
    id,
    severity,
    title,
    pageUrl,
    finalUrl: pageUrl,
    pageLabel: new URL(pageUrl).pathname,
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
        "r3-own",
        "warning",
        "Product schema has no price on /products/oak-stool-101",
        "https://orbitbikes.example/products/oak-stool-101"
      ),
      finding(
        "r3-other",
        "critical",
        "Canonical tag points to the staging site on /collections/oak-shelf-1",
        "https://fernway-supply.example/collections/oak-shelf-1"
      )
    ]
  });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
  const board = page.locator(".team-repair-panel");
  await expect(board.locator(".issue-board-title", { hasText: "/products/oak-stool-101" })).toBeVisible();
  await expect(board.getByRole("heading", { name: /oak-stool-101/ })).toHaveCount(0);
  await expect(board).not.toContainText("fernway-supply.example");
  await expect(board).not.toContainText("oak-shelf-1");
  await expect(board.locator(".team-board-summary")).not.toContainText("Problem");
  const rows = await board.locator(".issue-board-row").count();
  await expect(board.locator(".team-board-count")).toHaveText(`${rows} page fixes`);
  const toolbar = board.locator(".repair-filters");
  const exportButton = toolbar.locator("summary.table-export-summary");
  await expect(exportButton).toBeVisible();
  if (!isMobile) {
    const view = (await toolbar.getByLabel("View").boundingBox()) || { y: 0, height: 0 };
    const button = (await exportButton.boundingBox()) || { y: -100, height: 0 };
    expect(Math.abs(view.y + view.height - (button.y + button.height))).toBeLessThan(4);
  }
});

test("Repair board opens as its own view without a fifth tab, with the same count above the list and beside Show more", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "r5-board");
  const findings = Array.from({ length: 14 }, (_, index) => ({
    id: `r5-board-${index}`,
    severity: "warning",
    title: `Product schema has no price on /products/oak-stool-${index + 1}`,
    pageUrl: `https://orbitbikes.example/products/oak-stool-${index + 1}`,
    finalUrl: `https://orbitbikes.example/products/oak-stool-${index + 1}`,
    pageLabel: `/products/oak-stool-${index + 1}`,
    type: "issue",
    confidence: "verified",
    why: "Seen in the crawl.",
    evidence: "Seen on the page.",
    fix: "Fix it."
  }));
  const id = await seed(request, { ownerEmail: email, reportUrl: "https://orbitbikes.example/", findings });
  await page.goto(`/beta/reports/${id}?look=new`);
  const tabs = page.getByRole("tablist", { name: "Report sections" }).getByRole("tab");
  await expect(tabs).toHaveCount(4);
  await reportMenu(page, "Repair board");
  await expect(page.getByRole("heading", { level: 1, name: "Repair board", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Repair board" })).toHaveCount(0);
  const board = page.locator(".team-repair-panel");
  await expect(board.locator(".issue-board-row").first()).toBeVisible();
  await expect(board.getByText(/page fixes?/)).toHaveText([
    "Showing 1–12 of 17 page fixes",
    "Showing 1–12 of 17 page fixes"
  ]);
  await expect(board.locator(".team-board-count")).toHaveText("Showing 1–12 of 17 page fixes");
  await expect(board.getByText(/Showing the first/)).toHaveCount(0);
  await expect(board.locator(".team-board-summary")).not.toContainText("Problems");
  await expect(board.locator(".team-member-card")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  const rows = await board
    .locator(".issue-board-title")
    .evaluateAll((titles) =>
      titles.map((title) => [
        title.querySelector("h3")?.textContent || "",
        title.querySelector("small")?.textContent || ""
      ])
    );
  for (const [title, path] of rows) expect(title).not.toContain(path);
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link").last().click();
  await expect(page.getByRole("tab", { name: /^To fix/ })).toHaveAttribute("aria-selected", "true");
  await expect(tabs).toHaveCount(4);

  await page.goto(`/beta/reports/${id}?look=new#share`);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Share and white-label", exact: true })).toBeVisible();
  await expect(page.getByRole("tablist", { name: "Report sections" })).toBeHidden();
  await expect(page.getByRole("tab", { selected: true })).toHaveCount(0);
});

test("the Repair board lists fixes in the report's To fix order, Fix 1 first", async ({ page, request }, testInfo) => {
  const email = await signIn(page, request, testInfo, "r6-board-order");
  const finding = (id, severity, title, path) => ({
    id,
    severity,
    title: `${title} on ${path}`,
    pageUrl: `https://orbitbikes.example${path}`,
    finalUrl: `https://orbitbikes.example${path}`,
    pageLabel: path,
    type: "issue",
    confidence: "verified",
    why: "Seen in the crawl.",
    evidence: "Seen on the page.",
    fix: "Fix it."
  });
  const findings = [
    ...Array.from({ length: 110 }, (_, index) =>
      finding(`r6-price-${index}`, "warning", "Product schema has no price", `/products/oak-stool-${index + 1}`)
    ),
    finding("r6-canonical", "critical", "Canonical tag points to the staging site", "/collections/ash-shelf-2")
  ];
  const repairPlan = [
    {
      severity: "critical",
      title: "Canonical tag points to the staging site on /collections/ash-shelf-2",
      pageUrl: "https://fernway-supply.example/collections/ash-shelf-2",
      fix: "Point the canonical at the live URL.",
      scoreGain: 16
    }
  ];
  const id = await seed(request, { ownerEmail: email, reportUrl: "https://orbitbikes.example/", findings, repairPlan });
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.locator(".rnl-row").first()).toContainText("Canonical tag points to the staging site");
  await reportMenu(page, "Repair board");
  const titles = page.locator(".team-repair-panel .issue-board-title h3");
  await expect(titles.first()).toBeVisible();
  await expect(titles.first()).toContainText("Canonical tag points to the staging site");
  await expect(titles.nth(1)).toContainText("Product schema has no price");
});

test("the Repair board's selects use the app caret", async ({ page, request }, testInfo) => {
  await busyReport(page, request, testInfo, "r6-board-selects");
  await reportMenu(page, "Repair board");
  const board = page.locator(".team-repair-panel");
  await board.locator(".team-member-card").getByRole("button", { name: "Invite", exact: true }).click();
  const selects = [...(await board.locator(".repair-filter select").all()), board.locator("#team-role")];
  expect(selects).toHaveLength(3);
  for (const select of selects) {
    await expect(select).toHaveCSS("appearance", "none");
    expect(await select.evaluate((element) => getComputedStyle(element).backgroundImage)).toContain("gradient");
  }
});

test("the Repair board shows each fix once and starts with one page of every problem in To fix order", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "board-once");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.locator(".rnl-row").first()).toBeVisible();
  const toFix = await page
    .locator(".rnl-row .rnl-row-title")
    .evaluateAll((titles) => titles.map((title) => title.firstChild?.textContent?.trim() || ""));
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: "Repair board", exact: true }).click();
  const rows = page.locator(".team-repair-panel .issue-board-title");
  await expect(rows.first()).toBeVisible();
  await expect(page.locator(".team-board-count")).toHaveText("Showing 1–12 of 100 page fixes");
  const shown = await rows.evaluateAll((items) =>
    items.map((item) => `${item.querySelector("h3").textContent}|${item.querySelector("small").textContent}`)
  );
  expect(shown).toHaveLength(12);
  expect(new Set(shown).size).toBe(12);
  expect(shown.every((row) => !/ on \//.test(row.split("|")[0]))).toBe(true);
  const titles = shown.map((row) => row.split("|")[0]);
  expect(titles.slice(0, toFix.length)).toEqual(toFix);
  expect(titles).toContain("Hero image is lazy-loaded, so it paints late");
});
