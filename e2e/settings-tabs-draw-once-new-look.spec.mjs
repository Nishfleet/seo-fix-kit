import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { holdRequests, settle, shiftSinceStart, watchLayoutShifts } from "./layout-shift.mjs";

test.use({ reducedMotion: "reduce" });

/** @description Records, on every frame, the headings and list rows drawn inside `panel`, so a test can tell whether the
 * tab drew everything in one pass or added, reordered or took away a card or row after its first draw.
 * @param {import("@playwright/test").Page} page @param {string} panel */
const watchPanel = (page, panel) =>
  page.addInitScript((selector) => {
    const frames = [];
    Object.defineProperty(window, "panelFrames", { value: frames });
    const frame = () => {
      const drawn = [
        ...document.querySelectorAll(
          `${selector} :is(h2, h3, .integrations-list strong):not([role=status] *, .nl-ghost *)`
        )
      ]
        .filter((node) => node.getBoundingClientRect().height > 0)
        .map((node) => node.textContent.trim());
      const last = frames.at(-1);
      if (!last || last.join("|") !== drawn.join("|")) frames.push(drawn);
      window.requestAnimationFrame(frame);
    };
    window.requestAnimationFrame(frame);
  }, panel);

/** @param {import("@playwright/test").Page} page */
const nextFrames = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve(null))))
  );

/** @description Every frame drew either nothing yet or the tab's final set of headings and rows, in final order.
 * @param {import("@playwright/test").Page} page */
const partialDraws = async (page) => {
  await nextFrames(page);
  const frames = /** @type {string[][]} */ (await page.evaluate(() => /** @type {any} */ (window).panelFrames));
  const final = frames.at(-1) || [];
  expect(final.length).toBeGreaterThan(0);
  return frames.filter((drawn) => drawn.length && drawn.join("|") !== final.join("|"));
};

const SETTINGS_TABS = [
  {
    tab: "security",
    held: "**/api/account/security",
    others: ["/api/account/audit-log", "/api/account/recovery"],
    last: "Account activity"
  },
  { tab: "notifications", held: "**/api/push", others: ["/api/account/email-preferences"], last: "Email updates" },
  {
    tab: "privacy",
    held: "**/api/account/search-term-sharing",
    others: [],
    last: "Share search terms anonymously"
  }
];

for (const { tab, held, others, last } of SETTINGS_TABS) {
  test(`in the new look Settings, ${tab} draws all its cards in one pass, so nothing moves while its data arrives`, async ({
    page,
    request
  }, testInfo) => {
    const email = uniqueEmail(testInfo, `${tab}-draws-once`);
    await signIn(page, request, email, { look: "new" });
    await watchLayoutShifts(page);
    await watchPanel(page, "#settings-panel");
    const release = await holdRequests(page, held);
    const answered = others.map((path) => page.waitForResponse((response) => response.url().includes(path)));
    await page.goto(`/beta/settings/${tab}?look=new`);
    await Promise.all(answered);
    await nextFrames(page);
    release();
    await expect(page.getByRole("heading", { name: last })).toBeVisible();
    await settle(page);
    expect(await partialDraws(page), "frames that drew some of the tab's cards before the rest").toEqual([]);
    expect(await shiftSinceStart(page), "nothing on the page moves while the tab loads").toBe(0);
  });
}

test("in the new look Developers, Integrations draws its list once, so no row shows a check and then goes away", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "integrations-draws-once");
  await signIn(page, request, email, { look: "new" });
  await watchLayoutShifts(page);
  await watchPanel(page, "#developers-panel");
  const release = await holdRequests(page, "**/api/microsoft-ads");
  const answered = ["/api/openai-ads", "/api/gohighlevel"].map((path) =>
    page.waitForResponse((response) => response.url().includes(path))
  );
  await page.goto("/beta/developers/integrations?look=new");
  await Promise.all(answered);
  await nextFrames(page);
  await expect(page.getByText("Checking…")).toHaveCount(0);
  release();
  await expect(page.getByRole("heading", { name: "Integrations", exact: true })).toBeVisible();
  await expect(page.locator(".integrations-list li")).not.toHaveCount(0);
  await settle(page);
  expect(await partialDraws(page), "frames that drew rows the list later took away or added above").toEqual([]);
  expect(await shiftSinceStart(page), "nothing on the page moves while Integrations loads").toBe(0);
});
