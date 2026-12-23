import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

test("in the new look a client row stays marked while its panel is open, with a 12-week line", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "clients-look");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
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
  await expect(panel.getByText("−14 since the audit before")).toBeVisible();
  await expect(panel.getByRole("img", { name: /Score over the last 12 weeks: 90, 84, 70/ })).toBeVisible();
  await expect(falling).toHaveAttribute("aria-current", "true");
  await expect(panel.getByText("1 of 2")).toBeVisible();
  await panel.getByRole("button", { name: "Next client" }).click();
  await expect(page.getByRole("dialog", { name: "steady.example" })).toBeVisible();
  await page.getByRole("button", { name: "Previous client" }).click();
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(falling).not.toHaveAttribute("aria-current", "true");

  await table.getByRole("button", { name: "Score" }).click();
  const sorted = page.getByRole("table", { name: "Clients", exact: true });
  await expect(sorted.getByRole("row").nth(1)).toContainText("steady.example");
  await expect(sorted.getByRole("columnheader", { name: /Score/ })).toHaveAttribute("aria-sort", "descending");

  await page.goto("/beta/agency?look=old");
  await expect(page.getByRole("list", { name: "Clients, needing attention first" })).toBeVisible();
});

test("in the new look Prospects keeps one main button and checks a list from a side panel", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "prospects-look");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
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
  await expect(page.locator(".agency-page .nl-empty"), "no dashed empty box").toHaveCount(0);
  await expect(page.locator(".agency-nl-empty")).toContainText("No prospects yet.");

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
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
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
  await expect(strip).toHaveAttribute("data-more", "start");
  const [stripBox, tabBox] = await Promise.all([strip.boundingBox(), active.boundingBox()]);
  expect(tabBox.x, "the active tab is scrolled into view").toBeGreaterThanOrEqual(stripBox.x - 1);
  expect(tabBox.x + tabBox.width).toBeLessThanOrEqual(stripBox.x + stripBox.width + 1);
  expect(await strip.evaluate((tabs) => getComputedStyle(tabs).maskImage), "a fade where more tabs sit").toContain(
    "gradient"
  );
  await page.getByRole("tab", { name: /Clients/ }).click();
  await expect(strip).toHaveAttribute("data-more", "end");
  await page.getByRole("tab", { name: "Lead widget" }).click();

  await expect(page.locator(".agency-nl-state")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Embed code and style" })).toHaveCount(0);
  await switcher.click();
  await expect(switcher).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("link", { name: "Embed code and style" })).toBeVisible();
  expect((await (await page.request.get("/api/agency/widget")).json()).active).toBe(true);
  await switcher.click();
  await expect(switcher).toHaveAttribute("aria-checked", "false");
  expect((await (await page.request.get("/api/agency/widget")).json()).active).toBe(false);
});
