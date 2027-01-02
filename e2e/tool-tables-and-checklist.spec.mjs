import { expect, test } from "./fixtures.mjs";

const PHONE = { width: 390, height: 640 };

async function open(page, path, look) {
  await page.goto(`/?look=${look}`);
  await page.goto(path);
}

const picker = (page) => page.getByRole("group", { name: /^Match your columns/ });

test("the column choice says how the first row is read, and follows the tick", async ({ page }) => {
  await open(page, "/tools/schema", "new");
  await page.getByLabel("Type", { exact: true }).selectOption("FAQPage");
  await page.locator("#tool-faq").fill("Query\tReply\nDo you ship abroad?\tYes.\nCan I return it?\tSure.");
  const heading = picker(page).getByLabel("First row is a heading");
  await expect(heading).toBeChecked();
  await expect(heading).toHaveAccessibleDescription(
    "Row 1 (Query, Reply) is read as a heading and left out of the result."
  );
  await expect(page.locator("[data-tool-output] [data-code]")).not.toContainText("Query");
  await heading.uncheck();
  await expect(heading).toHaveAccessibleDescription(
    "Row 1 (Query, Reply) is read as data and goes into the result. Tick the box above if it is a heading."
  );
});

for (const look of ["new", "old"]) {
  test(`a phone says by the paste box that columns are chosen further down, in the ${look} look`, async ({ page }) => {
    await page.setViewportSize(PHONE);
    await open(page, "/tools/redirects", look);
    await page.locator("#tool-rules").fill("Alpha,Beta\n/old,/new\n/gone,/here");
    const jump = page.getByRole("link", { name: "Choose your columns below" });
    await expect(jump).toBeVisible();
    const field = await page.locator('[data-field="rules"]').evaluate((node) => {
      const [hint, link] = [node.querySelector(".tool-help"), node.querySelector(".column-picker-jump")];
      return {
        last: node.lastElementChild === link,
        gap: link.getBoundingClientRect().top - hint.getBoundingClientRect().bottom
      };
    });
    expect(field.last, "after the paste box and its hint").toBe(true);
    expect(field.gap, "right under the hint").toBeLessThanOrEqual(16);
    const link = await jump.boundingBox();
    expect(link.height).toBeGreaterThanOrEqual(44);
    await jump.evaluate((node) => (window.firstJump = node));
    await page.locator("#tool-rules").fill("Alpha,Beta\n/old,/new\n/gone,/there");
    expect(await jump.evaluate((node) => node === window.firstJump), "the same link after another edit").toBe(true);
    await jump.click();
    await expect(picker(page)).toBeInViewport();
    await picker(page).getByLabel("Old address").selectOption({ index: 1 });
    await picker(page).getByLabel("New address").selectOption({ index: 2 });
    await expect(jump).toHaveCount(0);
    await page.locator("#tool-rules").fill("Alpha,Beta\n/old,/new");
    await page.locator("#tool-rules").fill("Gamma,Delta\n/old,/new\n/gone,/here");
    await expect(jump).toHaveCount(1);
    await page.locator("#tool-rules").fill("/old /new");
    await expect(jump).toHaveCount(0);
  });
}

test("a wide screen shows the column choice beside the paste box, with no extra link", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await open(page, "/tools/redirects", "new");
  await page.locator("#tool-rules").fill("Alpha,Beta\n/old,/new\n/gone,/here");
  await expect(picker(page)).toBeVisible();
  await expect(page.locator(".column-picker-jump")).toBeHidden();
});

for (const look of ["new", "old"]) {
  for (const width of [320, 1440]) {
    test(`tabbing back up the checklist keeps focus below the progress bar at ${width}px in the ${look} look`, async ({
      page
    }) => {
      await page.setViewportSize({ width, height: 640 });
      await open(page, "/tools/seo-checklist", look);
      await expect(page.locator(".checklist-undo")).toHaveCount(1);
      await page.locator('[data-checklist] input[type="checkbox"]').nth(30).focus();
      const covered = [];
      for (let step = 0; step < 30; step += 1) {
        await page.keyboard.press("Shift+Tab");
        const under = await page.evaluate(() => {
          const at = document.activeElement;
          if (!at.closest(".checklist-item")) return "";
          const bar = document.querySelector(".checklist-progress").getBoundingClientRect();
          return at.getBoundingClientRect().top < bar.bottom ? at.getAttribute("name") || at.textContent : "";
        });
        if (under) covered.push(under);
      }
      expect(covered).toEqual([]);
    });
  }

  test(`no list text shows between the header and the stuck progress bar, in the ${look} look`, async ({ page }) => {
    await page.setViewportSize(PHONE);
    await open(page, "/tools/seo-checklist", look);
    await page.evaluate(() => window.scrollTo(0, 900));
    const showing = await page.evaluate(() => {
      const bar = document.querySelector(".checklist-progress").getBoundingClientRect();
      const floor = document.querySelector(".site-header").getBoundingClientRect().bottom;
      const seen = [];
      for (let y = Math.ceil(floor); y < bar.top; y += 1)
        if (!document.elementFromPoint(bar.left + 40, y)?.closest(".checklist-progress")) seen.push(y);
      return seen;
    });
    expect(showing).toEqual([]);
  });
}

