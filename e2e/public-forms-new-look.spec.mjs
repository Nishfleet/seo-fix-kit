import { expect, test } from "./fixtures.mjs";

const look = async (page, path) => {
  await page.goto(`${path}${path.includes("?") ? "&" : "?"}look=new`);
  await page.waitForFunction(() => document.documentElement.classList.contains("nl-ready"));
};

test("an empty closing-form submit lands on the page check with an inline error", async ({ page }) => {
  await look(page, "/tools");
  await page.locator("form.nl-end-check").getByRole("button", { name: "Check this page" }).click();
  await expect(page).toHaveURL(/\/check\?url=$/);
  await expect(page.locator("#url-field-error")).toHaveText(
    "Enter the address of a public page, like example.com/about."
  );
  await expect(page.locator("#url-input")).toBeFocused();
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
