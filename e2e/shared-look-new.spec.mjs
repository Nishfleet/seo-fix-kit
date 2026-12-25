import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

async function signIn(page, request, testInfo) {
  const email = uniqueEmail(testInfo, "shared-look");
  await page.addInitScript(() => localStorage.setItem("seofixkit-look", "new"));
  await page.goto("/beta?look=new");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  return email;
}

const marksPerSummary = (page) =>
  page.locator("main summary").evaluateAll((summaries) =>
    summaries.map((summary) => {
      const drawn = (pseudo) => {
        const style = getComputedStyle(summary, pseudo);
        return style.content !== "none" && style.content !== "normal" && style.display !== "none";
      };
      const glyphs = (summary.textContent.match(/[›⌄▾▴]/g) || []).length;
      return {
        text: summary.textContent.trim().slice(0, 40),
        marks: Number(drawn("::before")) + Number(drawn("::after")) + glyphs
      };
    })
  );

test("in the new look every disclosure has one mark, and Settings help buttons have none", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo);
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "shared-look.example" } });

  await page.goto("/beta/settings/general");
  await expect(page.locator("main summary").first()).toBeVisible();
  const settings = await marksPerSummary(page);
  expect(settings.length).toBeGreaterThan(0);
  for (const row of settings) expect(row.marks, row.text || "help button").toBe(0);

  await page.goto("/beta/sites/shared-look.example");
  await page.getByRole("tab", { name: "Settings" }).click();
  await expect(page.locator("main summary", { hasText: "Large crawl" })).toBeVisible();
  for (const row of await marksPerSummary(page)) expect(row.marks, row.text).toBeLessThanOrEqual(1);
  const crawl = (await marksPerSummary(page)).find((row) => row.text.startsWith("Large crawl"));
  expect(crawl?.marks).toBe(1);
});

test("in the new look Settings and Developers keep one content width on every tab", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "widths are a desktop layout");
  await signIn(page, request, testInfo);
  for (const section of ["settings", "developers"]) {
    await page.goto(`/beta/${section}`);
    const tabs = page.getByRole("tab");
    await expect(tabs.first()).toBeVisible();
    const count = await tabs.count();
    const widths = new Set();
    for (let index = 0; index < count; index += 1) {
      await tabs.nth(index).click();
      await expect(tabs.nth(index)).toHaveAttribute("aria-selected", "true");
      const panel = page.locator(".settings-panel").first();
      await expect(panel).toBeVisible();
      widths.add(Math.round((await panel.boundingBox()).width));
    }
    expect([...widths], `${section} tab widths`).toHaveLength(1);
  }
});

test("in the new look a phone tab row keeps the selected tab in full view and fades where more tabs sit", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "the tab row only scrolls on a phone");
  await signIn(page, request, testInfo);
  for (const path of ["/beta/developers/integrations", "/beta/settings/security"]) {
    await page.goto(path);
    const strip = page.getByRole("tablist").first();
    const selected = strip.locator('[aria-selected="true"]');
    await expect(selected).toBeVisible();
    await expect
      .poll(async () => {
        const box = await strip.boundingBox();
        const tab = await selected.boundingBox();
        return tab.x >= box.x + 24 && tab.x + tab.width <= box.x + box.width - 24;
      }, path)
      .toBe(true);
    await expect(strip).toHaveAttribute("data-more", /start|end/);
  }
  await page.goto("/beta/settings/general");
  await expect(page.getByRole("tablist").first()).toHaveAttribute("data-more", "end");
});

test("in the new look empty states are plain text with no dashed frame, and dates read 22 Dec", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, testInfo);
  await page.goto("/beta/reports");
  const empty = page.locator(".app-empty-state").first();
  await expect(empty).toBeVisible();
  await expect(empty).toHaveCSS("border-top-style", "none");

  await page.goto("/beta/developers/keys");
  const keys = page.locator(".app-empty-state").first();
  await expect(keys).toContainText("No API keys yet");
  await expect(keys).toHaveCSS("border-top-style", "none");
  await expect(page.locator(".code-block")).toHaveCount(0);
  await page.getByRole("link", { name: "Quick start: your first API call" }).click();
  const code = page.locator(".code-block pre");
  await expect(code).toContainText("curl -X POST");
  await expect(code).toHaveCSS("white-space", "pre");

  await page.goto("/beta/settings/general");
  await expect(page.locator(".regional-preview")).toHaveCount(0);
  const format = page.getByLabel("Date format in emails");
  const sample = page.locator(".regional-email-sample strong");
  await format.selectOption("en-GB");
  await expect(sample).toHaveText(/^\d{1,2} [A-Z][a-z]{2} \d{4}/);
  await format.selectOption("en-US");
  await expect(sample).toHaveText(/^[A-Z][a-z]{2} \d{1,2}, \d{4}/);
});

test.describe("a missing report", () => {
  test.use({ allowFailedRequests: true });

  test("in the new look a report that can't be opened has no breadcrumb above the 404", async ({
    page,
    request
  }, testInfo) => {
    await signIn(page, request, testInfo);
    await page.goto("/beta/reports/no-such-report-id");
    await expect(page.getByRole("heading", { level: 1, name: "Report not found" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toHaveCount(0);
    const title = await page.getByRole("heading", { level: 1, name: "Report not found" }).boundingBox();
    const main = await page.locator("main .app-page").first().boundingBox();
    expect(Math.abs(title.x - main.x)).toBeLessThan(2);
  });
});