test("the progress bar stays on one row on a phone, and the Undo line goes once you scroll on", async ({
  browser,
  baseURL
}) => {
  const context = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await open(page, "/tools/seo-checklist", "new");
  await expect(page.locator(".checklist-undo")).toHaveCount(1);
  const bar = page.locator(".checklist-progress");
  expect((await bar.boundingBox()).height).toBeLessThanOrEqual(72);
  await page.locator('[data-checklist] input[type="checkbox"]').first().check();
  await page.getByRole("button", { name: "Clear ticks" }).click();
  const undo = page.getByRole("button", { name: "Undo" });
  await expect(undo).toBeVisible();
  await page.evaluate(() => document.activeElement.blur());
  await page.evaluate(() => window.scrollBy(0, 900));
  await expect(undo).toHaveCount(0);
  await context.close();
});

for (const look of ["new", "old"]) {
  test(`on a 320px phone the stuck progress keeps its count and button on one row, in the ${look} look`, async ({
    browser,
    baseURL
  }) => {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 320, height: 800 },
      hasTouch: true,
      isMobile: true
    });
    const page = await context.newPage();
    await open(page, "/tools/seo-checklist", look);
    await expect(page.locator(".checklist-undo")).toHaveCount(1);
    await page.locator('[data-checklist] input[type="checkbox"]').evaluateAll((boxes) => {
      for (const box of boxes) box.click();
    });
    const bar = page.locator(".checklist-progress");
    const middle = async (part) => {
      const box = await bar.locator(part).boundingBox();
      return box.y + box.height / 2;
    };
    expect(Math.abs((await middle("p >> nth=0")) - (await middle("[data-reset-checklist]")))).toBeLessThanOrEqual(2);
    expect((await bar.boundingBox()).height).toBeLessThanOrEqual(70);
    await expect(bar.getByRole("progressbar")).toBeVisible();
    await bar.getByRole("button", { name: "Clear ticks" }).click();
    await expect(bar.getByRole("button", { name: "Undo" })).toBeVisible();
    expect((await bar.boundingBox()).height).toBeLessThanOrEqual(125);
    await context.close();
  });

  test(`a ticked item strikes its text, not its badge or tool link, in the ${look} look`, async ({ page }) => {
    await open(page, "/tools/seo-checklist", look);
    await expect(page.locator(".checklist-undo")).toHaveCount(1);
    const struck = await page.locator(".checklist-item").evaluateAll((items) => {
      const isStruck = (element, item) => {
        for (let at = element; at !== item; at = at.parentElement)
          if (getComputedStyle(at).textDecorationLine.includes("line-through")) return true;
        return false;
      };
      for (const item of items) item.querySelector("input").click();
      return {
        texts: items.filter((item) => !isStruck(item.querySelector("span > span"), item)).length,
        extras: items
          .flatMap((item) => [...item.querySelectorAll("em, a")].map((extra) => [extra, item]))
          .filter(([extra, item]) => isStruck(extra, item)).length
      };
    });
    expect(struck).toEqual({ texts: 0, extras: 0 });
    await expect(page.locator(".checklist-item em").first()).toBeVisible();
    await page.locator('[data-checklist] input[type="checkbox"]').evaluateAll((boxes) => {
      for (const box of boxes) box.click();
    });
  });
}

test("the column choice for a wide export names three headings and counts the rest", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page, "/tools/sitemap-generator", "new");
  const header = ["Address", "Content Type", "Status Code", ...Array.from({ length: 29 }, (_, i) => `Measure ${i}`)];
  const row = header.map((_, i) => (i ? "x" : "https://a.example/p"));
  await page.locator("#tool-urls").fill(`${header.join("\t")}\n${row.join("\t")}`);
  const heading = picker(page).getByLabel("First row is a heading");
  await expect(heading).toHaveAccessibleDescription(
    "Row 1 (Address, Content Type, Status Code and 29 more) is read as a heading and left out of the result."
  );
  expect((await picker(page).locator(".column-picker-state").boundingBox()).height).toBeLessThanOrEqual(90);
});

test("a live check announces its count once", async ({ page }) => {
  await page.route("**/api/tools/live", (route) =>
    route.fulfill({
      json: { url: "https://shop.example/", finalUrl: "https://shop.example/", status: 404, chain: [], headers: {} }
    })
  );
  await open(page, "/tools/redirect-checker", "new");
  await page.getByLabel("Page URL").fill("https://shop.example/");
  await page.locator("[data-tool-run]").click();
  await expect(page.locator("[data-tool-output] .tool-status")).toHaveText("1 thing to fix");
  await expect(page.locator("[data-tool-live]")).toHaveText("1 thing to fix.");
});
