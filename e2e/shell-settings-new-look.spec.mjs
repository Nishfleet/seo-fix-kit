import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { signInByEmail } from "./support/sign-in-by-email.mjs";

const SIDEBAR_NAV = ".app-sidebar nav.app-nav";

test("in the new look the cold-load sidebar keeps the account row's place, so the nav never moves", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "The sidebar is a computer layout.");
  await signIn(page, request, uniqueEmail(testInfo, "cold-shell"), { look: "new" });
  await page.addInitScript(() => sessionStorage.clear());
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await page.route("**/api/beta/session", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/beta/ai-visibility");
  const nav = page.locator(SIDEBAR_NAV);
  await expect(nav).toBeVisible();
  await expect(page.locator(".app-sidebar .nl-account")).toHaveCount(0);
  await expect(page.locator(".app-sidebar").getByRole("button", { name: "Sign out" })).toBeHidden();
  const before = await nav.boundingBox();
  release();
  await expect(page.locator(".app-sidebar .nl-account-button")).toBeVisible();
  const after = await nav.boundingBox();
  expect(Math.abs(after.y - before.y), "the nav stays put when the session lands").toBeLessThanOrEqual(1);
});

test("in the new look Contact us from the phone Help sheet dims and blocks the page and the tab bar", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "The More sheet is a phone layout.");
  await signIn(page, request, uniqueEmail(testInfo, "phone-chat"), { look: "new" });
  await page.goto("/beta");
  await page.waitForFunction(() => document.querySelector("#sfk-chat"));
  await page.getByRole("navigation", { name: "App tabs" }).getByRole("button", { name: "More" }).click();
  await page.getByRole("dialog", { name: "More" }).getByRole("button", { name: "Help" }).click();
  await page.getByRole("dialog", { name: "Help" }).getByRole("button", { name: "Contact us" }).click();
  await expect(page.locator("#sfk-chat .sfk-chat-panel")).toBeVisible();
  await expect(page.locator("#sfk-chat .sfk-chat-toggle")).toBeHidden();
  const bar = await page.getByRole("navigation", { name: "App tabs" }).boundingBox();
  const viewport = page.viewportSize();
  const hits = await page.evaluate(
    (spots) => spots.map(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest("#sfk-chat"))),
    [
      { x: bar.x + 24, y: bar.y + bar.height / 2 },
      { x: viewport.width / 2, y: 40 }
    ]
  );
  expect(hits, "the scrim, not the tab bar or the page, takes the tap").toEqual([true, true]);
  const scrim = await page.locator("#sfk-chat").evaluate((node) => getComputedStyle(node).backgroundColor);
  expect(scrim).not.toBe("rgba(0, 0, 0, 0)");
  await page.keyboard.press("Escape");
  await expect(page.locator("#sfk-chat .sfk-chat-panel")).toBeHidden();
});

test("in the new look the phone More sheet shows the whole email and Sign out reads as a row, not a link", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "The More sheet is a phone layout.");
  const email = uniqueEmail(testInfo, "more-sheet-with-a-rather-long-address");
  await signIn(page, request, email, { look: "new" });
  await page.goto("/beta");
  await page.getByRole("navigation", { name: "App tabs" }).getByRole("button", { name: "More" }).click();
  const sheet = page.getByRole("dialog", { name: "More" });
  const who = sheet.locator(".app-more-who .app-account-email");
  await expect(who).toHaveText(email);
  expect(await who.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  const signOut = sheet.getByRole("button", { name: "Sign out" });
  await signOut.hover();
  expect(await signOut.evaluate((node) => getComputedStyle(node).textDecorationLine)).toBe("none");
});

test("in the new look the phone site tabs let the next tab peek into the edge fade", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "The tab strip scrolls on phones.");
  const email = uniqueEmail(testInfo, "site-tabs");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "orbitbikes.example" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 55, daysAgo: 0, reportUrl: "https://orbitbikes.example/" }
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/beta/sites/orbitbikes.example");
  const strip = page.getByRole("tablist", { name: "Site sections" });
  await expect(strip.getByRole("tab", { name: "Settings" })).toBeAttached();
  await expect(strip).toHaveAttribute("data-more", "end");
  const box = await strip.boundingBox();
  const last = await strip.getByRole("tab", { name: "Settings" }).boundingBox();
  expect(last.x, "part of the cut tab shows inside the strip").toBeLessThan(box.x + box.width - 24);
  expect(await strip.evaluate((node) => getComputedStyle(node).maskImage)).toContain("linear-gradient");
});

