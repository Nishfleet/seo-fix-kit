import { expect, test } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

test("without JavaScript the tools hide Example and Clear, and with it they show in place", async ({
  browser,
  baseURL
}) => {
  for (const javaScriptEnabled of [false, true]) {
    const context = await browser.newContext({ baseURL, javaScriptEnabled, viewport: { width: 390, height: 900 } });
    const page = await context.newPage();
    for (const look of ["new", "old"]) {
      await page.goto(`/?look=${look}`);
      for (const slug of ["meta-tags", "redirect-checker"]) {
        await page.goto(`/tools/${slug}`);
        const buttons = page.locator(".tool-panel-head").getByRole("button", { name: /^(Example|Clear)$/ });
        if (javaScriptEnabled) {
          await expect(buttons).toHaveCount(2);
          for (const button of await buttons.all()) await expect(button).toBeVisible();
        } else await expect(buttons).toHaveCount(0);
      }
    }
    await context.close();
  }
});

test("buttons that sit together in a tool's bar rest alike: Download as Copy, Clear ticks as Example and Clear", async ({
  page
}) => {
  const resting = (locator) =>
    locator.evaluateAll((nodes) =>
      nodes.map((node) => {
        const style = getComputedStyle(node);
        return `${style.backgroundColor} ${style.borderTopColor} ${style.color}`;
      })
    );
  await page.goto("/?look=new");
  await page.goto("/tools/robots-txt");
  const bar = page.locator("main .tool-code-actions .btn");
  await expect(bar.getByText("Download")).toBeVisible();
  expect(new Set(await resting(bar)).size).toBe(1);
  await page.goto("/tools/meta-tags");
  const example = page.locator("main .tool-panel-head .btn");
  await expect(example.first()).toBeVisible();
  const exampleStyle = await resting(example);
  await page.goto("/tools/seo-checklist");
  const clearTicks = page.locator("main .checklist-progress .btn");
  await expect(clearTicks).toBeVisible();
  expect([...new Set([...exampleStyle, ...(await resting(clearTicks))])]).toHaveLength(1);
});

test("at 320 px the bordered Example and Clear buttons share the heading's line and end at the panel's edge", async ({
  page
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/?look=new");
  await page.goto("/tools/utm-builder");
  const gap = await page.evaluate(() => {
    const head = document.querySelector(".tool-panel-head");
    const heading = head.querySelector("h2").getBoundingClientRect();
    const button = head.querySelector("[data-tool-clear]").getBoundingClientRect();
    return {
      offset: head.getBoundingClientRect().right - button.right,
      below: button.top >= heading.bottom - 1
    };
  });
  expect(gap.below, "the buttons stay on the heading's line at this width").toBe(false);
  expect(Math.abs(gap.offset)).toBeLessThanOrEqual(1);
});

test("one-entry-per-line fields scroll sideways instead of wrapping an entry on phones", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/?look=new");
  for (const slug of ["hreflang", "redirects", "sitemap-generator", "disavow"]) {
    await page.goto(`/tools/${slug}`);
    const field = page.locator("textarea.tool-textarea").first();
    await field.fill(`https://ridgeline.example/${"long-entry-".repeat(8)}end`);
    const size = await field.evaluate((node) => {
      const style = getComputedStyle(node);
      const line = parseFloat(style.lineHeight);
      const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      const probe = node.cloneNode();
      probe.style.height = "0px";
      probe.style.minHeight = "0px";
      probe.value = node.value;
      node.after(probe);
      const lines = Math.round((probe.scrollHeight - padding) / line);
      probe.remove();
      return { lines, scrolls: node.scrollWidth > node.clientWidth };
    });
    expect(size.lines, `${slug}: one entry stays on one line`).toBe(1);
    expect(size.scrolls, `${slug}: the long entry scrolls`).toBe(true);
  }
});

