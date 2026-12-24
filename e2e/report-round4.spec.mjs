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

async function busyReport(page, request, testInfo, label) {
  const email = await signIn(page, request, testInfo, label);
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.locator(".rnl-bands .nl-map-key")).toBeVisible();
  return id;
}

test("the report menu names each Excel download, groups its items and stays inside the screen", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await busyReport(page, request, testInfo, "r4-menu");
  const trigger = page.locator(".report-header").getByLabel("More actions");
  const panel = page.locator(".report-header .report-menu-panel");
  await trigger.click();
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("link", { name: "Download report (Excel)", exact: true })).toHaveCount(1);
  await expect(panel.getByRole("button", { name: "Download this list (Excel)", exact: true })).toHaveCount(1);
  await expect(panel.getByText("Download Excel", { exact: true })).toHaveCount(0);
  for (const label of ["Views", "Whole report", "This list"])
    await expect(panel.getByText(label, { exact: true })).toBeVisible();
  await expect(panel).toHaveCSS("overflow-y", "auto");
  const viewport = page.viewportSize() || { width: 0, height: 0 };
  const box = (await panel.boundingBox()) || { x: 0, y: 0, width: 0, height: 99999 };
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  const scrim = page.locator(".report-header .report-menu-scrim");
  if (isMobile) {
    const bar = (await page.locator(".app-tabbar").boundingBox()) || { y: 0 };
    expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
    await expect(scrim).toBeVisible();
    expect(await scrim.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
    const last = panel.locator(".report-menu-field").last();
    await last.scrollIntoViewIfNeeded();
    const lastBox = (await last.boundingBox()) || { y: 99999, height: 0 };
    expect(lastBox.y + lastBox.height).toBeLessThanOrEqual(bar.y + 1);
  } else {
    await expect(scrim).toBeHidden();
  }

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await expect(panel).toBeVisible();
  if (isMobile) {
    await page.mouse.click(Math.round(viewport.width / 2), 20);
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
  } else {
    await page.locator(".report-header h1").click();
    await expect(panel).toBeHidden();
  }
});

test("the problem drawer shows one plain code block with a sentence-case label that scrolls sideways", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await busyReport(page, request, testInfo, "r4-code");
  await page.locator(".rnl-row .finding-row-button").first().click();
  const block = page.locator(".problem-panel .code-block").first();
  await expect(block).toBeVisible();
  const label = block.locator(".code-block-bar > span");
  await expect(label).toHaveCSS("text-transform", "none");
  expect(await label.innerText()).toBe("Code");
  await expect(block).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(block.getByRole("button", { name: "Copy code" })).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(block.getByRole("button", { name: "Copy code" })).toHaveCSS("border-top-style", "none");
  const pre = block.locator("pre");
  await expect(pre).toHaveCSS("overflow-x", "auto");
  await expect(pre).toHaveCSS("white-space", "pre");
  const fade = await pre.evaluate((element) => getComputedStyle(element).maskImage);
  expect(fade).toContain("gradient");
  if (isMobile) expect(await pre.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
});

test("the report and site legends use the same keys and show Fixed only when a page was fixed", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "r4-legend");
  const keys = (await page.locator(".rnl-bands .nl-map-key-list li").allInnerTexts()).map((text) =>
    text.replace(/\s*[\d,]+$/, "").trim()
  );
  expect(keys).toEqual(["Critical", "Warning", "Notices only", "No problems"]);
  const other = page.locator(".rnl-band-name", { hasText: /^Other$/ });
  const path = page.locator(".rnl-band-name", { hasText: /^\// }).first();
  const font = (locator) => locator.evaluate((element) => getComputedStyle(element).fontFamily);
  if (await other.count()) expect(await font(other.first())).not.toBe(await font(path));

  await page.goto("/beta/sites/orbitbikes.example?look=new");
  const legend = page.locator(".crawl-map .nl-map-key-list li");
  await expect(legend.first()).toBeVisible();
  const siteKeys = (await legend.allInnerTexts()).map((text) => text.replace(/\s*[\d,]+$/, "").trim());
  const fixed = await page.locator(".crawl-map-squares .crawl-map-square.fixed").count();
  expect(siteKeys).toEqual(
    fixed > 0
      ? ["Critical", "Warning", "Notices only", "Fixed", "No problems"]
      : ["Critical", "Warning", "Notices only", "No problems"]
  );
  await expect(page.locator(".crawl-map .nl-map-key-list")).not.toContainText(/Fixed\s+0\b/);
});

