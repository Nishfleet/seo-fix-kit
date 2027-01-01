import { expect, test } from "./fixtures.mjs";
import { seed, signIn } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Page} page
 * @returns {Promise<{ id: number, name: string, under: string }>} the control holding focus, and what pinned to the
 *   screen covers any of it, or how much of it is past the screen's edge */
const focused = (page) =>
  page.evaluate(async () => {
    await new Promise((drawn) => window.requestAnimationFrame(() => window.requestAnimationFrame(drawn)));
    const active = document.activeElement;
    if (!active || active === document.body) return { id: 0, name: "", under: "" };
    const marked = /** @type {any} */ (window);
    marked.focusIds ||= new WeakMap();
    if (!marked.focusIds.has(active)) marked.focusIds.set(active, (marked.focusCount = (marked.focusCount || 0) + 1));
    const id = marked.focusIds.get(active);
    const name = (active.getAttribute("aria-label") || active.textContent || active.tagName).trim().slice(0, 40);
    let box = active.getBoundingClientRect();
    if (box.width < 2 && active.matches("[type=checkbox], [type=radio]"))
      box = active.parentElement.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) return { id, name, under: "" };
    if (box.height < window.innerHeight && (box.top < -1 || box.bottom > window.innerHeight + 1))
      return { id, name, under: "the screen's edge" };
    const pinned = (node) => {
      for (; node && node !== document.body; node = node.parentElement)
        if (["fixed", "sticky"].includes(window.getComputedStyle(node).position)) return node;
      return null;
    };
    const across = [0, 1, 2, 3, 4, 5, 6];
    const down = [0, 1, 2, 3, 4];
    for (const i of across)
      for (const j of down) {
        if ((i === 0 || i === 6) && (j === 0 || j === 4)) continue;
        const x = box.left + 2 + ((box.width - 4) * i) / 6;
        const y = box.top + 2 + ((box.height - 4) * j) / 4;
        const hit = document.elementFromPoint(x, y);
        if (!hit || active.contains(hit)) continue;
        const bar = pinned(hit);
        if (bar && bar.tagName !== "DIALOG" && !bar.contains(active))
          return { id, name, under: String(bar.className || bar.tagName) };
      }
    return { id, name, under: "" };
  });

/** @param {import("@playwright/test").Page} page
 * @returns {Promise<string[]>} every control that was covered on the way down the screen by Tab and back by Shift+Tab */
async function coveredWhileTabbing(page) {
  const covered = [];
  for (const key of ["Tab", "Shift+Tab"]) {
    const seen = new Set();
    for (let step = 0, again = 0; step < 300 && again < 4; step += 1) {
      await page.keyboard.press(key);
      const { id, name, under } = await focused(page);
      if (!id) continue;
      again = seen.has(id) ? again + 1 : 0;
      seen.add(id);
      if (under) covered.push(`${key}: "${name}" under ${under}`);
    }
    expect(seen.size, `${key} reached the screen's controls`).toBeGreaterThan(3);
  }
  return covered;
}

/** @param {import("@playwright/test").Page} page
 * @param {string} address */
async function open(page, address) {
  const [path, hash] = address.split("#");
  await page.goto(`${path}?look=new${hash ? `#${hash}` : ""}`);
  await expect(page.locator("h1").first()).toBeVisible();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

/** @param {import("@playwright/test").Page} page
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo
 * @param {string} label */
async function agencyWithLongLists(page, request, testInfo, label) {
  const email = await signIn(page, request, testInfo, label);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  for (let site = 0; site < 30; site += 1)
    await seed(request, {
      ownerEmail: email,
      score: 40 + site,
      daysAgo: site,
      reportUrl: `https://client${site}.example/`
    });
  return seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
}

const sizes = (isMobile) =>
  isMobile
    ? [
        { width: 390, height: 844 },
        { width: 320, height: 640 }
      ]
    : [{ width: 1440, height: 900 }];

test("Tab and Shift+Tab never leave a control under a pinned bar or column header on any signed-in screen", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.setTimeout(240_000);
  const report = await agencyWithLongLists(page, request, testInfo, "pinned-walk");
  const screens = [
    "/beta",
    "/beta/reports",
    "/beta/sites",
    "/beta/sites/orbitbikes.example",
    "/beta/agency",
    "/beta/settings/general",
    "/beta/settings/billing",
    "/beta/settings/notifications",
    "/beta/settings/team",
    "/beta/settings/security",
    "/beta/settings/privacy",
    "/beta/developers/keys",
    "/beta/developers/webhooks",
    "/beta/developers/widget",
    "/beta/developers/integrations",
    "/beta/developers/docs",
    "/beta/ai-visibility",
    ...["", "#fixed", "#pages", "#history", "#insights", "#share"].map((view) => `/beta/reports/${report}${view}`)
  ];
  for (const size of sizes(isMobile)) {
    await page.setViewportSize(size);
    for (const screen of screens) {
      await open(page, screen);
      expect.soft(await coveredWhileTabbing(page), `${screen} at ${size.width}`).toEqual([]);
    }
  }
});

test("on a phone the open bulk sheet never hides the focused control behind it", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "the sheet is the phone's");
  test.setTimeout(120_000);
  const email = await signIn(page, request, testInfo, "pinned-sheet");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  for (const size of sizes(isMobile)) {
    await page.setViewportSize(size);
    await open(page, "/beta");
    await open(page, `/beta/reports/${id}#repair`);
    await page.locator(".team-repair-panel .issue-board-row").first().getByRole("checkbox").check();
    await page.locator(".bulk-bar").getByRole("button", { name: "Actions" }).click();
    expect.soft(await coveredWhileTabbing(page), `at ${size.width}`).toEqual([]);
  }
});

test("a Repair board note is whole on screen when it takes focus", async ({ page, request, isMobile }, testInfo) => {
  test.setTimeout(120_000);
  const email = await signIn(page, request, testInfo, "pinned-note");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  for (const size of sizes(isMobile)) {
    await page.setViewportSize(size);
    await open(page, "/beta");
    await open(page, `/beta/reports/${id}#repair`);
    const rows = page.locator(".team-repair-panel .issue-board-row details > summary");
    await expect(rows.first()).toBeVisible();
    for (const summary of await rows.all()) await summary.click();
    const notes = page.locator(".team-repair-panel textarea:visible");
    await expect(notes.first()).toBeVisible();
    for (const note of (await notes.all()).slice(0, 4)) {
      await note.evaluate((element) => {
        const bar = document.querySelector(".app-tabbar")?.getBoundingClientRect();
        const foot = bar?.height ? bar.top : window.innerHeight;
        window.scrollBy(0, element.getBoundingClientRect().top - foot + 40);
        /** @type {HTMLElement} */ (document.activeElement).blur();
      });
      await note.focus();
      expect.soft((await focused(page)).under, `note at ${size.width}`).toBe("");
    }
  }
});