test("a live check that could not reach the address says so once in the result panel and leaves the field valid", async ({
  page
}) => {
  let sent = 0;
  await page.route("**/api/tools/live", (route) => {
    sent += 1;
    return route.fulfill({
      status: 422,
      json: { error: "The site didn’t respond. Check that the address is right and the site is up." }
    });
  });
  await page.goto("/?look=new");
  await page.goto("/tools/redirect-checker");
  const field = page.getByLabel("Page URL");
  await field.fill("http://localhost/admin");
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.locator(".tool-field-error")).toHaveText(
    "Private and local addresses can’t be checked. Enter a public website address."
  );
  expect(sent).toBe(0);
  await field.fill("https://shop.example/gone");
  await page.getByRole("button", { name: "Check", exact: true }).click();
  const output = page.locator("[data-tool-output]");
  await expect(output.locator(".tool-status")).toHaveText("Couldn’t check that address");
  await expect(output.locator(".note-text")).toHaveText(
    "The site didn’t respond. Check that the address is right and the site is up."
  );
  await expect(output.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.locator(".tool-field-error")).toBeHidden();
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("The site didn’t respond.", { exact: false })).toHaveCount(1);
});

test("a live tool at its limit says when to try again and offers the free account", async ({ page }) => {
  const error = "You’ve used this hour’s free live checks. Try again in about 15 minutes.";
  await page.route("**/api/tools/live", (route) =>
    route.fulfill({ status: 429, json: { error, resetAt: new Date(Date.now() + 15 * 60_000).toISOString() } })
  );
  await page.goto("/?look=new");
  await page.goto("/tools/http-header-checker");
  await page.getByRole("button", { name: "Example" }).click();
  const output = page.locator("[data-tool-output]");
  await expect(output).toContainText(error);
  await expect(output.getByRole("link", { name: "Create a free account to audit your whole site." })).toHaveAttribute(
    "href",
    "/#get-started"
  );
  await expect(output.getByRole("button", { name: "Try again" })).toHaveCount(0);
});

test("the page check's failure panel takes focus without a focus ring", async ({ page }) => {
  await page.route("**/api/public-check", (route) =>
    route.fulfill({
      status: 503,
      headers: { "retry-after": "60" },
      json: {
        ok: false,
        code: "CHECK_FAILED",
        title: "The check failed on our side",
        error: "The check couldn’t run right now. Try again in a minute.",
        nextStep: "This didn’t use up any of your checks.",
        retryable: true
      }
    })
  );
  for (const look of ["new", "old"]) {
    await page.goto(`/?look=${look}`);
    await page.goto("/check");
    const field = page.getByLabel("Public page URL");
    await field.fill("https://shop.example/");
    await field.press("Enter");
    const box = page.locator("main .result .error-box");
    await expect(box).toBeFocused();
    expect(await box.evaluate((node) => getComputedStyle(node).outlineStyle), look).toBe("none");
  }
});

for (const { look, width, height } of [
  { look: "new", width: 390, height: 844 },
  { look: "new", width: 320, height: 640 },
  { look: "classic", width: 390, height: 844 }
]) {
  test(`a refused address stays on screen with its reason at ${width}px in the ${look} look`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const reason = "Private and local addresses can't be checked. Enter a public website address.";
    await page.route("**/api/tools/live", (route) => route.fulfill({ status: 400, json: { error: reason } }));
    if (look === "new") await page.goto("/?look=new");
    for (const slug of ["redirect-checker", "core-web-vitals"]) {
      await page.goto(`/tools/${slug}`);
      const field = page.getByLabel("Page URL");
      await field.fill("https://nonexistent.invalid/");
      await page.locator("[data-tool-run]").click();
      const error = page.locator("#tool-url-error");
      await expect(error).toHaveText(reason);
      await expect(page.locator("[data-tool-output] .tool-status")).toBeVisible();
      await expect(field).toBeFocused();
      await expect(error).toBeInViewport({ ratio: 1 });
      const covered = await field.evaluate((node) => {
        const header = document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0;
        return Math.max(0, header - node.getBoundingClientRect().top);
      });
      expect(covered, `${slug}: the header does not cover the field`).toBe(0);
    }
  });
}

for (const width of [320, 390]) {
  test(`the llms.txt details box shows all of its text at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/?look=new");
    await page.goto("/tools/llms-txt");
    const field = page.getByRole("textbox", { name: "Details" });
    const hidden = () => field.evaluate((node) => node.scrollHeight - node.clientHeight);
    await expect.poll(hidden).toBeLessThanOrEqual(0);
    await field.fill("We ship in the US only. Returns are free for 60 days. ".repeat(4).trim());
    await expect.poll(hidden).toBeLessThanOrEqual(0);
  });
}
