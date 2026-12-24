import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look Help search shows matching docs, issue and glossary pages inline", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the phone opens Help from More");
  await signIn(page, request, uniqueEmail(testInfo, "help-match"), { look: "new" });
  await page.goto("/beta");
  await page.locator(".nl-topbar").getByRole("button", { name: "Help" }).click();
  const panel = page.getByRole("dialog", { name: "Help" });
  await panel.getByRole("searchbox", { name: "Search help" }).fill("canonical");
  await expect(panel.getByRole("link", { name: "Canonical tag", exact: true })).toHaveAttribute(
    "href",
    "/glossary/canonical-tag"
  );
  await expect(panel.getByRole("link", { name: "Canonical tag problems" })).toHaveAttribute(
    "href",
    "/issues/missing-canonical"
  );
  await expect(panel.getByText("Matching articles")).toBeVisible();
  await expect(panel.getByText(/No articles match/)).toHaveCount(0);
  await expect(panel.getByRole("link", { name: "Search docs for “canonical”" })).toHaveAttribute(
    "href",
    "/docs?q=canonical"
  );
});

test("in the new look Help search says when nothing matches and offers the docs search and Contact us", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the phone opens Help from More");
  await signIn(page, request, uniqueEmail(testInfo, "help-none"), { look: "new" });
  await page.goto("/beta");
  await page.waitForFunction(() => document.querySelector("#sfk-chat"));
  await page.locator(".nl-topbar").getByRole("button", { name: "Help" }).click();
  const panel = page.getByRole("dialog", { name: "Help" });
  await panel.getByRole("searchbox", { name: "Search help" }).fill("canonicalzzzqx");
  await expect(panel.getByRole("status")).toHaveText("No articles match “canonicalzzzqx”");
  await expect(panel.getByRole("link", { name: "Search docs for “canonicalzzzqx”" })).toHaveAttribute(
    "href",
    "/docs?q=canonicalzzzqx"
  );
  await expect(panel.locator(".nl-help-docs a")).toHaveCount(1);
  const contact = panel.getByRole("button", { name: "Contact us" });
  await expect(contact).toHaveCount(1);
  await contact.click();
  await expect(page.locator("#sfk-chat .sfk-chat-panel")).toBeVisible();
});

test("in the new look Help on a phone is one More item that opens the Help panel as a sheet", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "the More sheet is a phone layout");
  await signIn(page, request, uniqueEmail(testInfo, "help-phone"), { look: "new" });
  await page.goto("/beta");
  await page.waitForFunction(() => document.querySelector("#sfk-chat"));
  const more = page.getByRole("navigation", { name: "App tabs" }).getByRole("button", { name: "More" });
  await more.click();
  const pages = page.getByRole("navigation", { name: "More pages" });
  await expect(pages.getByRole("button", { name: "Chat with us" })).toHaveCount(0);
  await expect(pages.locator('a[href^="mailto:"]')).toHaveCount(0);
  await pages.getByRole("button", { name: "Help" }).click();

  const sheet = page.getByRole("dialog", { name: "Help" });
  await expect(sheet).toBeVisible();
  await expect(page.getByRole("dialog", { name: "More" })).toHaveCount(0);
  const search = sheet.getByRole("searchbox", { name: "Search help" });
  await expect(search).toBeFocused();
  const order = await sheet
    .locator("input, .nl-help-links a, .nl-help-links button, .nl-help-contact")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label") || node.textContent.trim()));
  expect(order).toEqual(["Search help", "Docs", "Keyboard shortcuts", "Status", "Contact us"]);
  const [box, viewport] = [await sheet.boundingBox(), page.viewportSize()];
  expect(viewport.height - (box.y + box.height), "the sheet sits at the foot of the screen").toBeLessThan(40);

  await search.fill("webhook");
  await expect(sheet.getByRole("link", { name: "Webhooks" })).toHaveAttribute("href", "/docs/webhooks");

  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(more, "Esc gives focus back to More").toBeFocused();

  await more.click();
  await pages.getByRole("button", { name: "Help" }).click();
  await sheet.getByRole("button", { name: "Contact us" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Ask us anything" })).toBeVisible();
});
