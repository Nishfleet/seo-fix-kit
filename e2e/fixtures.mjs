import { randomBytes } from "node:crypto";
import { test as base, expect } from "@playwright/test";
import { E2E_DB_COOKIE, E2E_DB_HEADER } from "./test-databases.mjs";

export const test = base.extend({
  showTour: [false, { option: true }],
  allowFailedRequests: [false, { option: true }],
  storageState: async ({ storageState }, use, testInfo) => {
    if (storageState !== undefined) throw new Error("e2e/fixtures.mjs sets storageState: it holds the test's database");
    await use({ cookies: testCookies(testInfo), origins: [] });
  },
  extraHTTPHeaders: async ({ extraHTTPHeaders }, use, testInfo) => {
    await use({ ...extraHTTPHeaders, ...testHeaders(testInfo) });
  },
  context: async ({ context }, use, testInfo) => {
    await context.setExtraHTTPHeaders(testHeaders(testInfo));
    await use(context);
  },
  request: async ({ request }, use) => {
    await use(failFastSeeds(request));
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

/** @param {import("@playwright/test").TestInfo} testInfo one client per run of a test, so repeats and retries running
 *   side by side get their own rate-limit bucket on the test server */
function clientId(testInfo) {
  return `${testInfo.project.name}:${testInfo.testId}:${testInfo.repeatEachIndex}:${testInfo.retry}`;
}

/**
 * @description The headers every request of one test carries. Playwright gives them to the page, to every
 * browser.newContext() and request.newContext() the test opens, and to the request fixture. E2E_DB_HEADER makes the
 * test server use a database of this test's own (e2e/test-databases.mjs), so a test sees only the rows it wrote.
 * @param {import("@playwright/test").TestInfo} testInfo
 */
function testHeaders(testInfo) {
  return { "x-e2e-client": clientId(testInfo), [E2E_DB_HEADER]: testDatabase(testInfo) };
}

/**
 * @description The same name as a cookie, given to every context through storageState, for what the browser fetches
 * without the test's headers: speculative prefetches and prerenders, beacons and the service worker.
 * @param {import("@playwright/test").TestInfo} testInfo
 */
function testCookies(testInfo) {
  const value = encodeURIComponent(testDatabase(testInfo));
  return ["127.0.0.1", "localhost"].map((domain) => ({
    name: E2E_DB_COOKIE,
    value,
    domain,
    path: "/",
    expires: -1,
    httpOnly: true,
    secure: false,
    sameSite: /** @type {const} */ ("Lax")
  }));
}

/** @param {import("@playwright/test").TestInfo} testInfo */
function testDatabase(testInfo) {
  return `${workerNonce}/${clientId(testInfo)}`;
}

/** @param {import("@playwright/test").APIRequestContext} request
 * @returns {import("@playwright/test").APIRequestContext} the same context, except that a call to a /__e2e/* seed
 *   route that fails throws with the route's answer, so a missing owner fails at the call that left it out */
function failFastSeeds(request) {
  return new Proxy(request, {
    get(target, key) {
      const value = Reflect.get(target, key, target);
      if (!["get", "post"].includes(String(key))) return typeof value === "function" ? value.bind(target) : value;
      return async (url, options) => {
        const response = await value.call(target, url, options);
        if (String(url).startsWith("/__e2e/") && !response.ok())
          throw new Error(
            `${String(key).toUpperCase()} ${url} answered ${response.status()}: ${await response.text()}`
          );
        return response;
      };
    }
  });
}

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
 * Opens the latest sign-in link sent to `email` and waits for the session itself: the link's `access=` has left the
 * URL and a signed-in request succeeds. Never wait for a heading instead, since "Signing you in…" shows one first.
 * Pass `link` to open a link fetched earlier, and `origin` to open it on another host (the session is checked there).
 * @param {import("@playwright/test").Page} page
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {string} email
 * @param {{ link?: string, origin?: string }} [options]
 */
export async function finishSignIn(page, request, email, { link, origin = "" } = {}) {
  await page.goto(`${origin}${link || (await signInLinkFor(request, email))}`);
  await expect(page, `the sign-in link for ${email} is used up`).not.toHaveURL(/[?&]access=/, { timeout: 15_000 });
  await expect
    .poll(async () => (await page.request.get(new URL("/api/account/summary", page.url()).href)).status(), {
      message: `${email} is signed in`,
      timeout: 15_000
    })
    .toBe(200);
}

/**
 * Signs in from the sign-in screen the way a person would: types the email, asks for a link, then opens it and waits
 * for the session with finishSignIn. Pass `look: "new"` to sign in with the new look already chosen.
 * @param {import("@playwright/test").Page} page
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {string} email
 * @param {{ look?: string }} [options]
 */
export async function signIn(page, request, email, { look } = {}) {
  if (look) await page.addInitScript((value) => localStorage.setItem("seofixkit-look", value), look);
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await finishSignIn(page, request, email);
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
  else if ((await page.locator("html").getAttribute("data-look")) === "new")
    await page.locator(".app-sidebar .nl-account-button").click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function dayLabel(value) {
  const date = new Date(value);
  const label = `${date.getUTCDate()} ${MONTH_NAMES[date.getUTCMonth()]}`;
  return date.getUTCFullYear() === new Date().getUTCFullYear() ? label : `${label} ${date.getUTCFullYear()}`;
}
