import { expect, test, uniqueEmail } from "./fixtures.mjs";

test.beforeEach(({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "typing is the same on a phone, and widths are set here");
  page.setDefaultTimeout(10_000);
});

async function typeAndEnter(field, value) {
  await field.click();
  await field.pressSequentially(value);
  await field.press("Enter");
}

test("page filters find a word typed with either apostrophe", async ({ page }) => {
  for (const [path, word] of [
    ["/checks", "can't"],
    ["/glossary", "page's"],
    ["/tools", "page's"],
    ["/integrations", "Bing's"],
    ["/docs/api", "site's"]
  ]) {
    await page.goto(`${path}?look=new`);
    const box = page.locator("main .list-filter");
    await expect(box).toHaveClass(/is-wired/);
    const status = box.getByRole("status", { includeHidden: true });
    await box.locator("input").fill(word);
    await expect(status, path).toHaveText(/^\d+ match/);
    const found = await status.textContent();
    await box.locator("input").fill(word.replaceAll("'", "’"));
    await expect(status, path).toHaveText(found);
  }
});

test("help search finds a word typed with either apostrophe", async ({ page }) => {
  await page.goto("/docs?look=new");
  const search = page.getByRole("searchbox", { name: "Search the help centre" });
  const count = page.locator("#help-count");
  await expect(async () => {
    await search.fill("plan's");
    await expect(count).toHaveText(/^\d+ articles?$/, { timeout: 1000 });
    const found = await count.textContent();
    await search.fill("plan’s");
    await expect(count).toHaveText(found, { timeout: 1000 });
  }).toPass();
});

test.describe("with the check service stubbed", () => {
  test.use({ allowFailedRequests: true });

  test("the page check reads an address without the quotes around it", async ({ page }) => {
    const sent = [];
    await page.route("**/api/public-check", (route) => {
      sent.push(route.request().postDataJSON().url);
      return route.fulfill({ status: 400, json: { error: "Stopped here." } });
    });
    await page.goto("/check?look=new");
    await typeAndEnter(page.locator("#url-input"), "“https://example.com/”");
    await expect.poll(() => sent).toEqual(["https://example.com/"]);

    await page.goto("/?look=new");
    await typeAndEnter(page.getByLabel("Page to check").first(), "<example.com>");
    await expect(page).toHaveURL(/\/check\?url=example\.com$/);

    await page.goto("/blog/soft-404-errors?look=new");
    await typeAndEnter(page.locator("#end-check-url"), "'example.com'");
    await expect(page).toHaveURL(/\/check\?url=example\.com$/);
  });
});

test("sign-up, sign-in and the support chat read an email without the quotes around it", async ({ page }, testInfo) => {
  const email = uniqueEmail(testInfo, "quoted");
  await page.goto("/?look=new");
  const signUp = page.locator("#get-started input[type=email]");
  await typeAndEnter(signUp, `"${email}"`);
  await expect(page.locator("#get-started, main").getByText(email).first()).toBeVisible();

  await page.goto("/beta?look=new");
  const asked = page.waitForRequest(
    (request) =>
      request.url().includes("/api/") && request.method() === "POST" && Boolean(request.postData()?.includes(email))
  );
  await typeAndEnter(page.locator("#beta-email"), `<${email}>`);
  expect((await asked).postDataJSON().email).toBe(email);

  await page.goto("/support?look=new");
  await page
    .getByRole("button", { name: "Chat with us" })
    .or(page.getByRole("link", { name: "Chat with us" }))
    .first()
    .click();
  await page.locator("#sfk-chat-message").fill("A question about my report");
  await page.locator("#sfk-chat-email").pressSequentially(`“${email}”`);
  await page.waitForTimeout(3100);
  await page.locator(".sfk-chat-send").click();
  await expect(page.locator(".sfk-chat-sent-reply strong")).toHaveText(email);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("the agency request is saved without the quotes around its fields", async ({ page }, testInfo) => {
    const email = uniqueEmail(testInfo, "quoted-agency");
    await page.goto("/agencies?look=new");
    await page.locator("#ff-agency").fill("“agency.example.com”");
    await page.locator("#ff-client").fill("<client.example.com>");
    await page.locator("#ff-email").fill(`"${email}"`);
    await page.waitForTimeout(3100);
    await page.locator(".free-fix-form .btn-primary").click();
    await expect(page.locator(".free-fix-sent")).toBeVisible();
  });
});

test("sticky side columns stay inside a short window", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.goto("/support?look=new");
  const last = page.locator("main .support-links a").last();
  await last.focus();
  await expect(last).toBeInViewport({ ratio: 0.99 });

  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto("/tools/meta-tags?look=new");
  const panel = page.locator("main .tool-output-panel");
  await panel.evaluate((node) => window.scrollTo({ top: node.offsetTop + 100, behavior: "instant" }));
  await expect
    .poll(() => panel.evaluate((node) => node.getBoundingClientRect().bottom - window.innerHeight))
    .toBeLessThanOrEqual(0);
});

test("a feature's phone screenshot keeps room above it inside its frame", async ({ page }) => {
  for (const [width, inset] of [
    [390, "12px"],
    [320, "8px"]
  ]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/features/fix-pack?look=new");
    await expect(page.locator("main .feature-shot-frame")).toHaveCSS("padding-top", inset);
  }
});
