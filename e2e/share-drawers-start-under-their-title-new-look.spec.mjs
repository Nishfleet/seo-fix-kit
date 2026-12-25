import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ reducedMotion: "reduce" });

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label */
async function openShare(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://fernway.example/" } })
  ).json();
  await page.goto(`/beta/reports/${id}?look=new#share`);
  await expect(page.getByRole("heading", { name: "Send this report to a client" })).toBeVisible();
  return id;
}

test("each Share drawer starts its content right under its title, with no empty band", async ({
  page,
  request
}, testInfo) => {
  await openShare(page, request, testInfo, "share-drawer-head");
  const more = page.getByRole("region", { name: "More ways to share" });
  for (const title of ["Client summary", "Branding", "Score badge", "Proposal"]) {
    await more.getByRole("button", { name: new RegExp(`^${title}`) }).click();
    const drawer = page.getByRole("dialog", { name: title });
    await expect(drawer).toBeVisible();
    const layout = await drawer.evaluate((dialog) => {
      const head = /** @type {HTMLElement} */ (dialog.querySelector(".side-panel-head"));
      const body = /** @type {HTMLElement} */ (dialog.querySelector(".side-panel-body"));
      const heading = /** @type {HTMLElement} */ (head.querySelector("h2"));
      return {
        display: getComputedStyle(dialog).display,
        headTall: Math.round(head.getBoundingClientRect().height),
        headingTall: Math.round(heading.getBoundingClientRect().height),
        gap: Math.round(body.getBoundingClientRect().top - head.getBoundingClientRect().bottom)
      };
    });
    expect(layout.display, `${title} keeps the drawer's own layout`).toBe("flex");
    expect(layout.headTall, `${title}'s header is as tall as its title and close button`).toBeLessThanOrEqual(
      layout.headingTall + 48
    );
    expect(layout.gap, `${title}'s body starts under the header`).toBe(0);
    await drawer.getByRole("button", { name: "Close" }).click();
    await expect(drawer).toBeHidden();
  }
});

test("revoking a client link moves focus to the next link's Revoke, then to Create link, never the page", async ({
  page,
  request
}, testInfo) => {
  const id = await openShare(page, request, testInfo, "share-revoke-focus");
  for (const clientName of ["Fernway", "Fernway board"]) {
    const made = await page.request.post(`/api/reports/${id}/share`, { data: { clientName, expiresDays: 0 } });
    expect(made.ok(), await made.text()).toBe(true);
  }
  await page.reload();
  const send = page
    .locator(".share-nl")
    .locator("section", { has: page.getByRole("heading", { name: "Send this report to a client" }) });
  const notices = page.getByRole("region", { name: "Notifications" });
  const create = send.getByRole("button", { name: "Create link" });
  const links = send.locator(".client-share-row");
  await expect(links).toHaveCount(2);

  await links.first().getByRole("button", { name: "Revoke" }).click();
  await links.first().getByRole("button", { name: "Revoke link" }).click();
  await expect(notices).toContainText("Client link revoked.");
  await expect(links).toHaveCount(1);
  await expect(links.first().getByRole("button", { name: "Revoke" })).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(links.first().getByRole("button", { name: "Revoke link" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(links).toHaveCount(0);
  await expect(create).toBeFocused();
});
