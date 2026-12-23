import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

async function signIn(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await page.goto("/beta?look=new");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  return email;
}

async function seed(request, data) {
  return (await (await request.post("/__e2e/reports", { data })).json()).id;
}

async function reportMenu(page, item) {
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: item, exact: true }).click();
}

test("the repair board lists only this site's pages, counts problems like the report and keeps Export on the toolbar", async ({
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
  const toFix = await page.getByRole("tab", { name: /^To fix/ }).innerText();
  const problems = toFix.match(/\d[\d,]*/)?.[0];
  await reportMenu(page, "Repair board");
  const board = page.locator(".team-repair-panel");
  await expect(board.getByRole("heading", { name: /oak-stool-101/ })).toBeVisible();
  await expect(board).not.toContainText("fernway-supply.example");
  await expect(board).not.toContainText("oak-shelf-1");
  await expect(board.locator(".team-board-summary > div").first()).toHaveText(new RegExp(`^${problems}\\s*Problems?$`));
  await expect(board.getByText(/page fixes: one row for each problem on each page/)).toBeVisible();
  const toolbar = board.locator(".repair-filters");
  const exportButton = toolbar.locator("summary.table-export-summary");
  await expect(exportButton).toBeVisible();
  if (!isMobile) {
    const view = (await toolbar.getByLabel("View").boundingBox()) || { y: 0, height: 0 };
    const button = (await exportButton.boundingBox()) || { y: -100, height: 0 };
    expect(Math.abs(view.y + view.height - (button.y + button.height))).toBeLessThan(4);
  }
});

test("the Pages tab scores segments honestly, in the header's section order, with plain hyphens and link-styled connections", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "r3-pages");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.locator(".rnl-band-name").first()).toBeVisible();
  const header = (await page.locator(".rnl-band-name").allTextContents()).filter((name) => name !== "Other");
  await page.getByRole("tab", { name: /^Pages/ }).click();
  const table = page.getByRole("table", { name: "Score and problems by page segment" });
  await expect(table).toBeVisible();
  const rows = await table.locator("tbody tr").evaluateAll((trs) =>
    trs.map((tr) => {
      const cells = [...tr.querySelectorAll("th, td")].map((cell) => cell.textContent?.trim() || "");
      return { name: tr.querySelector(".segment-name")?.textContent || "", score: cells[2], critical: cells[3] };
    })
  );
  const named = rows.filter((row) => row.name !== "Other pages");
  expect(named.map((row) => row.name.replace(/\/$/, ""))).toEqual(header.slice(0, named.length));
  const withCritical = rows.filter((row) => Number(row.critical) > 0);
  expect(withCritical.length).toBeGreaterThan(0);
  for (const row of withCritical) expect(Number.parseInt(row.score, 10), row.name).toBeLessThan(100);
  const worst = table.locator(".segment-worst").first();
  await expect(worst).toHaveCSS("font-variant-numeric", "normal");
  await expect(page.locator(".rnl-map")).toHaveCount(1);
  if (!isMobile) await expect(page.getByRole("region", { name: "Every page, by section" })).toBeHidden();
  if (isMobile) await expect(page.locator(".page-summary-card strong").first()).toHaveText(/^\d+$/);
  const link = page.getByRole("link", { name: "Open this site’s connections →" });
  const colors = await link.evaluate((anchor) => [
    getComputedStyle(anchor).color,
    getComputedStyle(/** @type {HTMLElement} */ (anchor.parentElement)).color
  ]);
  expect(colors[0]).not.toBe(colors[1]);
});

test("History labels the whole score range, draws a grey line and uses en dashes", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "r3-history");
  let id = "";
  for (const [index, score] of [61, 60, 59, 58, 53].entries()) {
    id = await seed(request, {
      ownerEmail: email,
      score,
      daysAgo: (4 - index) * 7,
      reportUrl: "https://orbitbikes.example/"
    });
  }
  await page.goto(`/beta/reports/${id}?look=new`);
  await page.getByRole("tab", { name: /^History/ }).click();
  const history = page.locator(".rnl-history");
  await expect(history.locator(".nl-chart-line")).toBeVisible();
  const labels = (await history.locator(".nl-chart-grid span").allInnerTexts()).map(Number);
  expect(Math.max(...labels)).toBeGreaterThanOrEqual(61);
  expect(Math.min(...labels)).toBeLessThanOrEqual(53);
  const [stroke, grey] = await history.locator(".nl-chart-line").evaluate((line) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--ink-3)";
    line.closest(".rnl-history")?.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return [getComputedStyle(line).stroke, color];
  });
  expect(stroke).toBe(grey);
  await expect(history.locator("table.rnl-checks")).not.toContainText("—");
});

