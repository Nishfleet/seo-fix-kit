import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { holdRequests, settle, shiftSinceStart, watchLayoutShifts } from "./layout-shift.mjs";

/** @param {import("@playwright/test").Locator} locator */
const top = (locator) => locator.evaluate((node) => Math.round(node.getBoundingClientRect().top));

/** @param {import("@playwright/test").Page} page */
const rowStatesFilled = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".share-nl-row-state")].every((node) => node.textContent.trim().length > 0)
  );

/** @param {import("@playwright/test").TestInfo} testInfo @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").Page} page @param {import("@playwright/test").Browser} browser
 */
async function coldShareView(testInfo, request, page, browser, name) {
  const email = uniqueEmail(testInfo, name);
  await signIn(page, request, email, { look: "new" });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 70 } })).json();
  const context = await browser.newContext({ ...testInfo.project.use, serviceWorkers: "block" });
  await context.addCookies(await page.context().cookies());
  const fresh = await context.newPage();
  await fresh.addInitScript(() => localStorage.setItem("seofixkit-look", "new"));
  await watchLayoutShifts(fresh);
  return { context, fresh, path: `/beta/reports/${id}#share` };
}

test("in the new look the Share view draws its send form and sharing list once, so nothing in it moves as it loads", async ({
  page,
  request,
  browser
}, testInfo) => {
  const { context, fresh, path } = await coldShareView(testInfo, request, page, browser, "share-once");
  await fresh.addInitScript(() => {
    window.__formTops = [];
    const watch = () => {
      const form = document.querySelector(".share-nl-send-form");
      if (form) window.__formTops.push(Math.round(form.getBoundingClientRect().top + window.scrollY));
      window.requestAnimationFrame(watch);
    };
    window.requestAnimationFrame(watch);
  });
  await fresh.goto(path);
  await expect(fresh.getByRole("button", { name: "Create link" })).toBeVisible();
  await expect(fresh.getByRole("heading", { name: "More ways to share" })).toBeVisible();
  await expect.poll(() => rowStatesFilled(fresh)).toBe(true);
  await settle(fresh);
  const tops = await fresh.evaluate(() => window.__formTops);
  expect(new Set(tops).size, `send form tops while loading: ${[...new Set(tops)].join(", ")}`).toBe(1);
  expect(await shiftSinceStart(fresh), "nothing moves while the Share view loads").toBe(0);
  await context.close();
});

test("in the new look the Share view loads as its send form and sharing list, each where the view draws it", async ({
  page,
  request,
  browser
}, testInfo) => {
  const { context, fresh, path } = await coldShareView(testInfo, request, page, browser, "share-shape");
  const release = await holdRequests(fresh, /\/assets\/ReportView-[\w-]+\.js$/);
  await fresh.goto(path);
  const loading = fresh.getByRole("status", { name: "Loading Share and white-label" });
  await expect(loading.locator(".nl-skel-share")).toBeVisible();
  await expect(loading.locator(".nl-skel-row"), "none of the generic table rows").toHaveCount(0);
  await settle(fresh);
  const shape = {
    field: await top(loading.locator(".nl-skel-share-field")),
    list: await top(loading.locator(".nl-skel-share-list")),
    more: await top(loading.locator(".nl-skel-share-more"))
  };
  release();
  await expect(fresh.getByRole("button", { name: "Create link" })).toBeVisible();
  await expect(loading).toHaveCount(0);
  await settle(fresh);
  const view = {
    field: await top(fresh.locator(".share-nl-send-form")),
    list: await top(fresh.locator(".share-nl .client-share-list")),
    more: await top(fresh.locator(".share-nl-more"))
  };
  for (const key of /** @type {const} */ (["field", "list", "more"]))
    expect(
      Math.abs(view[key] - shape[key]),
      `${key}: loading at ${shape[key]}, drawn at ${view[key]}`
    ).toBeLessThanOrEqual(2);
  await context.close();
});

test("in the new look the Share view keeps one loading shape from the report request until the view's code arrives", async ({
  page,
  request,
  browser
}, testInfo) => {
  const { context, fresh, path } = await coldShareView(testInfo, request, page, browser, "share-one-shape");
  const releaseView = await holdRequests(fresh, /\/assets\/ReportView-[\w-]+\.js$/);
  const releaseReport = await holdRequests(fresh, /\/api\/reports\/[\w-]+$/);
  await fresh.goto(path);
  const loading = fresh.getByRole("status", { name: "Loading Share and white-label" });
  await expect(loading.locator(".nl-skel-share")).toBeVisible();
  const shape = await loading.elementHandle();
  releaseReport();
  await expect(fresh.getByRole("navigation", { name: "Breadcrumb" })).toContainText("acme-widgets.example");
  expect(
    await shape.evaluate((node) => node.isConnected),
    "the loading shape drawn while the report loads is the one still shown while the view's code loads"
  ).toBe(true);
  await expect(loading.locator(".nl-skel-share")).toBeVisible();
  releaseView();
  await expect(fresh.getByRole("button", { name: "Create link" })).toBeVisible();
  await context.close();
});

test("on a 390px phone the Share view's loading shape wraps its lede like the view, so More ways to share starts where it will draw", async ({
  page,
  request,
  browser,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "the width is set here, so the phone project is enough");
  const { context, fresh, path } = await coldShareView(testInfo, request, page, browser, "share-shape-phone");
  await fresh.setViewportSize({ width: 390, height: 844 });
  const release = await holdRequests(fresh, /\/assets\/ReportView-[\w-]+\.js$/);
  await fresh.goto(path);
  const loading = fresh.getByRole("status", { name: "Loading Share and white-label" });
  await expect(loading.locator(".nl-skel-share")).toBeVisible();
  await settle(fresh);
  const shape = {
    field: await top(loading.locator(".nl-skel-share-field")),
    more: await top(loading.locator(".nl-skel-share-more"))
  };
  release();
  await expect(fresh.getByRole("button", { name: "Create link" })).toBeVisible();
  await expect(loading).toHaveCount(0);
  await settle(fresh);
  const view = {
    field: await top(fresh.locator(".share-nl-send-form")),
    more: await top(fresh.locator(".share-nl-more"))
  };
  for (const key of /** @type {const} */ (["field", "more"]))
    expect(
      Math.abs(view[key] - shape[key]),
      `${key}: loading at ${shape[key]}, drawn at ${view[key]}`
    ).toBeLessThanOrEqual(2);
  await context.close();
});
