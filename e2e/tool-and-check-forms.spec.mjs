import { expect, test } from "./fixtures.mjs";

const LONG_WORD = "a".repeat(272);

for (const slug of ["serp-preview", "meta-tags"]) {
  test(`the ${slug} search preview stays inside its panel with a long unbroken title and address`, async ({ page }) => {
    await page.goto(`/tools/${slug}?look=new`);
    await page.locator("#tool-title").fill(LONG_WORD);
    await page.locator("#tool-url").fill(`https://${LONG_WORD}.com/${LONG_WORD}`);
    for (const width of [320, 390, 820, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator("figure.serp-desktop .serp-title")).toContainText("aaaa");
      const edges = await page.evaluate(() => {
        const panel = document.querySelector(".tool-output-panel").getBoundingClientRect().right;
        const parts = [...document.querySelectorAll("figure.serp, figure.serp *")];
        return { panel, widest: Math.max(...parts.map((part) => part.getBoundingClientRect().right)) };
      });
      expect(edges.widest, `${width}px`).toBeLessThanOrEqual(edges.panel);
    }
  });
}

test("a live tool explains an over-long address under the field in plain words", async ({ page }) => {
  let sent = false;
  await page.route("**/api/tools/live", (route) => {
    sent = true;
    return route.continue();
  });
  await page.goto("/tools/redirect-checker?look=new");
  await page.getByLabel("Page URL").fill(`https://shop.example/${"a".repeat(2100)}`);
  await page.locator("[data-tool-run]").click();
  const error = page.locator(".tool-field-error");
  await expect(error).toHaveText("That address is too long. Use a URL of 2,048 characters or fewer.");
  await expect(page.getByLabel("Page URL")).toHaveAttribute("aria-describedby", await error.getAttribute("id"));
  expect(sent).toBe(false);
});

test("the page check shows an address error between the field and the button, as the tools do", async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/check?look=new");
    await page.locator("#check-button").click();
    const error = page.locator("#url-field-error");
    await expect(error).toBeVisible();
    await expect(page.locator("#url-input")).toHaveAttribute("aria-describedby", "url-field-error");
    const [input, box, button] = await Promise.all([
      page.locator("#url-input").boundingBox(),
      error.boundingBox(),
      page.locator("#check-button").boundingBox()
    ]);
    expect(box.y, `${width}px: under the field`).toBeGreaterThanOrEqual(input.y + input.height);
    expect(box.x, `${width}px: lined up with the field`).toBeCloseTo(input.x, 0);
    if (width < 761) expect(box.y + box.height, "above the button").toBeLessThanOrEqual(button.y);
    else expect(button.y, "the button stays level with the field").toBeCloseTo(input.y, 0);
  }
});

test("without JavaScript the page check and the live tools say the check needs it", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const page = await context.newPage();
  for (const look of ["new", "old"]) {
    await page.goto(`/?look=${look}`);
    await page.goto("/check?url=example.com");
    await expect(page.locator("#check-form .no-script-note")).toHaveText(/needs JavaScript/);
    await expect(page.locator("#check-form .no-script-note")).toBeVisible();
    await page.goto("/tools/indexability-checker");
    await expect(page.locator("[data-tool-form] .no-script-note")).toBeVisible();
  }
  await context.close();
});

test("without JavaScript the page check and the six server-side tools show no Check button that would only reload the page", async ({
  browser,
  baseURL
}) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const page = await context.newPage();
  const live = [
    "redirect-checker",
    "http-header-checker",
    "indexability-checker",
    "ai-crawler-checker",
    "structured-data-validator",
    "core-web-vitals"
  ];
  for (const look of ["new", "old"]) {
    await page.goto(`/?look=${look}`);
    await page.goto("/check");
    await expect(page.locator("#check-button")).toBeHidden();
    await expect(page.locator("#check-form .no-script-note")).toBeVisible();
    for (const slug of live) {
      await page.goto(`/tools/${slug}`);
      await expect(page.locator("[data-tool-run]"), `${look} ${slug}`).toBeHidden();
      await expect(page.locator("[data-tool-form] .no-script-note"), `${look} ${slug}`).toHaveText(
        /^The check runs on our servers, but this form needs JavaScript/
      );
      await expect(page.locator("[data-tool-form] .no-script-note"), `${look} ${slug}`).toBeVisible();
    }
  }
  await context.close();
});

test("with JavaScript on, the page check and the server-side tools keep their Check button", async ({ page }) => {
  for (const look of ["new", "old"]) {
    await page.goto(`/?look=${look}`);
    await page.goto("/check");
    await expect(page.locator("#check-button")).toBeVisible();
    await page.goto("/tools/redirect-checker");
    await expect(page.locator("[data-tool-run]")).toBeVisible();
  }
});

test("without JavaScript the tools that work in the browser say they need it", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const page = await context.newPage();
  for (const look of ["new", "old"]) {
    await page.goto(`/?look=${look}`);
    for (const tool of ["word-counter", "serp-preview"]) {
      await page.goto(`/tools/${tool}`);
      const note = page.locator("[data-tool-form] .no-script-note");
      await expect(note).toHaveText(/^This tool runs in your browser, so it needs JavaScript\./);
      await expect(note).toBeVisible();
    }
  }
  await context.close();
});

