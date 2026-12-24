import { expect, test, uniqueEmail } from "./fixtures.mjs";

async function fillRequest(page, { agency, client, email, note = "" }) {
  await page.getByLabel(/^Your agency.s website$/).fill(agency);
  await page.getByLabel("The client site to fix").fill(client);
  await page.getByLabel("Work email").fill(email);
  if (note) await page.getByLabel("Anything we should know (optional)").fill(note);
}

for (const width of [390, 1440]) {
  test.describe(`the agencies free fix request at ${width}px in the new look`, () => {
    test.use({ viewport: { width, height: 900 }, allowFailedRequests: true });

    test("shows an error under each wrong field, then the confirmation once it is sent", async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
      await page.goto("/agencies?look=new");
      const hero = page.locator("main .hero-actions .btn-primary");
      await expect(hero).toHaveText(/Get one client site fixed free/);
      await hero.click();
      await expect(page).toHaveURL(/#free-fix$/);
      await expect(page.locator("#free-fix")).toBeInViewport();

      await fillRequest(page, { agency: "", client: "localhost", email: "sam@" });
      await page.locator(".free-fix-form .btn-primary").click();
      await expect(page).toHaveURL(/\/agencies\/free-fix$/);
      await expect(page.locator("html")).toHaveAttribute("data-look-final", "");
      await expect(page.locator("#ff-agency-error")).toHaveText(/^Enter your agency.s website\.$/);
      await expect(page.locator("#ff-client-error")).toHaveText("Enter a public website address, like example.com.");
      await expect(page.locator("#ff-email-error")).toHaveText("Enter a work email we can reply to.");
      await expect(page.locator("#ff-client")).toHaveValue("localhost");
      await expect(page.locator("#ff-agency")).toBeFocused();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);

      await fillRequest(page, {
        agency: "brightleaf.example.com",
        client: "fernway.example.com",
        email: uniqueEmail(testInfo, "agency"),
        note: "Rank Math on this one."
      });
      await page.waitForTimeout(1600);
      await page.locator(".free-fix-form .btn-primary").click();
      await expect(page).toHaveURL(/\/agencies\?request=sent#free-fix$/);
      await expect(page.locator(".free-fix-sent")).toContainText(
        "Request sent. We reply by email to the address you gave."
      );
      await expect(page.locator(".free-fix-form")).toHaveCount(0);
      await expect(page.locator(".free-fix-mail a")).toHaveAttribute("href", /^mailto:support@seofixkit\.com/);
    });
  });
}

test.describe("the agencies free fix request without JavaScript", () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 390, height: 900 }, allowFailedRequests: true });

  test("still posts as a plain form and shows the confirmation", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await page.goto("/agencies?look=new");
    await expect(page.locator("html")).toHaveAttribute("data-look", "new");
    await fillRequest(page, { agency: "brightleaf.example.com", client: "", email: uniqueEmail(testInfo, "nojs") });
    await page.locator(".free-fix-form .btn-primary").click();
    await expect(page.locator("#ff-client-error")).toHaveText("Enter the client site you want fixed.");
    await expect(page.locator("#ff-agency")).toHaveValue("brightleaf.example.com");
    await page.getByLabel("The client site to fix").fill("fernway.example.com");
    await page.waitForTimeout(1600);
    await page.locator(".free-fix-form .btn-primary").click();
    await expect(page).toHaveURL(/\/agencies\?request=sent#free-fix$/);
    await expect(page.locator(".free-fix-sent")).toContainText(
      "We unlock that report for you, with every problem it found, the evidence and the fix files."
    );
  });
});
