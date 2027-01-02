import { expect, test } from "./fixtures.mjs";

const A = "https://a.example";

const LISTS = [
  {
    slug: "redirects",
    field: "rules",
    typed: "Origin,Target,Type,Format\nold-page,new-page,301,plain",
    chosen: { "Old address": "Origin", "New address": "Target" },
    written: "RewriteRule ^old-page$ /new-page [R=301,L]"
  },
  {
    slug: "sitemap-generator",
    field: "urls",
    typed: `URL,Indexable?\n${A}/one,yes`,
    chosen: { "Page address": "URL" },
    written: `<loc>${A}/one</loc>`
  },
  {
    slug: "disavow",
    field: "entries",
    typed: "Referring page URL,Links / page\nhttps://spam.example/p,3",
    chosen: { "Link or domain": "Referring page URL" },
    written: "spam.example"
  },
  {
    slug: "robots-txt",
    field: "disallow",
    typed: "URL,Crawls/day\n/basket,3",
    chosen: { Path: "URL" },
    written: "Disallow: /basket\n"
  },
  {
    slug: "robots-txt",
    field: "allow",
    typed: "Folder\tOwner\n/basket/help\tSam",
    chosen: { Path: "Folder" },
    written: "Allow: /basket/help\n"
  },
  {
    slug: "robots-txt",
    field: "customBlocked",
    typed: "Bot,Visits\nBazBot,10",
    chosen: { "Crawler name": "Bot" },
    written: "User-agent: BazBot"
  },
  {
    slug: "robots-txt",
    field: "sitemaps",
    typed: `Sitemap URL,Submitted\n${A}/news.xml,2026-01-02`,
    chosen: { "Sitemap address": "Sitemap URL" },
    written: `Sitemap: ${A}/news.xml`
  },
  {
    slug: "hreflang",
    field: "entries",
    typed: `Language/Region,URL\nen,${A}/\nfr,${A}/fr`,
    chosen: { "Language code": "Language/Region", "Page address": "URL" },
    written: `hreflang="fr" href="${A}/fr"`
  },
  {
    slug: "llms-txt",
    field: "links",
    typed: `Title,URL,Views/month\nDocs,${A}/docs,5`,
    chosen: { "Title (optional)": "Title", "Page address": "URL" },
    written: `- [Docs](${A}/docs)`
  },
  {
    slug: "schema",
    type: "BreadcrumbList",
    field: "breadcrumbs",
    typed: `Name,URL,Views\nStart,${A}/,5\nShoes,${A}/s,2`,
    chosen: { Name: "Name", "Page address (optional)": "URL" },
    written: `"name": "Shoes"`
  },
  {
    slug: "schema",
    type: "FAQPage",
    field: "faq",
    typed: "Question,Answer,Owner\nDo you ship?,Yes.,Sam",
    chosen: { Question: "Question", Answer: "Answer" },
    written: `"name": "Do you ship?"`
  },
  {
    slug: "schema",
    type: "Organization",
    field: "sameAs",
    typed: "Network,Profile URL\nOne,https://social.example/a\nTwo,https://wiki.example/b",
    chosen: { "Profile link": "Profile URL" },
    written: "https://wiki.example/b"
  }
];

async function open(page, { slug, type }, look = "new") {
  await page.goto(`/?look=${look}`);
  await page.goto(`/tools/${slug}`);
  await page.locator("[data-tool-clear]").click();
  if (type) await page.locator("#tool-schemaType").selectOption(type);
}

const box = (page, { field }) => page.locator(`#tool-${field}`);
const picker = (page) => page.getByRole("group", { name: /^Match your columns/ });
const code = (page) => page.locator("[data-tool-output] [data-code]");

for (const list of LISTS) {
  test(`a pasted table in ${list.slug} ${list.field} shows which column is which`, async ({ page }) => {
    await open(page, list);
    await box(page, list).fill(list.typed);
    await expect(picker(page)).toHaveCount(1);
    for (const [role, column] of Object.entries(list.chosen))
      await expect(picker(page).getByLabel(role, { exact: true }).locator("option:checked")).toHaveText(column);
    await expect(picker(page).getByLabel("First row is a heading")).toBeChecked();
    await expect(code(page)).toContainText(list.written.trim());
  });
}