test("a sign-up link to the home form puts the cursor in the email field in the current look", async ({ page }) => {
  await page.goto("/?look=old");
  await page.goto("/pricing");
  await page.getByRole("link", { name: "Audit your site free" }).first().click();
  await expect(page).toHaveURL(/\/#get-started$/);
  await expect(page.locator("#email")).toBeFocused();
  await expect(page.locator("#email")).toBeInViewport();
});

test("the chat panel shows a missing question under the question field", async ({ page, isMobile }) => {
  test.skip(isMobile, "the chat button shows on wide screens");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/pricing?look=old");
  await page.waitForFunction(() => document.querySelector("#sfk-chat .sfk-chat-toggle"));
  await page.locator("#sfk-chat .sfk-chat-toggle").click();
  await page.locator("#sfk-chat").getByRole("button", { name: "Send" }).click();
  const question = page.locator("#sfk-chat-message");
  const error = page.locator("#sfk-chat-message-error");
  await expect(error).toHaveText("Write your question first.");
  await expect(question).toBeFocused();
  await expect(question).toHaveAttribute("aria-invalid", "true");
  await expect(question).toHaveAttribute("aria-describedby", "sfk-chat-message-error");
  const [field, box, email] = await Promise.all([
    question.boundingBox(),
    error.boundingBox(),
    page.locator("#sfk-chat-email").boundingBox()
  ]);
  expect(box.y).toBeGreaterThanOrEqual(field.y + field.height);
  expect(box.y + box.height).toBeLessThanOrEqual(email.y);
  await question.fill("How do I verify my site?");
  await expect(error).toBeHidden();
  await expect(question).not.toHaveAttribute("aria-invalid", "true");
  await page.locator("#sfk-chat").getByRole("button", { name: "Send" }).click();
  await expect(page.locator("#sfk-chat-email-error")).toHaveText("Enter your email so we can reply.");
  await expect(page.locator("#sfk-chat-email")).toBeFocused();
});

const CHECKED = {
  url: "https://shop.example/",
  finalUrl: "https://shop.example/",
  status: 200,
  chain: [],
  headers: {}
};

test("a live tool shows it is checking while its code is still loading", async ({ page }) => {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(/\/live-[^/]*\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.route("**/api/tools/live", (route) => route.fulfill({ json: CHECKED }));
  await page.goto("/tools/redirect-checker?look=new", { waitUntil: "commit" });
  await page.getByLabel("Page URL").fill("https://shop.example/");
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.getByRole("button", { name: "Checking…" })).toHaveAttribute("aria-disabled", "true");
  release();
  await expect(page.locator("[data-tool-output] .tool-status")).toHaveText("Checked");
});

test.describe("a broken connection", () => {
  test.use({ allowFailedRequests: true });

  test("a live tool whose code fails to load says so and works on Try again", async ({ page }) => {
    let blocked = true;
    await page.route(/\/live-[^/]*\.js$/, (route) => (blocked ? route.abort() : route.continue()));
    await page.route("**/api/tools/live", (route) => route.fulfill({ json: CHECKED }));
    await page.goto("/tools/redirect-checker?look=new");
    await page.getByLabel("Page URL").fill("https://shop.example/");
    await page.getByRole("button", { name: "Check", exact: true }).click();
    const output = page.locator("[data-tool-output]");
    await expect(output).toContainText("We could not reach SEO Fix Kit.");
    await expect(page.getByRole("button", { name: "Check", exact: true })).not.toHaveAttribute("aria-disabled", "true");
    blocked = false;
    await output.getByRole("button", { name: "Try again" }).click();
    await expect(output.locator(".tool-status")).toHaveText("Checked");
  });
});

test("a quoted address in a single address field is read without its quotes", async ({ page }) => {
  await page.goto("/tools/serp-preview?look=new");
  for (const quoted of ["“https://example.com/trail”", '"https://example.com/trail"']) {
    await page.locator("#tool-url").fill(quoted);
    await expect(page.locator("figure.serp-desktop .serp-site")).toContainText("example.com › trail");
    await expect(page.locator("[data-tool-output]")).not.toContainText("full address");
  }

  let body;
  await page.route("**/api/tools/live", (route) => {
    body = route.request().postDataJSON();
    return route.fulfill({ json: { finalUrl: "https://example.com/trail", status: 200, chain: [] } });
  });
  await page.goto("/tools/redirect-checker?look=new");
  await page.locator("#tool-url").fill("‘https://example.com/trail’");
  await page.locator("[data-tool-run]").click();
  await expect(page.locator("[data-tool-output] .verdict-headline")).toContainText("No redirect: 200");
  expect(body.url).toBe("https://example.com/trail");
});

test("pressing Check straight after typing a new address sends it", async ({ page }) => {
  const sent = [];
  await page.route("**/api/tools/live", (route) => {
    sent.push(route.request().postDataJSON().url);
    return route.fulfill({ json: { finalUrl: "https://example.com/", status: 200, chain: [] } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install();
  await page.goto("/tools/redirect-checker?look=new");
  const button = page.locator("[data-tool-run]");
  const addresses = ["https://example.com/one", "https://example.com/two", "https://example.com/three"];
  for (const address of addresses) {
    await page.locator("#tool-url").fill(address);
    await button.click();
    await expect(page.locator("[data-tool-output] .tool-status")).toHaveText("Checked");
    await expect(button).toBeFocused();
  }
  expect(sent).toEqual(addresses);
});

test("a share image and a generated file still arrive when their code loads on demand", async ({ page }) => {
  await page.route("https://images.example/**", (route) =>
    route.fulfill({ path: "public/icon-192.png", contentType: "image/png" })
  );
  await page.goto("/tools/open-graph?look=new");
  await page.locator("#tool-image").fill("https://images.example/share.png");
  await expect(page.locator(".og-image.has-image img")).toBeVisible();
  const download = page.waitForEvent("download");
  await page.locator("[data-download]").click();
  expect((await download).suggestedFilename()).toMatch(/\.html$/);
});
