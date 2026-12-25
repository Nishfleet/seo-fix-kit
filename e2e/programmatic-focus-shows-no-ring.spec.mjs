import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Locator} locator */
const ringOf = (locator) =>
  locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      focusVisible: element.matches(":focus-visible"),
      outline: style.outlineStyle === "none" || parseFloat(style.outlineWidth) === 0 ? "none" : style.outlineStyle,
      boxShadow: style.boxShadow
    };
  });

/** @param {import("@playwright/test").Locator} target */
async function expectNoRing(target) {
  await expect(target).toBeFocused();
  const ring = await ringOf(target);
  expect(ring.focusVisible, "the target was reached from the keyboard, so the browser would draw a ring").toBe(true);
  expect(ring.outline, "a heading or status that script focused draws no outline").toBe("none");
  expect(ring.boxShadow, "and no box-shadow ring").toBe("none");
}

/** @param {import("@playwright/test").Page} page */
async function expectControlRing(page) {
  const active = page.locator(":focus");
  await expect(active).toHaveCount(1);
  expect(await active.evaluate((element) => element.matches("a, button, input, select, textarea, summary"))).toBe(true);
  expect((await ringOf(active)).outline, "a control reached with the keyboard still shows its ring").not.toBe("none");
}

test("starting an audit with Enter focuses the run heading without drawing a focus ring around it", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "audit-no-ring"), { look: "new" });
  await page.route("**/api/audit", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ json: { ok: true, mode: "queued", jobId: "job-no-ring" } })
      : route.continue()
  );
  await page.route("**/api/audit/jobs/job-no-ring", (route) =>
    route.fulfill({
      json: {
        ok: true,
        job: {
          id: "job-no-ring",
          targetHost: "fernway.example",
          targetUrl: "https://fernway.example/",
          maxPages: 20,
          status: "running",
          pagesDone: 3
        }
      }
    })
  );
  await page.goto("/beta?look=new#new-audit");
  await page.locator("#audit-url").fill("https://fernway.example/");
  await page.locator("#audit-url").press("Enter");
  await expectNoRing(page.getByRole("heading", { name: "Checking fernway.example" }));
  await page.keyboard.press("Tab");
  await expectControlRing(page);
});

for (const [look, path, formatLabel, saveLabel] of [
  ["new", "/beta/settings", "Date format in emails", "Save language and region"],
  ["old", "/beta/settings/appearance", "Date format", "Save"]
])
  test(`in the ${look} look saving Settings with Enter focuses the Saved status without drawing a focus ring around it`, async ({
    page,
    request
  }, testInfo) => {
    await signIn(page, request, uniqueEmail(testInfo, `saved-no-ring-${look}`), { look });
    await page.goto(path);
    const form = page.locator("form.regional-form");
    const format = form.getByLabel(formatLabel, { exact: true });
    await expect(format).toBeVisible();
    const options = await format.locator("option").evaluateAll((items) => items.map((item) => item.value));
    const current = await format.inputValue();
    await format.selectOption(options.find((value) => value !== current));
    const save = form.getByRole("button", { name: saveLabel, exact: true });
    await save.focus();
    await page.keyboard.press("Enter");
    await expectNoRing(
      form.getByRole("status").filter({ hasText: "Saved. Scheduled emails now follow this time zone." })
    );
    await page.keyboard.press("Shift+Tab");
    await expectControlRing(page);
  });

test.describe("with the first-report tour", () => {
  test.use({ showTour: true });

  test("finishing the tour with Enter focuses the report heading without drawing a focus ring around it", async ({
    page,
    request
  }, testInfo) => {
    const email = uniqueEmail(testInfo, "tour-no-ring");
    await signIn(page, request, email, { look: "new" });
    const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
    await page.goto(`/beta/reports/${id}?look=new`);
    const card = page.locator(".coach-card");
    await expect(card.getByRole("button", { name: "Next" })).toBeFocused();
    for (let step = 0; step < 8 && (await card.getByRole("button", { name: "Next" }).count()); step += 1)
      await page.keyboard.press("Enter");
    await expect(card.getByRole("button", { name: "Done" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(card).toHaveCount(0);
    await expectNoRing(page.getByRole("heading", { level: 1 }));
    await page.keyboard.press("Tab");
    await expectControlRing(page);
  });
});
