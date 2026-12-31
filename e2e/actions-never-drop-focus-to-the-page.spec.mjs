import { expect, test, uniqueEmail } from "./fixtures.mjs";
import { busyReport, reportMenu, seed, signIn } from "./support/report-session.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */

/** @param {Page} page */
const focusHolder = (page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    if (!active || active === document.body || active === document.documentElement) return "the page body";
    return active.getClientRects().length ? "something on screen" : "something not drawn";
  });

/** @param {Page} page @param {Locator} control @param {"keyboard" | "mouse"} by */
async function pressUntilItLeaves(page, control, by) {
  await expect(control).toBeVisible();
  const node = await control.elementHandle();
  if (by === "keyboard") {
    await control.focus();
    await page.keyboard.press("Enter");
  } else await control.click();
  await page.waitForFunction((element) => !element?.isConnected || !element.getClientRects().length, node);
}

/** @param {Page} page @param {string} action @param {Locator} control @param {"keyboard" | "mouse"} [by] */
async function walk(page, action, control, by = "keyboard") {
  await test.step(`${action} by ${by}`, async () => {
    await pressUntilItLeaves(page, control, by);
    await expect.soft.poll(() => focusHolder(page), `${action} by ${by}`).toBe("something on screen");
  });
}

test("Repair board actions that replace or remove their button keep focus on the page's controls", async ({
  page,
  request
}, testInfo) => {
  test.setTimeout(90_000);
  await busyReport(page, request, testInfo, "kept-board");
  await reportMenu(page, "Repair board");
  const board = page.locator(".team-repair-panel");
  const rows = board.locator(".issue-board-row");

  for (const [index, by] of /** @type {const} */ ([
    [0, "keyboard"],
    [1, "mouse"]
  ])) {
    const row = rows.nth(index);
    await row.locator("summary").first().click();
    const draft = row.getByRole("button", { name: "Draft change" });
    await draft.click();
    await walk(page, "Approve a draft", row.getByRole("button", { name: "Approve" }), by);
    const applied = row.getByRole("button", { name: "Mark applied" });
    await expect.soft(applied, "Approve moves on to Mark applied").toBeFocused();
    await walk(page, "Mark applied", applied, by);
    await expect
      .soft(row.getByRole("button", { name: "Mark fixed" }), "Mark applied moves on to Mark fixed")
      .toBeFocused();
  }

  const ignored = rows.nth(2);
  const after = await rows.nth(3).getByRole("heading", { level: 3 }).textContent();
  await ignored.locator("summary").first().click();
  await ignored.getByRole("button", { name: "Draft change" }).click();
  await walk(page, "Ignore a draft", ignored.getByRole("button", { name: "Ignore" }));
  await expect
    .soft(
      rows.filter({ hasText: after ?? "" }).getByRole("checkbox"),
      "the ignored row leaves the list and the next row takes focus"
    )
    .toBeFocused();

  await rows.nth(3).getByRole("checkbox").check();
  await walk(page, "Clear the selection", page.getByRole("button", { name: "Clear", exact: true }), "mouse");

  await board.getByRole("button", { name: "Invite" }).click();
  await walk(page, "Cancel an invite", board.getByRole("button", { name: "Cancel" }).first());
});

test("closing drawers, banners and forms never drops focus to the page, with and without motion", async ({
  page,
  request
}, testInfo) => {
  test.setTimeout(90_000);
  const email = await signIn(page, request, testInfo, "kept-drawers");

  const nudge = page.getByRole("region", { name: "Sign in without email" });
  await walk(page, "Dismiss the passkey line", nudge.getByRole("button", { name: "Dismiss" }), "mouse");

  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new#share`);

  for (const motion of /** @type {const} */ (["reduce", "no-preference"])) {
    await page.emulateMedia({ reducedMotion: motion });
    for (const title of ["Client summary", "Proposal", "Branding", "Score badge"]) {
      const row = page.locator(".share-nl-row", { hasText: title });
      for (const how of ["Escape", "Close"]) {
        await row.focus();
        await page.keyboard.press("Enter");
        const drawer = page.getByRole("dialog", { name: title });
        await expect(drawer).toBeVisible();
        if (how === "Escape") await page.keyboard.press("Escape");
        else await drawer.getByRole("button", { name: "Close", exact: true }).click();
        await expect(drawer).toHaveCount(0);
        await expect.soft(row, `${title} closed by ${how}, motion ${motion}`).toBeFocused();
      }
    }
  }

  await page.goto(`/beta/reports/${id}?look=new`);
  await page.locator(".finding-row-button").first().click();
  const problem = page.locator("dialog.problem-panel");
  await problem.getByText("More details").click();
  await problem.getByRole("button", { name: "Ignore this problem" }).click();
  await walk(page, "Cancel ignoring", problem.getByRole("button", { name: "Cancel", exact: true }));
  await problem.getByRole("button", { name: "Ignore this problem" }).click();
  await walk(page, "Ignore a problem", problem.getByRole("button", { name: "Ignore", exact: true }));
});

