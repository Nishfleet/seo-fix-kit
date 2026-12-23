import { buildKeywordVolumes, summarizeSeries } from "../shared/keyword-volume.js";
import { expect, goToSection, signInLinkFor, signOutOfApp, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

const SECTIONS = ["Home", "Reports", "Sites", "AI visibility", "Developers", "Settings"];

async function reportMenu(page, item) {
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: item, exact: true }).click();
}

async function checkAgain(page) {
  await expect(page.locator(".report-header h1")).toBeVisible();
  const direct = page.locator(".report-header-actions > button", { hasText: "Check again" });
  if (await direct.count()) await direct.click();
  else await reportMenu(page, "Check again");
}

test("a new visitor signs up from the homepage and lands in their workspace", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "signup");
  await page.goto("/");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Start free" }).click();
  await expect(page.getByText(/check your (email|inbox)/i)).toBeVisible();

  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await expect(page).toHaveURL(/\/beta$/);

  const setup = page.getByRole("region", { name: "Set up your account" });
  await expect(setup.getByRole("listitem").first()).toContainText("Run your first audit");
  await setup.getByRole("link", { name: "Run an audit" }).click();
  await expect(page.getByLabel("Page or site URL")).toBeFocused();
});

test("Home shows a loading shape, not the first-audit welcome, until the dashboard loads", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "home-loading");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route("**/api/account/summary", async (route) => {
    await held;
    await route.continue();
  });
  await page.addInitScript(() => localStorage.removeItem("seofixkit_account_summary"));
  await page.route(/\/beta$/, async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(' data-summary="inline"', "")
      .replace(/<script type="application\/json" id="sfk-account-summary">.*?<\/script>/s, "");
    await route.fulfill({ response, body });
  });
  await page.reload();
  await expect(page.getByRole("region", { name: "Loading your sites" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Run your first audit" })).toHaveCount(0);
  release();
  await expect(page.getByRole("heading", { name: /Run your first audit/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Loading your sites" })).toHaveCount(0);
});

test("a returning user signs in, visits every section and signs out", async ({ page, request, isMobile }, testInfo) => {
  const email = uniqueEmail(testInfo, "returning");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByText(/check your (email|inbox)/i)).toBeVisible();

  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  if (!isMobile) await expect(page.locator(".app-account-email")).toHaveText(email);

  for (const section of SECTIONS) {
    const current = await goToSection(page, section, isMobile);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    if (current) await expect(current).toHaveAttribute("aria-current", "page");
  }

  await signOutOfApp(page, isMobile);
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
  await page.goto("/beta/reports");
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
});

test("the 6-digit code from the sign-in email signs in on this device", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "code");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  let code = "";
  await expect
    .poll(async () => {
      const messages = await (await request.get(`/__e2e/emails?to=${encodeURIComponent(email)}`)).json();
      code = messages.at(-1)?.text?.match(/code on the sign-in page: (\d{6})/)?.[1] || "";
      return code;
    })
    .not.toBe("");
  await page.getByLabel("Or enter the code").fill(code);
  await page.getByRole("button", { name: "Sign in with code" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
});

test("the code from a homepage sign-up email works on another device without sending a new one", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "homecode");
  await page.goto("/");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Start free" }).click();
  let code = "";
  await expect
    .poll(async () => {
      const messages = await (await request.get(`/__e2e/emails?to=${encodeURIComponent(email)}`)).json();
      code = messages.at(-1)?.text?.match(/code on the sign-in page: (\d{6})/)?.[1] || "";
      return code;
    })
    .not.toBe("");
  await page.getByRole("link", { name: "Enter the code instead" }).click();
  await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();
  await page.getByLabel("Code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Sign in with code" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const messages = await (await request.get(`/__e2e/emails?to=${encodeURIComponent(email)}`)).json();
  expect(messages.length, "no second email was needed").toBe(1);
});

test("someone with a code types their email and opens the code box straight away", async ({ page }, testInfo) => {
  await page.goto("/beta");
  await page.getByRole("button", { name: "Have a code?" }).click();
  await page.getByRole("button", { name: "Code from my sign-in email" }).click();
  await expect(page.getByText("Enter your email first, then the code.")).toBeVisible();
  await page.getByLabel("Email").fill(uniqueEmail(testInfo, "hascode"));
  await page.getByRole("button", { name: "Code from my sign-in email" }).click();
  await expect(page.getByLabel("Code", { exact: true })).toBeVisible();
});

test("a used sign-in link cannot sign anyone in again", async ({ page, request, browser }, testInfo) => {
  const email = uniqueEmail(testInfo, "once");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const link = await signInLinkFor(request, email);
  await page.goto(link);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  const stranger = await browser.newContext();
  const strangerPage = await stranger.newPage();
  await strangerPage.goto(link);
  await expect(strangerPage.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
  await expect(strangerPage.getByRole("heading", { level: 1, name: "Home" })).toHaveCount(0);
  await stranger.close();
});

test("a report lists every problem and jumps from the top fixes to the proof", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "report");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  await page.route("**/api/pricing-preview", (route) =>
    route.fulfill({ json: { pricing: { displayPrice: "$49", currency: "USD" } } })
  );
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();

  await page.goto("/beta/reports");
  const row = page.getByRole("table", { name: "Reports" }).getByRole("row", { name: /acme-widgets\.example/ });
  await expect(row.locator(".app-table-num").nth(1)).toHaveText("5");
  if (!isMobile) await expect(row.locator(".app-table-num").nth(0)).toHaveText("3");

  await page.goto(`/beta/reports/${id}`);
  await expect(page.getByRole("heading", { level: 1, name: "acme-widgets.example" })).toBeVisible();
  await expect(page.getByRole("tab", { name: /^To fix/ })).toHaveAttribute("aria-selected", "true");

  await expect(page.getByRole("tab", { name: /^To fix/ })).toContainText("5");
  await expect(page.locator(".report-summary")).toContainText("5 problems on 3 pages");
  const rows = page.locator(".finding-list > li");
  await expect(rows).toHaveCount(5);
  await expect(page.getByRole("heading", { name: "Fix these first" })).toBeVisible();
  await expect(rows.first().locator(".finding-row-num")).toHaveText("1");
  await expect(rows.filter({ hasText: "Missing meta description" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "Missing meta description" })).toContainText("2 pages");

  await rows.filter({ hasText: "Missing H1 on /pricing" }).getByRole("button").click();
  const problem = page.getByRole("dialog", { name: "Missing H1 on /pricing" });
  await expect(problem.getByRole("heading", { name: "The fix" })).toBeInViewport();
  await expect(problem.getByText("Evidence", { exact: true })).toBeHidden();
  await problem.getByText(/^What we saw/).click();
  await expect(problem.getByText("Evidence", { exact: true })).toBeVisible();
  await problem.getByRole("button", { name: "Next" }).click();
  await expect(problem).toHaveCount(0);
  await expect(page.getByRole("dialog")).toContainText(/\d of 5/);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.locator(".report-filter > summary").click();
  await page.getByRole("combobox", { name: "Severity" }).selectOption("warning");
  await expect(rows).toHaveCount(2);
  await expect(page.getByRole("heading", { name: "Fix these first" })).toHaveCount(0);
  await expect(page.getByText(/Showing 2 of 6/)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(rows).toHaveCount(5);

  await page.locator(".report-filter > summary").click();
  const search = page.getByRole("searchbox", { name: "Search problems" });
  await search.fill("pricing");
  await expect(rows.filter({ hasText: "/pricing" })).toHaveCount(await rows.count());
  await expect(page.getByText(/Showing \d+ of 6/)).toBeVisible();
  await page.locator(".report-header").getByLabel("More actions").click();
  const download = page.waitForEvent("download");
  await page.getByRole("group", { name: "Export problems" }).getByRole("button", { name: "Download CSV" }).click();
  expect((await download).suggestedFilename()).toMatch(/^acme-widgets\.example-problems-\d{4}-\d{2}-\d{2}\.csv$/);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(rows).toHaveCount(5);
  await page.locator(".report-filter > summary").click();
  await page.getByRole("combobox", { name: "Sort by" }).selectOption("title");
  await expect(rows).toHaveCount(5);
});

test("a report shows what each fix is worth and hands over ready-to-paste AI fix prompts", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "prompt");
  await page.addInitScript(() => {
    window.__copied = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text) => window.__copied.push(text) }
    });
  });
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await page.route("**/api/pricing-preview", (route) =>
    route.fulfill({ json: { pricing: { displayPrice: "$49", currency: "USD" } } })
  );
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();

  await page.goto(`/beta/reports/${id}`);
  const gains = page.locator(".finding-row-gain");
  await expect(gains).toHaveCount(2);
  await expect(gains.filter({ hasText: "+12" })).toHaveCount(1);
  await expect(gains.filter({ hasText: "+16" })).toHaveCount(1);
  await expect(page.locator(".finding-row", { hasText: "Missing meta description" })).toHaveCount(1);
  await expect(page.locator(".report-summary")).toContainText(
    /Fix the first two below and your score could go from \d+ to/
  );
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.getByRole("button", { name: "Copy AI prompt for the top fixes" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  const [all] = await page.evaluate(() => window.__copied);
  expect(all).toContain("My website is https://acme-widgets.example");
  expect(all).toMatch(/Please fix these \d+ problems/);

  await page.keyboard.press("Escape");
  await page.locator(".finding-list > li").first().getByRole("button").click();
  await page.getByRole("dialog").getByRole("button", { name: "Copy AI fix prompt" }).click();
  const copied = await page.evaluate(() => window.__copied);
  expect(copied).toHaveLength(2);
  expect(copied[1]).toContain("Problem: ");
  expect(copied[1]).toContain("What the audit found:");
});

