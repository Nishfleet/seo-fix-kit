import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

test("in the new look the Reports list names its two retry actions by what they do: reload the list, run the audit again", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "retry-actions");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 61, reportUrl: "https://kept.example/" } });
  const failedJob = {
    id: "job-failed",
    status: "failed",
    targetUrl: "https://ringd.example/",
    targetHost: "ringd.example",
    error: "ringd.example didn’t answer.",
    createdAt: new Date().toISOString()
  };
  await page.route("**/beta/reports?look=new", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      '"recentAuditJobs":[]',
      `"recentAuditJobs":[${JSON.stringify(failedJob)}]`
    );
    await route.fulfill({ response, body });
  });
  await page.route(/\/api\/reports(\?|$)/, (route) =>
    route.fulfill({ status: 500, json: { ok: false, error: "boom" } })
  );
  await page.goto("/beta/reports?look=new");

  const banner = page.getByRole("alert").filter({ hasText: "The full list didn’t load" });
  await expect(banner.getByRole("button", { name: "Reload reports" })).toBeVisible();
  const failedRow = page.locator(".rl-job").filter({ hasText: "ringd.example" });
  await expect(failedRow.getByRole("button", { name: "Run again" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
});