test("the Fixed tab's empty state starts at the left like the other empty states", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "r4-fixed");
  await page.getByRole("tab", { name: /^Fixed/ }).click();
  const panel = page.getByRole("tabpanel", { name: /^Fixed/ });
  const empty = panel.locator(".nl-empty");
  await expect(empty).toBeVisible();
  await expect(empty).not.toHaveCSS("justify-content", "center");
  await expect(empty).toHaveCSS("text-align", "start");
  const title = (await empty.locator(".nl-empty-title").boundingBox()) || { x: 9999 };
  const heading = (await panel.getByRole("heading").first().boundingBox()) || { x: 0 };
  expect(Math.abs(title.x - heading.x)).toBeLessThan(2);
});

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

test("the side cards end level with the score card on a wide screen", async ({ page, request, isMobile }, testInfo) => {
  test.skip(isMobile, "the side cards stack under the score card on a phone");
  await busyReport(page, request, testInfo, "r4-heights");
  const bottoms = await page.evaluate(() =>
    [".report-layout > .nl-cols > .nl-cols-main", ".report-layout > .nl-cols > .nl-side"].map((selector) =>
      Math.round(document.querySelector(selector).getBoundingClientRect().bottom)
    )
  );
  expect(Math.abs(bottoms[0] - bottoms[1])).toBeLessThan(2);
});

async function reportMenu(page, item) {
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: item, exact: true }).click();
}

test("the report menu fills the room under its button and arrow keys move through its items", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await busyReport(page, request, testInfo, "r5-menu");
  const trigger = page.locator(".report-header").getByLabel("More actions");
  const panel = page.locator(".report-header .report-menu-panel");
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(panel).toBeVisible();
  const items = panel.locator("a[href], button:not([disabled]), select:not([disabled])");
  await expect(items.first(), "opening from the keyboard focuses the first item").toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(items.last()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(items.last()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(items.first()).toBeFocused();
  if (!isMobile) {
    const viewport = page.viewportSize() || { width: 0, height: 0 };
    const box = (await panel.boundingBox()) || { y: 0, height: 0 };
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    expect(box.y + box.height).toBeGreaterThan(viewport.height - 24);
    expect(await panel.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("the areas card keeps its own height instead of a half-empty card", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the side cards stack under the score card on a phone");
  const email = await signIn(page, request, testInfo, "r5-areas");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.locator(".rnl-areas")).toBeVisible();
  await expect(page.locator(".rnl-offer")).toHaveCount(0);
  const blank = await page.evaluate(() => {
    const card = document.querySelector(".rnl-areas").closest(".nl-card");
    const last = card.lastElementChild.getBoundingClientRect().bottom;
    return card.getBoundingClientRect().bottom - last;
  });
  expect(blank).toBeLessThan(48);
});

test("the Insights Goals tab uses hairline fields and takes a day-first date", async ({ page, request }, testInfo) => {
  const email = await signIn(page, request, testInfo, "r5-goals");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "proof_monitoring" } });
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Insights");
  const target = page.getByLabel("Target");
  await expect(target).toBeVisible();
  const metric = page.locator("#goal-metric");
  const background = await metric.evaluate((element) => getComputedStyle(element).backgroundColor);
  await expect(target).toHaveCSS("background-color", background);
  await expect(target).toHaveCSS("border-top-style", "solid");
  await target.evaluate((element) => element.setAttribute("disabled", ""));
  await expect(target).toHaveCSS("background-color", background);
  expect(Number(await target.evaluate((element) => getComputedStyle(element).opacity))).toBeLessThan(1);
  await target.evaluate((element) => element.removeAttribute("disabled"));
  const by = page.getByLabel(/^By/);
  await expect(by).toHaveAttribute("type", "text");
  await expect(by).toHaveAttribute("placeholder", /^\d{1,2} [A-Z][a-z]{2} \d{4}$/);
  await target.fill("400");
  await by.fill("31/02/2027");
  await by.press("Tab");
  await expect(page.getByText(/Write the date like \d{1,2} [A-Z][a-z]{2} \d{4}\./)).toBeVisible();
  await expect(by).toHaveAttribute("aria-invalid", "true");
  await by.fill("5 Jan 2027");
  const saved = page.waitForRequest(
    (sent) => sent.url().endsWith(`/api/reports/${id}/goals`) && sent.method() === "PUT"
  );
  await page.getByRole("button", { name: "Save goal" }).click();
  expect((await saved).postDataJSON()).toMatchObject({ metric: "clicks", target: 400, by: "2027-01-05" });
});

