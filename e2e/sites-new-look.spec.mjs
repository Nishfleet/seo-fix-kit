import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

const LONG = "northwestern-regional-plumbing-heating-and-air-conditioning-services.greater-metropolitan-area.example";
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

async function signIn(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  return email;
}

test("Sites keeps a long host on one line cut at its end, keeps the figures on screen and pages 25 at a time", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "sites-paging");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: LONG } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 60, daysAgo: 1, reportUrl: `https://${LONG}/` }
  });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 58, daysAgo: 0, reportUrl: `https://${LONG}/` }
  });
  for (let index = 0; index < 25; index += 1) {
    await request.post("/__e2e/site", {
      data: { ownerEmail: email, host: `client-${String(index).padStart(2, "0")}.example` }
    });
  }

  await page.goto("/beta/sites?look=new");
  await expect(page.getByRole("heading", { level: 1, name: "Sites" })).toBeVisible();
  const rows = page.locator(".nl-sites-table tbody tr");
  await expect(rows).toHaveCount(25);
  const width = page.viewportSize()?.width || 0;

  const long = rows.filter({ hasText: "northwestern" });
  const name = long.getByRole("link", { name: LONG });
  await expect(name).toHaveAttribute("title", LONG);
  expect(await name.evaluate((link) => link.scrollWidth > link.clientWidth)).toBe(true);
  expect(await name.evaluate((link) => getComputedStyle(link).textOverflow)).toBe("ellipsis");
  const cell = await long.locator("td").first().boundingBox();
  const link = await name.boundingBox();
  expect(link && cell && link.x + link.width).toBeLessThanOrEqual((cell?.x || 0) + (cell?.width || 0));
  expect(link?.height || 0).toBeLessThan(30);
  for (const index of [1, 2, 4]) {
    const box = await long.locator("td").nth(index).boundingBox();
    expect(box && box.x + box.width).toBeLessThanOrEqual(width);
  }
  await expect(long.locator("td").nth(2)).toHaveText("−2");
  if (!isMobile) {
    const check = long.locator("td").nth(5);
    await expect(check).toBeVisible();
    const box = await check.boundingBox();
    expect(box && box.x + box.width).toBeLessThanOrEqual(width);
  }

  await expect(page.getByText("1 – 25 of 26 sites")).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(rows).toHaveCount(1);
  await expect(page.getByText("26 – 26 of 26 sites")).toBeVisible();
  await expect(page.getByRole("button", { name: "Next" })).toBeDisabled();

  await page.getByRole("searchbox", { name: "Search sites" }).fill("client-07");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("client-07.example");
});

test("the site page counts the report's problems, marks only a falling change red and draws 0 in ink", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "site-figures");
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "figures.example" } });
  for (const [score, daysAgo] of [
    [70, 3],
    [75, 2],
    [73, 1]
  ]) {
    await request.post("/__e2e/reports", { data: { ownerEmail: email, score, daysAgo, reportUrl: `${SITE}/` } });
  }
  const newest = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 73, daysAgo: 0, reportUrl: `${SITE}/`, findings: NEWEST }
    })
  ).json();

  await page.goto(`/beta/reports/${newest.id}?look=new`);
  const listed = page.locator(".finding-list > li");
  await expect(listed).toHaveCount(3);
  const reportTitles = await listed.evaluateAll((items) => items.map((item) => item.textContent || ""));

  await page.goto("/beta/sites/figures.example?look=new");
  await expect(page.getByTestId("site-to-fix")).toHaveText(String(reportTitles.length));
  const fixes = page.locator(".nl-site-fixes li strong");
  await expect(fixes).toHaveCount(3);
  for (const [index, title] of (await fixes.allTextContents()).entries()) {
    expect(reportTitles[index]).toContain(title);
  }

  await page.getByRole("tab", { name: /Reports/ }).click();
  const rows = page.locator(".nl-site-reports tbody tr");
  await expect(rows).toHaveCount(4);
  const changes = rows.locator("td:nth-child(3)");
  await expect(changes).toHaveText(["0", "−2", "+5", "–"]);
  await expect(rows.locator("td:nth-child(4)").first()).toHaveText(String(reportTitles.length));
  const colour = (index) => changes.nth(index).evaluate((cell) => getComputedStyle(cell).color);
  const score = await rows
    .first()
    .locator("td:nth-child(2)")
    .evaluate((cell) => getComputedStyle(cell).color);
  const [zero, falling, rising, missing] = await Promise.all([0, 1, 2, 3].map(colour));
  expect(falling).not.toBe(score);
  expect(rising).toBe(score);
  expect(zero).toBe(score);
  expect(missing).not.toBe(score);
  expect(missing).not.toBe(falling);
  if (!isMobile) await expect(page.getByRole("tab", { name: /Reports\s*4/ })).toBeVisible();
});