test("an empty Fixed tab offers a real Check again button and drops the dashed frame", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "r3-fixed");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await page.getByRole("tab", { name: /^Fixed/ }).click();
  const panel = page.getByRole("tabpanel", { name: /^Fixed/ });
  const empty = panel.locator(".nl-empty");
  await expect(empty).toBeVisible();
  await expect(empty).not.toContainText("press Check again");
  await expect(empty.getByRole("button", { name: "Check again" })).toBeEnabled();
  await expect(empty).toHaveCSS("border-top-style", "none");
});

test("the migration picker shows the app's short date", async ({ page, request }, testInfo) => {
  const email = await signIn(page, request, testInfo, "r3-insights");
  await seed(request, { ownerEmail: email, daysAgo: 3, reportUrl: "https://staging.orbitbikes.example/" });
  const id = await seed(request, { ownerEmail: email, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Insights");
  const picker = page.getByLabel("New or staging site");
  await expect(picker).toBeVisible();
  const option = await picker.locator("option").first().innerText();
  expect(option).toMatch(/, \d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)( \d{4})?$/);
});

test("the score note reads the same on every screen and Insights lays each tool out beside its description", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "r3-header");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.getByText(/The site score counts every problem on every page/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Why the site score/ })).toHaveCount(0);
  const key = page.locator(".rnl-band-key");
  const title = page.locator(".rnl-bands .nl-card-title");
  const keyLeft = await key.evaluate((element) => element.getBoundingClientRect().left);
  const titleLeft = await title.evaluate((element) => element.getBoundingClientRect().left);
  if (isMobile) expect(Math.abs(keyLeft - titleLeft)).toBeLessThan(2);
  await reportMenu(page, "Insights");
  const panel = page.locator("#report-panel-insights");
  const heading = panel.getByRole("heading", { name: "Your own content rules" });
  await expect(heading).toBeVisible();
  const rules = panel.getByRole("textbox", { name: "Rules", exact: true });
  const [headingBox, rulesBox] = [await heading.boundingBox(), await rules.boundingBox()];
  if (isMobile) expect(rulesBox.y).toBeGreaterThan(headingBox.y);
  else expect(rulesBox.x).toBeGreaterThan(headingBox.x + headingBox.width);
  const keyword = await panel.getByLabel("Keyword", { exact: true }).boundingBox();
  const subreddit = await panel.getByLabel("Your subreddit (optional)").boundingBox();
  expect(Math.abs(keyword.width - subreddit.width)).toBeLessThan(2);
});

test("Insights shows how much Google traffic came from AI Overviews and AI Mode, and leaves it out without the data", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "r3-ai-pages");
  const performance = {
    status: "ready",
    windowDays: 28,
    range: { startDate: "2026-11-01", endDate: "2026-11-28" },
    sources: { searchConsole: "sc-domain:orbitbikes.example" },
    totals: { clicks: 800, impressions: 20000, previousClicks: 700 },
    pages: [{ url: "https://orbitbikes.example/", clicks: 800, impressions: 20000, position: 3.1, previousClicks: 700 }]
  };
  const aiPages = {
    source: "search-console-generative-ai",
    range: { startDate: "2026-11-01", endDate: "2026-11-28" },
    totals: { clicks: 100, impressions: 4000, clickShare: 0.125, impressionShare: 0.2 },
    pages: [
      {
        url: "https://orbitbikes.example/guides/fit",
        clicks: 60,
        impressions: 2000,
        previousClicks: null,
        clickShare: 0.5,
        impressionShare: 0.4
      }
    ],
    pageCount: 3
  };
  const id = await seed(request, {
    ownerEmail: email,
    reportUrl: "https://orbitbikes.example/",
    searchPerformance: { ...performance, aiPages }
  });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Insights");
  const panel = page.locator("#report-panel-insights");
  await expect(
    panel.getByText(/^12\.5% of Google clicks came from AI Overviews and AI Mode: 100 clicks/)
  ).toBeVisible();
  const row = panel
    .getByRole("table", { name: "AI Overviews and AI Mode" })
    .getByRole("row", { name: /\/guides\/fit/ });
  await expect(row).toContainText("60");
  await expect(row).toContainText("–");
  await expect(row).toContainText("50%");

  const plain = await seed(request, {
    ownerEmail: email,
    reportUrl: "https://orbitbikes.example/",
    searchPerformance: performance
  });
  await page.goto(`/beta/reports/${plain}?look=new`);
  await reportMenu(page, "Insights");
  await expect(page.locator("#report-panel-insights").getByText(/ordered by the traffic/)).toBeVisible();
  await expect(page.getByText(/AI Overviews and AI Mode/)).toHaveCount(0);
});
