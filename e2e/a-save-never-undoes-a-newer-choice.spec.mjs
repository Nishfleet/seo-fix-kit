import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { openTool } from "./insights-tools.mjs";
import * as session from "./support/report-session.mjs";

/** @param {import("@playwright/test").Page} page @param {string | RegExp} url
 * @param {string} method the requests to hold until release is called; the rest pass */
async function hold(page, url, method) {
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  let seen = 0;
  await page.route(url, async (route) => {
    if (route.request().method() !== method) return route.fallback();
    seen += 1;
    await held;
    await route.fallback();
  });
  return { release: () => release(), seen: () => seen };
}

/** @description Keeps a draft as the Worker does, refusing a write built on an older save, and holds its first answer.
 * @param {import("@playwright/test").Page} page @param {RegExp} url */
async function draftServer(page, url) {
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  const state = { stored: null, writes: 0, release: () => release() };
  await page.route(url, async (route) => {
    state.writes += 1;
    const first = state.writes === 1;
    const body = route.request().postDataJSON();
    const stored = state.stored;
    if (stored && body.baseUpdatedAt !== stored.updatedAt)
      return route.fulfill({ status: 409, json: { ok: false, error: "This draft changed.", draft: stored } });
    const updatedAt = `2026-12-18T08:00:0${state.writes}.000Z`;
    state.stored = { title: body.title, body: body.body, updatedAt, by: "owner" };
    if (first) await held;
    return route.fulfill({ json: { ok: true, updatedAt, score: 10, status: "writing" } });
  });
  return state;
}

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 *  @param {import("@playwright/test").TestInfo} testInfo @param {string} name */
async function paidReport(page, request, testInfo, name) {
  const email = uniqueEmail(testInfo, name);
  await signIn(page, request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  return { email, id };
}

/** @param {import("@playwright/test").Page} page @param {string} id */
async function startBrief(page, id) {
  await page.goto(`/beta/reports/${id}`);
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: "Insights" }).click();
  await openTool(page, "Content score");
  const editor = page.getByRole("heading", { name: "Write with a live score" }).locator("..");
  await editor.getByLabel("Search term").fill("kitchen widgets");
  await editor.getByLabel("Competing pages, one per line").fill("https://rival-one.example/");
  await editor.getByRole("button", { name: "Start writing" }).click();
  await expect(editor.getByLabel(/^Draft/)).toBeVisible();
  return editor;
}

test("a second widget area ticked while the first is saving never drops the first", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "widget-ticks");
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await page.request.post("/api/widget", { data: {}, headers: { origin: new URL(page.url()).origin } });
  await page.goto("/beta/agency?tab=widget");
  const speed = page.getByRole("checkbox", { name: "Speed" });
  const security = page.getByRole("checkbox", { name: "Security" });
  await expect(speed).toBeVisible();

  const writes = await hold(page, "**/api/agency/widget", "PUT");
  await speed.click();
  await expect.poll(writes.seen).toBe(1);
  await page.clock.runFor(100);
  await security.click({ force: true });
  writes.release();
  await expect(speed).toBeChecked();
  await expect(speed).not.toHaveAttribute("aria-disabled", "true");
  await security.click();
  await expect(security).toBeChecked();

  await page.reload();
  await expect(speed).toBeChecked();
  await expect(security).toBeChecked();
});

test("a box being saved takes no second tick", async ({ page, request }, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "held-box"));
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  const writes = [];
  await page.route("**/api/account/search-term-sharing", async (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { ok: true, on: false } });
    writes.push(route.request().postDataJSON());
    await held;
    return route.fulfill({ json: { ok: true, on: true } });
  });
  await page.goto("/beta/settings/privacy");
  const box = page.getByRole("checkbox", { name: /search terms anonymously/ });
  await box.click();
  await expect(box).toHaveAttribute("aria-disabled", "true");
  await box.click({ force: true });
  await box.press("Space");
  release();
  await expect(box).toBeChecked();
  expect(writes).toEqual([{ on: true }]);
});

