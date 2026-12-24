import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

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
  const head = sections.first().locator(".nl-skel-head");
  const tabs = page.getByRole("tablist").first();
  expect(Math.abs((await left(head)) - (await left(tabs)))).toBeLessThanOrEqual(2);
  release();
  await expect(page.getByRole("heading", { name: /Your plan/ })).toBeVisible();
  await expect(sections).toHaveCount(0);
});
