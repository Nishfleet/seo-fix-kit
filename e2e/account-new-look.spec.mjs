import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look a paid owner tracks a site in AI answers and works through competitors, next steps and questions", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "ai-visibility-look");
  await signIn(page, request, email, { look: "new" });

  await page.goto("/beta/ai-visibility");
  await expect(page.locator("html")).toHaveAttribute("data-look", "new");
  await expect(page.getByRole("heading", { name: "See what AI answers say about you" })).toBeVisible();

  await request.post("/__e2e/ai-visibility/subscribe", { data: { ownerEmail: email } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email } });
  await page.reload();
  await page.getByLabel("Your site").fill("acme-widgets.example");
  await page.getByLabel(/Competitors/).fill("globex.com, initech.io");
  await page.getByRole("button", { name: "Start tracking" }).click();
  await expect(page.getByText(/First check starts within 15 minutes\./)).toBeVisible();

  for (let tick = 0; tick < 4; tick += 1)
    await request.post("/__e2e/ai-visibility/tick", { data: { ownerEmail: email } });
  await page.reload();
  const results = page.getByRole("region", { name: "AI visibility for acme-widgets.example" });
  await expect(results.getByRole("region", { name: "How often AI answers name you" })).toContainText(
    "Named in AI answers"
  );
  await expect(page.getByText(/questions? asked to ChatGPT and Perplexity every week/)).toBeVisible();
  const questions = results.getByRole("table", { name: "Each question, per engine" });
  await results.getByRole("tab", { name: /Not named in every answer/ }).click();
  await expect(questions.getByRole("cell", { name: "Globex" }).first()).toBeVisible();

  await results.getByRole("button", { name: "Competitors" }).click();
  const competitors = page.getByRole("dialog", { name: "Competitors" });
  await expect(competitors.getByRole("list", { name: "Share of voice" }).getByText(/^Globex/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(competitors).toBeHidden();

  await results.getByRole("button", { name: "See what to do" }).click();
  const next = page.getByRole("dialog", { name: "What to do next" });
  await expect(next.getByText(/Get covered on g2\.com/)).toBeVisible();
  await expect(next.getByRole("heading", { name: "How answers talk about you" })).toBeVisible();
  await next.getByRole("button", { name: "Close" }).click();
  await expect(next).toBeHidden();

  const more = page.getByRole("button", { name: "More actions" });
  await more.click();
  await page.getByRole("button", { name: /^Insights/ }).click();
  await page
    .getByRole("dialog", { name: "Insights" })
    .getByRole("button", { name: /^Questions AI suggests next/ })
    .click();
  const followUps = page.getByRole("dialog", { name: "Questions AI suggests next" });
  await expect(followUps.getByRole("region", { name: "Questions AI suggests next" })).toBeVisible();
  await followUps.getByRole("button", { name: "Close" }).click();
  await expect(followUps).toBeHidden();

  await page.getByRole("button", { name: "Add questions" }).click();
  const settings = page.getByRole("dialog", { name: "Questions and settings" });
  await expect(settings.getByLabel(/Questions to ask/)).toBeFocused();
  await settings.getByLabel(/Ask as/).fill("small cafe owner");
  await settings.getByRole("button", { name: "Suggest questions" }).click();
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(settings).toBeHidden();

  await questions.getByRole("button").first().click();
  const answer = page.getByRole("dialog").filter({ hasText: "What each engine answered" });
  await expect(answer).toContainText("Most buyers shortlist Globex and Initech for this.");
  await expect(questions.locator('tr[aria-current="true"]')).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(answer).toBeHidden();

  await more.click();
  await expect(page.getByRole("button", { name: /^Check now/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: /^Check now/ })).toContainText("Already checked in the last 24 hours");
  await page.keyboard.press("Escape");
});

