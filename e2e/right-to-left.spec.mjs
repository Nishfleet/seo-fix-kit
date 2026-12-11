import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

const LANGUAGES = {
  he: { Overview: "סקירה כללית", Reports: "דוחות", "Sign out": "התנתקות" },
  fa: { Overview: "نمای کلی", Reports: "گزارش‌ها", "Sign out": "خروج" },
  ur: { Overview: "جائزہ", Reports: "رپورٹیں", "Sign out": "سائن آؤٹ" }
};

async function signIn(page, request, testInfo) {
  const email = uniqueEmail(testInfo, "rtl");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  return email;
}

for (const [language, dictionary] of Object.entries(LANGUAGES)) {
  test(`the app turns right to left in ${language}`, async ({ page, request }, testInfo) => {
    await signIn(page, request, testInfo);
    await page.route(`**/i18n/${language}.json`, (route) => route.fulfill({ json: {} }));
    await page.route(`**/api/ui-translations/${language}`, (route) =>
      route.fulfill({ json: { language, dictionary } })
    );
    await page.goto(`/beta?lang=${language}`);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await expect(page.getByRole("heading", { level: 1, name: dictionary.Overview })).toBeVisible();

    const layout = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      const box = (selector) => document.querySelector(selector)?.getBoundingClientRect().toJSON() || null;
      return {
        width,
        pageWidth: document.documentElement.scrollWidth,
        sidebar: box(".app-sidebar"),
        main: box(".app-main"),
        heading: box(".app-main h1"),
        headingAlign: getComputedStyle(document.querySelector(".app-main h1")).textAlign
      };
    });
    expect(layout.pageWidth, "the page scrolls sideways").toBeLessThanOrEqual(layout.width);
    if (!testInfo.project.name.includes("mobile")) {
      expect(layout.sidebar.left, "the sidebar sits on the right").toBeGreaterThan(layout.main.left);
    }
    expect(layout.heading.right, "the heading starts at the right edge").toBeGreaterThan(
      layout.main.left + layout.main.width / 2
    );
    expect(["start", "right"]).toContain(layout.headingAlign);
    await testInfo.attach(`app-${language}`, {
      body: await page.screenshot({ fullPage: true }),
      contentType: "image/png"
    });
  });
}

test("the language picker offers only languages with a finished interface translation", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("combobox", { name: /^Language/ })).toHaveCount(0);

  await page.route("**/api/ui-translations", (route) => route.fulfill({ json: { languages: ["en", "he"] } }));
  await page.goto("/");
  const picker = page.getByRole("combobox", { name: /^Language/ }).first();
  await expect(picker).toBeVisible();
  await expect(picker.locator("option")).toHaveText(["English", "עברית"]);
});
