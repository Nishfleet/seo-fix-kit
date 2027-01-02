import { expect, test } from "./fixtures.mjs";

const openList = async (page, path) => {
  await page.goto(`${path}?look=new`);
  await expect(page.locator("main .list-filter")).toHaveClass(/is-wired/);
  const toggle = page.locator("details.api-jump > summary");
  if (await toggle.isVisible()) await toggle.click();
  return page.locator("main .list-filter input");
};

const listed = (page) =>
  page
    .locator("main [data-filter-item]:not([hidden]) a")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")));

const topToBottom = (locator) =>
  locator.evaluateAll((all) => {
    const shown = all.filter((node) => node.getClientRects().length);
    const drawn = [...shown].sort((a, b) => {
      const one = a.getBoundingClientRect();
      const other = b.getBoundingClientRect();
      return Math.abs(one.top - other.top) > 8 ? one.top - other.top : one.left - other.left;
    });
    return { dom: shown.map((node) => node.textContent), drawn: drawn.map((node) => node.textContent) };
  });

test("going back without the back/forward cache filters the list by the word still in the box", async ({ page }) => {
  await page.addInitScript(() => {
    window.addEventListener("pageshow", (event) => {
      window.cameFromCache = event.persisted;
    });
  });
  for (const [path, query] of [
    ["/tools", "sitemap"],
    ["/glossary", "sitemap"],
    ["/integrations", "slack"],
    ["/checks", "sitemap"],
    ["/docs/api", "run audit"]
  ]) {
    const input = await openList(page, path);
    const all = (await listed(page)).length;
    await input.fill(query);
    const filtered = await listed(page);
    expect(filtered.length, path).toBeLessThan(all);
    await page.goto("/about?look=new");
    await page.goBack();
    await expect(input, path).toHaveValue(query);
    await expect.poll(() => listed(page), { message: path }).toEqual(filtered);
    expect(await page.evaluate(() => window.cameFromCache), path).toBe(false);
  }
});

test("an empty find box result is tabbed through in the order it is drawn", async ({ page }) => {
  for (const [path, box, query] of [
    ["/tools", "Find a tool", "sitemap compressor"],
    ["/checks", "Find a check", "sitemap compressor"],
    ["/docs", "Search the help centre", "refund zzqq"]
  ]) {
    await page.goto(`${path}?look=new`);
    const input = page.getByRole("searchbox", { name: box });
    if (path !== "/docs") await expect(page.locator("main .list-filter")).toHaveClass(/is-wired/);
    await input.fill(query);
    const empty = page.locator("main .filter-empty");
    await expect(empty).toContainText("Closest matches.");
    const order = await topToBottom(empty.locator("a, button"));
    expect(order.dom.length, path).toBeGreaterThan(path === "/docs" ? 0 : 1);
    expect(order.dom, path).toEqual(order.drawn);
  }
});

test("filtered endpoints are tabbed through in the order they are drawn", async ({ page }) => {
  for (const query of ["run audit", "report", "site"]) {
    const input = await openList(page, "/docs/api");
    await input.fill(query);
    const order = await topToBottom(page.locator("main [data-filter-item]:not([hidden]) a"));
    expect(order.dom.length, query).toBeGreaterThan(0);
    expect(order.dom, query).toEqual(order.drawn);
  }
});

test("going back without the back/forward cache keeps the chosen integration group", async ({ page }) => {
  await page.addInitScript(() => {
    window.addEventListener("pageshow", (event) => {
      window.cameFromCache = event.persisted;
    });
  });
  const input = await openList(page, "/integrations");
  const chip = page.locator("main .group-chips button").nth(2);
  const rows = page.locator("main .growth-section:not(.is-off) [data-filter-item]:not([hidden])");
  const all = await rows.count();
  for (const query of ["", "a"]) {
    await input.fill(query);
    await chip.click();
    const chosen = await rows.count();
    expect(chosen).toBeLessThan(all);
    await page.goto("/about?look=new");
    await page.goBack();
    await expect(chip, query).toHaveAttribute("aria-pressed", "true");
    await expect(input, query).toHaveValue(query);
    await expect(rows, query).toHaveCount(chosen);
    expect(await page.evaluate(() => window.cameFromCache), query).toBe(false);
  }
  await input.fill("slack");
  await page.goto("/about?look=new");
  await page.goBack();
  await expect(page.locator('main .group-chips button[data-target=""]')).toHaveAttribute("aria-pressed", "true");
});

test("a restored integration group chip is brought into view without moving the page", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openList(page, "/integrations");
  const chip = page.locator("main .group-chips button", { hasText: "Developers and AI agents" });
  const inStrip = () =>
    chip.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const frame = node.parentElement.getBoundingClientRect();
      return box.left >= frame.left - 1 && box.right <= frame.right + 1;
    });
  await chip.click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.reload();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await expect.poll(inStrip).toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});
