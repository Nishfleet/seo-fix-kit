import { expect, test } from "./fixtures.mjs";
import { seed, signIn } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Page} page */
const controlHeights = (page) =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll(
        '.app-main :is(.app-button, .app-button-secondary, .danger-button, .site-remove > .text-button, button[type="submit"]:not(.text-button), input:not([type="checkbox"], [type="radio"], [type="hidden"], [type="range"], [type="file"], [type="color"]), select)'
      )
    ]
      .filter((node) => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden")
      .map((node) => {
        const label = (node.textContent || node.getAttribute("aria-label") || node.id || node.tagName).trim();
        return `${Math.round(node.getBoundingClientRect().height)} ${label.slice(0, 40)}`;
      })
  );

test("phone buttons beside fields share one height: every field and button on a screen is one control high, 40 on a phone and 32 on a desktop", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.slow();
  const email = await signIn(page, request, testInfo, "one-control-height");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "orbitbikes.example" } });
  const height = isMobile ? 40 : 32;
  const screens = [
    ["Reports", "/beta/reports", page.locator(".rl-search input")],
    ["Sites, adding a site", "/beta/sites", page.locator(".sites-add .audit-row > input"), "Add a site"],
    ["Share view", `/beta/reports/${id}#share`, page.getByRole("button", { name: "Create link" })],
    ["Repair board", `/beta/reports/${id}#repair`, page.getByRole("button", { name: "Show 12 more" })],
    ["Settings", "/beta/settings", page.getByRole("button", { name: "Save language and region" })],
    ["Webhooks", "/beta/developers/webhooks", page.getByRole("button", { name: "Add", exact: true })],
    ["Clients", "/beta/agency", page.getByRole("button", { name: "Add a client" })],
    ["Site settings", "/beta/sites/orbitbikes.example#settings", page.getByRole("button", { name: "Remove" })]
  ];
  for (const [
    name,
    path,
    ready,
    open = ""
  ] of /** @type {[string, string, import("@playwright/test").Locator, string?][]} */ (screens)) {
    await page.goto("/beta/help");
    await page.goto(path);
    if (open) await page.getByRole("button", { name: open }).click();
    await expect(ready).toBeVisible();
    const heights = await controlHeights(page);
    expect(heights.length, `${name} has fields and buttons to measure`).toBeGreaterThan(1);
    expect(
      heights.filter((entry) => !entry.startsWith(`${height} `)),
      `${name}: controls that are not ${height} high`
    ).toEqual([]);
  }
});

test("the desktop topbar search is as high as the Help button beside it", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "phones have no topbar");
  await signIn(page, request, testInfo, "topbar-height");
  await page.goto("/beta/reports");
  const search = page.locator(".nl-topbar .nl-search");
  const help = page.locator(".nl-topbar .nl-topbar-actions .nl-icon-button").first();
  await expect(search).toBeVisible();
  await expect(help).toBeVisible();
  const [searchBox, helpBox] = await Promise.all([search.boundingBox(), help.boundingBox()]);
  expect(searchBox?.height).toBe(helpBox?.height);
});
