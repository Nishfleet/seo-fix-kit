import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { trackedSite } from "./support/ai-visibility-site.mjs";

/** @param {import("@playwright/test").Locator} locator */
const top = (locator) => locator.evaluate((node) => node.getBoundingClientRect().y);

for (const [length, keep] of /** @type {const} */ ([
  ["one engine", 1],
  ["every engine", Infinity]
])) {
  test(`the first-use page loads in its own shape, not as a dashboard, when the intro names ${length}`, async ({
    page,
    request
  }, testInfo) => {
    const email = uniqueEmail(testInfo, `aiv-first-use-${length.replace(" ", "-")}`);
    await signIn(page, request, email, { look: "new" });
    await request.post("/__e2e/ai-visibility/subscribe", { data: { ownerEmail: email } });
    let release = () => {};
    const held = new Promise((resolve) => (release = resolve));
    await page.route("**/api/ai-visibility", async (route) => {
      await held;
      const response = await route.fetch();
      const json = await response.json();
      const engines = json.engines.map((engine) => ({ ...engine, on: true, optIn: false })).slice(0, keep);
      await route.fulfill({ response, json: { ...json, engines } });
    });
    await page.goto("/beta/ai-visibility");
    const loading = page.getByRole("status", { name: "Loading AI visibility" });
    await expect(loading).toBeVisible();
    await expect(loading.locator(".aiv-nl-loading-card"), "no dashboard cards").toHaveCount(0);
    await expect(
      loading.locator('.app-empty-art[data-kind="answers"]'),
      "the drawing itself has arrived"
    ).toBeAttached();
    const before = {
      art: await top(loading.locator(".app-empty-art")),
      title: await top(loading.locator(".app-empty-title"))
    };
    release();
    const empty = page.locator('.app-empty-state[data-size="page"]').filter({ hasText: "Track a site" });
    await expect(empty.locator('.app-empty-art[data-kind="answers"]')).toBeVisible();
    await expect(loading).toHaveCount(0);
    const art = await top(empty.locator(".app-empty-art"));
    const title = await top(empty.getByRole("heading", { level: 2 }));
    expect(Math.abs(art - before.art), `drawing: loading at ${before.art}, drawn at ${art}`).toBeLessThanOrEqual(8);
    expect(Math.abs(title - before.title), `title: loading at ${before.title}, drawn at ${title}`).toBeLessThanOrEqual(
      8
    );
  });
}

test("the first-use loading shape blocks in the drawing and every line of the intro", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "aiv-first-use-ghost");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/ai-visibility/subscribe", { data: { ownerEmail: email } });
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await page.route("**/api/ai-visibility", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/beta/ai-visibility");
  const loading = page.getByRole("status", { name: "Loading AI visibility" });
  await expect(loading.locator(".app-empty-art")).toBeAttached();
  const painted = await loading.locator(".app-empty-visual").evaluate((node) => getComputedStyle(node).backgroundColor);
  expect(painted, "the drawing's place is a block").not.toBe("rgba(0, 0, 0, 0)");
  const intro = page.locator(".aiv-nl-loading-lede");
  const before = await intro.evaluate((node) => node.parentElement.getBoundingClientRect().height);
  release();
  const lede = page.getByText(/See how often .+ name your brand/);
  await expect(loading).toHaveCount(0);
  await expect(lede).toBeVisible();
  const after = await lede.evaluate((node) => node.getBoundingClientRect().height);
  expect(Math.abs(after - before), `intro: loading ${before}, drawn ${after}`).toBeLessThanOrEqual(2);
});

test.describe("while the page's code is still loading", () => {
  test.use({ serviceWorkers: "block" });

  test("a first-use account sees the Track a site form blocked in where it will be drawn", async ({
    page,
    request
  }, testInfo) => {
    const email = uniqueEmail(testInfo, "aiv-first-use-code");
    await signIn(page, request, email, { look: "new" });
    await request.post("/__e2e/ai-visibility/subscribe", { data: { ownerEmail: email } });
    let release = () => {};
    const held = new Promise((resolve) => (release = resolve));
    await page.route(/\/assets\/AiVisibilityPage-[\w-]+\.js$/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/beta/ai-visibility?look=new");
    const loading = page.getByRole("status", { name: "Loading AI visibility" });
    await expect(loading.locator(".nl-skel-track-input")).toHaveCount(3);
    await expect(loading.locator(".nl-skel-card"), "no dashboard cards").toHaveCount(0);
    const before = {
      drawing: await top(loading.locator(".nl-skel-track-art")),
      title: await top(loading.locator(".nl-skel-track-title")),
      field: await top(loading.locator(".nl-skel-track-input").first()),
      button: await top(loading.locator(".nl-skel-track-button"))
    };
    release();
    const drawn = {
      drawing: page.locator(".app-empty-visual"),
      title: page.getByRole("heading", { level: 2, name: /Track a site/ }),
      field: page.getByLabel("Your site"),
      button: page.getByRole("button", { name: "Start tracking" })
    };
    await expect(drawn.field).toBeVisible();
    await expect(loading).toHaveCount(0);
    for (const [part, locator] of Object.entries(drawn))
      await expect
        .poll(async () => Math.abs((await top(locator)) - before[part]), { message: part })
        .toBeLessThanOrEqual(8);
  });
});

test("switching the tracked site leaves focus on that site's button, not the page", async ({
  page,
  request
}, testInfo) => {
  const email = await trackedSite(page, request, testInfo, "aiv-switch-focus", { host: "first-focus.example" });
  await page.goto("/beta/ai-visibility?look=new&view=add");
  const add = page.getByRole("dialog", { name: "Track another site" });
  await add.getByLabel("Your site").fill("second-focus.example");
  await add.getByRole("button", { name: "Start tracking" }).click();
  const sites = page.getByRole("navigation", { name: "Tracked sites" });
  await expect(sites.getByRole("button", { name: "second-focus.example" })).toBeVisible();
  for (let tick = 0; tick < 4; tick += 1)
    await request.post("/__e2e/ai-visibility/tick", { data: { ownerEmail: email } });
  await page.goto("/beta/ai-visibility?look=new");
  await page.getByRole("tablist", { name: "Filter questions" }).getByRole("tab").nth(1).click();
  for (const host of ["second-focus.example", "first-focus.example"]) {
    const button = sites.getByRole("button", { name: host });
    await button.press("Enter");
    await expect(button).toHaveAttribute("aria-current", "page");
    await expect(button).toBeFocused();
  }
});
