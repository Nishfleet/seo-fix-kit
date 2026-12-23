import { expect, signInLinkFor } from "./fixtures.mjs";
import { randomBytes } from "node:crypto";
export const BASE = "http://127.0.0.1:4396";
export const SHOTS = "/tmp/claude-0/-home-user/5ecfc1b8-b80a-511c-9655-c9819367dfcb/scratchpad";
export async function setup(browser, request, label) {
  const email = `${label}-${randomBytes(4).toString("hex")}@example.com`;
  const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("crash", () => console.log("PAGE CRASHED"));
  page.on("close", () => console.log("PAGE CLOSED"));
  context.on("close", () => console.log("CONTEXT CLOSED"));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.install();
  await page.addInitScript(() => localStorage.setItem("sfk-tour-first-report", "1"));
  await page.goto(BASE + "/beta");
  await page.getByLabel("Email").fill(email);
  await page.clock.fastForward(3000);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const link = await signInLinkFor(request, email);
  await page.goto(BASE + link);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await page.clock.resume();
  await request.post(BASE + "/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  await request.post(BASE + "/__e2e/site", { data: { ownerEmail: email } });
  const { id } = await (await request.post(BASE + "/__e2e/reports", { data: { ownerEmail: email, busy: true } })).json();
  return { email, context, page, reportId: id, errors };
}
export async function state(locator) {
  return locator.evaluate((el) => ({
    text: el.textContent.trim().slice(0, 40),
    disabled: el.disabled === true || el.getAttribute("aria-disabled") === "true",
    busy: el.getAttribute("aria-busy")
  })).catch((e) => "gone: " + e.message.split("\n")[0].slice(0, 60));
}