test("revoking, removing and undoing by keyboard or mouse leaves focus on the page's controls", async ({
  page,
  request
}, testInfo) => {
  test.setTimeout(90_000);
  const email = await signIn(page, request, testInfo, "kept-lists");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  const mate = uniqueEmail(testInfo, "kept-mate");
  expect((await page.request.post("/api/team/members", { data: { email: mate, role: "editor" } })).ok()).toBe(true);
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "goner.example" } });
  const id = await seed(request, { ownerEmail: email, reportUrl: "https://orbitbikes.example/" });

  await page.goto("/beta/developers?look=new");
  const create = page.getByRole("button", { name: "Create API key" });
  await create.click();
  await page.getByLabel("Name (optional)").fill("Kept key");
  await page.getByRole("button", { name: "Create API key" }).click();
  const key = page.getByRole("row").filter({ hasText: "Kept key" });
  await key.getByRole("button", { name: "Revoke" }).click();
  await walk(page, "Revoke an API key", page.getByRole("button", { name: "Revoke key" }));

  await page.goto("/beta/settings/team?look=new");
  const teammate = page.getByRole("listitem").filter({ hasText: mate });
  await walk(page, "Ask to remove a teammate", teammate.getByRole("button", { name: "Remove", exact: true }));
  await walk(page, "Keep the teammate", teammate.getByRole("button", { name: "Cancel" }), "mouse");
  await teammate.getByRole("button", { name: "Remove", exact: true }).click();
  await walk(page, "Remove a teammate", teammate.getByRole("button", { name: "Confirm remove" }), "mouse");

  await page.goto(`/beta/reports/${id}?look=new#share`);
  await page.getByRole("button", { name: "Create link" }).click();
  await page.getByRole("button", { name: "Revoke", exact: true }).first().click();
  await walk(page, "Revoke a share link", page.getByRole("button", { name: "Revoke link" }));

  await page.goto("/beta/sites/goner.example?look=new#settings");
  const remove = page.locator(".site-remove");
  await remove.getByRole("button", { name: "Remove", exact: true }).click();
  await walk(page, "Remove a site", remove.getByRole("button", { name: /^Remove goner\.example/ }), "mouse");

  const toasts = page.getByRole("region", { name: /Notifications/ });
  await walk(page, "Dismiss a toast", toasts.getByRole("button", { name: "Dismiss" }).first(), "mouse");
});

test("a pressed control that the app takes away is never left as focus on the page", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, testInfo, "kept-any");
  await page.evaluate(() => {
    const extra = document.createElement("section");
    extra.setAttribute("aria-label", "Any panel");
    extra.innerHTML = '<p>Kept</p><button type="button">Take me away</button>';
    extra.querySelector("button")?.addEventListener("click", (event) => /** @type {Element} */ (event.target).remove());
    document.querySelector("main")?.append(extra);
  });
  await walk(page, "A control with no code of its own", page.getByRole("button", { name: "Take me away" }));
  await expect(page.getByRole("region", { name: "Any panel" })).toBeFocused();
});

test("taking a pressed control away never scrolls the pressed spot off screen", async ({ page, request }, testInfo) => {
  await signIn(page, request, testInfo, "kept-still");
  await page.evaluate(() => {
    const extra = document.createElement("section");
    extra.setAttribute("aria-label", "Any panel");
    extra.innerHTML = '<p style="height: 300px">Kept</p><button type="button">Take me away</button>';
    extra.querySelector("button")?.addEventListener("click", (event) => /** @type {Element} */ (event.target).remove());
    const after = document.createElement("div");
    after.style.height = "200vh";
    document.querySelector("main")?.prepend(extra, after);
  });
  const panel = page.getByRole("region", { name: "Any panel" });
  await panel.evaluate((element) => window.scrollBy(0, element.getBoundingClientRect().top + 200));
  const before = await page.evaluate(() => window.scrollY);
  await walk(page, "A control below a cut-off panel", page.getByRole("button", { name: "Take me away" }), "mouse");
  await expect(panel).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
});

test("ignoring a draft in the All view keeps the row where it was pressed and focuses Draft change", async ({
  page,
  request
}, testInfo) => {
  const id = await busyReport(page, request, testInfo, "kept-ignore");
  await page.goto(`/beta/reports/${id}?look=new&board=all`);
  await reportMenu(page, "Repair board");
  const row = page.locator(".team-repair-panel .issue-board-row").nth(3);
  await row.locator("summary").first().click();
  const draft = row.getByRole("button", { name: "Draft change" });
  await draft.click();
  const ignore = row.getByRole("button", { name: "Ignore" });
  await expect(ignore).toBeEnabled();
  await ignore.evaluate((element) => window.scrollBy(0, element.getBoundingClientRect().top - 150));
  const before = await page.evaluate(() => window.scrollY);
  await ignore.click();
  await expect(ignore).toHaveCount(0);
  await expect(draft).toBeFocused();
  await expect(draft).toBeInViewport();
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(80);
});

test.describe("a load that is tried again", () => {
  test.use({ allowFailedRequests: true });

  test("moves focus to the heading of what replaces the error, by keyboard or mouse", async ({
    page,
    request
  }, testInfo) => {
    test.setTimeout(90_000);
    const email = await signIn(page, request, testInfo, "kept-retry");
    await request.post("/__e2e/plan", {
      data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true }
    });
    for (const [address, path, by] of /** @type {const} */ ([
      ["/beta/settings/team", "/api/team", "keyboard"],
      ["/beta/settings/general", "/api/account/regional", "mouse"],
      ["/beta/settings/billing", "/api/billing/summary", "keyboard"],
      ["/beta/agency", "/api/agency/clients", "keyboard"],
      ["/beta/developers/integrations", "/api/gohighlevel", "mouse"]
    ])) {
      await test.step(address, async () => {
        await page.goto("/api/health");
        let broken = true;
        await page.route(
          (url) => url.pathname === path,
          (route) => (broken ? route.fulfill({ status: 500, json: { ok: false, error: "Broken." } }) : route.fallback())
        );
        await page.goto(`${address}?look=new`);
        const retry = page.locator("main").getByRole("button", { name: "Try again" });
        await expect(retry).toBeVisible();
        broken = false;
        await walk(page, `Try again on ${address}`, retry, by);
        await expect.soft(page.locator("main :is(h1, h2, h3):focus"), `${address} heading`).toHaveCount(1);
      });
    }
  });
});
