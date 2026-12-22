import { randomBytes } from "node:crypto";
import { test as base, expect } from "@playwright/test";

export const test = base.extend({
  showTour: [false, { option: true }],
  allowFailedRequests: [false, { option: true }],
  context: async ({ context }, use, testInfo) => {
    await context.setExtraHTTPHeaders({ "x-e2e-client": `${testInfo.project.name}:${testInfo.testId}` });
    await use(context);
  },
  page: async ({ page, showTour, allowFailedRequests }, use) => {
    await page.clock.install();
    if (!showTour) await page.addInitScript(() => localStorage.setItem("sfk-tour-first-report", "1"));
    const problems = [];
    page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      const text = message.text();
      // A signed-out session check answers 401 by design, and a 404 page's
      if (/status of 401/.test(text)) return;
      if (allowFailedRequests && /^Failed to load resource/.test(text)) return;
      if (/status of 404/.test(text) && message.location().url === page.url()) return;
      problems.push(`console: ${text}`);
    });
    await use(page);
    expect(problems, "the page logged errors").toEqual([]);
  }
});

export { expect };

// The counter restarts in every worker and every run, and a local run reuses the server (and its database) left by
// the last one, so the random part keeps one run's owners, reports and sign-in emails apart from another's.
const workerNonce = randomBytes(4).toString("hex");
let emailCounter = 0;
export function uniqueEmail(testInfo, label = "owner") {
  emailCounter += 1;
  const slug = `${testInfo.project.name}-${testInfo.testId}`.replace(/[^a-z0-9-]/gi, "").slice(0, 32);
  return `${label}-${slug}-${workerNonce}${emailCounter}@example.com`.toLowerCase();
}

export async function typeLikeAPerson(page) {
  await page.clock.fastForward(3_000);
}

export async function signInLinkFor(request, email) {
  let link = "";
  await expect
    .poll(
      async () => {
        const response = await request.get(`/__e2e/emails?to=${encodeURIComponent(email)}`);
        const messages = await response.json();
        const text = messages.at(-1)?.text || "";
        link = text.match(/https?:\/\/[^\s/]+\/beta[^\s?]*\?(?:[^\s&]+&)*access=[A-Za-z0-9_-]+/)?.[0] || "";
        return link;
      },
      { message: `a sign-in email reaches ${email}` }
    )
    .not.toBe("");
  const url = new URL(link);
  return `${url.pathname}${url.search}`;
}

/**
 * Opens a signed-in app section the way a person would: the sidebar on a computer, the tab bar (or More) on a phone.
 * Returns the link that should now be marked as the current page, or null when the section sits under More.
 */
export async function goToSection(page, name, isMobile) {
  if (!isMobile) {
    const link = page.getByRole("navigation", { name: "App" }).getByRole("link", { name, exact: true });
    await link.click();
    return link;
  }
  const tabs = page.getByRole("navigation", { name: "App tabs" });
  await tabs.waitFor();
  const tab = tabs.getByRole("link", { name, exact: true });
  if (await tab.count()) {
    await tab.click();
    return tab;
  }
  await tabs.getByRole("button", { name: "More" }).click();
  await page.getByRole("navigation", { name: "More pages" }).getByRole("link", { name, exact: true }).click();
  return null;
}

/** Signs out from the sidebar, or from More on a phone. */
export async function signOutOfApp(page, isMobile) {
  if (isMobile) await page.getByRole("navigation", { name: "App tabs" }).getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
}
