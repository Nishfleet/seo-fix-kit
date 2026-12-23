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
  await expect(page.locator(".rnl-band-key")).toBeVisible();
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
  expect(await pre.evaluate((element) => getComputedStyle(element).backgroundImage)).toContain("gradient");
  if (isMobile) expect(await pre.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
});

test("the report and site legends use the same keys and show Fixed only when a page was fixed", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "r4-legend");
  const keys = (await page.locator(".rnl-band-key > span:has(i)").allInnerTexts()).map((text) => text.trim());
  expect(keys).toEqual(["Critical", "Warning", "Notices only", "No problems"]);
  const other = page.locator(".rnl-band-name", { hasText: /^Other$/ });
  const path = page.locator(".rnl-band-name", { hasText: /^\// }).first();
  const font = (locator) => locator.evaluate((element) => getComputedStyle(element).fontFamily);
  if (await other.count()) expect(await font(other.first())).not.toBe(await font(path));

  await page.goto("/beta/sites/orbitbikes.example?look=new");
  const legend = page.locator(".crawl-map-legend li");
  await expect(legend.first()).toBeVisible();
  const siteKeys = (await legend.allInnerTexts()).map((text) => text.replace(/\s*[\d,]+$/, "").trim());
  const fixed = await page.locator(".crawl-map-squares .crawl-map-square.fixed").count();
  expect(siteKeys).toEqual(
    fixed > 0
      ? ["Critical", "Warning", "Notices only", "Fixed", "No problems"]
      : ["Critical", "Warning", "Notices only", "No problems"]
  );
  await expect(page.locator(".crawl-map-legend")).not.toContainText(/Fixed\s+0\b/);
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

test("a problem row's meta doesn't repeat a path the title already shows and never breaks a path", async ({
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
  expect(await row.locator(".rnl-row-title").innerText()).toContain("/collections/ash-shelf-2");
  expect(await row.locator(".rnl-row-meta").textContent()).not.toContain("/collections/");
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
