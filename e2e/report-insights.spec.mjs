import { expect, test } from "./fixtures.mjs";
import { signIn, seed, reportMenu, openInsight } from "./support/report-session.mjs";

/**
 * @param {import("@playwright/test").Locator[]} locators
 */
async function boxesInOneFrame(locators) {
  const handles = await Promise.all(locators.map((locator) => locator.elementHandle()));
  return handles[0].evaluate(
    (_, elements) =>
      elements.map((element) => {
        const { top, left, right, width } = element.getBoundingClientRect();
        return { top, left, right, width };
      }),
    handles
  );
}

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
  const key = page.locator(".rnl-bands .nl-map-key");
  const title = page.locator(".rnl-bands .nl-card-title");
  const keyLeft = await key.evaluate((element) => element.getBoundingClientRect().left);
  const titleLeft = await title.evaluate((element) => element.getBoundingClientRect().left);
  if (isMobile) expect(Math.abs(keyLeft - titleLeft)).toBeLessThan(2);
  await reportMenu(page, "Insights");
  const panel = page.locator("#report-panel-insights");
  await openInsight(page, "Content rules");
  await openInsight(page, "Post stack");
  const heading = panel.getByRole("heading", { name: "Your own content rules" });
  await expect(heading).toBeVisible();
  const rules = panel.getByRole("textbox", { name: "Rules", exact: true });
  await expect(rules).toBeVisible();
  const [headingBox, rulesBox] = await boxesInOneFrame([heading, rules]);
  if (isMobile) expect(rulesBox.top).toBeGreaterThan(headingBox.top);
  else expect(rulesBox.left).toBeGreaterThan(headingBox.right);
  const [keyword, subreddit] = await boxesInOneFrame([
    panel.getByLabel("Keyword", { exact: true }),
    panel.getByLabel("Your subreddit (optional)")
  ]);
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

test("Insights: a muted rules placeholder, Search Console links, Goals without an inner card and app carets", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "r6-insights");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "proof_monitoring" } });
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Insights");
  await openInsight(page, "Content rules");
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