test("an owner turns on a live score badge and its public score page", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "badge");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await page.route("**/api/pricing-preview", (route) =>
    route.fulfill({ json: { pricing: { displayPrice: "$49", currency: "USD" } } })
  );
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await request.post("/__e2e/site", { data: { ownerEmail: email } });

  await page.goto(`/beta/reports/${id}#share`);
  await page.getByRole("button", { name: "Get my score badge" }).click();
  const badge = page.getByRole("img", { name: "Your SEO Fix Kit score badge" });
  await expect(badge).toBeVisible();
  await expect.poll(() => badge.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "Copy badge HTML" })).toBeVisible();
  const clientPanel = page.locator(".client-report-panel");
  await expect(clientPanel.getByText("Your branding")).toBeVisible();
  await expect(clientPanel.getByRole("button", { name: "Save branding" })).toHaveCount(0);
  await expect(clientPanel.getByRole("button", { name: "Create link" })).toBeVisible();

  const scorePage = await badge.locator("xpath=..").getAttribute("href");
  await page.goto(scorePage);
  await expect(page.getByRole("heading", { level: 1, name: "acme-widgets.example" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Check your site free" })).toBeVisible();
});

test("an agency with no logo saves its branding and sees link dates as a day", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "branding");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();

  await page.goto(`/beta/reports/${id}?look=old#share`);
  const clientPanel = page.locator(".client-report-panel");
  await expect(clientPanel.getByLabel("Logo URL")).toHaveValue("");
  await clientPanel.getByLabel("Agency name").fill("Northlight Digital");
  await clientPanel.getByRole("button", { name: "Save branding" }).click();
  await expect(clientPanel.getByRole("status")).toContainText("Branding saved.");

  await clientPanel.getByLabel("Expires after (days)").fill("30");
  await clientPanel.getByRole("button", { name: "Create link" }).click();
  await expect(clientPanel.locator(".client-share-row")).toContainText(/Expires \d{1,2} [A-Z][a-z]{2} \d{4}/);
});

test("an agency pastes a list of client sites and gets a result for each", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "bulk");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  await page.goto("/beta/sites");
  await page.getByText("Add many sites at once").click();
  await page
    .getByLabel("Domains, one per line")
    .fill("domain\nclient-one.example.com\nhttps://client-two.example.com/\nclient-one.example.com\nlocalhost");
  await page.getByRole("button", { name: "Add all" }).click();
  const results = page.getByRole("list", { name: "Results" });
  await expect(results.getByRole("listitem")).toHaveCount(4);
  await expect(results.getByText("Listed twice")).toBeVisible();
  await expect(results.getByText("Not added")).toBeVisible();
  await expect(page.getByText("2 added, 1 not valid.", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { level: 3, name: "client-two.example.com" })).toBeVisible();
});

