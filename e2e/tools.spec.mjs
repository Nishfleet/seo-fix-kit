import { FREE_TOOLS } from "../shared/free-tools/catalog.js";
import { expect, test } from "./fixtures.mjs";

test("the tools index links to every tool and the header links to the index", async ({ page, isMobile }) => {
  await page.goto("/pricing");
  const header = page.getByRole("banner");
  if (isMobile) await header.getByRole("button", { name: "Menu" }).click();
  await header.getByRole("link", { name: "Free tools" }).click();
  await expect(page).toHaveURL(/\/tools$/);
  const main = page.getByRole("main");
  for (const tool of FREE_TOOLS) {
    await expect(main.locator(`a[href$="/tools/${tool.slug}"]`).first()).toBeVisible();
  }
});

test("the meta tag generator updates as you type and copies the result", async ({ page, context, isMobile }) => {
  test.skip(isMobile, "clipboard permissions are desktop-only in Playwright");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/tools/meta-tags");
  const output = page.locator("[data-tool-output]");
  await expect(output.getByText("Ready to use")).toBeVisible();

  await page.getByLabel("Page title").fill("A very long page title that keeps going well past what Google will show");
  await expect(output.getByText(/Over 60 usually gets cut off/)).toBeVisible();
  await expect(output.locator("[data-code]")).toContainText("A very long page title");

  await page.getByLabel("Canonical URL").fill("/relative");
  await expect(output.getByText(/1 thing to fix/)).toBeVisible();
  await expect(output.getByRole("button", { name: "Copy" })).toBeDisabled();
  await page.getByLabel("Canonical URL").fill("https://example.com/page");

  await output.getByRole("button", { name: "Copy" }).click();
  await expect(output.getByRole("button", { name: "Copied" })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("<title>A very long page title");
});

test("Clear empties the form and Example brings the sample back", async ({ page }) => {
  await page.goto("/tools/utm-builder");
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(page.getByLabel("Page URL")).toHaveValue("");
  await expect(page.locator("[data-tool-output]")).toContainText("Fill in the form to see your result.");
  await page.getByRole("button", { name: "Example" }).click();
  await expect(page.locator("[data-tool-output] [data-code]")).toContainText("utm_campaign=autumn-trail-sale");
});

test("the schema generator shows only the fields for the chosen type", async ({ page }) => {
  await page.goto("/tools/schema");
  await expect(page.getByLabel("Street address")).toBeVisible();
  await expect(page.getByLabel("Price", { exact: true })).toBeHidden();
  await page.getByLabel("Type", { exact: true }).selectOption("Product");
  await expect(page.getByLabel("Price", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Street address")).toBeHidden();
  await page.getByLabel("Price", { exact: true }).fill("49.00");
  await expect(page.locator("[data-tool-output] [data-code]")).toContainText('"price": "49.00"');
});

test("the robots.txt tester gives a verdict and the rule behind it", async ({ page }) => {
  await page.goto("/tools/robots-txt-tester");
  const verdict = page.locator(".verdict");
  await expect(verdict).toContainText("Allowed");
  await page.getByLabel("URL or path").fill("/checkout/pay");
  await expect(verdict).toContainText("Blocked: Googlebot may not crawl /checkout/pay");
  await expect(verdict).toContainText("Disallow: /checkout");
  await page.getByLabel("Crawler").selectOption("GPTBot");
  await page.getByLabel("URL or path").fill("/");
  await expect(verdict).toContainText("User-agent: gptbot");
});

test("generated files download with their real name", async ({ page, isMobile }) => {
  test.skip(isMobile, "downloads are checked once, on desktop");
  await page.goto("/tools/robots-txt");
  const download = page.waitForEvent("download");
  await page.locator("[data-tool-output]").getByRole("button", { name: "Download" }).click();
  expect((await download).suggestedFilename()).toBe("robots.txt");
});

test("checklist ticks survive a reload and can be cleared", async ({ page }) => {
  await page.goto("/tools/seo-checklist");
  const first = page.getByRole("checkbox").first();
  await first.check();
  await expect(page.locator("[data-done]")).toHaveText("1");
  await page.reload();
  await expect(page.getByRole("checkbox").first()).toBeChecked();
  await page.getByRole("button", { name: "Clear ticks" }).click();
  await expect(page.locator("[data-done]")).toHaveText("0");
});

test("tools read without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/tools/serp-preview");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Free Google SERP preview tool");
  await expect(page.locator(".serp-title").first()).toContainText("Trail Running Shoes");
  await context.close();
});

test("a live URL check sends the address, then shows the redirect hops", async ({ page }) => {
  let sent = null;
  await page.route("**/api/tools/live", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({
      json: {
        url: "http://shop.example/old",
        finalUrl: "https://shop.example/shoes",
        status: 200,
        chain: [{ status: 302, from: "http://shop.example/old", to: "https://shop.example/shoes" }],
        headers: {}
      }
    });
  });
  await page.goto("/tools/redirect-checker");
  const output = page.locator("[data-tool-output]");
  await expect(output.getByText(/press Check/)).toBeVisible();
  await page.getByLabel("Page URL").fill("http://shop.example/old");
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(output.getByText("1 redirect, then 200")).toBeVisible();
  await expect(output.getByText(/temporary 302 redirect/)).toBeVisible();
  expect(sent).toEqual({ url: "http://shop.example/old", tool: "redirect-checker" });
});