test("the language menu takes no second pick until the first is saved", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "a phone's signed-in pages keep the language menu out of sight");
  await signIn(page, request, uniqueEmail(testInfo, "language-picks"));
  await page.route("**/api/ui-translations", (route) => route.fulfill({ json: { languages: ["de", "fr"] } }));
  for (const language of ["de", "fr"]) {
    await page.route(`**/i18n/${language}.json`, (route) => route.fulfill({ json: {} }));
    await page.route(`**/api/ui-translations/${language}`, (route) =>
      route.fulfill({ json: { language, dictionary: { Home: "Start" } } })
    );
  }
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  const asked = [];
  await page.route("**/api/account/email-language", async (route) => {
    const { language } = route.request().postDataJSON();
    asked.push(language);
    await held;
    await route.fulfill({ json: { ok: true, language } });
  });
  await page.goto("/beta");
  const menu = page.getByRole("combobox", { name: /^Language/ }).first();
  await menu.selectOption("de");
  await expect.poll(() => asked).toEqual(["de"]);
  await menu.press("f");
  release();
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(menu).not.toHaveAttribute("aria-disabled", "true");
  expect(asked).toEqual(["de"]);

  await menu.selectOption("fr");
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
});

test("typing on while a brief draft saves is never reported as someone else's change", async ({
  page,
  request
}, testInfo) => {
  const { id } = await paidReport(page, request, testInfo, "brief-autosave");
  const server = await draftServer(page, /\/content-briefs\/[^/]+\/draft$/);
  const editor = await startBrief(page, id);
  const draft = editor.getByLabel(/^Draft/);
  await draft.fill("First sentence.");
  await expect.poll(() => server.writes).toBe(1);
  await draft.fill("First sentence. Second sentence.");
  await page.clock.runFor(3_000);
  server.release();
  await expect.poll(() => server.stored?.body).toBe("First sentence. Second sentence.");
  await expect(editor.getByText(/Saved \d/)).toBeVisible();
  await expect(editor.getByRole("button", { name: "Keep mine" })).toHaveCount(0);
  await expect(draft).toHaveValue("First sentence. Second sentence.");
});

test("typing on while a shared brief saves is never reported as someone else's change", async ({ page }) => {
  const token = "cd".repeat(20);
  await page.route(new RegExp(`/api/brief-shares/${token}/drafts$`), (route) =>
    route.fulfill({ json: { ok: true, versions: [] } })
  );
  await page.route(new RegExp(`/api/brief-shares/${token}$`), (route) =>
    route.fulfill({ json: { ok: true, mode: "edit", status: "writing", brief: BRIEF, draft: null } })
  );
  const server = await draftServer(page, new RegExp(`/api/brief-shares/${token}/draft$`));
  await page.goto(`/beta/brief/${token}`);
  const draft = page.getByLabel(/^Draft/);
  await draft.fill("First sentence.");
  await expect.poll(() => server.writes).toBe(1);
  await draft.fill("First sentence. Second sentence.");
  await page.clock.runFor(3_000);
  server.release();
  await expect.poll(() => server.stored?.body).toBe("First sentence. Second sentence.");
  await expect(page.getByRole("button", { name: "Keep mine" })).toHaveCount(0);
});

test("a brief's status menu stays held until the list shows what was picked", async ({ page, request }, testInfo) => {
  const { id } = await paidReport(page, request, testInfo, "brief-status");
  let entry = { id: "a".repeat(20), keyword: "kitchen widgets", status: "writing", score: null, updatedAt: "" };
  let holdReads = false;
  let writes = 0;
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route(/\/content-briefs$/, async (route) => {
    if (holdReads) await held;
    await route.fulfill({ json: { ok: true, briefs: [entry] } });
  });
  await page.route(/\/content-briefs\/a{20}$/, (route) => {
    writes += 1;
    entry = { ...entry, status: route.request().postDataJSON().status };
    holdReads = true;
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto(`/beta/reports/${id}`);
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: "Insights" }).click();
  await openTool(page, "Content score");
  const status = page.getByRole("combobox", { name: "Status of kitchen widgets" });
  const saved = page.waitForResponse((response) => response.request().method() === "PATCH");
  await status.selectOption("done");
  await saved;
  await expect(status).toHaveAttribute("aria-disabled", "true");
  await status.press("p");
  expect(writes).toBe(1);
  release();
  await expect(status).toHaveValue("done");
  await expect(status).not.toHaveAttribute("aria-disabled", "true");
});