test("an owner embeds the audit widget and a visitor gets a score", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "widget");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  await page.goto("/beta/developers/widget");
  const card = page.locator(".audit-widget-card");
  await expect(card.getByRole("link", { name: "See Agency Workspace" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Get the widget" })).toHaveCount(0);

  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await page.reload();
  await card.getByRole("button", { name: "Get the widget" }).click();
  await expect(card.getByRole("button", { name: "Copy embed code" })).toBeVisible();
  await expect(card.getByText("No leads yet.")).toBeVisible();
  const embedCode = await card.locator(".code-block pre").innerText();
  expect(embedCode).toContain("<iframe");

  await page.route("**/api/embed/*/check", (route) =>
    route.fulfill({
      json: {
        ok: true,
        url: "https://visitor.example/",
        score: 64,
        issues: { critical: 1, warnings: 2, notices: 0 },
        problems: [{ severity: "critical", title: "Noindex found on home", scoreGain: 12 }]
      }
    })
  );
  await page.route("**/e2e-agency-site", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<body style="background:#f3efe6"><h1>Agency site</h1>${embedCode}<p>After the widget</p></body>`
    })
  );
  await page.goto("/e2e-agency-site");
  const frame = page.locator('iframe[title="Free SEO check"]');
  const widget = page.frameLocator('iframe[title="Free SEO check"]');
  await expect(widget.getByRole("button", { name: "Check my site" })).toBeVisible();
  const formHeight = (await frame.boundingBox()).height;
  expect(formHeight).toBeLessThan(480);
  await widget.getByLabel("Website").fill("visitor.example");
  await widget.getByLabel("Email").fill("visitor@example.com");
  await widget.getByRole("button", { name: "Check my site" }).click();
  await expect(widget.getByRole("heading", { name: "visitor.example" })).toBeVisible();
  await expect(widget.getByText("64", { exact: true })).toBeVisible();
  await expect(widget.getByText("1 critical, 2 warnings, 0 notices.")).toBeVisible();
  await expect.poll(async () => Math.round((await frame.boundingBox()).height)).not.toBe(Math.round(formHeight));
  await expect(widget.getByText("Noindex found on home")).toBeVisible();
  await expect(widget.getByRole("link", { name: "SEO Fix Kit" })).toHaveAttribute("href", /\?ref=widget$/);
});

test("the check-your-inbox screen opens the right webmail and resends the link after a short wait", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "inbox").replace("@example.com", "@gmail.com");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open Gmail" })).toHaveAttribute(
    "href",
    /^https:\/\/mail\.google\.com\//
  );
  await signInLinkFor(request, email);

  const resend = page.getByRole("button", { name: /^Resend link/ });
  await expect(resend).toBeDisabled();
  await expect(resend).toHaveText(/in \d+s$/);
  await page.clock.fastForward(31_000);
  await expect(resend).toHaveText("Resend link");
  await resend.click();
  await expect(page.getByText("We sent a new link and code.")).toBeVisible();
  await expect
    .poll(async () => (await (await request.get(`/__e2e/emails?to=${encodeURIComponent(email)}`)).json()).length)
    .toBe(2);
});

test("the overview shows each site's progress and the Alerts page switches audit emails", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "progress");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const link = await signInLinkFor(request, email);
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 12, daysAgo: 7 } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email } });
  await page.goto(link);

  const progress = page.getByRole("region", { name: "Your sites" });
  const site = progress.getByRole("link", { name: /acme-widgets\.example/ });
  await expect(site).toContainText("in the latest audit");
  await expect(site.locator(".progress-change.good")).toHaveText(/^\+8 since /);
  await expect(site.locator(".progress-spark")).toBeVisible({ visible: !testInfo.project.name.includes("mobile") });
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize().width);

  await page.goto("/beta/settings/notifications");
  const toggle = page.getByRole("switch", { name: "Email updates" });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(page.getByRole("switch", { name: "Lost links" })).toBeDisabled();
  await page.reload();
  await expect(page.getByRole("switch", { name: "Email updates" })).toHaveAttribute("aria-checked", "false");
});

test("an owner's dated note shows as a marker on the site's score trend with a readable list under it", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "notes");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const link = await signInLinkFor(request, email);
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 12, daysAgo: 30 } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email } });
  await page.goto(link);
  await expect(page.getByRole("region", { name: "Your sites" })).toBeVisible();
  const day = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
  const saved = await page.request.post("/api/sites/acme-widgets.example/notes", {
    data: { day, text: "Launched the new homepage" }
  });
  expect(saved.status()).toBe(201);
  await page.reload();
  await expect(page.getByRole("region", { name: "Your sites" }).locator(".spark-notes")).toHaveCount(0);

  await page.goto("/beta/sites/acme-widgets.example");
  const score = page.getByRole("region", { name: "Score" });
  await page.getByText(/notes? on this trend/).click();
  await expect(page.locator(".spark-notes-details li", { hasText: "Launched the new homepage" })).toBeVisible();
  const marker = score.getByRole("button", { name: /Launched the new homepage/ });
  await marker.focus();
  await expect(score.getByRole("tooltip").filter({ hasText: "Launched the new homepage" })).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize().width);
});

test("Check again reruns a report and leads with what changed", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "rerun");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const link = await signInLinkFor(request, email);
  const older = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 12, daysAgo: 7 } })
  ).json();
  const newer = await (
    await request.post("/__e2e/reports", {
      data: {
        ownerEmail: email,
        score: 92,
        reportDelta: {
          status: "ready",
          summary: { scoreDelta: 8, issuesDelta: -1, fixedIssuesCount: 1, newIssuesCount: 0, persistentIssuesCount: 6 },
          fixedIssues: [{ title: "Missing meta description on /about", severity: "warning" }],
          newIssues: []
        }
      }
    })
  ).json();
  await page.goto(link);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  await page.route("**/api/pricing-preview", (route) =>
    route.fulfill({ json: { pricing: { displayPrice: "$49", currency: "USD" } } })
  );
  let sent;
  await page.route("**/api/audit", (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ json: { ok: true, mode: "queued", jobId: "e2e-rerun" } });
  });
  await page.route("**/api/audit/jobs/e2e-rerun", (route) =>
    route.fulfill({
      json: { ok: true, job: { status: "completed", reportId: newer.id, reportPath: `/beta/reports/${newer.id}` } }
    })
  );

  await page.goto(`/beta/reports/${older.id}`);
  await expect(page.getByRole("region", { name: "Change since your last check" })).toHaveCount(0);
  await checkAgain(page);
  await expect(page).toHaveURL(new RegExp(`/beta/reports/${newer.id}$`));
  expect(sent.url).toContain("acme-widgets.example");

  const change = page.getByRole("region", { name: "Change since your last check" });
  await expect(change).toContainText("You crossed 90. Up 8 since your last check");
  await expect(change).toContainText("1 fixed · 0 new");
  await change.getByRole("button", { name: "See what changed" }).click();
  await expect(page.getByRole("tab", { name: "History" })).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByLabel("History").getByText("Missing meta description on /about", { exact: true })
  ).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize().width);
});

test("leaving a report while Check again is still queued stops polling the audit job", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "leave");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const link = await signInLinkFor(request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto(link);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  await page.route("**/api/pricing-preview", (route) =>
    route.fulfill({ json: { pricing: { displayPrice: "$49", currency: "USD" } } })
  );
  await page.route("**/api/audit", (route) =>
    route.fulfill({ json: { ok: true, mode: "queued", jobId: "e2e-left-behind" } })
  );
  let polls = 0;
  await page.route("**/api/audit/jobs/e2e-left-behind", (route) => {
    polls += 1;
    return route.fulfill({ json: { ok: true, job: { status: "queued" } } });
  });

  await page.goto(`/beta/reports/${id}`);
  await expect(page.getByRole("heading", { level: 1, name: "acme-widgets.example" })).toBeVisible();
  await checkAgain(page);
  await expect.poll(() => polls).toBeGreaterThan(0);
  await page.getByRole("link", { name: "SEO Fix Kit", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  const pollsWhenLeft = polls;
  for (let tick = 0; tick < 4; tick += 1) {
    await page.clock.fastForward(5_000);
    await page.evaluate(() => fetch("/api/health"));
  }
  expect(polls).toBe(pollsWhenLeft);
});

test("the next person to sign in on a shared browser never sees the last person's reports while theirs load or fail", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const first = uniqueEmail(testInfo, "first");
  const next = uniqueEmail(testInfo, "next");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(first);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const firstLink = await signInLinkFor(request, first);
  await request.post("/__e2e/reports", { data: { ownerEmail: first } });
  await page.goto(firstLink);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await page.goto("/beta/reports");
  const firstPersonsReport = page.getByRole("table", { name: "Reports" }).getByRole("row", { name: /acme-widgets/ });
  await expect(firstPersonsReport).toBeVisible();

  const otherTab = await page.context().newPage();
  await otherTab.goto("/beta");
  await signOutOfApp(otherTab, isMobile);
  await otherTab.getByLabel("Email").fill(next);
  await typeLikeAPerson(otherTab);
  await otherTab.getByRole("button", { name: "Email me a sign-in link" }).click();
  await otherTab.goto(await signInLinkFor(request, next));
  await expect(otherTab.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await otherTab.close();

  let workspace = "held";
  const held = [];
  const failure = { json: { ok: false, error: "Your dashboard didn’t load. Try again." } };
  await page.route(/\/api\/(account\/summary|reports)(\?|$)/, (route) =>
    workspace === "held" ? held.push(route) : route.fulfill(failure)
  );
  await page.clock.fastForward(6 * 60_000);
  const sessionChecked = page.waitForResponse("**/api/beta/session");
  await page.context().setOffline(true);
  await page.context().setOffline(false);
  expect((await (await sessionChecked).json()).ownerEmail).toBe(next);

  await expect(firstPersonsReport).toHaveCount(0);
  await expect(page.getByRole("status", { name: "Loading reports" })).toBeVisible();
  await expect(page.getByText("No reports yet.")).toHaveCount(0);

  workspace = "failing";
  await Promise.all(held.map((route) => route.fulfill(failure)));
  const loadError = page.getByRole("alert").filter({ hasText: "Your dashboard didn’t load." });
  await expect(loadError).toBeVisible();
  await page.unroute(/\/api\/(account\/summary|reports)(\?|$)/);
  await loadError.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("No reports yet.")).toBeVisible();
  await expect(firstPersonsReport).toHaveCount(0);
});

test("an owner deletes their account from Billing and their reports go with it", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "delete");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await request.post("/__e2e/reports", { data: { ownerEmail: email } });

  await page.goto("/beta/settings/privacy");
  const card = page.getByRole("region", { name: "Delete account" });
  const confirm = card.getByLabel("Type your email to confirm");
  const button = card.getByRole("button", { name: "Delete account" });
  await expect(button).toBeDisabled();
  await confirm.fill("someone-else@example.com");
  await expect(button).toBeDisabled();
  await confirm.fill(email);
  await button.click();

  await expect(page.getByText("Your account and its data were deleted.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
  await expect
    .poll(async () => {
      const messages = await (await request.get(`/__e2e/emails?to=${encodeURIComponent(email)}`)).json();
      return messages.at(-1)?.subject || "";
    })
    .toMatch(/account was deleted/);

  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await page.goto("/beta/reports");
  await expect(page.getByText("No reports yet.")).toBeVisible();
});

test("an owner uploads a server log from the site's connections and sees what Googlebot crawled", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "logs");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();

  await page.goto(`/beta/reports/${id}`);
  await page.getByRole("tab", { name: /Pages/ }).click();
  await page.getByRole("link", { name: "Open this site’s connections →" }).click();
  await expect(page).toHaveURL(/\/beta\/sites\/acme-widgets\.example#connections$/);
  await expect(page.getByRole("tab", { name: "Connections" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: /^Server logs/ }).click();
  const panel = page.getByRole("dialog", { name: "Server logs" });
  const googlebot = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
  const log = [
    `66.249.66.1 - - [20/Nov/2026:10:00:00 +0000] "GET / HTTP/1.1" 200 512 "-" "${googlebot}"`,
    `66.249.66.1 - - [21/Nov/2026:10:00:00 +0000] "GET /old-page HTTP/1.1" 404 128 "-" "${googlebot}"`,
    `203.0.113.9 - - [22/Nov/2026:10:00:00 +0000] "GET /pricing HTTP/1.1" 200 512 "-" "${googlebot}"`,
    `198.51.100.4 - - [28/Nov/2026:10:00:00 +0000] "GET / HTTP/1.1" 200 512 "-" "Mozilla/5.0 Safari"`
  ].join("\n");
  await panel.getByLabel("Upload an access log").setInputFiles({
    name: "access.log",
    mimeType: "text/plain",
    buffer: Buffer.from(log)
  });

  await expect(panel.getByText("Googlebot gets errors on URLs it crawls")).toBeVisible();
  await expect(panel.getByText("Googlebot did not crawl pages from your audit")).toBeVisible();
  await expect(panel.getByText("Fake Googlebot traffic")).toBeVisible();
  const row = panel.getByRole("table", { name: "Crawlers in this log" }).getByRole("row", { name: /Googlebot/ });
  await expect(row.getByRole("cell").first()).toHaveText("2");
  await expect(row.getByRole("cell").last()).toHaveText("1");
  await panel.screenshot({ path: testInfo.outputPath("log-analysis.png") });
});

test("a report owner sees who to ask for a link and tracks outreach", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "links");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const linkProfile = {
    status: "ready",
    builtAt: "2026-11-01T00:00:00Z",
    source: "Common Crawl web graph",
    target: { domain: "acme-widgets.example", authority: 21, referringDomains: 40, rank: 0, topReferringDomains: [] },
    competitors: [
      { domain: "rival-widgets.com", authority: 48, referringDomains: 300, rank: 0, topReferringDomains: [] },
      { domain: "widgetworld.io", authority: 35, referringDomains: 120, rank: 0, topReferringDomains: [] }
    ],
    linkGap: [
      { domain: "widget-reviews.net", authority: 62, linksTo: ["rival-widgets.com", "widgetworld.io"] },
      { domain: "makers-weekly.org", authority: 44, linksTo: ["rival-widgets.com"] }
    ]
  };
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, linkProfile } })).json();

  await page.goto(`/beta/reports/${id}`);
  await reportMenu(page, "Insights");
  const panel = page.getByRole("region", { name: "Who to ask for a link next" });
  const first = panel.getByRole("article").filter({ hasText: "widget-reviews.net" });
  await expect(first.getByText("Links to rival-widgets.com and widgetworld.io, not to you.")).toBeVisible();
  await first.getByRole("button", { name: "Contacted" }).click();
  const talking = panel.getByRole("article").filter({ hasText: "widget-reviews.net" });
  await expect(talking.getByText(/^Contacted /)).toBeVisible();
  await expect(talking.getByRole("button", { name: "Contacted" })).toHaveCount(0);
  await panel.screenshot({ path: testInfo.outputPath("link-opportunities.png") });
});

test("a paying owner never contacts a site again, from any of their sites", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "dnc");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const linkProfile = {
    status: "ready",
    builtAt: "2026-11-01T00:00:00Z",
    source: "Common Crawl web graph",
    target: { domain: "acme-widgets.example", authority: 21, referringDomains: 40, rank: 0, topReferringDomains: [] },
    competitors: [
      { domain: "rival-widgets.com", authority: 48, referringDomains: 300, rank: 0, topReferringDomains: [] }
    ],
    linkGap: [
      { domain: "widget-reviews.net", authority: 62, linksTo: ["rival-widgets.com"] },
      { domain: "makers-weekly.org", authority: 44, linksTo: ["rival-widgets.com"] }
    ]
  };
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, linkProfile } })).json();

  await page.goto(`/beta/reports/${id}`);
  await reportMenu(page, "Insights");
  const panel = page.getByRole("region", { name: "Who to ask for a link next" });
  await panel
    .getByRole("article")
    .filter({ hasText: "makers-weekly.org" })
    .getByRole("button", { name: "Never contact" })
    .click();
  await expect(panel.getByRole("article").filter({ hasText: "makers-weekly.org" })).toHaveCount(0);
  await expect(panel.getByText("1 site is left out because they’re on your do-not-contact list.")).toBeVisible();

  await panel.locator("summary", { hasText: "Do-not-contact list" }).click();
  await panel.getByLabel("Add emails or domains").fill("editor@widget-reviews.net\nnope");
  await panel.getByRole("button", { name: "Add to list" }).click();
  await expect(panel.getByText(/Added 1\. 1 skipped/)).toBeVisible();
  const list = panel.getByRole("list", { name: "Do-not-contact list" });
  await expect(list.getByText("makers-weekly.org")).toBeVisible();
  await expect(list.getByText("Said no")).toBeVisible();
  await expect(list.getByText("editor@widget-reviews.net")).toBeVisible();
  await expect(list.getByText("Added by you")).toBeVisible();
  await panel.screenshot({ path: testInfo.outputPath("do-not-contact.png") });

  await list.getByRole("button", { name: "Remove makers-weekly.org from the do-not-contact list" }).click();
  await expect(panel.getByRole("article").filter({ hasText: "makers-weekly.org" })).toBeVisible();
});

const SEARCH_PERFORMANCE = {
  status: "ready",
  windowDays: 28,
  range: { startDate: "2026-11-01", endDate: "2026-11-28" },
  sources: {
    searchConsole: "sc-domain:acme-widgets.example",
    analytics: { property: "properties/4242", name: "Acme Widgets" }
  },
  currencyCode: "USD",
  totals: { clicks: 1840, impressions: 52000, previousClicks: 1500, sessions: 2100, keyEvents: 64, revenue: 5120 },
  pages: [
    {
      url: "https://acme-widgets.example/pricing",
      clicks: 610,
      impressions: 9100,
      position: 4.2,
      previousClicks: 500,
      sessions: 700,
      keyEvents: 48,
      revenue: 5120
    },
    {
      url: "https://acme-widgets.example/",
      clicks: 1100,
      impressions: 38000,
      position: 2.1,
      previousClicks: 900,
      sessions: 1250,
      keyEvents: 16,
      revenue: 0
    },
    {
      url: "https://acme-widgets.example/about",
      clicks: 130,
      impressions: 4900,
      position: 9.8,
      previousClicks: 100,
      sessions: 150,
      keyEvents: 0,
      revenue: 0
    }
  ]
};

test("a paying owner connects Search Console and GA4, picks properties and sees fixes ranked by conversions", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "google");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  await page.goto("/beta/sites");
  await page.getByText("Connected accounts").click();
  const card = page.getByRole("region", { name: "Google data" });
  await expect(card.getByRole("link", { name: "Unlock with a paid plan" })).toBeVisible();
  await card.screenshot({ path: testInfo.outputPath("google-locked.png") });

  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email } });
  let consent = null;
  await page.route("https://accounts.google.com/**", async (route) => {
    consent = new URL(route.request().url());
    const back = new URL(consent.searchParams.get("redirect_uri"));
    back.searchParams.set("state", consent.searchParams.get("state"));
    back.searchParams.set("code", "e2e-code");
    await route.fulfill({ status: 302, headers: { location: back.toString() } });
  });
  await page.reload();
  await page.getByText("Connected accounts").click();
  await card.getByRole("button", { name: "Connect Google" }).click();
  await expect(page).toHaveURL(/\/beta\/sites\?google=connected$/);
  expect(consent.searchParams.get("code_challenge_method")).toBe("S256");
  await expect(card.getByText("Google is connected.")).toBeVisible();
  await expect(card.getByText("owner@gmail.example · Search Console and GA4")).toBeVisible();

  await page.request.put("/api/google/sites", {
    data: { host: "acme-widgets.example", gscSiteUrl: "", ga4PropertyId: "" }
  });
  await page.reload();
  const site = card.getByRole("listitem").filter({ hasText: "acme-widgets.example" });
  await site.getByRole("button", { name: "Change" }).click();
  await site.getByLabel("Search Console property").selectOption("sc-domain:acme-widgets.example");
  await site.getByLabel("GA4 property").selectOption("properties/4242");
  await site.getByRole("button", { name: "Save" }).click();
  await expect(site.getByText("sc-domain:acme-widgets.example · Acme Widgets")).toBeVisible();
  await card.screenshot({ path: testInfo.outputPath("google-connected.png") });
  if (isMobile) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow, "no horizontal scroll on a phone").toBe(false);
  }

  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, searchPerformance: SEARCH_PERFORMANCE } })
  ).json();
  await page.goto(`/beta/reports/${id}`);
  const firstProblem = page.locator(".finding-row").first();
  await expect(firstProblem).toContainText("Missing H1 on /pricing");
  await page.screenshot({ path: testInfo.outputPath("report-ranked.png"), fullPage: false });
  await firstProblem.getByRole("button").click();
  await expect(page.getByRole("dialog")).toContainText("48 conversions · 610 clicks");
  await page.keyboard.press("Escape");
  await reportMenu(page, "Insights");
  const panel = page.getByRole("region", { name: /ordered by the traffic and conversions/ });
  await expect(panel).toContainText("Key events");
  await expect(panel.getByRole("row", { name: /\/pricing/ })).toContainText("48");
  await panel.screenshot({ path: testInfo.outputPath("search-performance.png") });

  await page.goto("/beta/sites");
  await page.getByText("Connected accounts").click();
  await card.getByRole("button", { name: "Disconnect and revoke access" }).click();
  await expect(card.getByRole("button", { name: "Connect Google" })).toBeVisible();
});

test("the AI answers panel shows the AEO fixes: JavaScript-only text, blocked sections and article trust", async ({
  page,
  request
}, testInfo) => {
  const { buildAiAnswerReadiness } = await import("../shared/ai-answer-readiness.js");
  const email = uniqueEmail(testInfo, "aeo");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  const site = "https://acme-widgets.example";
  const rendered = (path, extra = {}) => ({
    url: `${site}${path}`,
    finalUrl: `${site}${path}`,
    status: 200,
    static: { source: "static-html", wordCount: extra.raw ?? 400 },
    rendered: {
      finalUrl: `${site}${path}`,
      title: "Acme Widgets | Acme",
      h1s: ["Acme Widgets"],
      headings: [{ level: "h1", text: "Acme Widgets" }],
      wordCount: 900,
      bodyText: "Acme widgets ship in 2 days.",
      canonical: `${site}${path}`,
      internalLinks: [{ href: `${site}/`, text: "Home" }],
      ...extra.rendered
    }
  });
  const pages = [
    rendered("/", { raw: 20 }),
    rendered("/blog/widget-sizes", {
      rendered: {
        title: "Widget sizes explained | Acme",
        h1s: ["Widget sizes explained"],
        bodyText:
          "Widget sizes explained for small kitchens. According to a 2025 survey, 61% of buyers pick the wrong size. Research shows 40% return them."
      }
    })
  ];
  const aiAnswerReadiness = buildAiAnswerReadiness({
    url: `${site}/`,
    scannedAt: "2026-12-01T00:00:00Z",
    crawlerAccess: {
      ai: [],
      blockedSearch: [],
      blockedAnswerBots: [],
      sections: [
        {
          path: "/blog/widget-sizes",
          url: `${site}/blog/widget-sizes`,
          blocked: [{ agent: "OAI-SearchBot", product: "ChatGPT search", purpose: "answers", rule: "Disallow: /blog/" }]
        }
      ]
    },
    pages
  });

  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, aiAnswerReadiness, pages } })
  ).json();
  await page.goto(`/beta/reports/${id}`);
  await reportMenu(page, "Insights");
  const panel = page.locator(".ai-readiness-panel");
  await expect(panel.getByText("Readable without JS")).toBeVisible();
  await expect(panel.getByText("1/2", { exact: true })).toBeVisible();
  await expect(panel.getByText(/page text needs JavaScript, so AI crawlers see an empty page/).first()).toBeVisible();
  await expect(panel.getByText(/robots\.txt blocks crawlers on key sections/).first()).toBeVisible();
  await expect(panel.getByText(/articles have no named author/).first()).toBeVisible();
  await panel.screenshot({ path: testInfo.outputPath("ai-answers-panel.png") });

  const fanOut = page.getByRole("region", { name: "What AI searches before it answers" });
  await expect(fanOut.getByText(/come with the Fix Pack/)).toBeVisible();
  await request.post("/__e2e/ai-visibility/subscribe", { data: { ownerEmail: email } });
  await page.reload();
  await reportMenu(page, "Insights");
  await fanOut.getByRole("button", { name: "Find the follow-up searches" }).click();
  const blog = fanOut.getByRole("article", { name: "Follow-up searches for /blog/widget-sizes" });
  await expect(blog.getByRole("listitem").filter({ hasText: "widget sizes for small kitchens" })).toContainText(
    "Answered"
  );
  await expect(blog.getByRole("listitem").filter({ hasText: "widget warranty claims" })).toContainText("Missing");
  await expect(fanOut.getByRole("button", { name: "Check again" })).toBeDisabled();
  await fanOut.screenshot({ path: testInfo.outputPath("fan-out-panel.png") });
});

test("a paid report shows monthly Google searches with ranges and confidence", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "volumes");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  const series = (count, peak) =>
    Array.from({ length: 24 }, (_, index) => ({
      year: 2025 + Math.floor(index / 12),
      month: (index % 12) + 1,
      count: (index % 12) + 1 === peak ? count * 2 : count
    }));
  const bing = new Map([
    ["widget pricing", summarizeSeries(series(900, 11))],
    ["buy widgets online", summarizeSeries(series(300, 3))]
  ]);
  const keywordVolumes = buildKeywordVolumes({
    market: "US",
    keywords: ["widget pricing", "buy widgets online", "acme widgets"],
    bing,
    searchConsoleRows: [
      { query: "acme widgets", impressions: 2600, position: 1.2, source: "search-console-api" },
      { query: "widget pricing", impressions: 0, position: 0, source: "search-console-api" }
    ],
    providers: ["bing"]
  });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, keywordVolumes } })).json();
  await page.goto(`/beta/reports/${id}`);
  await reportMenu(page, "Insights");
  const panel = page.getByRole("region", { name: "Monthly Google searches for your keywords" });
  await expect(panel).toContainText("widget pricing");
  await expect(panel).toContainText("high confidence");
  await expect(panel).toContainText("low confidence");
  await expect(panel).toContainText("Peaks in November");
  await panel.screenshot({ path: testInfo.outputPath("keyword-volumes.png") });
  if (isMobile) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow, "no horizontal scroll on a phone").toBe(false);
  }
});

test("a report shows each keyword's ranking trend and compares periods", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "ranks");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  const day = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
  const keyword = (name, position, history) => ({
    keyword: name,
    position,
    url: "https://acme-widgets.example/",
    competitors: {},
    difficulty: 30,
    top: [{ position: 1, domain: "rival.example", authority: 40 }],
    history,
    previousPosition: history.at(-2)?.[1] ?? null
  });
  const rankTracking = {
    status: "ready",
    market: "US",
    domain: "acme-widgets.example",
    competitors: [],
    checkedAt: new Date().toISOString(),
    keywords: [
      {
        ...keyword("widget pricing", 3, [
          [day(45), 14],
          [day(21), 8],
          [day(0), 3]
        ]),
        mobile: { position: 6, url: "https://acme-widgets.example/", history: [], previousPosition: null }
      },
      keyword("buy widgets", 0, [
        [day(45), 6],
        [day(0), 0]
      ])
    ],
    summary: { tracked: 2, top10: 1, top3: 1, averageDifficulty: 30 },
    devices: "both",
    device: "desktop",
    mobileSummary: { tracked: 1, top10: 1, top3: 0, notInTop10: 0, averageDifficulty: 30 },
    warnings: []
  };
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, rankTracking } })).json();
  await page.goto(`/beta/reports/${id}`);
  await reportMenu(page, "Insights");
  const panel = page.getByRole("region", { name: "Where acme-widgets.example ranks on Google" });
  await expect(panel.getByText("▲ 5", { exact: true })).toBeVisible();
  await expect(panel.getByText("You: #3 on desktop, #6 on mobile")).toBeVisible();
  await expect(panel.getByText("On mobile: top 10 for 1 of 1, top 3 for 0.", { exact: false })).toBeVisible();
  const devices = panel.getByRole("group", { name: "Device for rank checks" });
  await expect(devices.getByRole("button", { name: "Desktop", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(devices.getByRole("button", { name: "Mobile", exact: true })).toBeDisabled();
  await expect(panel.getByText("Mobile checks aren’t available yet.", { exact: false })).toBeVisible();
  await expect(panel.getByText("Dropped out")).toBeVisible();
  await expect(panel.getByRole("img", { name: /widget pricing: #14 on .*#3 on/ })).toBeVisible();
  await expect(panel.getByRole("button", { name: "30 days" })).toHaveAttribute("aria-pressed", "true");
  await expect(panel.getByText("▼ 7 vs previous")).toBeVisible();
  await panel.getByRole("button", { name: "90 days" }).click();
  await expect(panel.getByText("The comparison starts once there are checks from before this period.")).toBeVisible();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  await page.reload();
  await reportMenu(page, "Insights");
  await panel.getByLabel("Upload a CSV export").setInputFiles({
    name: "semrush-positions.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      `Keyword,acme-widgets.example_${day(60).replaceAll("-", "")},acme-widgets.example_${day(53).replaceAll("-", "")}\nwidget pricing,22,18\nbuy widgets,9,>100\n`
    )
  });
  await expect(panel.getByText(/Imported 4 positions for 2 keywords/)).toBeVisible();
  await panel.screenshot({ path: testInfo.outputPath("rank-history.png") });
  if (isMobile) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow, "no horizontal scroll on a phone").toBe(false);
  }
});

test("an owner charts years of search demand for tracked keywords, Trends style", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "trends");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  const today = new Date();
  const monthsAgo = (ago) => {
    const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - ago, 1));
    return date.toISOString().slice(0, 7);
  };
  const keywords = { "widget pricing": 900, "cheap widgets": 400 };
  const keywordVolumeMonths = Object.entries(keywords).flatMap(([keyword, base]) =>
    Array.from({ length: 36 }, (_, index) => ({
      provider: "google_ads",
      market: "US",
      keyword,
      month: monthsAgo(index + 1),
      volume: Math.round(base * (1 + (35 - index) / 70) * (monthsAgo(index + 1).endsWith("-12") ? 1.6 : 1))
    }))
  );
  const serpSnapshots = Object.keys(keywords).flatMap((keyword, offset) =>
    [6, 3, 1].map((ago, index) => ({
      site_domain: "acme-widgets.example",
      keyword,
      market: "US",
      checked_at: `${monthsAgo(ago)}-10T09:00:00.000Z`,
      position: 9 - index * 3 + offset,
      url: "https://acme-widgets.example/pricing",
      results_json: "[]"
    }))
  );
  const rankTracking = {
    status: "ready",
    market: "US",
    domain: "acme-widgets.example",
    competitors: [],
    checkedAt: new Date().toISOString(),
    keywords: Object.keys(keywords).map((keyword) => ({
      keyword,
      position: 3,
      url: "https://acme-widgets.example/pricing",
      competitors: {},
      difficulty: 30,
      top: [],
      history: [],
      previousPosition: null
    })),
    summary: { tracked: 2, top10: 2, top3: 2, averageDifficulty: 30 },
    warnings: []
  };
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, rankTracking, serpSnapshots, keywordVolumeMonths }
    })
  ).json();
  await page.goto(`/beta/reports/${id}`);
  await reportMenu(page, "Insights");
  const panel = page.getByRole("region", { name: "How demand for your keywords moves" });
  await expect(panel.getByRole("button", { name: "widget pricing" })).toHaveAttribute("aria-pressed", "true");
  await expect(panel.getByText("Busiest in Dec", { exact: false }).first()).toBeVisible();
  await expect(panel.getByText("36 months stored, from Google Ads.", { exact: false }).first()).toBeVisible();
  const chart = panel.getByRole("img", { name: /Search interest by month/ });
  await chart.hover({ position: { x: 200, y: 100 } });
  await expect(panel.getByRole("status")).toContainText("searches");
  await panel.getByRole("button", { name: "Your position" }).click();
  await expect(panel.getByRole("img", { name: /Your position by month/ })).toBeVisible();
  await panel.getByRole("button", { name: "2 years" }).click();
  await panel.getByText("Show as a table").click();
  await expect(panel.getByRole("table")).toContainText("#");
  await expect(panel.getByRole("row")).toHaveCount(25);
  await panel.getByRole("button", { name: "cheap widgets" }).click();
  await expect(panel.getByRole("button", { name: "cheap widgets" })).toHaveAttribute("aria-pressed", "false");
  await expect(panel.getByRole("button", { name: "widget pricing" })).toHaveAttribute("aria-pressed", "true");
  await panel.screenshot({ path: testInfo.outputPath("keyword-trends.png") });
  await panel.getByRole("button", { name: "Search interest" }).click();
  await panel.getByRole("button", { name: "cheap widgets" }).click();
  await panel.getByRole("button", { name: "All" }).click();
  await expect(panel.getByRole("button", { name: "cheap widgets" })).toHaveAttribute("aria-pressed", "true");
  await panel.screenshot({ path: testInfo.outputPath("keyword-trends-interest.png") });
  if (isMobile) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow, "no horizontal scroll on a phone").toBe(false);
  }
});

test("a paid owner tracks a site in AI answers and sees share of voice, gaps and sources", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "ai-visibility");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  await page.goto("/beta/ai-visibility");
  await expect(page.getByRole("heading", { name: "See what AI answers say about you" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("ai-visibility-locked.png"), fullPage: true });

  await request.post("/__e2e/ai-visibility/subscribe", { data: { ownerEmail: email } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email } });
  await page.reload();
  await page.getByLabel("Your site").fill("acme-widgets.example");
  await page.getByLabel(/Competitors/).fill("globex.com, initech.io");
  await page.getByRole("button", { name: "Start tracking" }).click();
  await expect(page.getByText(/First check starts within 15 minutes\./)).toBeVisible();

  for (let tick = 0; tick < 4; tick += 1) await request.post("/__e2e/ai-visibility/tick");
  await page.reload();
  const results = page.getByRole("region", { name: "AI visibility for acme-widgets.example" });
  await expect(results.getByText(/AI assistants mention you in/)).toBeVisible();
  await expect(page.getByText(/questions? asked to ChatGPT and Perplexity every week/)).toBeVisible();
  const questions = results.getByRole("table", { name: "Each question, per engine" });
  await expect(questions).toBeVisible();
  await results.getByRole("tab", { name: /Not mentioned/ }).click();
  await expect(questions.getByRole("cell", { name: "Globex" }).first()).toBeVisible();

  const more = page.getByRole("button", { name: "More actions" });
  const insights = page.getByRole("dialog", { name: "Insights" });
  await more.click();
  await page.getByRole("button", { name: /^Insights/ }).click();
  await insights.getByRole("button", { name: /^Competitors/ }).click();
  const competitors = page.getByRole("dialog", { name: "Competitors" });
  await expect(competitors.getByRole("list", { name: "Share of voice" }).getByText("Globex")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(competitors).toBeHidden();

  await more.click();
  await page.getByRole("button", { name: /^Insights/ }).click();
  await insights.getByRole("button", { name: /^What to do next/ }).click();
  const next = page.getByRole("dialog", { name: "What to do next" });
  await expect(next.getByText(/Get covered on g2\.com/)).toBeVisible();
  await expect(next.getByRole("heading", { name: "How answers talk about you" })).toBeVisible();
  await expect(next.getByRole("heading", { name: "What to do next" })).toHaveCount(1);
  await next.getByRole("button", { name: "Close" }).click();

  await more.click();
  await page.getByRole("button", { name: /^Insights/ }).click();
  await insights.getByRole("button", { name: /^Questions AI suggests next/ }).click();
  const followUps = page.getByRole("dialog", { name: "Questions AI suggests next" });
  await expect(followUps.getByRole("region", { name: "Questions AI suggests next" })).toBeVisible();
  await followUps.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "Add questions" }).click();
  const settings = page.getByRole("dialog", { name: "Questions and settings" });
  await expect(settings.getByLabel(/Questions to ask/)).toBeFocused();
  await settings.getByLabel(/Ask as/).fill("small cafe owner");
  await settings.getByRole("button", { name: "Suggest questions" }).click();
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(settings).toBeHidden();

  await questions.getByRole("button").first().click();
  const answer = page.getByRole("dialog").filter({ hasText: "What each engine answered" });
  await expect(answer).toBeVisible();
  await page.keyboard.press("Escape");
  await page.screenshot({
    path: testInfo.outputPath(`ai-visibility-${isMobile ? "phone" : "desktop"}.png`),
    fullPage: true
  });

  await more.click();
  await expect(page.getByRole("button", { name: /^Check now/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: /^Check now/ })).toContainText("Already checked in the last 24 hours");
  await page.keyboard.press("Escape");

  await page.goto("/beta/ai-visibility?look=new");
  await expect(page.getByRole("heading", { level: 1, name: "AI visibility" })).toBeVisible();
  const figure = page.getByText(/^\d+ of \d+ answers$/);
  await expect(figure).toBeVisible();
  const [named, answers] = (await figure.innerText()).match(/\d+/g).map(Number);
  expect(named).toBeLessThanOrEqual(answers);
  await expect(figure.locator("xpath=preceding-sibling::strong")).toHaveText(`${Math.round((named * 100) / answers)}%`);
  await expect(page.getByRole("heading", { name: "Who gets named" })).toBeVisible();
  await expect(page.getByText(/didn't answer this week|answers? didn't come back/)).toBeVisible();
  const grid = page.getByRole("table", { name: "Each question, per engine" });
  await page.getByRole("tab", { name: /Missed by an engine/ }).click();
  await grid.getByRole("button").first().click();
  await expect(grid.locator('tr[aria-current="true"]')).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.screenshot({
    path: testInfo.outputPath(`ai-visibility-new-${isMobile ? "phone" : "desktop"}.png`),
    fullPage: true
  });
  await page.goto("/beta/ai-visibility?look=old");
  await expect(page.getByText(/AI assistants mention you in/)).toBeVisible();
});

test("a report owner uploads a competitor's Top Pages export and gets a content calendar", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "playbook");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();

  await page.goto(`/beta/reports/${id}`);
  await reportMenu(page, "Insights");
  const panel = page.getByRole("region", {
    name: "What brings your competitors their search traffic, and what to publish next"
  });
  const terms = ["react-js", "next-js", "vue-js", "markdown", "preact", "svelte", "astro", "remix", "nuxt", "graphql"];
  const rows = [
    "URL\tCurrent traffic\tRef. domains\tCurrent top keyword\tTitle",
    "https://www.rivalcms.example/\t4291\t7431\trivalcms\tRivalCMS",
    ...terms.map(
      (term, index) =>
        `https://www.rivalcms.example/glossary/${term}\t${1000 - index * 50}\t0\twhat is ${term.replace("-", " ")}\tWhat is ${term.replace("-", " ")}? | RivalCMS`
    ),
    "https://cdn.rivalcms.example/images/logo.png\t90\t4130\tlogo\tlogo"
  ].join("\r\n");
  await panel.getByLabel("Upload a Top Pages export").setInputFiles({
    name: "rivalcms-top-pages.csv",
    mimeType: "text/csv",
    buffer: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(rows, "utf16le")])
  });

  await expect(panel).toContainText("comes from 10 glossary pages under /glossary/");
  await expect(panel).toContainText("1 image, script and CDN URLs left out");
  const calendar = panel.getByRole("table", { name: /Most valuable gaps first/ });
  await expect(calendar.getByRole("row")).toHaveCount(11);
  await expect(calendar).toContainText("What is react js?");
  await panel.getByLabel("Pages a week").selectOption("5");
  await expect(calendar.getByRole("row").nth(1)).toContainText(/20\d\d-\d\d-\d\d/);
  if (!isMobile) {
    const download = page.waitForEvent("download");
    await panel.getByRole("button", { name: "Add to calendar" }).click();
    expect((await download).suggestedFilename()).toBe("content-calendar.ics");
  }
  await panel.screenshot({ path: testInfo.outputPath("competitor-playbook.png") });
  if (isMobile) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow, "no horizontal scroll on a phone").toBe(false);
  }
});

