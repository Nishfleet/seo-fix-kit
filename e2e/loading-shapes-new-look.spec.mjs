import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { holdRequests, settle, shiftSinceStart, startCounting, watchLayoutShifts } from "./layout-shift.mjs";

/** @param {import("@playwright/test").Page} page @param {string | RegExp} url */
async function hold(page, url) {
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await page.route(url, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

const left = (locator) => locator.evaluate((node) => Math.round(node.getBoundingClientRect().left));

test("in the new look the report loads in its own shape, flush with the page edge", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "report-shape");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 70 } })).json();
  const release = await hold(page, `**/api/reports/${id}`);
  await page.goto(`/beta/reports/${id}`);
  const skeleton = page.getByRole("status", { name: "Loading report" });
  await expect(skeleton).toBeVisible();
  await expect(skeleton.locator(".nl-skel-card").first()).toBeVisible();
  await expect(skeleton.locator(".nl-skel-tab")).toHaveCount(4);
  expect(await left(skeleton.locator(".nl-skel-report-title"))).toBe(
    await left(page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Reports" }))
  );
  release();
  await expect(page.getByRole("tab", { name: /To fix/ })).toBeVisible();
  await expect(skeleton).toHaveCount(0);
});

test("in the new look Billing loads as its sections, a heading on the left and lines on the right", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "a phone stacks the sections in one column");
  const email = uniqueEmail(testInfo, "billing-shape");
  await signIn(page, request, email, { look: "new" });
  const release = await hold(page, "**/api/billing/summary");
  await page.goto("/beta/settings/billing");
  const sections = page.locator(".settings-panel > .nl-skel-section");
  await expect(sections.first()).toBeVisible();
  const tabs = page.getByRole("tablist").first();
  await expect(tabs).toBeVisible();
  const head = sections.first().locator(".nl-skel-head");
  const shapeLeft = await left(head);
  release();
  const plan = page.getByRole("heading", { name: /Your plan/ });
  await expect(plan).toBeVisible();
  await expect(sections).toHaveCount(0);
  expect(
    Math.abs(shapeLeft - (await left(plan))),
    "the loading heading sits where the plan's heading draws"
  ).toBeLessThanOrEqual(2);
});

/** @param {import("@playwright/test").Locator} locator */
const edges = (locator) =>
  locator.evaluate((node) => {
    const box = node.getBoundingClientRect();
    return { top: Math.round(box.top), bottom: Math.round(box.bottom), left: Math.round(box.left) };
  });

for (const [view, title] of /** @type {const} */ ([
  ["repair", "Repair board"],
  ["share", "Share and white-label"]
])) {
  test(`in the new look the ${title} view loads in its own shape, its heading and rule where the view puts them`, async ({
    page,
    request,
    browser
  }, testInfo) => {
    const email = uniqueEmail(testInfo, `${view}-shape`);
    await signIn(page, request, email, { look: "new" });
    const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 70 } })).json();
    const context = await browser.newContext({ ...testInfo.project.use, serviceWorkers: "block" });
    await context.addCookies(await page.context().cookies());
    const fresh = await context.newPage();
    await fresh.addInitScript(() => localStorage.setItem("seofixkit-look", "new"));
    await watchLayoutShifts(fresh);
    const release = await holdRequests(fresh, /\/assets\/ReportView-[\w-]+\.js$/);
    await fresh.goto(`/beta/reports/${id}#${view}`);

    const loading = fresh.getByRole("status", { name: `Loading ${title}` });
    await expect(loading.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(
      loading.locator(".nl-skel-card, .nl-skel-tab"),
      "none of the report summary's cards or tabs"
    ).toHaveCount(0);
    await settle(fresh);
    const before = await edges(loading.locator(".nl-skel-view-head"));
    await startCounting(fresh);
    release();
    const heading = fresh.getByRole("heading", { level: 1, name: title });
    await expect(heading).toBeVisible();
    await expect(loading).toHaveCount(0);
    await settle(fresh);
    expect(await edges(fresh.locator(".rr5-view-head")), "the heading block and its rule stay put").toEqual(before);
    expect(
      await shiftSinceStart(fresh, { outside: ".report-tab-panel" }),
      "nothing outside the view's own panel moves when it arrives"
    ).toBe(0);
    await context.close();
  });
}