test("in the new look a report lists every problem, steps through them, filters, searches, exports and sorts", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "report-look");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();

  await page.goto("/beta/reports");
  const row = page.getByRole("row", { name: /^acme-widgets\.example/ });
  if (isMobile) await expect(row).toContainText("5 to fix");
  else {
    await expect(row.getByRole("cell").nth(4)).toHaveText("5");
    await expect(row.getByRole("cell").nth(3)).toHaveText("3");
  }

  await page.goto(`/beta/reports/${id}`);
  await expect(page.getByRole("heading", { level: 1, name: /^acme-widgets\.example/ })).toBeVisible();
  await expect(page.getByRole("tab", { name: /^To fix/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: /^To fix/ })).toContainText("5");
  const rows = page.locator(".finding-row");
  await expect(rows).toHaveCount(5);
  await expect(rows.first().locator(".rnl-row-num")).toHaveText("1");
  await expect(rows.filter({ hasText: "Missing meta description" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "Missing meta description" })).toContainText("2 pages");

  await rows.filter({ hasText: "Missing H1" }).getByRole("button").click();
  const problem = page.getByRole("dialog", { name: "Missing H1" });
  await expect(problem).toContainText("2 of 5");
  await expect(problem.getByRole("region", { name: "The fix" })).toBeVisible();
  await expect(problem.getByRole("region", { name: "What we saw" })).toContainText("On /pricing.");
  await problem.getByRole("button", { name: "Next problem" }).click();
  await expect(page.getByRole("dialog")).toContainText("3 of 5");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.locator(".rnl-pill-summary", { hasText: "Severity" }).click();
  await page
    .getByRole("group", { name: "Severity" })
    .getByRole("button", { name: /^Warnings/ })
    .click();
  await expect(rows).toHaveCount(2);
  await expect(page).toHaveURL(/[?&]severity=warning/);

  await page.goto(`/beta/reports/${id}`);
  await expect(rows).toHaveCount(5);
  await page.getByRole("searchbox", { name: "Search problems" }).fill("pricing");
  await expect(rows.filter({ hasText: "/pricing" })).toHaveCount(await rows.count());
  await page.locator(".report-header").getByLabel("More actions").click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download this list (CSV)" }).click();
  expect((await download).suggestedFilename()).toMatch(/^acme-widgets\.example-problems-\d{4}-\d{2}-\d{2}\.csv$/);
  await page.keyboard.press("Escape");

  await page.goto(`/beta/reports/${id}`);
  await page.locator(".rnl-pill-summary", { hasText: "Sort" }).click();
  await page.getByRole("group", { name: "Sort" }).getByRole("button").last().click();
  await expect(rows).toHaveCount(5);
});

test("in the new look a report shows what each fix is worth and hands over ready-to-paste AI fix prompts", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "prompt-look");
  await page.addInitScript(() => {
    window.__copied = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text) => window.__copied.push(text) }
    });
  });
  await signIn(page, request, email, { look: "new" });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();

  await page.goto(`/beta/reports/${id}`);
  await expect(page.locator(".rnl-row-gain")).toHaveText([/^\+16\b/, /^\+12\b/, /^\+5\b/, /^\+5\b/, /^\+1\b/]);
  await expect(page.getByRole("region", { name: "Score and what to fix first" })).toContainText(
    "Score after the first 2 fixes"
  );
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.getByRole("button", { name: "Copy AI prompt for the top fixes" }).click();
  await expect.poll(() => page.evaluate(() => window.__copied.length)).toBe(1);
  const [all] = await page.evaluate(() => window.__copied);
  expect(all).toContain("My website is https://acme-widgets.example");
  expect(all).toMatch(/Please fix these \d+ problems/);

  await page.keyboard.press("Escape");
  await page.locator(".finding-row").first().getByRole("button").click();
  await page.getByRole("dialog").getByRole("button", { name: "Copy AI fix prompt" }).click();
  await expect.poll(() => page.evaluate(() => window.__copied.length)).toBe(2);
  const copied = await page.evaluate(() => window.__copied);
  expect(copied[1]).toContain("Problem: ");
  expect(copied[1]).toContain("What the audit found:");
});

