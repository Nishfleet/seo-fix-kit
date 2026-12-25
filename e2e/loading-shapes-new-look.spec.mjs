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
  expect(await left(skeleton.locator(".nl-skel-title"))).toBe(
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
