import { expect, test } from "./fixtures.mjs";

const look = async (page, path) => {
  await page.goto(`${path}${path.includes("?") ? "&" : "?"}look=new`);
  await page.waitForFunction(() => document.documentElement.classList.contains("nl-ready"));
};

for (const path of ["/tools", "/blog", "/issues/broken-links", "/tools/meta-tags"]) {
  test(`an empty closing-form submit on ${path} shows the error beside the field and stays on the page`, async ({
    page
  }) => {
    await look(page, path);
    const form = page.locator("form.nl-end-check");
    const field = form.locator("input");
    const error = page.locator("#end-check-error");
    await expect(error).toBeHidden();
    for (const value of ["", "   "]) {
      await field.fill(value);
      await form.getByRole("button", { name: "Check this page" }).click();
      await expect(error).toHaveText("Enter the address of a public page, like example.com/about.");
      await expect(field).toBeFocused();
      await expect(field).toHaveAttribute("aria-invalid", "true");
      expect(new URL(page.url()).pathname).toBe(path);
    }
    await field.fill("e");
    await expect(error).toBeHidden();
    await expect(field).not.toHaveAttribute("aria-invalid", "true");
  });
}

for (const path of ["/tools", "/tools/meta-tags", "/blog"]) {
  test(`a mistyped address in the closing form on ${path} is explained there, without leaving the page`, async ({
    page
  }) => {
    await look(page, path);
    await page.waitForFunction(() => Boolean(window.sfkAddressError));
    const form = page.locator("form.nl-end-check");
    const field = form.locator("input");
    for (const [value, message] of [
      ["not a url", "Enter a valid public website URL."],
      ["localhost:3000", "Private and local addresses can’t be checked. Enter a public website address."]
    ]) {
      await field.fill(value);
      await field.press("Enter");
      await expect(page.locator("#end-check-error")).toHaveText(message);
      await expect(field).toHaveAttribute("aria-invalid", "true");
      expect(new URL(page.url()).pathname).toBe(path);
    }
    await page.route(/\/check\?url=/, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
    await field.fill("example.com/about");
    await field.press("Enter");
    await expect(page).toHaveURL(/\/check\?url=example\.com%2Fabout/);
  });
}

test("an empty page address on the check page's own link shows its error there", async ({ page }) => {
  await look(page, "/check?url=");
  await expect(page.locator("#url-field-error")).toHaveText(
    "Enter the address of a public page, like example.com/about."
  );
  await expect(page.locator("#url-input")).toHaveAttribute("aria-invalid", "true");
});

test("the help center section links follow the search", async ({ page }) => {
  await look(page, "/docs");
  const links = page.locator("main .help-sections a:visible");
  await expect(page.locator("main .help-sections")).toBeVisible();
  const all = await links.count();
  const search = page.locator("#help-q");
  await search.fill("passkey");
  await expect.poll(() => links.count()).toBeLessThan(all);
  for (const link of await links.all()) {
    const id = (await link.getAttribute("href")).slice(1);
    const matches = await page.locator(`[id="${id}"] [data-help-card]:not([hidden])`).count();
    expect(matches).toBeGreaterThan(0);
    await expect(link.locator(".side-count")).toHaveText(String(matches));
  }
  await search.fill("zzzqxv");
  await expect(page.locator("main .help-sections")).toBeHidden();
  await search.fill("");
  await expect(links).toHaveCount(all);
});

test("a check search with no match leaves no empty list behind", async ({ page }) => {
  await look(page, "/checks");
  const list = page.locator("main .band:has(> .check-area)");
  await expect(list).toBeVisible();
  await page.getByRole("searchbox", { name: "Find a check" }).fill("zzzqxv");
  await expect(list).toBeHidden();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(list).toBeVisible();
});

for (const version of ["old", "new"]) {
  test(`the chat marks a refused field red in the ${version} look`, async ({ page }) => {
    await page.goto(`/pricing?look=${version}`);
    const chat = page.locator("#sfk-chat");
    await chat.locator(".sfk-chat-toggle").dispatchEvent("click");
    const send = chat.getByRole("button", { name: "Send" });
    const question = page.locator("#sfk-chat-message");
    const email = page.locator("#sfk-chat-email");
    const red = /rgb\((180, 35, 24|255, 138, 128)\)/;
    await send.click();
    await expect(question).toHaveCSS("border-top-color", red);
    await expect(question).toHaveCSS("outline-color", red);
    await question.fill("How do I verify my site?");
    await email.fill("bad@");
    await send.click();
    await expect(page.locator("#sfk-chat-email-error")).toHaveText("Enter a full email address.");
    await expect(email).toHaveCSS("border-top-color", red);
  });
}