test("a plain list shows no column choice", async ({ page }) => {
  await open(page, LISTS[0]);
  await page.locator("#tool-rules").fill("/old /new\n/from /to");
  await expect(code(page)).toContainText("RewriteRule ^from$ /to");
  await expect(picker(page)).toHaveCount(0);
});

for (const look of ["new", "old"]) {
  test(`unmatched columns write nothing until they are chosen by keyboard, in the ${look} look`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await open(page, LISTS[0], look);
    await page.locator("#tool-rules").fill("Alpha,Beta\n/old,/new\n/gone,/here");
    await expect(page.locator(".tool-status")).toHaveText("Choose your columns");
    await expect(code(page)).toHaveCount(0);
    await expect(page.locator("[data-tool-live]")).toHaveText("Choose your columns, above the result.");
    const from = picker(page).getByLabel("Old address");
    const to = picker(page).getByLabel("New address");
    await from.focus();
    await from.press("ArrowDown");
    await from.press("Tab");
    await expect(to).toBeFocused();
    await to.press("ArrowDown");
    await to.press("ArrowDown");
    await expect(to).toBeFocused();
    await expect(code(page)).toContainText("RewriteRule ^old$ /new");
    await expect(from).toHaveAccessibleDescription("First value: /old");
    const heading = picker(page).getByLabel("First row is a heading");
    await heading.focus();
    await heading.press("Space");
    await expect(heading).toBeFocused();
    await expect(code(page)).toContainText("RewriteRule ^Alpha$ /Beta");
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(wide).toBeLessThanOrEqual(320);
    for (const control of [from, to])
      expect((await control.boundingBox()).height, "a comfortable target").toBeGreaterThanOrEqual(36);
  });
}

test("a long heading stays inside the panel on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await open(page, LISTS[0]);
  await page.locator("#tool-rules").fill(`${"A".repeat(200)},Beta\n/old,/${"b".repeat(200)}`);
  await expect(picker(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test.describe("a failing check", () => {
  test.use({ allowFailedRequests: true });

  test("Try again keeps the keyboard in the result when the check fails a second time", async ({ page }) => {
    await page.route("**/api/tools/live", (route) =>
      route.fulfill({ status: 502, json: { error: "We could not load that page." } })
    );
    await page.goto("/?look=new");
    await page.goto("/tools/redirect-checker");
    await page.getByLabel("Page URL").fill("https://shop.example/");
    await page.locator("[data-tool-run]").click();
    const retry = page.locator("[data-tool-retry]");
    await retry.focus();
    const again = page.waitForResponse("**/api/tools/live");
    await retry.press("Enter");
    await again;
    await expect(retry).toBeFocused();
  });
});

test("clearing the checklist can be undone", async ({ page }) => {
  await page.goto("/?look=new");
  await page.goto("/tools/seo-checklist");
  const first = page.locator('[data-checklist] input[type="checkbox"]').first();
  await expect(page.locator(".checklist-undo")).toHaveCount(1);
  await first.check();
  await page.getByRole("button", { name: "Clear ticks" }).click();
  await expect(first).not.toBeChecked();
  await expect(page.locator(".checklist-undo")).toContainText("Cleared 1 tick.");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(first).toBeChecked();
  await page.reload();
  await expect(first).toBeChecked();
});

for (const slug of ["word-counter", "keyword-density"]) {
  test(`the ${slug} text box is the same height before and after its script runs`, async ({ browser, baseURL }) => {
    const heights = [];
    for (const javaScriptEnabled of [false, true]) {
      const context = await browser.newContext({ baseURL, javaScriptEnabled, viewport: { width: 390, height: 800 } });
      const page = await context.newPage();
      await page.goto("/?look=new");
      await page.goto(`/tools/${slug}`);
      await page.waitForLoadState("networkidle");
      heights.push((await page.locator("#tool-text").boundingBox()).height);
      await context.close();
    }
    expect(heights[1]).toBeCloseTo(heights[0], 0);
  });
}
