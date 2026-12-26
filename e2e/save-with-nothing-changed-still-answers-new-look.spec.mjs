import { REPEAT_SUBMIT_MS } from "../src/lib/submit-guard.js";
import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("Save language and region answers every press, even when nothing changed since the last save", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "save-twice");
  await signIn(page, request, email, { look: "new" });
  await page.goto("/beta/settings?look=new");
  const form = page.locator("form.regional-form");
  const save = form.getByRole("button", { name: "Save language and region" });
  const notices = page.getByRole("region", { name: "Notifications" });
  const saved = notices.getByText("Saved. Scheduled emails now follow this time zone.");

  await form.evaluate((element) =>
    element.addEventListener("submit", (event) => {
      element.dataset.submittedAt = String(event.timeStamp);
    })
  );

  const first = page.waitForResponse((response) => response.url().endsWith("/api/account/regional"));
  await save.click();
  expect((await first).ok()).toBe(true);
  await expect(saved).toBeVisible();
  await notices.getByRole("button", { name: /Dismiss/ }).click();
  await expect(saved).toBeHidden();

  /** A faster second press is taken for a double click and dropped (src/lib/submit-guard.js). */
  await page.waitForFunction(
    (windowMs) =>
      new Event("probe").timeStamp - Number(document.querySelector("form.regional-form").dataset.submittedAt) >=
      windowMs,
    REPEAT_SUBMIT_MS
  );

  const second = page.waitForResponse((response) => response.url().endsWith("/api/account/regional"));
  await save.click();
  expect((await second).ok(), "a second press with the same values still saves").toBe(true);
  await expect(saved, "and still confirms").toBeVisible();
});