for (const [name, path, chunk, title] of /** @type {const} */ ([
  ["Settings", "/beta/settings", "BillingPortal", "Settings"],
  ["AI visibility", "/beta/ai-visibility", "AiVisibilityPage", "AI visibility"],
  ["Clients", "/beta/agency", "AgencyPage", "Clients"]
])) {
  test(`in the new look ${name} loads in its own page frame, so its title and the top bar hold still`, async ({
    page,
    request,
    browser
  }, testInfo) => {
    const email = uniqueEmail(testInfo, `${chunk}-frame`);
    await signIn(page, request, email, { look: "new" });
    const context = await browser.newContext({ ...testInfo.project.use, serviceWorkers: "block" });
    await context.addCookies(await page.context().cookies());
    const fresh = await context.newPage();
    await fresh.addInitScript(() => localStorage.setItem("seofixkit-look", "new"));
    await watchLayoutShifts(fresh);
    const release = await holdRequests(fresh, new RegExp(`/assets/${chunk}-[\\w-]+\\.js$`));
    await fresh.goto(path);

    const loading = fresh.getByRole("status", { name: `Loading ${name}` });
    await expect(loading.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await settle(fresh);
    const before = await edges(loading.getByRole("heading", { level: 1 }));
    await startCounting(fresh);
    release();
    await expect(loading).toHaveCount(0);
    const heading = fresh.getByRole("heading", { level: 1, name: title });
    await expect(heading).toBeVisible();
    await settle(fresh);
    expect(await edges(heading), "the title stays where the loading frame drew it").toEqual(before);
    expect(await shiftSinceStart(fresh), "the top bar, sidebar and title don't move when the page arrives").toBe(0);
    await context.close();
  });
}

/** @param {import("@playwright/test").Locator} locator */
const top = (locator) => locator.evaluate((node) => Math.round(node.getBoundingClientRect().top + window.scrollY));

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {boolean} paid */
async function openedBusyReport(page, request, testInfo, paid) {
  const email = uniqueEmail(testInfo, `shape-blocks-${paid}`);
  await signIn(page, request, email, { look: "new" });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" }
    })
  ).json();
  if (paid) await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  return id;
}

for (const paid of [false, true]) {
  test(`in the new look the ${paid ? "paid " : ""}report's loading shape puts its blocks where the report draws them`, async ({
    page,
    request
  }, testInfo) => {
    const id = await openedBusyReport(page, request, testInfo, paid);
    await page.goto(`/beta/reports/${id}?look=new`);
    const tabs = page.getByRole("tablist", { name: "Report sections" });
    const map = page.locator(".rnl-bands");
    await expect(map).toBeVisible();
    await expect(page.getByRole("link", { name: "Download fix files" }).or(page.locator("#fix-pack"))).toBeVisible();
    const drawnMap = await top(map);
    const drawnTabs = await top(tabs);

    const release = await hold(page, `**/api/reports/${id}`);
    await page.reload();
    const skeleton = page.getByRole("status", { name: "Loading report" });
    await expect(skeleton.locator(".nl-skel-map")).toBeVisible();
    await expect(skeleton.locator(".nl-skel-strip")).toHaveCount(paid ? 1 : 0);
    expect(Math.abs((await top(skeleton.locator(".nl-skel-map"))) - drawnMap), "section map").toBeLessThanOrEqual(40);
    expect(Math.abs((await top(skeleton.locator(".nl-skel-tabs"))) - drawnTabs), "tabs").toBeLessThanOrEqual(32);
    release();
  });
}

