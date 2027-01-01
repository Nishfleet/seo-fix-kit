import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { trackedSite } from "./support/ai-visibility-site.mjs";

const more = (page) => page.getByRole("button", { name: "More actions" });
const item = (page, name) => page.getByRole("menuitem", { name });
const toasted = (page, text) => expect(page.locator(".toast").filter({ hasText: text })).toBeVisible();

async function pick(page, name) {
  await more(page).press("Enter");
  await item(page, name).press("Enter");
}

async function account(page, request, testInfo, tag) {
  test.slow();
  const email = uniqueEmail(testInfo, tag);
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/ai-visibility/subscribe", { data: { ownerEmail: email } });
  await page.goto("/beta/ai-visibility?look=new");
  return email;
}

async function track(page, host, competitors = "") {
  await page.getByLabel("Your site").fill(host);
  if (competitors) await page.getByLabel(/Competitors/).fill(competitors);
  await page.getByRole("button", { name: "Start tracking" }).press("Enter");
}

test("AI visibility's More menu answers each action with a toast and keeps focus on its button", async ({
  page,
  request
}, testInfo) => {
  const native = [];
  page.on("dialog", (dialog) => {
    native.push(dialog.message());
    return dialog.dismiss();
  });
  await account(page, request, testInfo, "aiv-menu-answers");
  await track(page, "quiet-one.example");
  await toasted(page, "quiet-one.example added. The first check is queued.");

  await pick(page, "Pause weekly checks");
  await toasted(page, "Weekly checks paused for quiet-one.example.");
  await expect(more(page)).toBeFocused();
  await expect(page.getByRole("heading", { name: "Weekly checks are paused for quiet-one.example" })).toBeVisible();

  await pick(page, "Resume weekly checks");
  await toasted(page, "Weekly checks resumed for quiet-one.example.");
  await expect(more(page)).toBeFocused();

  await pick(page, "Pause weekly checks");
  await page.getByRole("button", { name: "Resume weekly checks" }).press("Enter");
  await expect(page.getByRole("button", { name: "Edit questions" })).toBeFocused();

  await pick(page, "Track another site");
  await expect(page.getByRole("dialog", { name: "Track another site" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(more(page)).toBeFocused();

  await pick(page, "Stop tracking this site");
  await expect(item(page, "Stop tracking quiet-one.example and delete its history")).toBeFocused();
  await item(page, "Cancel").press("Enter");
  await expect(item(page, "Stop tracking this site")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(more(page)).toBeFocused();

  await page.getByRole("button", { name: "Add questions" }).press("Enter");
  const settings = page.getByRole("dialog", { name: "Questions and settings" });
  await settings.getByRole("button", { name: "Save" }).press("Enter");
  await expect(settings).toBeHidden();
  await toasted(page, "Questions and settings saved.");
  expect(native, "no browser dialog is used").toEqual([]);
});

test("stopping an AI visibility site says so and drops it from the address", async ({ page, request }, testInfo) => {
  await account(page, request, testInfo, "aiv-stop-address");
  await track(page, "kept-site.example");
  await pick(page, "Track another site");
  const add = page.getByRole("dialog", { name: "Track another site" });
  await add.getByLabel("Your site").fill("gone-site.example");
  await add.getByRole("button", { name: "Start tracking" }).press("Enter");
  await expect(page).toHaveURL(/site=gone-site\.example/);

  await pick(page, "Stop tracking this site");
  await item(page, "Stop tracking gone-site.example and delete its history").press("Enter");
  await toasted(page, "gone-site.example removed.");
  await expect(page).not.toHaveURL(/site=/);
  await expect(page.getByText(/^kept-site\.example · /)).toBeVisible();

  await page.goBack();
  await expect(page.getByText(/^kept-site\.example · /)).toBeVisible();
  await expect(page).not.toHaveURL(/gone-site/);

  await page.goto("/beta/ai-visibility?look=new&site=never-tracked.example");
  await expect(page.getByText(/^kept-site\.example · /)).toBeVisible();
  await expect(page).not.toHaveURL(/site=/);
});

test("a site waiting for its first AI visibility check is named, lists its questions and fills in by itself", async ({
  page,
  request
}, testInfo) => {
  const email = await account(page, request, testInfo, "aiv-waiting-names");
  await track(page, "a-rather-long-name-for-a-waiting-site.example");
  const title = page.getByRole("heading", {
    name: "Waiting for the first check of a-rather-long-name-for-a-waiting-site.example"
  });
  await expect(title).toBeVisible();
  const box = await title.boundingBox();
  expect(box.x + box.width, "the long name stays on the screen").toBeLessThanOrEqual(page.viewportSize().width);
  await expect(page.getByText(/with no competitors yet\./)).toBeVisible();
  await expect(page.getByText(/against 0 competitors/)).toHaveCount(0);
  const queued = page.getByRole("table", { name: "Questions waiting for the first check" });
  await expect(queued.getByRole("columnheader", { name: "ChatGPT" })).toBeVisible();
  await expect(queued.getByRole("row").nth(1)).toContainText("Waiting");
  expect((await queued.boundingBox()).width, "the questions fit the screen").toBeLessThanOrEqual(
    page.viewportSize().width
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );

  for (let tick = 0; tick < 4; tick += 1)
    await request.post("/__e2e/ai-visibility/tick", { data: { ownerEmail: email } });
  await expect(page.getByRole("table", { name: "Each question, per engine" })).toBeVisible({ timeout: 20_000 });
});

test("Check now on AI visibility shows the check as queued until it runs", async ({ page, request }, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-check-now");
  let queued = false;
  await page.route(/\/api\/ai-visibility$/, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    Object.assign(body.sites[0], { canRunNow: !queued, queued });
    await route.fulfill({ response, json: body });
  });
  await page.route(/\/api\/ai-visibility\/sites\/[^/]+\/run$/, (route) => {
    queued = true;
    return route.fulfill({ json: { ok: true, queued: true } });
  });
  await page.reload();
  await pick(page, "Check now");
  await toasted(page, "Check queued for acme-widgets.example. It starts within 15 minutes.");
  await expect(page.getByRole("status").filter({ hasText: "Check queued." })).toBeVisible();
  await expect(more(page)).toBeFocused();
  await more(page).press("Enter");
  await expect(item(page, "Check now")).toBeDisabled();
  await expect(item(page, "Check now")).toContainText("A check is queued");
});