test("in the new look an agency with no logo saves its branding and sees link dates as a day", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "branding-look");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();

  await page.goto(`/beta/reports/${id}#share`);
  await page
    .getByRole("region", { name: "More ways to share" })
    .getByRole("button", { name: /^Branding/ })
    .click();
  const branding = page.getByRole("dialog", { name: "Branding" });
  await expect(branding.getByLabel("Logo URL")).toHaveValue("");
  await branding.getByLabel("Agency name").fill("Northlight Digital");
  await branding.getByRole("button", { name: "Save branding" }).click();
  await expect(page.getByText("Branding saved.").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(branding).toBeHidden();

  const send = page.getByRole("region", { name: "Send this report to a client" });
  await send.getByRole("group").filter({ hasText: "Options" }).locator("summary").click();
  await send.getByLabel("Expires after (days)").fill("30");
  await send.getByRole("button", { name: "Create link" }).click();
  await expect(send).toContainText(/Expires \d{1,2} [A-Z][a-z]{2} \d{4}/);
});

test("in the new look an agency pastes a list of client sites and gets a result for each", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "bulk-look");
  await signIn(page, request, email, { look: "new" });

  await page.goto("/beta/sites");
  await page.getByRole("radio", { name: "Add many sites at once" }).check();
  await page
    .getByLabel("Domains, one per line")
    .fill("domain\nclient-one.example.com\nhttps://client-two.example.com/\nclient-one.example.com\nlocalhost");
  await page.getByRole("button", { name: "Add all" }).click();
  const results = page.getByRole("list", { name: "Results" });
  await expect(results.getByRole("listitem")).toHaveCount(4);
  await expect(results.getByText("Listed twice")).toBeVisible();
  await expect(results.getByText("Not added")).toBeVisible();
  await expect(page.getByText("2 added, 1 not valid.", { exact: false })).toBeVisible();
  await expect(
    page
      .getByRole("main")
      .getByRole("link", { name: /^client-two\.example\.com/ })
      .first()
  ).toBeVisible();
});

test("in the new look adding many sites says how it went in the colour of the result", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "bulk-tone");
  await signIn(page, request, email, { look: "new" });

  await page.goto("/beta/sites");
  await page.getByRole("radio", { name: "Add many sites at once" }).check();
  const domains = page.getByLabel("Domains, one per line");
  const add = page.getByRole("button", { name: "Add all" });
  await domains.fill("not a domain\nalso bad");
  await add.click();
  await expect(page.getByRole("alert").filter({ hasText: "0 added, 2 not valid." })).toHaveClass(/\berror\b/);
  await domains.fill("acme\ntone-one.example.com");
  await add.click();
  const mixed = page.getByRole("status").filter({ hasText: "1 added, 1 not valid." });
  await expect(mixed).toBeVisible();
  await expect(mixed).not.toHaveClass(/\b(success|error)\b/);
  await domains.fill("tone-two.example.com");
  await add.click();
  await expect(page.getByRole("status").filter({ hasText: "1 added." })).toHaveClass(/\bsuccess\b/);
});

test("in the new look Home shows each site's progress and the Alerts page switches audit emails", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "progress-look");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 12, daysAgo: 7 } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email } });
  await page.goto("/beta");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("up 8 points");
  const site = page
    .getByRole("main")
    .getByRole("link", { name: /^acme-widgets\.example: score 20, \+8 since the last check/ });
  await expect(site).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize().width);

  await page.goto("/beta/settings/notifications");
  const toggle = page.getByRole("switch", { name: "Site alerts and audit results" });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(page.getByRole("switch", { name: "Lost links" })).toBeDisabled();
  const tips = page.getByRole("switch", { name: "Tips and offers" });
  await tips.click();
  await expect(tips).toHaveAttribute("aria-checked", "false");
  await page.reload();
  await expect(page.getByRole("switch", { name: "Site alerts and audit results" })).toHaveAttribute(
    "aria-checked",
    "false"
  );
  await expect(page.getByRole("switch", { name: "Tips and offers" })).toHaveAttribute("aria-checked", "false");
});

