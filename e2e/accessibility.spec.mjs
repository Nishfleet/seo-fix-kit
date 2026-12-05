import AxeBuilder from "@axe-core/playwright";
import { expect, signInLinkFor, test as base, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

const test = base.extend({
  page: async ({ page }, use) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await use(page);
  }
});

const WCAG_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const PUBLIC_PAGES = ["/", "/pricing", "/check", "/demo", "/security", "/accessibility", "/docs", "/tools", "/support"];
const APP_SECTIONS = ["Overview", "Reports", "Sites", "Billing"];

async function seriousViolations(page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_AA).analyze();
  return violations
    .filter((violation) => ["serious", "critical"].includes(violation.impact))
    .map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(" | ")}`);
}

for (const path of PUBLIC_PAGES) {
  test(`${path} has no serious WCAG 2.2 AA problems`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator("h1")).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });
}

test("the signed-in app has no serious WCAG 2.2 AA problems", async ({ page, request, isMobile }, testInfo) => {
  const email = uniqueEmail(testInfo, "axe");
  await page.goto("/beta");
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
  expect(await seriousViolations(page), "sign-in screen").toEqual([]);
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByText(/check your (email|inbox)/i)).toBeVisible();
  await page.goto(await signInLinkFor(request, email));
  for (const section of APP_SECTIONS) {
    const nav = page.getByRole("navigation", { name: "App" });
    if (isMobile) await nav.scrollIntoViewIfNeeded();
    await nav.getByRole("link", { name: section, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await seriousViolations(page), section).toEqual([]);
  }
});
