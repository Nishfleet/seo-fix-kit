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

/** @param {import("@playwright/test").Locator} field */
const ringColour = (field) => field.evaluate((element) => getComputedStyle(element).outlineColor);

/** @param {import("@playwright/test").Locator} field */
const errorColour = (field) =>
  field.evaluate((element) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--bad)";
    element.parentElement?.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });

/** @param {import("@playwright/test").Locator} scope */
const liveRegions = (scope) => scope.locator('[role="alert"], [role="status"], [aria-live]');

test("an empty GitLab connect submit is announced once, through the field it focuses", async ({
  page,
  request
}, testInfo) => {
  await openPaidBoard(page, request, testInfo, "gitlab-one-announcement");
  const section = page.getByRole("region", { name: "Get the fixes as a pull request" });
  await section.getByRole("button", { name: "Connect GitLab", exact: true }).click();
  const form = section.getByRole("group", { name: "Connect GitLab" });
  await form.getByRole("button", { name: "Connect", exact: true }).click();
  const token = form.getByLabel("Access token");
  await expect(form.getByText("GitLab project is required.")).toBeVisible();
  await expect(token).toBeFocused();
  await expect(token).toHaveAccessibleDescription("Access token is required.");
  await expect(liveRegions(form), "no field message fires as its own alert on top of the focus").toHaveCount(0);
});

test("a focused field with an error draws its focus ring in the error colour", async ({ page, request }, testInfo) => {
  await openPaidBoard(page, request, testInfo, "invalid-focus-ring");
  const section = page.getByRole("region", { name: "Get the fixes as a pull request" });
  await section.getByRole("button", { name: "Connect GitLab", exact: true }).click();
  const form = section.getByRole("group", { name: "Connect GitLab" });
  const address = form.getByLabel("GitLab address (gitlab.com or your own)");
  await expect(address).toBeFocused();
  const validRing = await ringColour(address);
  await form.getByRole("button", { name: "Connect", exact: true }).click();
  const token = form.getByLabel("Access token");
  await expect(token).toBeFocused();
  const bad = await errorColour(token);
  await expect
    .poll(() => ringColour(token), { message: "the ring on an invalid field is red, not the green of a valid one" })
    .toBe(bad);
  expect(await ringColour(token)).not.toBe(validRing);
  await expect(token).toHaveCSS("border-top-color", bad);
});

test("Connect GitLab reads as pressed while its form is open", async ({ page, request }, testInfo) => {
  await openPaidBoard(page, request, testInfo, "gitlab-opener-pressed");
  const section = page.getByRole("region", { name: "Get the fixes as a pull request" });
  const gitlab = section.getByRole("button", { name: "Connect GitLab", exact: true });
  await expect(gitlab).toHaveAttribute("aria-expanded", "false");
  const fill = () => gitlab.evaluate((element) => getComputedStyle(element).backgroundColor);
  const closed = await fill();
  await gitlab.focus();
  await page.keyboard.press("Enter");
  await expect(gitlab).toHaveAttribute("aria-expanded", "true");
  await page.mouse.move(0, 0);
  await expect.poll(fill, { message: "the open state shows, not only its attribute" }).not.toBe(closed);
  await page.keyboard.press("Escape");
  await expect(gitlab).toHaveAttribute("aria-expanded", "false");
  await expect.poll(fill).toBe(closed);
});

test("the Invite form names a missing or malformed email inline instead of a browser bubble", async ({
  page,
  request
}, testInfo) => {
  await openPaidBoard(page, request, testInfo, "invite-inline-errors");
  const card = page.locator("#report-panel-repair .team-member-card");
  const invite = card.getByRole("button", { name: "Invite", exact: true });
  await expect(invite).toHaveAttribute("aria-expanded", "false");
  await invite.click();
  const form = card.locator("form.team-member-form");
  expect(
    await form.evaluate((element) => /** @type {HTMLFormElement} */ (element).noValidate),
    "the browser's own validation bubble stays out of the way"
  ).toBe(true);
  const email = card.getByLabel("Email");
  await card.getByLabel("Name").focus();
  await card.getByRole("button", { name: "Send invite" }).click();
  await expect(email, "focus lands on the empty email").toBeFocused();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(email).toHaveAccessibleDescription("Email is required.");
  await expect(card.getByText("Email is required.")).toBeVisible();
  await expect(liveRegions(form)).toHaveCount(0);
  expect(await ringColour(email)).toBe(await errorColour(email));

  await email.pressSequentially("someone", { delay: 60 });
  await card.getByRole("button", { name: "Send invite" }).click();
  await expect(email).toHaveAccessibleDescription("Enter a full email address, like name@example.com.");
  await email.fill("someone@example.com");
  await expect(email, "the error clears once the email will do").not.toHaveAttribute("aria-invalid", "true");
  await expect(card.getByText("Enter a full email address", { exact: false })).toHaveCount(0);
});

test("closing the Invite form with Esc drops what was typed, and its Cancel is one control high", async ({
  page,
  request
}, testInfo) => {
  await openPaidBoard(page, request, testInfo, "invite-esc-clears");
  const card = page.locator("#report-panel-repair .team-member-card");
  const invite = card.getByRole("button", { name: "Invite", exact: true });
  await invite.click();
  const cancel = card.getByRole("button", { name: "Cancel" });
  const send = card.getByRole("button", { name: "Send invite" });
  const controlHeight = await card.evaluate((element) =>
    parseFloat(getComputedStyle(element).getPropertyValue("--control-h"))
  );
  expect(Math.round((await cancel.boundingBox())?.height || 0), "Cancel is one control high").toBe(controlHeight);
  expect(Math.round((await send.boundingBox())?.height || 0), "as tall as Send invite").toBe(controlHeight);

  const email = card.getByLabel("Email");
  await email.fill("half-typed@exa");
  await card.getByLabel("Name").fill("Half typed");
  await page.keyboard.press("Escape");
  await expect(email).toHaveCount(0);
  await expect(invite).toBeFocused();
  await invite.click();
  await expect(card.getByLabel("Email"), "the draft went with the form").toHaveValue("");
  await expect(card.getByLabel("Name")).toHaveValue("");
});