test("in the new look the Repair board's loading shape overlaps its filters, counts and rows", async ({
  page,
  request
}, testInfo) => {
  const id = await openedBusyReport(page, request, testInfo, true);
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  const board = page.locator("#report-panel-repair .team-repair-panel");
  const firstRow = board.locator(".issue-board-row:not(.issue-board-row-loading)").first();
  await expect(firstRow).toBeVisible();
  await expect(page.getByRole("link", { name: "Download fix files" })).toBeVisible();
  const drawn = [
    await top(board.locator(".repair-filters")),
    await top(board.locator(".team-board-summary")),
    await top(firstRow)
  ];

  const release = await hold(page, `**/api/reports/${id}`);
  await page.reload();
  const skeleton = page.getByRole("status", { name: "Loading Repair board" });
  await expect(skeleton.locator(".nl-skel-board")).toBeVisible();
  const shape = [
    await top(skeleton.locator(".nl-skel-board-filters")),
    await top(skeleton.locator(".nl-skel-board-counts")),
    await top(skeleton.locator(".nl-skel-board-row").first())
  ];
  for (const [index, name] of ["filters", "counts", "first row"].entries())
    expect(Math.abs(shape[index] - drawn[index]), name).toBeLessThanOrEqual(16);
  release();
});

/** @param {import("@playwright/test").Locator} locator */
const box = (locator) =>
  locator.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { top: Math.round(rect.top + window.scrollY), height: Math.round(rect.height) };
  });

/** @param {import("@playwright/test").Locator} shape @param {{ top: number, height: number }} drawn @param {string} name */
async function overlaps(shape, drawn, name) {
  const held = await box(shape);
  expect(Math.abs(held.top - drawn.top), `${name} top`).toBeLessThanOrEqual(4);
  expect(Math.abs(held.height - drawn.height), `${name} height`).toBeLessThanOrEqual(4);
}

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label */
async function agencyAccount(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 70, reportUrl: "https://a.example/" } });
}

test("in the new look Clients holds the places of its buttons, tabs, search and table while the list loads", async ({
  page,
  request
}, testInfo) => {
  await agencyAccount(page, request, testInfo, "clients-blocks");
  await page.goto("/beta/agency?look=new");
  await expect(page.getByRole("table", { name: /^Clients/ })).toBeVisible();
  const loaded = {
    actions: await box(page.locator(".app-page-actions")),
    tabs: await box(page.locator(".agency-tabs")),
    search: await box(page.locator(".agency-page .rl-search")),
    head: await box(page.locator(".agency-nl-clients thead"))
  };
  const release = await hold(page, "**/api/agency/clients*");
  await page.reload();
  const loading = page.locator(".agency-nl-loading");
  await expect(loading).toBeVisible();
  await overlaps(page.locator(".app-page-actions"), loaded.actions, "buttons");
  await overlaps(loading.locator(".agency-tabs"), loaded.tabs, "tabs");
  await overlaps(loading.locator(".nl-skel-search-box"), loaded.search, "search");
  await overlaps(loading.locator("thead"), loaded.head, "table head");
  release();
});

test("in the new look the audit widget loads with its button and preview where they land", async ({
  page,
  request
}, testInfo) => {
  await agencyAccount(page, request, testInfo, "widget-blocks");
  await page.goto("/beta/developers/widget?look=new");
  const card = page.locator(".audit-widget-card");
  await expect(card.getByRole("button", { name: "Get the widget" })).toBeVisible();
  const actions = await box(card.locator(".app-card-actions"));
  const preview = await box(card.locator(".audit-widget-preview"));
  const release = await hold(page, "**/api/widget");
  await page.reload();
  await expect(page.getByRole("status", { name: "Loading your audit widget" })).toBeAttached();
  await overlaps(card.locator(".app-card-actions"), actions, "button");
  await overlaps(card.locator(".audit-widget-preview"), preview, "preview");
  release();
});

