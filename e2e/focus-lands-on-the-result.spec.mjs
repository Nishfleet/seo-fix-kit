import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("after creating a share link, focus is on its Copy button", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "share-focus");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://fernway.example/" } })
  ).json();
  await page.goto(`/beta/reports/${id}?look=new#share`);
  const send = page
    .locator(".share-nl")
    .locator("section", { has: page.getByRole("heading", { name: "Send this report to a client" }) });
  await expect(send.getByText("No client links yet.")).toBeVisible();
  const create = send.getByRole("button", { name: "Create link" });
  await expect(create).toBeEnabled();
  await create.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("Client link created.");
  await expect(send.locator(".client-share-row").first().getByRole("button", { name: "Copy link" })).toBeFocused();
});

test("after saving language and region, focus stays on Save and the toast confirms it", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "regional-focus"), { look: "new" });
  await page.goto("/beta/settings");
  const form = page.locator("form.regional-form");
  const format = form.getByLabel("Date format in emails");
  await expect(format).toBeVisible();
  const options = await format.locator("option").evaluateAll((items) => items.map((item) => item.value));
  const current = await format.inputValue();
  await format.selectOption(options.find((value) => value !== current));
  const save = form.getByRole("button", { name: "Save language and region" });
  await save.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText(
    "Saved. Scheduled emails now follow this time zone."
  );
  await expect(save).toBeFocused();
});

test("after creating an API key, focus is on its Copy button and the banner says each thing once", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "key-focus"), { look: "new" });
  await page.goto("/beta/developers");
  const open = page.getByRole("button", { name: "Create API key" });
  await expect(open).toBeEnabled();
  await open.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Name (optional)")).toBeFocused();
  await page.getByRole("button", { name: "Create API key" }).focus();
  await page.keyboard.press("Enter");
  const banner = page.locator(".secret-box");
  await expect(banner.getByRole("button", { name: "Copy" })).toBeFocused();
  const text = await page.locator("main").innerText();
  expect(text.match(/see it again/g)).toHaveLength(1);
  expect(text.match(/Copy this (API )?key now/g)).toHaveLength(1);
  await expect(banner).toContainText("It can read your connected sites but not change them.");
});

test("Escape closes the new API key form and returns focus to Create API key", async ({ page, request }, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "key-escape"), { look: "new" });
  await page.goto("/beta/developers");
  const create = page.getByRole("button", { name: "Create API key" });
  await create.click();
  await expect(page.getByLabel("Name (optional)")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Access")).toHaveCount(0);
  await expect(create).toBeFocused();
});

test("starting an audit with Enter puts focus on the run's progress heading", async ({ page, request }, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "audit-focus"), { look: "new" });
  await page.route("**/api/audit", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ json: { ok: true, mode: "queued", jobId: "job-focus" } })
      : route.continue()
  );
  await page.route("**/api/audit/jobs/job-focus", (route) =>
    route.fulfill({
      json: {
        ok: true,
        job: {
          id: "job-focus",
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
  await expect(page.locator("#audit-url")).toBeHidden();
  await expect(page.getByRole("heading", { name: "Checking fernway.example" })).toBeFocused();
});
