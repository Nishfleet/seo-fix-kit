import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { holdRequests, settle, shiftSinceStart, startCounting, watchLayoutShifts } from "./layout-shift.mjs";

test.use({ serviceWorkers: "block" });

/** @param {import("@playwright/test").Page} page @param {boolean} isMobile */
const phoneOrWide = (page, isMobile) =>
  page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });

for (const motion of /** @type {const} */ (["reduce", "no-preference"])) {
  test(`Home's audit card holds its height while it loads, with ${motion === "reduce" ? "reduced motion" : "motion on"}`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    const email = uniqueEmail(testInfo, `audit-card-${motion}`);
    await signIn(page, request, email, { look: "new" });
    await phoneOrWide(page, isMobile);
    await page.emulateMedia({ reducedMotion: motion });
    await watchLayoutShifts(page);
    const release = await holdRequests(page, /\/assets\/AuditForm-[\w-]+\.js$/);

    await page.goto("/beta?look=new");
    const card = page.locator(".nl-home-audit");
    await expect(card).toBeVisible();
    await settle(page);
    const loading = await card.boundingBox();
    await startCounting(page);
    release();
    await expect(page.getByLabel("Page or site URL")).toBeVisible();
    const loaded = await card.boundingBox();

    expect(Math.abs(loaded.height - loading.height), "the card is as tall loading as loaded").toBeLessThanOrEqual(1);
    expect(await shiftSinceStart(page), "nothing below the card moves when the form arrives").toBe(0);
  });
}

test("Home doesn't jump when an audit finishes", async ({ page, request, isMobile }, testInfo) => {
  const email = uniqueEmail(testInfo, "audit-finish-steady");
  await signIn(page, request, email, { look: "new" });
  await phoneOrWide(page, isMobile);
  await watchLayoutShifts(page);

  const job = { id: "job-steady", targetHost: "fernway.example", targetUrl: "https://fernway.example/", maxPages: 20 };
  let id = "";
  let polls = 0;
  let finish = () => {};
  const finished = new Promise((resolve) => (finish = resolve));
  await page.route("**/api/audit", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ json: { ok: true, mode: "queued", jobId: job.id } })
      : route.continue()
  );
  await page.route(`**/api/audit/jobs/${job.id}`, async (route) => {
    polls += 1;
    if (polls === 1)
      return route.fulfill({
        json: { ok: true, job: { ...job, status: "running", pagesDone: 3, criticalSoFar: 1, warningsSoFar: 4 } }
      });
    await finished;
    return route.fulfill({
      json: {
        ok: true,
        job: { ...job, status: "completed", pagesDone: 3, reportId: id, reportPath: `/beta/reports/${id}` }
      }
    });
  });

  await page.goto("/beta?look=new#new-audit");
  const card = page.locator("#new-audit");
  await card.getByLabel("Page or site URL").fill("https://fernway.example/");
  ({ id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 70, reportUrl: "https://fernway.example/" }
    })
  ).json());
  await card.getByRole("button", { name: "Run an audit" }).click();
  await expect(page.getByText("3 of up to 20 pages checked")).toBeVisible();
  await settle(page);
  await startCounting(page);
  finish();
  await expect(page.getByText("fernway.example is checked")).toBeVisible();

  expect(await shiftSinceStart(page), "Home holds still while the finished audit waits to open").toBe(0);
  await expect(page).toHaveURL(new RegExp(`/beta/reports/${id}$`));
});
