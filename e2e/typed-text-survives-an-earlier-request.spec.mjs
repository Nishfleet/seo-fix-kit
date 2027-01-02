import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ serviceWorkers: "block" });

/** @returns {Promise<() => void>} call it to let the held request through to the server */
async function hold(page, path) {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(
    (url) => url.pathname.endsWith(path),
    async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      await held;
      await route.continue();
    }
  );
  return release;
}

async function signedIn(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  return email;
}

test("what is typed while a comment posts stays in the comment field", async ({ page, request }, testInfo) => {
  const email = await signedIn(page, request, testInfo, "typed-comment");
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto(`/beta/reports/${id}`);
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: "Repair board" }).click();
  const card = page.locator(".issue-board-card").first();
  await card.locator("summary").click();
  const box = card.getByRole("textbox", { name: "Add a comment" });
  const release = await hold(page, "/comments");
  await box.fill("First thought.");
  await box.press("Enter");
  await expect(card.getByRole("button", { name: "Posting…" })).toBeVisible();
  await box.press("End");
  await box.pressSequentially(" Second thought.");
  release();
  await expect(card.locator(".issue-comment")).toContainText(["First thought."]);
  await expect(box).toHaveValue("Second thought.");
});

test("a portal email and a work note typed while the last one saves stay in their fields", async ({
  page,
  request
}, testInfo) => {
  const email = await signedIn(page, request, testInfo, "typed-client");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://typed.example/" } });
  await page.goto("/beta/agency");
  await page
    .getByRole("button", { name: /typed\.example/ })
    .first()
    .click();
  const panel = page.getByRole("dialog", { name: "typed.example" });

  await panel.getByText("Work log").click();
  const note = panel.getByRole("textbox", { name: "Add a note" });
  const releaseNote = await hold(page, "/log");
  await note.fill("Sent the report.");
  await note.press("Enter");
  await note.pressSequentially(" Booked a call.");
  releaseNote();
  await expect(panel.getByRole("list", { name: "Work log" })).toContainText("Sent the report.");
  await expect(note).toHaveValue("Booked a call.");

  await panel.getByText("Portal logins").click();
  const login = panel.getByLabel("Give a client portal login");
  const releaseLogin = await hold(page, "/portal-users");
  await login.fill("ana@typed.example");
  await login.press("Enter");
  await login.fill("ben@typed.example");
  releaseLogin();
  await expect(panel.getByRole("list", { name: "Portal logins" })).toContainText("ana@typed.example");
  await expect(login).toHaveValue("ben@typed.example");
});

test("what is typed while a support chat message sends stays in the message box", async ({
  page,
  request
}, testInfo) => {
  await signedIn(page, request, testInfo, "typed-chat");
  await page.goto("/support?look=new");
  await page.waitForFunction(() => document.querySelector("#sfk-chat"));
  await page.locator("main .support-chat").click();
  const box = page.locator("#sfk-chat-panel textarea");
  const release = await hold(page, "/api/support/messages");
  await box.fill("My report is empty.");
  const reply = page.locator("#sfk-chat-panel input[name=email]");
  if (await reply.isVisible()) await reply.fill("reader@example.com");
  await page.clock.fastForward(10_000);
  await page.locator("#sfk-chat-panel .sfk-chat-send").click();
  await box.press("End");
  await box.pressSequentially(" It is the second one.");
  release();
  await expect(page.locator("#sfk-chat-panel").getByRole("heading", { name: /sent/i })).toBeVisible();
  await expect(box).toHaveValue("It is the second one.");
});