test("Repair board opens as its own view without a fifth tab and shows one count", async ({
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
  await expect(page.getByRole("heading", { level: 2, name: "Repair board", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Repair board" })).toHaveCount(0);
  const board = page.locator(".team-repair-panel");
  await expect(board.locator(".issue-board-row").first()).toBeVisible();
  await expect(board.getByText(/page fixes?/)).toHaveCount(1);
  await expect(board.locator(".team-board-count")).toHaveText("Showing 1–12 of 17 page fixes");
  await expect(board.getByText(/Showing the first/)).toHaveCount(0);
  await expect(board.locator(".team-board-summary")).not.toContainText("Problems");
  await expect(board.locator(".team-member-card")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const rows = await board
    .locator(".issue-board-title")
    .evaluateAll((titles) =>
      titles.map((title) => [
        title.querySelector("h3")?.textContent || "",
        title.querySelector("small")?.textContent || ""
      ])
    );
  for (const [title, path] of rows) expect(title).not.toContain(path);
  await page.getByRole("button", { name: "Back to report" }).click();
  await expect(page.getByRole("tab", { name: /^To fix/ })).toHaveAttribute("aria-selected", "true");
  await expect(tabs).toHaveCount(4);

  await page.goto(`/beta/reports/${id}?look=new#share`);
  await page.reload();
  await expect(page.getByRole("heading", { level: 2, name: "Share and white-label", exact: true })).toBeVisible();
  await expect(page.getByRole("tablist", { name: "Report sections" })).toBeHidden();
  await expect(page.getByRole("tab", { selected: true })).toHaveCount(0);
});

test("the report Pages tab sorts by Score and Problems, says its order and shows 25 a page", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await busyReport(page, request, testInfo, "r5-pages");
  await page.getByRole("tab", { name: /^Pages/ }).click();
  const table = page.getByRole("table", { name: "Crawled pages" });
  await expect(page.getByText("Lowest score first.", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "How each part of the site is doing" })).toHaveCount(0);
  await expect(page.locator(".page-table-footer")).toContainText(/1–25 of [\d,]+ pages/);
  if (isMobile) {
    await expect(page.locator(".page-summary-card")).toHaveCount(25);
    return;
  }
  await expect(table.locator(".page-table-row:not(.page-table-head)")).toHaveCount(25);
  const score = table.getByRole("columnheader", { name: /Score/ });
  const problems = table.getByRole("columnheader", { name: /Problems/ });
  await expect(score).toHaveAttribute("aria-sort", "ascending");
  await problems.getByRole("button").click();
  await expect(problems).toHaveAttribute("aria-sort", "descending");
  await expect(score).toHaveAttribute("aria-sort", "none");
  const counts = await table
    .locator(".page-table-row:not(.page-table-head)")
    .evaluateAll((rows) => rows.map((row) => Number(row.children[2]?.textContent)));
  expect(counts).toEqual([...counts].sort((a, b) => b - a));
  await score.getByRole("button").click();
  await expect(score).toHaveAttribute("aria-sort", "ascending");
  await score.getByRole("button").click();
  await expect(score).toHaveAttribute("aria-sort", "descending");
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

test("the Developers Docs tab uses the problem drawer's code block", async ({ page, request }, testInfo) => {
  await signIn(page, request, testInfo, "r5-docs");
  await page.goto("/beta/developers?look=new");
  await page.getByRole("tab", { name: "Docs" }).click();
  const block = page.locator(".code-block").first();
  await expect(block.locator(".code-block-bar > span")).toHaveCSS("text-transform", "none");
  const copy = block.getByRole("button", { name: "Copy code" });
  await expect(copy).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(copy).toHaveCSS("border-top-style", "none");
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

test("Site migration only offers reports of the same site and never preselects another client", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "r6-migration");
  await seed(request, { ownerEmail: email, reportUrl: "https://lumenclinic.example/" });
  const id = await seed(request, { ownerEmail: email, daysAgo: 1, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Insights");
  const picker = page.getByLabel("New or staging site");
  await expect(picker).toBeVisible();
  await expect(picker.locator("option", { hasText: "lumenclinic" })).toHaveCount(0);
  await expect(picker).toHaveValue("");
  await expect(page.getByRole("button", { name: "Build the redirect map" })).toBeDisabled();

  const staging = await seed(request, { ownerEmail: email, reportUrl: "https://staging.orbitbikes.example/" });
  await page.reload();
  await reportMenu(page, "Insights");
  await expect(picker).toHaveValue(staging);
  await expect(picker.locator("option", { hasText: "lumenclinic" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Build the redirect map" })).toBeEnabled();
});

test("Share and white-label keeps one green button: the header download turns secondary", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "r6-share-green");
  const header = page.locator(".report-header-actions > .app-button").first();
  await expect(header).toBeVisible();
  const green = await header.evaluate((element) => getComputedStyle(element).backgroundColor);
  await reportMenu(page, "Share and white-label");
  await expect(page.getByRole("heading", { level: 2, name: "Share and white-label", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create link" })).toHaveCSS("background-color", green);
  await expect(header).not.toHaveCSS("background-color", green);
});

test("the shortcuts sheet names the Repair board and Insights views without calling them tabs", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "keyboard shortcuts are for desktop");
  await busyReport(page, request, testInfo, "r6-shortcuts");
  await page.locator("body").press("?");
  const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("Repair board", { exact: true })).toBeVisible();
  await expect(sheet.getByText("Insights", { exact: true })).toBeVisible();
  await expect(sheet.getByText(/Repair board tab|Insights tab/)).toHaveCount(0);
});

test("Insights: a muted rules placeholder, Search Console links, Goals without an inner card and app carets", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "r6-insights");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "proof_monitoring" } });
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Insights");
  const rules = page.locator(".content-policy-panel textarea");
  await expect(rules).toBeVisible();
  await expect(rules).toHaveValue("");
  const [placeholder, token, muted] = await rules.evaluate((element) => {
    const colour = (value) => {
      const probe = document.createElement("span");
      probe.style.color = value;
      element.parentElement.append(probe);
      const computed = getComputedStyle(probe).color;
      probe.remove();
      return computed;
    };
    return [getComputedStyle(element, "::placeholder").color, colour("var(--ink-placeholder)"), colour("var(--ink-3)")];
  });
  expect(placeholder).toBe(token);
  expect(placeholder).not.toBe(muted);
  const links = page.locator("#report-panel-insights").getByRole("link", { name: "Connect Search Console →" });
  await expect(links.first()).toBeVisible();
  for (const href of await links.evaluateAll((items) => items.map((item) => item.getAttribute("href"))))
    expect(href).toBe("/beta/sites/orbitbikes.example#connections");
  const goals = page.locator(".proof-goal-form");
  await expect(goals).toBeVisible();
  const widest = async (selector) =>
    Math.max(
      ...(await page
        .locator(selector)
        .evaluateAll((fields) => fields.map((field) => Math.round(field.getBoundingClientRect().width))))
    );
  expect(await widest(".proof-goal-form :is(input, select)")).toBe(
    await widest("#report-panel-insights .content-score-form :is(input, select, textarea)")
  );
  await expect(goals).toHaveCSS("border-top-style", "none");
  await expect(goals).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const insights = page.locator("#report-panel-insights");
  for (const select of [
    insights.locator("#goal-metric"),
    insights.locator("label", { hasText: "Country" }).locator("select")
  ]) {
    await expect(select).toHaveCSS("appearance", "none");
    expect(await select.evaluate((element) => getComputedStyle(element).backgroundImage)).toContain("gradient");
  }
});

test("the Repair board's selects use the app caret", async ({ page, request }, testInfo) => {
  await busyReport(page, request, testInfo, "r6-board-selects");
  await reportMenu(page, "Repair board");
  const board = page.locator(".team-repair-panel");
  const selects = [...(await board.locator(".repair-filter select").all()), board.locator("#team-role")];
  expect(selects).toHaveLength(3);
  for (const select of selects) {
    await expect(select).toHaveCSS("appearance", "none");
    expect(await select.evaluate((element) => getComputedStyle(element).backgroundImage)).toContain("gradient");
  }
});

test("the Fixed tab heads its list with since the last check", async ({ page, request }, testInfo) => {
  await busyReport(page, request, testInfo, "r6-fixed-title");
  await page.getByRole("tab", { name: /^Fixed/ }).click();
  await expect(page.locator("#fixed-title")).toHaveText("Fixed since the last check");
});

test("the problem drawer speaks of one page when the problem is on one page", async ({ page, request }, testInfo) => {
  const email = await signIn(page, request, testInfo, "r6-drawer-copy");
  const finding = (id, title, path, why, fix) => ({
    id,
    severity: "critical",
    title: `${title} on ${path}`,
    pageUrl: `https://orbitbikes.example${path}`,
    finalUrl: `https://orbitbikes.example${path}`,
    pageLabel: path,
    type: "issue",
    confidence: "verified",
    why,
    evidence: "Seen on the page.",
    fix
  });
  const why = "Search engines may index the staging site instead of these pages.";
  const fix = "Point the canonical at the live URL of each page.";
  const findings = [
    finding("r6-one", "Canonical tag points to the staging site", "/collections/ash-shelf-2", why, fix),
    finding("r6-two-a", "Hreflang points to the staging site", "/a", why, fix),
    finding("r6-two-b", "Hreflang points to the staging site", "/b", why, fix)
  ];
  const id = await seed(request, { ownerEmail: email, reportUrl: "https://orbitbikes.example/", findings });
  await page.goto(`/beta/reports/${id}?look=new`);
  await page.locator(".rnl-row .finding-row-button", { hasText: "Canonical tag" }).click();
  const drawer = page.locator(".problem-panel");
  await expect(drawer.locator(".finding-why")).toContainText("instead of this page.");
  await expect(drawer.locator(".finding-fix")).toContainText("the live URL of the page.");
  await expect(drawer).not.toContainText(/these pages|each page/);
  await drawer.getByRole("button", { name: "Close" }).click();
  await expect(drawer).toBeHidden();
  await page.locator(".rnl-row .finding-row-button", { hasText: "Hreflang" }).click();
  await expect(drawer.locator(".finding-why")).toContainText("instead of these pages.");
  await expect(drawer.locator(".finding-fix")).toContainText("the live URL of each page.");
});

test("the Pages tab's segments action reads as a link with an arrow", async ({ page, request }, testInfo) => {
  await busyReport(page, request, testInfo, "r6-segments");
  await page.getByRole("tab", { name: /^Pages/ }).click();
  const start = page.getByRole("button", { name: /Group pages into your own segments/ });
  await expect(start).toBeVisible();
  await expect(start).toHaveText("Group pages into your own segments →");
  const accent = await page
    .locator(".report-connections-link a")
    .evaluate((element) => getComputedStyle(element).color);
  await expect(start).toHaveCSS("color", accent);
  await expect(start).toHaveCSS("font-weight", "500");
});