test("a WordPress setting box stays held until the site's saved settings are back", async ({
  page,
  request
}, testInfo) => {
  const email = await session.signIn(page, request, testInfo, "wp-setting");
  const site = `https://${email
    .split("@")[0]
    .replace(/[^a-z0-9-]/g, "-")
    .slice(-50)}.wp.example`;
  const id = await session.seed(request, {
    ownerEmail: email,
    reportUrl: `${site}/`,
    pages: [{ url: `${site}/`, static: { generator: "WordPress 6.5.2" } }]
  });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id, siteUrl: `${site}/` } });
  await page.route(`${site}/wp-admin/authorize-application.php*`, (route) => {
    const success = new URL(new URL(route.request().url()).searchParams.get("success_url"));
    success.searchParams.set("site_url", site);
    success.searchParams.set("user_login", "editor");
    success.searchParams.set("password", "abcd efgh ijkl");
    return route.fulfill({
      status: 302,
      headers: { location: new URL(success.pathname + success.search, page.url()).href }
    });
  });
  let autoRedirects = false;
  let holdReads = false;
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route(/\/wordpress-site\?/, async (route) => {
    if (holdReads) await held;
    await route.fulfill({
      json: { ok: true, autoRedirects, notFound: [], redirects: [], siteSchema: "", siteSchemaDraft: "" }
    });
  });
  await page.route(/\/wordpress-site\/settings$/, (route) => {
    autoRedirects = route.request().postDataJSON().autoRedirects;
    holdReads = true;
    return route.fulfill({ json: { ok: true, autoRedirects } });
  });
  await page.goto(`/beta/reports/${id}?look=new`);
  await session.reportMenu(page, "Repair board");
  const panel = page.getByRole("region", { name: "Apply fixes in your CMS" });
  await panel.getByRole("button", { name: "Connect WordPress" }).click();
  await page.waitForURL(/[?&]cms=wordpress/);
  await panel.getByText(/Broken addresses and site schema/).click();
  const box = panel.getByRole("checkbox", { name: /Redirect the old address/ });
  await box.click();
  await expect(
    page.getByRole("region", { name: /Notifications/ }).getByText(/now redirect automatically/)
  ).toBeVisible();
  await expect(box).toHaveAttribute("aria-disabled", "true");
  release();
  await expect(box).toBeChecked();
  await expect(box).not.toHaveAttribute("aria-disabled", "true");
});

test("the CallRail account menu takes no second pick while the first is being checked", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "callrail-account");
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "calls.example" } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://calls.example/" } });
  const accounts = [
    { id: "one", name: "First account" },
    { id: "two", name: "Second account" }
  ];
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  const checked = [];
  await page.route("**/api/callrail", (route) =>
    route.fulfill({ json: { ok: true, connected: false, available: true, paid: true, connection: null } })
  );
  await page.route("**/api/callrail/check", async (route) => {
    const { accountId } = route.request().postDataJSON();
    checked.push(accountId);
    if (accountId === "one") await held;
    const companies = ["north", "south"].map((side) => ({ id: `${accountId}-${side}`, name: `${accountId} ${side}` }));
    await route.fulfill({ json: { ok: true, accounts, accountId, companies } });
  });
  await page.goto("/beta/sites/calls.example#connections");
  await page.getByRole("button", { name: /CallRail/ }).click();
  await page.getByLabel("CallRail API key").fill("key-123");
  await page.getByRole("button", { name: "Check key" }).click();
  const menu = page.getByRole("combobox", { name: /^Account/ });
  await menu.selectOption("one");
  await expect.poll(() => checked.length).toBe(2);
  await menu.press("s");
  release();
  await expect(menu).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("combobox", { name: /^Company/ })).toBeVisible();
  await expect(menu).toHaveValue("one");
  await expect(page.getByRole("combobox", { name: /^Company/ }).locator("option")).toHaveText([
    "All companies",
    "one north",
    "one south"
  ]);
  expect(checked).toEqual(["", "one"]);
});

const BRIEF = {
  keyword: "trail running shoes",
  market: "US",
  site: "shop.example",
  checkedAt: "2026-12-18T08:00:00.000Z",
  source: "pasted",
  benchmark: {
    keyword: "trail running shoes",
    needed: 2,
    wordCount: 475,
    headings: 4,
    questions: 0,
    images: 0,
    competitors: [],
    terms: [],
    sections: [],
    schema: [],
    overview: false,
    facts: []
  },
  plan: null,
  notes: "",
  targetWords: null
};
