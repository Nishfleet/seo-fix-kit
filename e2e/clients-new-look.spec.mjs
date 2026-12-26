import { NEW_LOOK_ON } from "../shared/new-look-switch.js";
import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look a client row stays marked while its panel is open, with a 12-week line", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "clients-look");
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });

  const seed = (host, score, daysAgo) =>
    request.post("/__e2e/reports", { data: { ownerEmail: email, score, daysAgo, reportUrl: `https://${host}/` } });
  await seed("falling.example", 90, 16);
  await seed("falling.example", 84, 9);
  await seed("falling.example", 70, 2);
  await seed("steady.example", 80, 1);

  await page.goto("/beta/agency?look=new");
  const table = page.getByRole("table", { name: "Clients, needing attention first" });
  const falling = table.getByRole("row").filter({ hasText: "falling.example" });
  await expect(table.getByRole("row").nth(1)).toContainText("falling.example");
  if (!isMobile) {
    await expect(falling).toContainText("−14");
    await expect(falling.getByRole("img", { name: "Score over 12 weeks: 90, 84, 70" })).toBeVisible();
    await expect(table.getByRole("row").filter({ hasText: "steady.example" }).getByRole("img")).toHaveCount(0);
  }

  await falling.getByRole("button", { name: /falling\.example/ }).click();
  const panel = page.getByRole("dialog", { name: "falling.example" });
  await expect(panel.getByText("−14 since the last check")).toBeVisible();
  await expect(panel).not.toContainText("found since");
  const chart = panel.getByRole("slider", { name: "Score over the last 12 weeks" });
  await expect(chart).toBeVisible();
  await expect(panel.locator(".nl-chart-grid").first()).toBeVisible();
  await expect(panel.getByRole("table", { name: "Score over the last 12 weeks" })).toContainText("70");
  await expect(falling).toHaveAttribute("aria-current", "true");
  await expect(panel.getByText("1 of 2")).toBeVisible();
  await panel.getByRole("button", { name: "Next client" }).click();
  await expect(page.getByRole("dialog", { name: "steady.example" })).toBeVisible();
  await page.getByRole("button", { name: "Previous client" }).click();
  await expect(panel).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("dialog", { name: "steady.example" })).toBeVisible();
  await page.keyboard.press("k");
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(falling.getByRole("button", { name: /falling\.example/ })).toBeFocused();
  await expect(falling).not.toHaveAttribute("aria-current", "true");

  await table.getByRole("button", { name: "Score" }).click();
  const sorted = page.getByRole("table", { name: "Clients", exact: true });
  await expect(sorted.getByRole("row").nth(1)).toContainText("steady.example");
  await expect(sorted.getByRole("columnheader", { name: /Score/ })).toHaveAttribute("aria-sort", "descending");

  if (!NEW_LOOK_ON) {
    await page.goto("/beta/agency?look=old");
    await expect(page.getByRole("list", { name: "Clients, needing attention first" })).toBeVisible();
  }
});

test("in the new look Prospects keeps one main button and checks a list from a side panel", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "prospects-look");
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 70, daysAgo: 1, reportUrl: "https://client.example/" }
  });

  await page.goto("/beta/agency?look=new");
  await page.getByRole("tab", { name: "Prospects" }).click();
  await expect(page.getByRole("button", { name: "Add a client" }), "the main button stays put").toHaveClass(
    /^app-button$/
  );
  await expect(page.locator(".agency-page .app-button:not(.app-button-secondary)")).toHaveCount(1);
  const empty = page.locator(".agency-page .app-empty-state");
  await expect(empty, "one empty state").toHaveCount(1);
  await expect(empty).toContainText("No prospects yet");
  await expect(empty, "an empty tab fills the page").toHaveAttribute("data-size", "page");
  await expect(empty.getByRole("heading", { name: "No prospects yet" })).toBeVisible();
  await expect(empty.locator(".app-empty-art"), "it draws a client card").toHaveAttribute("data-kind", "client");

  await page.getByRole("button", { name: "Check a list" }).click();
  const panel = page.getByRole("dialog", { name: "Check a list" });
  await panel.getByLabel("Websites, one per line").fill("one.example\ntwo.example");
  await panel.getByRole("button", { name: "Check these sites" }).click();
  await expect(panel).toHaveCount(0);
  const table = page.getByRole("table", { name: "Prospects ranked by need" });
  await expect(table.getByRole("row")).toHaveCount(3);
  await expect(table).toContainText("one.example");
  await expect(page.getByRole("button", { name: "Check a list" })).toHaveClass(/app-button-secondary/);
  await expect(page.locator(".agency-page .app-button:not(.app-button-secondary)")).toHaveCount(1);
});