test("the admin opens the revenue and product panel from beta ops", async ({ page }, testInfo) => {
  await page.goto("/beta/admin");
  await page.getByLabel("Admin token").fill("e2e-admin-token");
  await page.getByRole("button", { name: "Load ops" }).click();
  await page.getByRole("button", { name: "Show revenue & product" }).click();
  const panel = page.getByRole("region", { name: "Revenue and product metrics" });
  await expect(panel.getByText("MRR movements", { exact: true })).toBeVisible();
  await expect(panel.getByRole("table", { name: "Monthly MRR movements" })).toBeVisible();
  await expect(panel.getByRole("table", { name: "Refund and dispute rate, 30 days" })).toBeVisible();
  await expect(panel.getByRole("table", { name: "Weekly feature adoption by plan" })).toContainText("MCP calls");
  await page.screenshot({ path: testInfo.outputPath("revenue-product.png"), fullPage: true });
});

test("an owner opens a site from the Sites list and sees its score, every page and its settings", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "site-page");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const link = await signInLinkFor(request, email);
  await request.post("/__e2e/site", { data: { ownerEmail: email } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 61, daysAgo: 7 } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 72 } });
  await page.goto(link);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  await page.goto("/beta/sites");
  await expect(page.getByRole("button", { name: "Add a site" })).toBeVisible();
  await page.getByRole("link", { name: /acme-widgets\.example/ }).click();
  await expect(page).toHaveURL(/\/beta\/sites\/acme-widgets\.example$/);
  await expect(page.getByRole("heading", { level: 1, name: "acme-widgets.example" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("region", { name: "Score" })).toContainText("72");
  await expect(page.getByRole("region", { name: "Every page, by section" })).toBeVisible();
  const map = page.getByRole("region", { name: "Every page, by section" });
  const squares = map.getByRole("listbox").first();
  await squares.focus();
  await page.keyboard.press("ArrowRight");
  await expect(squares.getByRole("option", { selected: true })).toHaveCount(1);
  await expect(map.locator(".crawl-map-detail code")).toHaveText(/^\//);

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

test("an agency sees clients needing attention first and opens one in a side panel", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "clients");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });

  await page.goto("/beta/agency");
  await expect(page.getByRole("heading", { name: "No clients yet" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add a client" })).toHaveCount(1);

  const seed = (host, score, daysAgo) =>
    request.post("/__e2e/reports", { data: { ownerEmail: email, score, daysAgo, reportUrl: `https://${host}/` } });
  await seed("steady.example", 80, 5);
  await seed("steady.example", 80, 0);
  await seed("falling.example", 90, 6);
  await seed("falling.example", 70, 3);
  await page.reload();

  const list = page.getByRole("list", { name: "Clients, needing attention first" });
  await expect(list.getByRole("button").first()).toContainText("falling.example");
  await expect(list.getByRole("button").first()).toContainText("−20");

  await list.getByRole("button", { name: /falling\.example/ }).click();
  const panel = page.getByRole("dialog", { name: "falling.example" });
  await expect(panel.getByText("−20 since the audit before")).toBeVisible();
  await expect(panel.getByRole("link", { name: "Latest report" })).toBeVisible();
  await expect(panel.getByLabel("Give a client portal login")).toBeHidden();
  await panel.getByText("Portal logins").click();
  await expect(panel.getByLabel("Give a client portal login")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);

  await page.goto("/beta");
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox", { name: "Jump to a client, site, report or page" }).fill("falling");
  await expect(page.getByRole("option").first()).toContainText("Client · score 70");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "falling.example" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByLabel("More client options").click();
  await page.getByRole("button", { name: "Client emails and sending domain" }).click();
  await expect(page.getByRole("heading", { name: "Client emails" })).toBeVisible();
  await page.getByRole("button", { name: "‹ Clients" }).click();
  await expect(list).toBeVisible();
});

test("the report in the new look leads with the path to a higher score and marks the open problem", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "report-new-look");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();

  await page.goto(`/beta/reports/${id}?look=new`);
  const focal = page.getByRole("region", { name: "Score and what to fix first" });
  await expect(focal.getByRole("heading", { name: /^Score after the first/ })).toBeVisible();
  const path = focal.getByLabel(/^Score \d+ now, about \d+ after these fixes$/);
  const [now, after] = (await path.getAttribute("aria-label")).match(/\d+/g).map(Number);
  expect(after).toBeGreaterThan(now);
  const areas = page.getByRole("complementary", { name: "Where the problems are" });
  const counts = await areas.locator(".rnl-area-count").allInnerTexts();
  const total = counts.reduce((sum, value) => sum + Number(value), 0);
  await expect(page.getByRole("tab", { name: new RegExp(`^To fix ${total}$`) })).toBeVisible();

  const first = page.getByRole("button", { name: /Missing meta description/ });
  await first.click();
  await expect(page.getByRole("dialog", { name: "Missing meta description" })).toBeVisible();
  await expect(page.locator('li.rnl-row[aria-current="true"]')).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.locator("summary", { hasText: "Severity" }).click();
  await page.getByRole("button", { name: /^Critical/ }).click();
  await expect(page.getByRole("tab", { name: /^To fix \d+$/ })).not.toHaveText(`To fix${total}`);
  await page.getByRole("button", { name: "Clear Severity" }).click();
  await expect(page.getByRole("tab", { name: new RegExp(`^To fix ${total}$`) })).toBeVisible();
  await page.getByRole("tab", { name: /^History/ }).click();
  await expect(page.getByText("No history yet")).toBeVisible();
  await page.getByRole("tab", { name: /^Pages/ }).click();
  await expect(page.locator(":root")).toHaveAttribute("data-look", "new");
  await page.screenshot({ path: testInfo.outputPath("report-new-look.png"), fullPage: true });

  await page.goto(`/beta/reports/${id}?look=new&problem=${encodeURIComponent("Missing meta description")}`);
  await expect(page.getByRole("dialog", { name: "Missing meta description" })).toBeVisible();
});