test("in the new look Settings General says Appearance applies at once and Save names what it saves", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "general"), { look: "new" });
  await page.goto("/beta/settings");
  const appearance = page.locator("section", { has: page.getByRole("heading", { name: "Appearance" }) });
  await expect(appearance).toContainText("applies at once, with nothing to save");
  await expect(appearance.getByRole("button", { name: /^Save/ })).toHaveCount(0);
  const region = page.locator("section", { has: page.getByRole("heading", { name: "Language and region" }) });
  await expect(region.getByRole("button", { name: "Save language and region" })).toBeVisible();
});

test("in the new look Billing writes money one way, names the plan once and says Fix packs", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "billing-money");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await page.route("**/api/billing/extras", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.allowance = {
      ...(body.allowance || {}),
      level: "ok",
      spentUsd: 0.1,
      totalUsd: 100,
      percent: 0.1,
      byFeature: [{ feature: "AI answers", usd: 0.1 }]
    };
    await route.fulfill({ response, json: body });
  });
  await page.goto("/beta/settings/billing");
  const meter = page.locator(".data-allowance-row strong");
  await expect(meter).toHaveText("$0.10 of $100");
  await expect(page.getByRole("heading", { name: "Fix packs" })).toBeVisible();
  const main = page.locator("#app-main");
  await expect(main.getByText("Agency", { exact: true })).toBeVisible();
  await expect(main).not.toContainText("Agency Workspace");
  await expect(main).not.toContainText("Fix Pack");
  await expect(main).not.toContainText(/\$[\d,]+\.00\b/);
});

test("in the new look verification values fill their box without breaking at a hyphen, with Copy right beside each", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "verify-tokens"), { look: "new" });
  const claimed = await page.evaluate(() =>
    fetch("/api/sites/claim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ host: "newshop.example" })
    }).then((response) => response.status)
  );
  expect(claimed).toBeLessThan(300);
  await page.goto("/beta/sites/newshop.example");
  const rows = page.locator(".verification-record dd:not(.verification-note)");
  await expect(rows.first()).toBeVisible();
  const layout = await rows.evaluateAll((items) =>
    items.map((row) => {
      const code = row.querySelector("code");
      const box = code.getBoundingClientRect();
      const copy = row.querySelector("button").getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(code);
      const lines = [...range.getClientRects()];
      const inner = box.width - 22;
      return {
        gap: copy.left - box.right,
        shortLines: lines.slice(0, -1).filter((line) => line.width < inner - 16).length
      };
    })
  );
  expect(layout.length).toBeGreaterThanOrEqual(5);
  for (const row of layout) {
    expect(row.shortLines, "a long value fills each line of its box, with no break after a hyphen").toBe(0);
    expect(row.gap, "Copy sits right beside its value").toBeLessThanOrEqual(16);
  }
});

test("in the new look Sign out in the phone More sheet stays plain under a pointer, as on a narrow desktop window", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "A phone has no hover; this checks a pointer at phone width.");
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, request, uniqueEmail(testInfo, "more-hover"), { look: "new" });
  await page.goto("/beta");
  await page.getByRole("navigation", { name: "App tabs" }).getByRole("button", { name: "More" }).click();
  const signOut = page.getByRole("dialog", { name: "More" }).getByRole("button", { name: "Sign out" });
  await signOut.hover();
  expect(await signOut.evaluate((node) => getComputedStyle(node).textDecorationLine)).toBe("none");
});

test("in the new look the phone top bar has no hairline at its right edge", async ({ page, request }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signInByEmail(page, request, testInfo, "phone-bar");
  const edge = await page.locator(".app-sidebar").evaluate((element) => getComputedStyle(element).borderInlineEndWidth);
  expect(edge).toBe("0px");
});