test("in the new look Integrations loads as its own rows, mark and text where they land", async ({
  page,
  request
}, testInfo) => {
  await agencyAccount(page, request, testInfo, "integration-blocks");
  await page.goto("/beta/developers/integrations?look=new");
  const rows = page.locator(".integrations-list li");
  await expect(rows.first()).toBeVisible();
  const loaded = [];
  for (const row of await rows.all()) loaded.push(await box(row));
  const release = await hold(page, "**/api/gohighlevel");
  const asked = page.waitForRequest("**/api/gohighlevel");
  await page.reload();
  await asked;
  const loading = page.getByRole("status", { name: "Loading integrations" });
  await expect(loading).toBeVisible();
  await expect(loading.locator("li")).toHaveCount(loaded.length);
  for (const [index, drawn] of loaded.entries())
    await overlaps(loading.locator("li").nth(index), drawn, `row ${index + 1}`);
  release();
});

test("in the new look the Reports tabs stay put when their counts arrive", async ({ page, request }, testInfo) => {
  await agencyAccount(page, request, testInfo, "report-tabs-still");
  const release = await hold(page, "**/api/reports?*");
  const releaseFirst = await hold(page, /\/api\/reports$/);
  await page.goto("/beta/reports?look=new");
  const fixPacks = page.getByRole("tab", { name: /^Fix packs/ });
  await expect(page.getByRole("status", { name: "Loading reports" })).toBeVisible();
  const before = await left(fixPacks);
  release();
  releaseFirst();
  await expect(page.getByRole("status", { name: "Loading reports" })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /^All/ })).toContainText("1");
  expect(await left(fixPacks)).toBe(before);
});

for (const [tab, api, part] of /** @type {const} */ ([
  ["widget", "**/api/agency/widget", ".agency-nl-setting"],
  ["proposals", "**/api/agency/proposals", ".agency-nl-proposals thead"],
  ["prospects", "**/api/agency/prospects", ".agency-nl-prospects thead"]
])) {
  test(`in the new look the Clients ${tab} tab loads as its own shape, under the same tabs`, async ({
    page,
    request
  }, testInfo) => {
    await agencyAccount(page, request, testInfo, `tab-shape-${tab}`);
    if (tab === "proposals")
      await page.route(api, (route) =>
        route.fulfill({
          json: {
            ok: true,
            followUps: 0,
            proposals: [
              {
                id: "p1",
                url: "/p/1",
                title: "Fix proposal",
                items: 3,
                clientName: "Ash",
                price: "$500",
                billing: "once"
              }
            ]
          }
        })
      );
    if (tab === "prospects")
      await page.route(api, (route) =>
        route.fulfill({
          json: {
            ok: true,
            prospects: [
              { id: "s1", host: "ash.example", status: "done", need: 40, score: 70, critical: 1, top: [] },
              { id: "s2", host: "oak.example", status: "done", need: 20, score: 80, critical: 0, top: [] }
            ]
          }
        })
      );
    await page.goto(`/beta/agency?look=new&tab=${tab}`);
    const drawnPart = page.locator(part).first();
    await expect(drawnPart).toBeVisible();
    await expect(page.locator(".nl-ghost")).toHaveCount(0);
    const loaded = { tabs: await box(page.locator(".agency-tabs")), part: await box(drawnPart) };
    await hold(page, "**/api/agency/clients*");
    await page.reload();
    const loading = page.locator(".agency-nl-loading");
    await expect(loading.locator(part).first()).toBeVisible();
    await expect(loading.locator(".agency-nl-clients"), "not the clients table").toHaveCount(0);
    await overlaps(loading.locator(".agency-tabs"), loaded.tabs, "tabs");
    await overlaps(loading.locator(part).first(), loaded.part, part);
  });
}

