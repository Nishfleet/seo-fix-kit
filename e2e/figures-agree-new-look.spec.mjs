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

const PLAIN_POINTS = {
  "Missing meta description": "+16",
  "Missing H1": "+12",
  "Social share image incomplete": "+5",
  "Images missing alt attributes": "+5",
  "Apple touch icon missing": "+1"
};
const LEFT_OUT = ["Social share image incomplete", "Images missing alt attributes", "Apple touch icon missing"];

/** @param {import("@playwright/test").Locator} fixes */
async function fixPoints(fixes) {
  return fixes.evaluateAll((items) =>
    Object.fromEntries(
      items.map((item) => [
        item.querySelector("strong")?.textContent?.trim(),
        [...(item.querySelector(".nl-home-gain")?.childNodes || [])]
          .filter((node) => node.nodeType === 3)
          .map((node) => node.textContent)
          .join("")
          .trim()
      ])
    )
  );
}

test("one problem shows the same points on Home's Fix next, the site page, the report row and its drawer, planned or not", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "same-points");
  await signIn(page, request, email, { look: "new" });
  const host = "plain-points.example";
  await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 50, daysAgo: 8, reportUrl: `https://${host}/` }
  });
  const seeded = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 52, daysAgo: 1, reportUrl: `https://${host}/` }
    })
  ).json();

  await page.goto("/beta");
  const homeFixes = page.locator(".nl-home-fixes li");
  await expect(homeFixes.first()).toBeVisible();
  const home = await fixPoints(homeFixes);
  for (const title of LEFT_OUT) expect(home[title], `Home: ${title}`).toBe(PLAIN_POINTS[title]);
  await expect(
    homeFixes.filter({ hasText: "Apple touch icon missing" }).locator(".nl-home-gain .nl-visually-hidden")
  ).toHaveText(" point");

  await page.goto(`/beta/sites/${host}`);
  const siteFixes = page.locator(".nl-site-fixes li");
  await expect(siteFixes).toHaveCount(5);
  expect(await fixPoints(siteFixes), "the site page's Fix next").toEqual(PLAIN_POINTS);

  await page.goto(`/beta/reports/${seeded.id}`);
  const rows = page.locator(".finding-row");
  await expect(rows).toHaveCount(5);
  const reported = await rows.evaluateAll((items) =>
    Object.fromEntries(
      items.map((item) => [
        item.querySelector(".rnl-row-title")?.textContent?.trim(),
        item.querySelector(".rnl-row-gain")?.textContent?.trim()
      ])
    )
  );
  expect(reported, "the report's To fix rows").toEqual(PLAIN_POINTS);

  const drawer = page.locator("dialog.problem-panel");
  for (const title of ["Missing H1", ...LEFT_OUT]) {
    await rows.filter({ hasText: title }).locator(".finding-row-button").click();
    await expect(drawer).toBeVisible();
    const points = PLAIN_POINTS[title];
    await expect(drawer.locator(".problem-panel-gain")).toContainText(
      `About ${points} ${points === "+1" ? "point" : "points"} once fixed`
    );
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
  }
});

test("before the third check Fix next takes the main column and the figures sit beside it as a rail, one a row, with no blank card", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "two-check-layout");
  await signIn(page, request, email, { look: "new" });
  const host = "two-check-layout.example";
  await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
  for (const [score, daysAgo] of [
    [50, 8],
    [52, 1]
  ])
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score, daysAgo, reportUrl: `https://${host}/` }
    });

  const geometry = () =>
    page.evaluate(() => {
      const box = (element) => element?.getBoundingClientRect();
      const card = box(document.querySelector(".nl-site-notrend .nl-card"));
      const fixes = box(document.querySelector(".nl-site-fixes")?.closest(".nl-card"));
      const figures = [...document.querySelectorAll(".nl-site-notrend .nl-figure")].map((figure) => box(figure));
      const content = document.querySelector(".nl-site-notrend .nl-card");
      const last = content?.lastElementChild ? box(content.lastElementChild) : null;
      const rows = [...document.querySelectorAll(".nl-site-fixes li")].map((row) => box(row).width);
      return card && fixes && last
        ? {
            cardTop: Math.round(card.top),
            fixesTop: Math.round(fixes.top),
            cardLeft: Math.round(card.left),
            fixesLeft: Math.round(fixes.left),
            cardSlack: Math.round(card.bottom - last.bottom),
            cardWidth: Math.round(card.width),
            figureLefts: [...new Set(figures.map((figure) => Math.round(figure.left)))].length,
            widest: Math.round(Math.max(...rows)),
            viewport: window.innerWidth
          }
        : null;
    });
  const sizes = isMobile ? [null] : [1440, 1710];
  for (const width of sizes) {
    if (width) await page.setViewportSize({ width, height: 900 });
    await page.goto(`/beta/sites/${host}`);
    await expect(page.locator(".nl-trend-wait")).toBeVisible();
    await expect(page.locator(".nl-site-fixes li")).toHaveCount(5);
    if (isMobile) {
      await expect
        .poll(async () => {
          const shape = await geometry();
          return shape && shape.fixesTop > shape.cardTop && shape.widest <= shape.viewport && shape.figureLefts > 1;
        })
        .toBe(true);
      continue;
    }
    await expect
      .poll(
        async () => {
          const shape = await geometry();
          if (!shape) return "not drawn";
          if (shape.cardTop !== shape.fixesTop) return `tops ${shape.cardTop} / ${shape.fixesTop}`;
          if (shape.cardLeft <= shape.fixesLeft) return "the figures are not in the side column";
          if (shape.cardWidth !== 360) return `the figures rail is ${shape.cardWidth}px wide`;
          if (shape.figureLefts !== 1) return "the figures are not one a row";
          if (shape.cardSlack > 32) return `the rail has ${shape.cardSlack}px of empty space under its content`;
          return "ok";
        },
        { message: `at ${width}px` }
      )
      .toBe("ok");
  }
});