test("an unverified site shows only the tabs it can use", async ({ page, request }, testInfo) => {
  await signIn(page, request, testInfo, "site-unverified");
  const claimed = await page.evaluate(() =>
    fetch("/api/sites/claim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ host: "newshop.example" })
    }).then((response) => response.status)
  );
  expect(claimed).toBeLessThan(300);
  await page.goto("/beta/sites/newshop.example?look=new");
  await expect(page.getByRole("tab")).toHaveText(["Overview", "Settings"]);
  await expect(page.getByText("Reports, pages and connections open here once you verify the site.")).toBeVisible();
  const art = page.locator(".nl-site-verify-art .app-empty-art");
  await expect(page.getByRole("heading", { name: "Verify that you own it" })).toBeVisible();
  await expect(art, "a drawing of a site row").toHaveAttribute("data-kind", "site");
  if ((page.viewportSize()?.width || 0) > 720) {
    const [drawing, records] = await Promise.all([
      art.boundingBox(),
      page.locator(".verification-records").boundingBox()
    ]);
    expect(drawing.x + drawing.width, "the drawing stays clear of the values to copy").toBeLessThanOrEqual(records.x);
  } else await expect(art).toBeHidden();

  await page.goto("/beta/sites?look=new");
  const row = page.getByRole("row").filter({ hasText: "newshop.example" });
  await row.getByRole("link", { name: "Verify" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/beta\/sites\/newshop\.example/);
});

test("a site page's title names the host exactly, with no space after a dot, and breaks between its parts unless one is very long", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "site-title-name");
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: LONG } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: `https://${LONG}/` } });

  await page.goto(`/beta/sites/${LONG}?look=new`);
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveAccessibleName(LONG);
  const parts = await title
    .locator(".nl-site-host [aria-hidden='true'] > span")
    .evaluateAll((spans) => spans.map((span) => [span.textContent.length, getComputedStyle(span).display]));
  expect(parts.length).toBeGreaterThan(1);
  for (const [length, display] of parts) expect(display).toBe(Number(length) > 24 ? "inline" : "inline-block");
});

test("a site's score line in the new look marks each dated note, and a marker shows its note on focus", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "site-note-markers");
  for (const [score, daysAgo] of [
    [40, 30],
    [48, 20],
    [55, 0]
  ])
    await request.post("/__e2e/reports", { data: { ownerEmail: email, score, daysAgo } });
  const day = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
  const saved = await page.request.post("/api/sites/acme-widgets.example/notes", {
    data: { day, text: "Launched the new homepage" }
  });
  expect(saved.status()).toBe(201);

  await page.goto("/beta/sites/acme-widgets.example?look=new");
  const chart = page.locator(".nl-chart");
  await expect(chart.getByRole("slider", { name: "Score at each check" })).toBeVisible();
  const marker = chart.getByRole("button", { name: /Launched the new homepage/ });
  await expect(marker).toHaveAccessibleName(/^[A-Z][a-z]{2} \d{1,2}, \d{4}: Launched the new homepage$/);
  await marker.focus();
  await expect(marker).toBeFocused();
  await expect(chart.getByRole("tooltip").filter({ hasText: "Launched the new homepage" })).toBeVisible();
  const plot = await chart.getByRole("slider").boundingBox();
  const mark = await marker.boundingBox();
  const middle = (mark?.x || 0) + (mark?.width || 0) / 2;
  expect(middle).toBeGreaterThan((plot?.x || 0) + (plot?.width || 0) * 0.55);
  expect(middle).toBeLessThan((plot?.x || 0) + (plot?.width || 0) * 0.95);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize()?.width || 0);
});

test("on a phone the Sites list shows ordinary hostnames whole and keeps its figure headings", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "the narrow figure columns are a phone layout");
  const email = await signIn(page, request, testInfo, "sites-phone-hosts");
  const hosts = ["fernway-supply.example", "harborandpine.example", "client20-store.example"];
  for (const host of hosts) await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
  await page.goto("/beta/sites?look=new");
  const table = page.locator(".nl-sites-table");
  await expect(table.locator("tbody tr")).toHaveCount(hosts.length);
  for (const width of [375, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const host of hosts) {
      const name = table.locator("tbody .nl-host-cell", { hasText: host });
      await expect
        .poll(() => name.evaluate((node) => node.scrollWidth - node.clientWidth), {
          message: `${host} is whole at ${width}px`
        })
        .toBeLessThanOrEqual(0);
    }
    const headings = await table.locator("thead th.nl-num:visible").evaluateAll((cells) =>
      cells.map((cell) => {
        const words = document.createRange();
        words.selectNodeContents(cell);
        const text = words.getBoundingClientRect();
        const box = cell.getBoundingClientRect();
        return { label: cell.textContent, left: box.left - text.left, right: text.right - box.right };
      })
    );
    expect(headings).toHaveLength(3);
    for (const { label, left, right } of headings) {
      expect(left, `${label} starts inside its column at ${width}px`).toBeLessThanOrEqual(0.5);
      expect(right, `${label} ends inside its column at ${width}px`).toBeLessThanOrEqual(0.5);
    }
  }
});

test("in the new look an empty Sites page says to verify a site before turning on weekly checks", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, testInfo, "no-sites-yet");
  await page.goto("/beta/sites?look=new");
  await expect(
    page.getByText("Add your first site above. Then verify it, and you can turn on weekly checks.")
  ).toBeVisible();
  await expect(page.locator("main")).not.toContainText("runs straight away");
});
