import AxeBuilder from "@axe-core/playwright";
import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const job = (fields) => ({
  id: "job-look",
  targetHost: "fernway.example",
  targetUrl: "https://fernway.example/",
  maxPages: 20,
  ...fields
});

test("in the new look an audit shows its pages filling in, then a failure with Try again", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "audit-run-look");
  await signIn(page, request, email);

  let polls = 0;
  let posts = 0;
  await page.route("**/api/audit", (route) => {
    if (route.request().method() !== "POST") return route.continue();
    posts += 1;
    return route.fulfill({ json: { ok: true, mode: "queued", jobId: "job-look" } });
  });
  await page.route("**/api/audit/jobs/job-look", (route) => {
    polls += 1;
    const state =
      polls < 3
        ? job({ status: "running", pagesDone: 7, criticalSoFar: 1, warningsSoFar: 4 })
        : job({ status: "failed", error: "fernway.example didn’t answer." });
    return route.fulfill({ json: { ok: true, job: state } });
  });

  await page.goto("/beta?look=new#new-audit");
  await page.locator("#audit-url").fill("https://fernway.example/");
  await page.getByRole("button", { name: "Run an audit" }).click();
  const progress = page.getByRole("progressbar", { name: "Pages checked on fernway.example" });
  await expect(progress).toHaveAttribute("aria-valuenow", "7");
  await expect(progress).toHaveAttribute("aria-valuemax", "20");
  await expect(page.getByText("7 of up to 20 pages checked")).toBeVisible();
  await expect(page.getByText("1 critical problem")).toBeVisible();
  await expect(page.locator("#audit-url")).toBeHidden();

  await expect(page.getByRole("heading", { name: "The audit of fernway.example didn’t finish" })).toBeVisible();
  await expect(page.getByText("fernway.example didn’t answer.")).toBeVisible();
  await page.getByRole("button", { name: "Change the address" }).click();
  await expect(page.locator("#audit-url")).toBeFocused();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => posts).toBe(2);
});

test("in the new look the audit form's Run an audit button reads clearly in dark mode", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "audit-form-dark");
  await page.addInitScript(() => localStorage.setItem("seofixkit-appearance", "dark"));
  await signIn(page, request, email);
  await page.goto("/beta?look=new#new-audit");
  const run = page.getByRole("button", { name: "Run an audit" });
  await expect(run).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).include(".audit-row").withRules(["color-contrast"]).analyze();
  expect(violations.map((violation) => violation.id)).toEqual([]);
});

test("in the new look the audit form is 32px on a desktop and 40px with 16px text on a phone", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "audit-form-size");
  await signIn(page, request, email);
  await page.goto("/beta?look=new#new-audit");
  const run = page.getByRole("button", { name: "Run an audit" });
  await expect(run).toBeVisible();
  const sizes = await page.evaluate(() =>
    [...document.querySelectorAll(".audit-row :is(input, button)")]
      .filter((element) => element.getBoundingClientRect().height > 0)
      .map((element) => ({
        height: Math.round(element.getBoundingClientRect().height),
        font: element.tagName === "INPUT" ? getComputedStyle(element).fontSize : undefined
      }))
  );
  expect(sizes.length).toBeGreaterThan(1);
  for (const size of sizes) {
    expect(size.height).toBe(isMobile ? 40 : 32);
    if (size.font) expect(size.font).toBe(isMobile ? "16px" : "14px");
  }
  await expect(page.getByRole("button", { name: "Run an audit", exact: true })).toBeVisible();
  await page.locator("#audit-url").focus();
  const ring = await page.locator("#audit-url").evaluate((element) => {
    const style = getComputedStyle(element);
    return { outline: style.outlineStyle, shadow: style.boxShadow };
  });
  expect(ring.outline).toBe("none");
  expect(ring.shadow).toMatch(/ 3px$/);
  const marks = await page
    .locator(".audit-more > summary")
    .evaluate((element) => [
      getComputedStyle(element, "::before").content,
      getComputedStyle(element, "::after").content
    ]);
  expect(marks.filter((content) => content !== "none")).toHaveLength(1);
});

test("in the new look opening the audit form keeps its title in view and its selects match the app's", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "audit-form-title");
  await signIn(page, request, email);
  for (let day = 0; day < 6; day += 1) {
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 70, daysAgo: day, reportUrl: `https://site-${day}.example/` }
    });
  }
  await page.goto("/beta?look=new#new-audit");
  const title = page.getByRole("heading", { name: "New audit" });
  await expect(title).toBeInViewport();
  await expect(page.getByRole("button", { name: "Close" })).toBeInViewport();
  const select = page.locator("#crawl-depth");
  expect(await select.evaluate((element) => getComputedStyle(element).appearance)).toBe("none");
  expect(await select.evaluate((element) => getComputedStyle(element).backgroundImage)).toContain("linear-gradient");
});
