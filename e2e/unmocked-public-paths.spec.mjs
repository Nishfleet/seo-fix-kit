import { LOCALES } from "../shared/localized-pages.js";
import { expect, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

test.describe("the real page check", () => {
  test.use({ allowFailedRequests: true });

  test("runs the real handler through to a clear error and is counted", async ({ page, request }) => {
    const counted = async () => {
      const dump = await (await request.get("/__e2e/db/dump")).json();
      return (dump.tool_outcomes || [])
        .filter((row) => row.tool === "page-check" && row.outcome === "failed")
        .reduce((sum, row) => sum + row.count, 0);
    };
    const before = await counted();
    await page.goto("/check?look=new");
    await page.locator("#url-input").fill("https://example.com/");
    const answered = page.waitForResponse((response) => response.url().endsWith("/api/public-check"));
    await page.locator("#url-input").press("Enter");
    const response = await answered;
    expect(response.status()).toBe(422);
    expect((await response.json()).code).toBe("CHECK_FAILED");
    const error = page.locator("main .error-box");
    await expect(error).toBeVisible();
    await expect(error).toContainText("The check couldn't run right now");
    await expect(error).not.toContainText(/TypeError|Cannot read|acquire/);
    await expect.poll(counted).toBeGreaterThan(before);
  });
});

test("the home page's sign-up form sends a real sign-in email and shows the check-your-inbox state", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "home-form");
  await page.goto("/?look=new");
  await page.waitForFunction(() => document.querySelector(".nh") && document.querySelector("#site-nav[data-keys]"));
  await page.locator("#email").fill(email);
  await typeLikeAPerson(page);
  const answered = page.waitForResponse((response) => response.url().endsWith("/api/access/request"));
  await page.locator("#get-started").getByRole("button", { name: "Start free" }).click();
  expect((await answered).status()).toBe(200);
  const sent = page.locator(".access-sent");
  await expect(sent).toContainText(email);
  await expect(sent.locator(".access-sent-title")).toBeFocused();
  await expect
    .poll(async () => (await (await request.get(`/__e2e/emails?to=${encodeURIComponent(email)}`)).json()).length)
    .toBe(1);
});

test("every translated home address answers 200 or 404 without a redirect loop", async ({ request }) => {
  for (const lang of LOCALES) {
    for (const start of [`/${lang}`, `/${lang}/`]) {
      const seen = [start];
      let response = await request.get(start, { maxRedirects: 0 });
      while ([301, 302, 307, 308].includes(response.status())) {
        const next = new URL(response.headers().location, "http://e2e.local").pathname;
        expect(seen, `${start} redirects back to ${next}: ${seen.join(" -> ")}`).not.toContain(next);
        seen.push(next);
        expect(seen.length, `${start} redirects too many times`).toBeLessThan(4);
        response = await request.get(next, { maxRedirects: 0 });
      }
      expect([200, 404], `${seen.join(" -> ")} ends in ${response.status()}`).toContain(response.status());
    }
  }
});
