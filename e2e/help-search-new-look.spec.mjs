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
  const glossary = panel.locator('a[href="/glossary/canonical-tag"]');
  const issue = panel.locator('a[href="/issues/missing-canonical"]');
  await expect(glossary.locator(".nl-help-doc-title")).toHaveText("Canonical tag");
  await expect(issue.locator(".nl-help-doc-title")).toHaveText("Canonical tag problems");
  await expect(glossary.locator(".nl-help-kind"), "each result names its kind").toHaveText("Glossary");
  await expect(issue.locator(".nl-help-kind")).toHaveText("Issue");
  await expect(panel.locator('a[href="/docs/key-page-watch"] .nl-help-kind')).toHaveText("Docs");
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
  expect(order, "a phone has no keyboard shortcuts, so the sheet leaves them out").toEqual([
    "Search help",
    "Docs",
    "Status",
    "Contact us"
  ]);
  await expect(sheet.getByRole("button", { name: "Keyboard shortcuts" })).toHaveCount(0);
  const [box, viewport] = [await sheet.boundingBox(), page.viewportSize()];
  expect(viewport.height - (box.y + box.height), "the sheet sits at the foot of the screen").toBeLessThan(40);

  await search.fill("webhook");
  await expect(sheet.locator('a[href="/docs/webhooks"] .nl-help-doc-title')).toHaveText("Webhooks");

  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(more, "Esc gives focus back to More").toBeFocused();

  await more.click();
  await pages.getByRole("button", { name: "Help" }).click();
  await sheet.getByRole("button", { name: "Contact us" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Ask us anything" })).toBeVisible();
});

test.describe("when the help index fails", () => {
  test.use({ allowFailedRequests: true });

  test("in the new look Help says the articles couldn't load when the index fails, and Retry loads them", async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(isMobile, "the phone opens Help from More");
    let fail = true;
    await page.route("**/help-index.json", (route) =>
      fail ? route.fulfill({ status: 500, body: "" }) : route.fallback()
    );
    await signIn(page, request, uniqueEmail(testInfo, "help-fail"), { look: "new" });
    await page.goto("/beta");
    await page.waitForFunction(() => document.querySelector("#sfk-chat"));
    await page.locator(".nl-topbar").getByRole("button", { name: "Help" }).click();
    const panel = page.getByRole("dialog", { name: "Help" });
    const search = panel.getByRole("searchbox", { name: "Search help" });
    await search.fill("canonical");
    await expect(panel.getByRole("status")).toHaveText("Couldn’t load help articles.");
    await expect(panel.getByText(/No articles match/)).toHaveCount(0);
    await expect(panel.locator(".nl-help-docs .nl-help-kind")).toHaveCount(0);
    await expect(panel.getByRole("link", { name: "Search docs for “canonical”" })).toHaveAttribute(
      "href",
      "/docs?q=canonical"
    );
    await expect(panel.getByRole("button", { name: "Contact us" })).toHaveCount(1);

    fail = false;
    await panel.getByRole("button", { name: "Retry" }).click();
    await expect(search, "Retry leaves focus in the search field").toBeFocused();
    await expect(panel.getByRole("status")).toHaveText("Matching articles");
    await expect(panel.locator('a[href="/glossary/canonical-tag"]')).toBeVisible();
    await expect(panel.getByRole("button", { name: "Retry" })).toHaveCount(0);
  });
});

test.describe("the help panel's last item", () => {
  test.use({ allowFailedRequests: true });

  test("in the new look the Help panel ends on Contact us in every state, never on a divider", async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(isMobile, "the phone opens Help from More");
    let fail = false;
    await page.route("**/help-index.json", (route) =>
      fail ? route.fulfill({ status: 500, body: "" }) : route.fallback()
    );
    await signIn(page, request, uniqueEmail(testInfo, "help-end"), { look: "new" });
    await page.goto("/beta");
    await page.locator(".nl-topbar").getByRole("button", { name: "Help" }).click();
    const panel = page.getByRole("dialog", { name: "Help" });
    const search = panel.getByRole("searchbox", { name: "Search help" });
    const ending = () =>
      panel.evaluate((menu) => {
        const last = menu.lastElementChild;
        const links = menu.querySelector(".nl-help-links");
        return {
          last: last?.textContent.trim(),
          contactAfterLinks: Boolean(links && links.nextElementSibling === last),
          contactCount: menu.querySelectorAll(".nl-help-contact").length
        };
      });
    const expected = { last: "Contact us", contactAfterLinks: true, contactCount: 1 };

    await expect.poll(ending, { message: "before a search" }).toEqual(expected);
    await search.fill("canonical");
    await expect(panel.getByText("Matching articles")).toBeVisible();
    await expect.poll(ending, { message: "with results" }).toEqual(expected);
    await search.fill("zzqxv nothing");
    await expect(panel.getByText(/No articles match/)).toBeVisible();
    await expect.poll(ending, { message: "with no match" }).toEqual(expected);

    await page.keyboard.press("Escape");
    await page.reload();
    fail = true;
    await page.locator(".nl-topbar").getByRole("button", { name: "Help" }).click();
    await panel.getByRole("searchbox", { name: "Search help" }).fill("canonical");
    await expect(panel.getByRole("status")).toHaveText("Couldn’t load help articles.");
    await expect.poll(ending, { message: "when the index fails" }).toEqual(expected);
  });
});