test("in the new look AI visibility loads with its single-run note where the page draws it", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "ai-note-shape");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 70, reportUrl: "https://orbitbikes.example/" }
  });
  await page.goto("/beta/ai-visibility?look=new");
  await page.getByLabel("Your site").fill("orbitbikes.example");
  await page.getByRole("button", { name: "Start tracking" }).click();
  await expect(async () => {
    await request.post("/__e2e/ai-visibility/tick", { data: { ownerEmail: email } });
    await page.reload();
    await expect(page.locator(".aiv-single-run")).toBeVisible({ timeout: 2000 });
  }).toPass();
  const note = await box(page.locator(".aiv-single-run"));
  const cards = await box(page.locator(".aiv-body .nl-cols").first());

  await hold(page, "**/api/ai-visibility");
  await page.reload();
  const loading = page.getByRole("status", { name: "Loading AI visibility" });
  await expect(loading).toBeVisible();
  await overlaps(loading.locator(".nl-ghost-block"), note, "note");
  expect(Math.abs((await box(loading.locator(".nl-cols"))).top - cards.top), "cards").toBeLessThanOrEqual(4);
});

test("in the new look Insights loads with as many overview tiles as the report has", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "insight-tiles");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" }
    })
  ).json();
  await page.goto(`/beta/reports/${id}?look=new#insights`);
  const overview = page.locator(".nl-insights-overview");
  await expect(overview).toBeVisible({ timeout: 15_000 });
  const tiles = await overview.locator("li").count();
  const drawn = await box(overview);

  await hold(page, `**/api/reports/${id}`);
  await page.reload();
  const loading = page.getByRole("status", { name: "Loading Insights" });
  await expect(loading.locator(".nl-skel-insights-tile")).toHaveCount(tiles);
  await overlaps(loading.locator(".nl-skel-insights-overview"), drawn, "overview");
});

test("in the new look a paid report opened from the list the first time loads with its payment strip", async ({
  page,
  request
}, testInfo) => {
  const id = await openedBusyReport(page, request, testInfo, true);
  await page.goto("/beta/reports?look=new");
  await expect(page.locator(`a[href$="/beta/reports/${id}"]`).first()).toBeVisible();
  const release = await hold(page, `**/api/reports/${id}`);
  await page.goto(`/beta/reports/${id}?look=new`);
  const skeleton = page.getByRole("status", { name: "Loading report" });
  await expect(skeleton.locator(".nl-skel-strip")).toHaveAttribute("data-strip", "paid");
  const held = await top(skeleton.locator(".nl-skel-tabs"));
  release();
  const tabs = page.getByRole("tablist", { name: "Report sections" });
  await expect(page.locator("#fix-pack").or(page.getByRole("link", { name: "Download fix files" }))).toBeVisible();
  expect(Math.abs((await top(tabs)) - held), "tabs").toBeLessThanOrEqual(32);
});

for (const [tab, api, title] of /** @type {const} */ ([
  ["prospects", "**/api/agency/prospects", "No prospects yet"],
  ["proposals", "**/api/agency/proposals", "No proposals yet"]
])) {
  test(`in the new look an empty Clients ${tab} tab loads as its empty state, not a table`, async ({
    page,
    request
  }, testInfo) => {
    await agencyAccount(page, request, testInfo, `empty-${tab}`);
    await page.goto(`/beta/agency?look=new&tab=${tab}`);
    const emptyTitle = page.getByRole("heading", { name: title });
    await expect(emptyTitle).toBeVisible();
    const visual = page.locator(".app-empty-visual");
    await expect(visual.locator("svg .ev-card, svg rect").first()).toBeVisible();
    const drawn = [await box(visual), await box(emptyTitle)];

    for (const held of [api, "**/api/agency/clients*"]) {
      const release = await hold(page, held);
      await page.reload();
      const loading = page.getByRole("status", { name: /^Loading (clients|prospects|proposals)$/ }).first();
      await expect(loading).toBeVisible();
      if (held === api) await expect(page.getByRole("button", { name: "Add a client" })).toBeVisible();
      await expect(page.locator(".agency-page table")).toHaveCount(0);
      await expect(page.locator(".nl-ghost .app-empty-visual")).toBeVisible();
      await expect(page.locator(".nl-ghost .app-empty-visual svg rect").first()).toBeAttached();
      await overlaps(page.locator(".nl-ghost .app-empty-visual"), drawn[0], "drawing");
      await overlaps(page.locator(".nl-ghost .app-empty-title"), drawn[1], "title");
      release();
      await expect(page.locator(".nl-ghost")).toHaveCount(0);
      await page.unroute(held);
    }
  });
}