test("the busy report in the new look keeps the list in view and counts history like the top", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "report-busy");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, daysAgo: 14, score: 40, reportUrl: "https://fernway-supply.example/" }
  });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, daysAgo: 7, score: 47, busy: true } });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, busy: true } })).json();

  await page.goto(`/beta/reports/${id}?look=new`);
  const focal = page.getByRole("region", { name: "Score and what to fix first" });
  await expect(focal.getByText(/^8 open problems/)).toBeVisible();
  if (!isMobile) await expect(page.locator("li.rnl-row").first()).toBeInViewport();
  const collections = focal.getByRole("button", { name: /^\/collections 96 pages/ });
  await collections.click();
  await expect(collections).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("tab", { name: /^To fix \d+$/ })).not.toHaveText(/To fix\s*8$/);
  await collections.click();
  await page.locator(".rnl-pill-summary").first().click();
  await expect(page.getByRole("group", { name: "Severity" }).getByRole("button", { name: /^All\s*8$/ })).toBeVisible();
  await page.keyboard.press("Escape");

  await page
    .getByRole("button", { name: /Canonical tag points to the staging site/ })
    .first()
    .click();
  await expect(page.getByText("Same problem on 2 of 96 pages under /collections.")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("tab", { name: /^Pages/ }).click();
  const scores = await page
    .getByRole("table", { name: "Crawled pages" })
    .locator(".page-table-row:not(.page-table-head) .page-table-cell:nth-child(2)")
    .allInnerTexts();
  const numbers = scores.map(Number).filter(Number.isFinite);
  expect(numbers.slice(0, 20)).toEqual([...numbers.slice(0, 20)].sort((a, b) => a - b));
  const pagesPanel = page.getByRole("tabpanel", { name: /^Pages/ });
  await expect(pagesPanel.getByText(/^1–50 of [\d,]+ pages$/)).toBeVisible();
  await pagesPanel.getByRole("button", { name: "Next", exact: true }).click();
  await expect(pagesPanel.getByText(/^51–100 of [\d,]+ pages$/)).toBeVisible();

  await page.getByRole("tab", { name: /^History/ }).click();
  const checks = page.getByRole("table", { name: "Each check of this site, newest first" });
  await expect(checks.getByRole("row")).toHaveCount(4);
  if (isMobile) await expect(checks.getByRole("row").nth(1)).toContainText("8 open");
  else await expect(checks.getByRole("row").nth(1).getByRole("cell").last()).toHaveText("8");
  await checks
    .getByRole("button", { name: /this report|^\d+ \w+/ })
    .last()
    .click();
  await expect(checks.getByRole("heading", { name: /^Fixed|^New/ }).first()).toBeVisible();
});

