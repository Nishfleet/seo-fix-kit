import { expect, test } from "./fixtures.mjs";
import { signIn, seed, reportMenu } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Page} page
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo
 * @param {string} name
 */
async function openPaidBoard(page, request, testInfo, name) {
  const email = await signIn(page, request, testInfo, name);
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
}

/** @param {import("@playwright/test").Locator} button
 * @param {import("@playwright/test").Locator} section */
const placeIn = async (button, section) =>
  button.evaluate(
    (element, container) => {
      const own = element.getBoundingClientRect();
      const outer = /** @type {Element} */ (container).getBoundingClientRect();
      return { x: Math.round(own.left - outer.left), y: Math.round(own.top - outer.top) };
    },
    await section.elementHandle()
  );

/** @param {import("@playwright/test").Locator} upper
 * @param {import("@playwright/test").Locator} lower
 * @returns {Promise<number>} how far the top of lower sits below the bottom of upper, both read from one layout, so
 *   panels still arriving higher up the page move them together instead of between two reads */
const gapBelow = async (upper, lower) =>
  lower.evaluate(
    (element, above) =>
      element.getBoundingClientRect().top - /** @type {Element} */ (above).getBoundingClientRect().bottom,
    await upper.elementHandle()
  );

/** @param {import("@playwright/test").Locator} locator */
const look = (locator) =>
  locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      height: Math.round(element.getBoundingClientRect().height),
      fill: style.backgroundColor,
      border: `${style.borderTopWidth} ${style.borderTopStyle} ${style.borderTopColor}`,
      radius: style.borderTopLeftRadius,
      weight: style.fontWeight,
      size: style.fontSize
    };
  });

test("connecting GitLab opens in place without moving the button and Esc returns focus", async ({
  page,
  request
}, testInfo) => {
  await openPaidBoard(page, request, testInfo, "board-gitlab-in-place");
  const section = page.getByRole("region", { name: "Get the fixes as a pull request" });
  const gitlab = section.getByRole("button", { name: "Connect GitLab", exact: true });
  const form = section.getByRole("group", { name: "Connect GitLab" });
  await expect(section.getByRole("button", { name: "Connect GitHub", exact: true })).toBeVisible();
  const before = await placeIn(gitlab, section);

  await gitlab.click();
  await expect(gitlab).toHaveAttribute("aria-expanded", "true");
  await expect(form.getByLabel("GitLab address (gitlab.com or your own)"), "focus moves into the form").toBeFocused();
  expect(await placeIn(gitlab, section), "the button stays where it was clicked").toEqual(before);
  expect(await gapBelow(gitlab, form), "the form opens below the connect buttons").toBeGreaterThanOrEqual(0);

  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
  await expect(gitlab).toHaveAttribute("aria-expanded", "false");
  await expect(gitlab, "focus returns to the button that opened it").toBeFocused();
  expect(await placeIn(gitlab, section)).toEqual(before);
});

test("the GitLab connect form reads at body size, leads with a primary submit and names empty fields inline", async ({
  page,
  request
}, testInfo) => {
  await openPaidBoard(page, request, testInfo, "board-gitlab-form");
  const section = page.getByRole("region", { name: "Get the fixes as a pull request" });
  const gitlab = section.getByRole("button", { name: "Connect GitLab", exact: true });
  await gitlab.click();
  const form = section.getByRole("group", { name: "Connect GitLab" });
  const help = form.getByText(/Create a personal or project access token/);
  expect(
    await help.evaluate((element) => parseFloat(getComputedStyle(element).fontSize)),
    "the help is body text, not a 12 px footnote"
  ).toBeGreaterThanOrEqual(14);

  const connect = form.getByRole("button", { name: "Connect", exact: true });
  expect((await look(connect)).fill, "the submit is the form's primary button, not another secondary").not.toBe(
    (await look(gitlab)).fill
  );

  await connect.click();
  const token = form.getByLabel("Access token");
  await expect(form.getByText("Access token is required.")).toBeVisible();
  await expect(form.getByText("GitLab project is required.")).toBeVisible();
  await expect(token, "focus lands on the first empty field").toBeFocused();
  await expect(token).toHaveAttribute("aria-invalid", "true");
  await expect(token).toHaveAccessibleDescription("Access token is required.");
  await expect(form.getByLabel("GitLab address (gitlab.com or your own)")).not.toHaveAttribute("aria-invalid", "true");
  expect(
    await form.locator("form").evaluate((element) => /** @type {HTMLFormElement} */ (element).noValidate),
    "the browser's own validation bubble stays out of the way"
  ).toBe(true);

  await token.fill("glpat-e2e-token");
  await expect(form.getByText("Access token is required."), "an error clears once its field is filled").toHaveCount(0);
  await expect(token).not.toHaveAttribute("aria-invalid", "true");
  await expect(form.getByText("GitLab project is required.")).toBeVisible();
});

test("hand-off buttons share one size", async ({ page, request }, testInfo) => {
  await openPaidBoard(page, request, testInfo, "board-handoff-buttons");
  const handoff = page.getByRole("region", { name: "Repair brief" });
  const copy = handoff.getByRole("button", { name: "Copy developer brief" });
  const download = handoff.getByRole("link", { name: "Download brief (JSON)" });
  await expect(copy).toBeVisible();
  await expect(download).toBeVisible();
  expect(await look(download), "both hand-off actions are the same secondary button").toEqual(await look(copy));
});
