import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

async function openInsights(page) {
  await page.getByRole("heading", { level: 1 }).first().waitFor();
  const onView = page.getByRole("heading", { level: 1, name: "Insights", exact: true });
  if ((await page.locator("html").getAttribute("data-look")) === "new" && (await onView.count())) return;
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: "Insights", exact: true }).click();
}

test("Google results insights say what kind of page ranks and how the site's own page compares", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "serp-page-types");
  await signIn(page, request, email);
  const own = "https://acme-widgets.example/products/blue-widget";
  const guides = Array.from({ length: 7 }, (_, index) => ({
    position: index + 1,
    domain: `guide${index}.example`,
    url: `https://guide${index}.example/blog/how-to-pick-a-widget`,
    title: "How to pick a widget",
    authority: 30
  }));
  const top = [
    ...guides,
    { position: 8, domain: "acme-widgets.example", url: own, title: "Blue Widget", authority: 20 },
    { position: 9, domain: "reddit.com", url: "https://www.reddit.com/r/widgets/comments/1/which/", authority: 90 },
    { position: 10, domain: "youtube.com", url: "https://www.youtube.com/watch?v=widget", authority: 95 }
  ];
  const keywords = [
    { keyword: "how to pick a widget", position: 8, url: own, top },
    {
      keyword: "widget shop",
      position: 1,
      url: "https://acme-widgets.example/collections/widgets",
      top: [
        {
          position: 1,
          domain: "acme-widgets.example",
          url: "https://acme-widgets.example/collections/widgets",
          authority: 20
        },
        ...Array.from({ length: 9 }, (_, index) => ({
          position: index + 2,
          domain: `store${index}.example`,
          url: `https://store${index}.example/collections/widgets`,
          authority: 25
        }))
      ]
    }
  ];
  const rankTracking = {
    status: "ready",
    market: "US",
    domain: "acme-widgets.example",
    competitors: [],
    checkedAt: new Date().toISOString(),
    keywords: keywords.map((row) => ({
      ...row,
      competitors: {},
      difficulty: 30,
      history: [],
      previousPosition: null
    })),
    summary: { tracked: 2, top10: 2, top3: 1, averageDifficulty: 30 },
    warnings: []
  };
  const checkedAt = new Date(Date.now() - 86_400_000).toISOString();
  const serpSnapshots = keywords.map((row) => ({
    site_domain: "acme-widgets.example",
    keyword: row.keyword,
    market: "US",
    checked_at: checkedAt,
    position: row.position,
    url: row.url,
    results_json: JSON.stringify(row.top.map((hit) => [hit.position, hit.url]))
  }));
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, rankTracking, serpSnapshots } })
  ).json();
  await page.goto(`/beta/reports/${id}`);
  await openInsights(page);
  const panel = page.getByRole("region", { name: "What Google shows for your keywords" });
  await expect(panel.getByRole("heading", { name: "What kind of page ranks" })).toBeVisible();
  await expect(
    panel.getByText("On 1 keyword, most of the top 10 is a different kind of page from yours.")
  ).toBeVisible();
  const mismatch = panel.locator(".keyword-rank-row", { hasText: "how to pick a widget" });
  await expect(mismatch).toContainText("7 of 10 are blog posts or guides; your page is a product page.");
  await expect(mismatch).toContainText("Google favours blog posts or guides here.");
  await expect(mismatch).toContainText("7 blog posts or guides · 1 product page · 1 forum thread · 1 video");
  await expect(panel.locator(".keyword-rank-row", { hasText: "widget shop" })).toContainText(
    "10 of 10 are category pages, like yours."
  );
  await panel.getByRole("heading", { name: "What kind of page ranks" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("serp-page-types.png") });
  if (isMobile) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow, "no horizontal scroll on a phone").toBe(false);
  }
});