test("a new account answers how it heard about us once, on Home, and Billing stops asking", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "heard-about");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  const question = page.getByRole("form", { name: "How did you hear about us?" });
  await expect(question).toBeVisible();
  await expect(question.getByRole("button", { name: "Save" })).toBeDisabled();
  await question.getByLabel("How did you hear about us?").selectOption({ label: "Other" });
  await question.getByLabel("Where did you hear about us?").fill("A newsletter");
  await question.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Thanks, that helps us.")).toBeVisible();

  const saved = await page.evaluate(async () => (await fetch("/api/account/heard-about")).json());
  expect(saved.answer).toEqual({ source: "other", other: "A newsletter", on: "signup" });

  await page.goto("/beta/billing");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("form", { name: "How did you hear about us?" })).toHaveCount(0);
});

test("Billing asks the same optional question before checkout, and Skip ends it", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "heard-about-billing");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await page.goto("/beta/billing");
  const question = page.getByRole("form", { name: "How did you hear about us?" });
  await expect(question).toBeVisible();
  await question.getByRole("button", { name: "Skip" }).click();
  await expect(question).toHaveCount(0);
  const saved = await page.evaluate(async () => (await fetch("/api/account/heard-about")).json());
  expect(saved).toMatchObject({ ask: false, answer: { source: "skipped", on: "checkout" } });
});