test("in the new look AI visibility's first-use loading shape overlaps its drawing, fields and button", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "ai-first-shape");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await page.goto("/beta/ai-visibility?look=new");
  await expect(page.getByLabel("Your site")).toBeVisible();
  const parts = [
    ".app-empty-visual",
    ".app-empty-title",
    "#aiv-url",
    "#aiv-competitors",
    "#aiv-focus",
    ".aiv-form button"
  ];
  await expect(page.locator(".app-empty-visual svg rect").first()).toBeVisible();
  const drawn = [];
  for (const part of parts) drawn.push(await box(page.locator(part)));

  await hold(page, "**/api/ai-visibility");
  await page.reload();
  const loading = page.getByRole("status", { name: "Loading AI visibility" });
  await expect(loading.locator(".app-empty-visual svg rect").first()).toBeAttached();
  for (const [index, part] of parts.entries()) {
    await expect(loading.locator(part)).toBeVisible();
    await overlaps(loading.locator(part), drawn[index], part);
  }
});

test("in the new look Integrations loads with only the rows this server offers on a first visit", async ({
  page,
  request
}, testInfo) => {
  await agencyAccount(page, request, testInfo, "integration-first-visit");
  await page.goto("/beta/developers/api-keys?look=new");
  await expect(page.getByRole("heading", { level: 1, name: "Developers" })).toBeVisible();
  const release = await hold(page, "**/api/gohighlevel");
  const asked = page.waitForRequest("**/api/gohighlevel");
  await page.goto("/beta/developers/integrations?look=new");
  await asked;
  const loading = page.getByRole("status", { name: "Loading integrations" });
  await expect(loading.locator("li").first()).toBeVisible();
  const held = [];
  for (const row of await loading.locator("li").all()) held.push(await box(row));
  release();
  const rows = page.locator(".integrations-list li");
  await expect(rows.first()).toBeVisible();
  await expect(rows).toHaveCount(held.length);
  for (const [index, row] of (await rows.all()).entries()) {
    const drawn = await box(row);
    expect(Math.abs(held[index].top - drawn.top), `row ${index + 1} top`).toBeLessThanOrEqual(4);
  }
});

test("in the new look Team loads with its teammate sign-in card drawn", async ({ page, request }, testInfo) => {
  await agencyAccount(page, request, testInfo, "team-sign-in-shape");
  await page.goto("/beta/settings/team?look=new");
  const card = page.locator(".settings-panel > .app-card").filter({ hasText: "Teammate sign-in" });
  await expect(card.getByRole("switch")).toBeVisible();
  await expect(page.getByRole("status", { name: "Loading teammates" })).toHaveCount(0);
  const drawn = [await box(card.locator(".app-card-head")), await box(card.locator(".email-updates-row"))];

  await hold(page, "**/api/account/team-sign-in");
  await page.reload();
  await expect(page.locator('.nl-ghost[aria-label="Loading teammate sign-in"]')).toBeVisible();
  await expect(card.locator(".email-updates-row")).toBeVisible();
  await expect(page.getByRole("status", { name: "Loading teammates" })).toHaveCount(0);
  await overlaps(card.locator(".app-card-head"), drawn[0], "sign-in heading");
  await overlaps(card.locator(".email-updates-row"), drawn[1], "sign-in row");
});