test("in the new look the Lead widget tab shows on a phone and the widget turns on with a switch", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "widget-look");
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 70, daysAgo: 1, reportUrl: "https://client.example/" }
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/beta/agency?look=new&tab=widget");
  const strip = page.getByRole("tablist", { name: "Agency tools" });
  const active = page.getByRole("tab", { name: "Lead widget" });
  await expect(active).toHaveAttribute("aria-selected", "true");
  const switcher = page.getByRole("switch", { name: "Widget" });
  await expect(switcher).toHaveAttribute("aria-checked", "false");
  const overflows = await strip.evaluate((tabs) => tabs.scrollWidth > tabs.clientWidth + 1);
  if (overflows) {
    await expect(strip).toHaveAttribute("data-more", /start/);
    expect(await strip.evaluate((tabs) => getComputedStyle(tabs).maskImage), "a fade where more tabs sit").toContain(
      "gradient"
    );
  } else {
    await expect(strip).not.toHaveAttribute("data-more", /./);
  }
  const [stripBox, tabBox] = await Promise.all([strip.boundingBox(), active.boundingBox()]);
  expect(tabBox.x, "the active tab is scrolled into view").toBeGreaterThanOrEqual(stripBox.x - 1);
  expect(tabBox.x + tabBox.width).toBeLessThanOrEqual(stripBox.x + stripBox.width + 1);
  await page.getByRole("tab", { name: /Clients/ }).click();
  if (overflows) await expect(strip).toHaveAttribute("data-more", /end/);
  await page.getByRole("tab", { name: "Lead widget" }).click();

  await expect(page.locator(".agency-nl-state")).toHaveCount(0);
  await expect(page.locator(".agency-nl-rows"), "one rule under the tabs, not two").toHaveCSS(
    "border-top-width",
    "0px"
  );
  for (const [group, count] of [
    ["Getting found", 5],
    ["Site health", 4],
    ["AI and ads", 3]
  ])
    await expect(page.getByRole("group", { name: group }).getByRole("checkbox")).toHaveCount(count);
  await expect(page.getByRole("link", { name: "Embed code and style" })).toHaveCount(0);
  await expect(page.locator(".agency-nl-switch-state")).toHaveText("Off. Visitors can't run an audit from the box.");
  await switcher.click();
  await expect(switcher).toHaveAttribute("aria-checked", "true");
  await expect(page.locator(".agency-nl-switch-state")).toHaveText(
    "On. Visitors can run an audit from the box on your site."
  );
  await expect(page.getByRole("link", { name: "Embed code and style" })).toBeVisible();
  expect((await (await page.request.get("/api/agency/widget")).json()).active).toBe(true);
  await switcher.click();
  await expect(switcher).toHaveAttribute("aria-checked", "false");
  expect((await (await page.request.get("/api/agency/widget")).json()).active).toBe(false);
});

test("in the new look Clients keeps a long unnamed host on one line like Sites, and puts the lowest score first after the fallers", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "clients-order");
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const longHost = "shop-number-one-with-a-really-long-name.international-outlet.example";
  for (const [host, score] of [
    ["high.example", 93],
    [longHost, 52],
    ["middle.example", 70]
  ]) {
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score, daysAgo: 1, reportUrl: `https://${host}/` }
    });
  }

  await page.goto("/beta/agency?look=new");
  const table = page.getByRole("table", { name: "Clients, needing attention first" });
  const rows = table.locator("tbody tr");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText(longHost);
  await expect(rows.nth(1)).toContainText("middle.example");
  await expect(rows.nth(2)).toContainText("high.example");
  const name = rows.nth(0).locator(".agency-nl-name");
  expect(
    await name.evaluate(
      (node) => getComputedStyle(node).whiteSpace === "nowrap" && node.getBoundingClientRect().height < 30
    ),
    "the host stays on one line"
  ).toBe(true);
  await expect(name).toHaveAttribute("title", longHost);
  expect(await name.textContent()).toBe(longHost);
});

test("in the new look an empty Proposals tab fills the page and leads to a report", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "proposals-empty");
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 70, daysAgo: 1, reportUrl: "https://client.example/" }
  });

  await page.goto("/beta/agency?look=new&tab=proposals");
  const empty = page.locator(".agency-page .app-empty-state");
  await expect(empty.getByRole("heading", { name: "No proposals yet" })).toBeVisible();
  await expect(empty, "an empty tab fills the page").toHaveAttribute("data-size", "page");
  await expect(empty.locator(".app-empty-art"), "it draws a priced proposal").toHaveAttribute("data-kind", "proposal");
  await empty.getByRole("link", { name: "Open a report" }).click();
  await expect(page).toHaveURL(/\/beta\/reports/);
});
