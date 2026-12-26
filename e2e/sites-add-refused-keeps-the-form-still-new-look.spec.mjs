import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

test("a domain the server refuses is named on its field without a passing status line that moves the page", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "add-site-refused");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "orbitbikes.example" } });
  await page.goto("/beta/sites");
  await page.getByRole("button", { name: "Add a site", exact: true }).click();
  const field = page.getByLabel("Domain");
  await expect(field).toBeFocused();
  await page.evaluate(() => {
    const seen = /** @type {string[]} */ ([]);
    Object.defineProperty(window, "statusLines", { value: seen });
    const form = /** @type {HTMLElement} */ (document.querySelector(".site-claim-form"));
    new window.MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (node instanceof window.HTMLElement && node.matches(".form-message")) seen.push(node.textContent || "");
    }).observe(form, { childList: true, subtree: true });
  });

  await field.fill("not a domain");
  await page.getByRole("button", { name: "Add site", exact: true }).click();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#site-host-error")).not.toBeEmpty();
  expect(await page.evaluate(() => /** @type {any} */ (window).statusLines.slice()), "status lines drawn").toEqual([]);
});