test("in the new look an empty Clients tab never seen here loads as its empty state, not a table", async ({
  page,
  request
}, testInfo) => {
  await agencyAccount(page, request, testInfo, "empty-first-visit");
  for (const tab of ["prospects", "proposals"]) {
    const release = await hold(page, "**/api/agency/clients*");
    await page.goto(`/beta/agency?look=new&tab=${tab}`);
    await expect(page.locator(".agency-nl-loading .nl-ghost .app-empty-visual")).toBeVisible();
    await expect(page.locator(".agency-page table")).toHaveCount(0);
    release();
    await expect(page.locator(".nl-ghost")).toHaveCount(0);
  }
});

test("in the new look AI visibility loads with its header, note and first card where the page draws them", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "ai-head-shape");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 70, reportUrl: "https://orbitbikes.example/" }
  });
  await page.goto("/beta/ai-visibility?look=new");
  await page.getByLabel("Your site").fill("orbitbikes.example");
  await page.getByRole("button", { name: "Start tracking" }).click();
  await expect(page.getByRole("button", { name: "Add questions" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Add questions" })).toBeVisible();
  await expect(async () => {
    await request.post("/__e2e/ai-visibility/tick", { data: { ownerEmail: email } });
    await page.reload();
    await expect(page.locator(".aiv-single-run")).toBeVisible({ timeout: 2000 });
  }).toPass();
  const drawn = {
    lede: await box(page.locator(".aiv-head p")),
    actions: await box(page.locator(".aiv-head-actions")),
    note: await box(page.locator(".aiv-single-run")),
    cards: await box(page.locator(".aiv-body .nl-cols").first())
  };

  await hold(page, "**/api/ai-visibility");
  await page.reload();
  const loading = page.getByRole("status", { name: "Loading AI visibility" });
  await expect(loading).toBeVisible();
  await expect(loading.locator(".nl-cols")).toBeVisible();
  await overlaps(page.locator(".aiv-head p"), drawn.lede, "header line");
  await overlaps(page.locator(".aiv-head-actions"), drawn.actions, "header actions");
  await overlaps(loading.locator(".nl-ghost-block"), drawn.note, "note");
  expect(Math.abs((await box(loading.locator(".nl-cols"))).top - drawn.cards.top), "cards").toBeLessThanOrEqual(8);
});

test("in the new look the lead widget's loading shape has no solid button", async ({ page, request }, testInfo) => {
  await agencyAccount(page, request, testInfo, "widget-ghost-button");
  await hold(page, "**/api/agency/widget");
  await page.goto("/beta/agency?look=new&tab=widget");
  const button = page.locator(".nl-ghost .audit-widget-preview-button");
  await expect(button).toBeVisible();
  const [fill, bar] = await button.evaluate((node) => {
    const probe = document.createElement("span");
    probe.style.background = "var(--surface-strong)";
    node.append(probe);
    const colours = [getComputedStyle(node).backgroundColor, getComputedStyle(probe).backgroundColor];
    probe.remove();
    return colours;
  });
  expect(fill).toBe(bar);
});

/** @param {import("@playwright/test").Locator} locator @returns {Promise<number[][]>} where each match sits and how tall
 * it is */
const places = (locator) =>
  locator.evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return [Math.round(box.top + window.scrollY), Math.round(box.height)];
    })
  );

test("in the new look site Connections loads as the rows it then draws", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "connections-shape");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "connections-shape.example" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, reportUrl: "https://connections-shape.example/" }
  });
  const release = await holdRequests(page, "**/api/callrail");
  await page.goto("/beta/sites/connections-shape.example?look=new#connections");
  const loading = page.locator('.site-connections [aria-label="Loading connections"]');
  await expect(loading.locator("li").first()).toBeVisible();
  await settle(page);
  const shapeHeads = await places(loading.locator("h2"));
  const shapeRows = await places(loading.locator("li"));
  release();
  await expect(loading).toHaveCount(0);
  await settle(page);
  const heads = await places(page.locator(".site-connection-group h2"));
  const rows = await places(page.locator(".site-connection-group li"));
  expect(Math.abs(shapeHeads[0][0] - heads[0][0]), "first group heading").toBeLessThanOrEqual(2);
  expect(Math.abs(shapeRows[0][0] - rows[0][0]), "first row top").toBeLessThanOrEqual(2);
  expect(Math.abs(shapeRows[0][1] - rows[0][1]), "first row height").toBeLessThanOrEqual(2);
});

