import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Page} page @param {string} url the write to hold until release is called */
async function hold(page, url) {
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  let writes = 0;
  await page.route(url, async (route) => {
    if (route.request().method() === "GET") return route.fallback();
    writes += 1;
    await held;
    await route.fallback();
  });
  return { release: () => release(), writes: () => writes };
}

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 *  @param {import("@playwright/test").TestInfo} testInfo @param {string} name */
async function agency(page, request, testInfo, name) {
  const email = uniqueEmail(testInfo, name);
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  return email;
}

test("the widget switch and area boxes keep focus while saving and take one press", async ({
  page,
  request
}, testInfo) => {
  await agency(page, request, testInfo, "busy-widget");
  await page.goto("/beta/agency?look=new&tab=widget");
  const preview = page.getByRole("figure", { name: "What visitors see" });
  await expect(preview).toContainText("biggest problems from any area");

  const areas = await hold(page, "**/api/agency/widget");
  const speed = page.getByRole("checkbox", { name: "Speed" });
  await speed.focus();
  await page.keyboard.press("Space");
  await expect(speed).toBeDisabled();
  await expect(speed).toBeFocused();
  await page.keyboard.press("Space");
  await expect(speed).not.toBeChecked();
  await expect.poll(areas.writes).toBe(1);
  areas.release();
  await expect(speed).toBeChecked();
  await expect(speed).toBeFocused();
  await expect(preview).toContainText("top problems in Speed.");
  expect(areas.writes()).toBe(1);

  const power = await hold(page, "**/api/widget");
  const switcher = page.getByRole("switch", { name: "Widget" });
  await switcher.focus();
  await page.keyboard.press("Enter");
  await expect(switcher).toBeDisabled();
  await expect(switcher).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(power.writes).toBe(1);
  power.release();
  await expect(switcher).toHaveAttribute("aria-checked", "true");
  await expect(switcher).toBeFocused();
  expect(power.writes()).toBe(1);
});

test("checking the first list of prospects lands focus on Check a list", async ({ page, request }, testInfo) => {
  await agency(page, request, testInfo, "busy-prospects");
  await page.goto("/beta/agency?look=new&tab=prospects");
  await page.locator(".app-empty-state").getByRole("button", { name: "Check a list" }).click();
  const panel = page.getByRole("dialog", { name: "Check a list" });
  await panel.getByRole("button", { name: "Check these sites" }).click();
  await expect(panel.getByText("Add at least one website.")).toBeVisible();

  await panel.getByRole("button", { name: "Find local businesses to pitch" }).click();
  await expect(panel.getByRole("group", { name: "Find businesses to pitch" })).toBeFocused();

  await panel.getByLabel("Websites, one per line").fill("one.example");
  const check = await hold(page, "**/api/agency/prospects");
  const submit = panel.getByRole("button", { name: /Check these sites|Starting…/ });
  await submit.focus();
  await page.keyboard.press("Enter");
  await expect(submit).toBeDisabled();
  await expect(submit).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(check.writes).toBe(1);
  check.release();
  await expect(panel).toHaveCount(0);
  expect(check.writes()).toBe(1);
  await expect(page.getByRole("button", { name: "Check a list" })).toBeFocused();
});

test("getting the score badge keeps focus, then moves it to the badge", async ({ page, request }, testInfo) => {
  const email = await agency(page, request, testInfo, "busy-badge");
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await request.post("/__e2e/site", { data: { ownerEmail: email } });
  await page.goto(`/beta/reports/${id}?look=new#share`);
  await page.getByRole("button", { name: /Score badge/ }).click();
  const get = page.getByRole("button", { name: /Get my score badge|Turning on…/ });
  await expect(get).toBeEnabled();
  const write = await hold(page, "**/api/**badge**");
  await get.focus();
  await page.keyboard.press("Enter");
  await expect(get).toBeDisabled();
  await expect(get).toBeFocused();
  write.release();
  await expect(page.getByRole("link", { name: "Your SEO Fix Kit score badge" })).toBeFocused();
});

test("an assistant starter keeps focus while it thinks, then moves it to the answer @old-look", async ({
  page,
  request
}, testInfo) => {
  const email = await agency(page, request, testInfo, "busy-assistant");
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route("**/assistant**", async (route) => {
    if (route.request().method() === "GET") return route.fallback();
    await held;
    await route.fulfill({ json: { ok: true, answer: "Start with the titles.", findings: [] } });
  });
  await page.goto(`/beta/reports/${id}?look=old`);
  const panel = page.getByRole("region", { name: "Questions about your audit, answered from its findings" });
  const starter = panel.getByRole("group", { name: "Suggested questions" }).getByRole("button").first();
  await starter.focus();
  await page.keyboard.press("Enter");
  await expect(starter).toBeDisabled();
  await expect(starter).toBeFocused();
  release();
  await expect(panel.locator(".cms-edge").filter({ hasText: "Start with the titles." })).toBeFocused();
});

test.describe("when a list fails to load", () => {
  test.use({ allowFailedRequests: true });

  test("a prospects list that fails to load does not also claim there are none", async ({
    page,
    request,
    context
  }, testInfo) => {
    await agency(page, request, testInfo, "prospects-error");
    await context.route("**/api/agency/prospects", (route) =>
      route.fulfill({ status: 400, json: { error: "That didn’t load." } })
    );
    await page.goto("/beta/agency?look=new&tab=prospects");
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(page.getByText("No prospects yet")).toHaveCount(0);
  });
});
