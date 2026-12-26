import { expect, test } from "./fixtures.mjs";
import { seed, signIn } from "./support/report-session.mjs";

test("opening a report from the Reports list puts focus on its heading, and Back returns it to the list's heading", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "report-arrival-focus");
  await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://arrival.example/" });

  await page.goto("/beta/reports?look=new");
  const listHeading = page.getByRole("heading", { level: 1, name: "Reports" });
  await expect(listHeading).toBeVisible();
  await expect(listHeading, "the first load leaves focus alone").not.toBeFocused();

  await page
    .getByRole("link", { name: /arrival\.example/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/beta\/reports\/[^/?#]+/);
  const reportHeading = page.locator(".report-header h1");
  await expect(reportHeading).toContainText("arrival.example");
  await expect(reportHeading).toBeFocused();

  await page.goBack();
  await expect(listHeading).toBeFocused();
});