test("in the new look Settings, Notifications loads as its heading and switch rows", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "notifications-shape"), { look: "new" });
  const release = await holdRequests(page, "**/api/account/email-preferences");
  await page.goto("/beta/settings/notifications?look=new");
  const loading = page.locator("#settings-panel > .nl-skel-section");
  await expect(loading.locator(".email-updates-row").first()).toBeVisible();
  await settle(page);
  const shape = await places(loading.locator("h2, .email-updates-row"));
  release();
  await expect(loading).toHaveCount(0);
  const card = page.locator('#settings-panel > [aria-labelledby="email-updates-title"]');
  await expect(card.locator(".email-updates-row").first()).toBeVisible();
  await settle(page);
  const drawn = await places(card.locator("h2, .email-updates-row"));
  expect(shape.length, "a heading and every row").toBe(drawn.length);
  drawn.forEach(([top, height], index) => {
    expect(Math.abs(shape[index][0] - top), `block ${index} top`).toBeLessThanOrEqual(2);
    expect(Math.abs(shape[index][1] - height), `block ${index} height`).toBeLessThanOrEqual(2);
  });
});

test("in the new look Settings, Security loads at the height its cards then take", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "security-shape"), { look: "new" });
  const release = await holdRequests(page, "**/api/account/security");
  await page.goto("/beta/settings/security?look=new");
  const shape = page.locator("#settings-panel > .nl-skel-section");
  await expect(shape.first().locator(".app-table-row").nth(1)).toBeVisible();
  await expect(shape.nth(1).locator("form")).toBeVisible();
  await settle(page);
  const loading = await places(shape);
  release();
  await expect(shape).toHaveCount(0);
  const cards = page.locator("#settings-panel > .app-card");
  await expect(cards.nth(1).locator("form")).toBeVisible();
  await settle(page);
  const drawn = await places(cards);
  for (const index of [0, 1]) {
    expect(Math.abs(loading[index][0] - drawn[index][0]), `card ${index} top`).toBeLessThanOrEqual(8);
    expect(Math.abs(loading[index][1] - drawn[index][1]), `card ${index} height`).toBeLessThanOrEqual(8);
  }
});

test("in the new look the Clients frame puts its tabs and search where the page does, before the page's code arrives", async ({
  page,
  request,
  browser
}, testInfo) => {
  const email = uniqueEmail(testInfo, "clients-frame-places");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://orbitbikes.example/" } });
  const context = await browser.newContext({ ...testInfo.project.use, serviceWorkers: "block" });
  await context.addCookies(await page.context().cookies());
  const fresh = await context.newPage();
  await fresh.addInitScript(() => localStorage.setItem("seofixkit-look", "new"));
  const release = await holdRequests(fresh, /\/assets\/AgencyPage-[\w-]+\.js$/);
  await fresh.goto("/beta/agency");
  const places = async () => ({
    tabs: await top(fresh.locator("main .agency-tabs")),
    search: await top(fresh.locator("main .nl-skel-search-box, main input[type=search]").first())
  });
  await expect(fresh.locator(".nl-skel-page"), "the frame, not yet the page").toBeVisible();
  await settle(fresh);
  const framed = await places();
  release();
  await expect(fresh.getByRole("table")).toBeVisible();
  await expect(fresh.locator(".nl-skel-search-box")).toHaveCount(0);
  await settle(fresh);
  expect(await places(), "nothing moves when the page takes over from its frame").toEqual(framed);
  await context.close();
});