test("the indexability checker calls a PDF an indexable file and takes its canonical from the Link header", async ({
  page
}) => {
  await page.route("**/api/tools/live", (route) =>
    route.fulfill({
      json: {
        url: "https://shop.example/guide.pdf",
        finalUrl: "https://shop.example/guide.pdf",
        status: 200,
        chain: [],
        headers: { "content-type": "application/pdf", link: "<https://shop.example/guide.pdf>; rel=canonical" },
        robotsTxt: ""
      }
    })
  );
  await page.goto("/tools/indexability-checker");
  await page.getByLabel("Page URL").fill("https://shop.example/guide.pdf");
  await page.getByRole("button", { name: "Check", exact: true }).click();
  const output = page.locator("[data-tool-output]");
  await expect(output.getByText("Indexable file (application/pdf)")).toBeVisible();
  await expect(output.getByText("https://shop.example/guide.pdf").first()).toBeVisible();
  await expect(output.getByText(/No canonical tag|has no title/)).toHaveCount(0);
});

test("a website name with a space in it is refused and kept out of the generated code", async ({ page }) => {
  await page.goto("/tools/meta-tags");
  await page.getByLabel("Canonical URL").fill("https://exa mple.com/x");
  const output = page.locator("[data-tool-output]");
  await expect(output).toContainText("The canonical URL has a typo in its domain.");
  await expect(output.locator("[data-code]")).not.toContainText("mple.com");
  await page.goto("/tools/hreflang");
  await page.getByRole("textbox").first().fill("en | https://exa mple.com/x");
  await expect(output).toContainText("The URL for en has a typo in its domain.");
  await expect(output).not.toContainText("exa%20mple.com");
});

test("the robots.txt tester asks for a path when a website name has no scheme", async ({ page }) => {
  await page.goto("/tools/robots-txt-tester");
  await page.getByLabel("URL or path").fill("www.example.com/checkout");
  await expect(page.locator("#tool-path-error")).toContainText("Enter a path starting with / or a full http(s) URL.");
  await expect(page.locator(".verdict")).toHaveCount(0);
});

test("a pasted header row and bold cells are read as data, and Example keeps the chosen type", async ({ page }) => {
  await page.goto("/tools/schema");
  const code = page.locator("[data-tool-output] [data-code]");
  await page.getByLabel("Type", { exact: true }).selectOption("BreadcrumbList");
  await page.getByLabel("Breadcrumbs").fill("Name,URL\n**Home**,https://a.example/\nShoes,https://a.example/shoes");
  await expect(code).toContainText('"name": "Home"');
  await expect(code).not.toContainText('"name": "Name"');
  await expect(code).not.toContainText("**");
  await page.getByRole("button", { name: "Example" }).click();
  await expect(code).toContainText('"name": "Trail shoes"');
  await page.getByLabel("Type", { exact: true }).selectOption("Product");
  await page.getByRole("button", { name: "Example" }).click();
  await expect(code).toContainText('"price": "129.00"');
  await expect(code).toContainText('"availability": "https://schema.org/InStock"');
});
