import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const fakeRecognition = () => {
  window.__recognitions = [];
  window.SpeechRecognition = class {
    constructor() {
      window.__recognitions.push(this);
    }
    start() {
      this.started = true;
    }
    stop() {
      this.onend?.();
    }
    abort() {
      this.onend?.();
    }
    hear(text) {
      this.onresult?.({ results: [[{ transcript: text }]] });
      this.onend?.();
    }
    fail(error) {
      this.onerror?.({ error });
      this.onend?.();
    }
  };
};

test("a question can be asked by voice in the report assistant, and the words are tidied @old-look", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "assistant-voice");
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.addInitScript(fakeRecognition);
  await page.goto(`/beta/reports/${id}?look=old`);
  const panel = page.getByRole("region", { name: "Questions about your audit, answered from its findings" });
  const box = panel.getByLabel("Your question");
  await box.fill("About the home page:");
  await panel.getByRole("button", { name: "Ask by voice" }).click();
  await expect(panel.getByRole("button", { name: "Stop listening" })).toHaveAttribute("aria-pressed", "true");
  await expect(panel.getByRole("status")).toContainText("Listening");
  expect(await page.evaluate(() => window.__recognitions[0].lang)).toBe("en");
  await page.evaluate(() => window.__recognitions[0].hear("  why is my   score not higher"));
  await expect(box).toHaveValue("About the home page: Why is my score not higher?");
  await expect(panel.getByRole("button", { name: "Ask by voice" })).toHaveAttribute("aria-pressed", "false");
  await expect(panel.getByRole("button", { name: "Ask", exact: true })).toBeEnabled();

  await panel.getByRole("button", { name: "Ask by voice" }).click();
  await page.evaluate(() => window.__recognitions[1].fail("not-allowed"));
  await expect(panel.getByRole("alert")).toHaveText("Allow microphone access in your browser to ask by voice.");
});

test("the voice button only shows where the browser can listen @old-look", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "assistant-novoice");
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.addInitScript(() => {
    delete window.SpeechRecognition;
    delete window.webkitSpeechRecognition;
  });
  await page.goto(`/beta/reports/${id}?look=old`);
  const panel = page.getByRole("region", { name: "Questions about your audit, answered from its findings" });
  await expect(panel.getByLabel("Your question")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Ask by voice" })).toHaveCount(0);
});