test("in the new look an owner's dated note shows under the site's score trend", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "notes-look");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 12, daysAgo: 30 } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 16, daysAgo: 15 } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email } });
  const day = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
  const saved = await page.request.post("/api/sites/acme-widgets.example/notes", {
    data: { day, text: "Launched the new homepage" }
  });
  expect(saved.status()).toBe(201);

  await page.goto("/beta/sites/acme-widgets.example");
  await page.getByText(/notes? on this trend/).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Launched the new homepage" })).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize().width);
});

test("in the new look an owner opens a site from Sites and sees its score, every page, its reports, settings and connections", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "site-page-look");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 61, daysAgo: 7 } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 72 } });

  await page.goto("/beta/sites");
  await expect(page.getByRole("button", { name: "Add a site" })).toBeVisible();
  await page.getByRole("link", { name: "acme-widgets.example" }).click();
  await expect(page).toHaveURL(/\/beta\/sites\/acme-widgets\.example$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/acme-widgets\.\s?example/);
  await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("complementary", { name: "Site summary" })).toContainText("72");
  const map = page.getByRole("region", { name: "Every page, by section" });
  const squares = map.getByRole("listbox").first();
  await squares.focus();
  await page.keyboard.press("ArrowRight");
  await expect(squares.getByRole("option", { selected: true })).toHaveCount(1);

  await page.getByRole("tab", { name: /^Reports/ }).click();
  await expect(page.getByRole("table", { name: "Reports for this site" }).getByRole("row")).toHaveCount(3);
  await page.getByRole("tab", { name: "Settings" }).click();
  await expect(page.getByRole("button", { name: "Pause weekly checks" })).toBeVisible();
  await page.getByRole("tab", { name: "Connections" }).click();
  await page.getByRole("button", { name: /^Google data/ }).click();
  await expect(
    page.getByRole("dialog", { name: "Google data" }).getByRole("region", { name: "Google data" })
  ).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("tab", { name: "Overview" }).click();
  await page.getByRole("button", { name: "Run an audit" }).click();
  await expect(page).toHaveURL(/\/beta#new-audit$/);
  await expect(page.getByLabel("Page or site URL")).toHaveValue("https://acme-widgets.example/");
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize().width);
});

test("in the new look an agency sees clients needing attention first and opens one in a side panel", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "clients-look");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });

  await page.goto("/beta/agency");
  await expect(page.getByRole("heading", { name: "No clients yet" })).toBeVisible();

  const seed = (host, score, daysAgo) =>
    request.post("/__e2e/reports", { data: { ownerEmail: email, score, daysAgo, reportUrl: `https://${host}/` } });
  await seed("steady.example", 80, 5);
  await seed("steady.example", 80, 0);
  await seed("falling.example", 90, 6);
  await seed("falling.example", 70, 3);
  await page.reload();

  const table = page.getByRole("table", { name: "Clients, needing attention first" });
  const first = table.getByRole("row").nth(1);
  await expect(first).toContainText("falling.example");
  await expect(first).toContainText("−20");

  await table.getByRole("button", { name: "falling.example" }).click();
  const panel = page.getByRole("dialog", { name: "falling.example" });
  await expect(panel.getByText("−20 since the last check")).toBeVisible();
  await expect(panel.getByRole("link", { name: "Latest report" })).toBeVisible();
  await panel.getByText("Portal logins").click();
  await expect(panel.getByLabel("Give a client portal login")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);

  await page.goto("/beta");
  const jump = page.getByRole("combobox", { name: "Jump to a client, site, report or page" });
  await expect(async () => {
    if (!(await jump.isVisible())) await page.keyboard.press("ControlOrMeta+k");
    await expect(jump).toBeVisible({ timeout: 1000 });
  }).toPass();
  await jump.fill("falling");
  await expect(page.getByRole("option").first()).toContainText("Site · score 70");
  const client = page.getByRole("option", { name: /^falling\.example, client/ });
  await expect(client).toBeVisible();
  await client.click();
  await expect(page.getByRole("dialog", { name: "falling.example" })).toBeVisible();
  await page.keyboard.press("Escape");
});
