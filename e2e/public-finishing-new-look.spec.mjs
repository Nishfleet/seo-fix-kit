import { expect, test } from "./fixtures.mjs";

async function open(page, path, width, height = 900) {
  await page.setViewportSize({ width, height });
  await page.goto(`${path}${path.includes("?") ? "&" : "?"}look=new`);
}

const linesLedByADot = (page) =>
  page.evaluate(() => {
    const led = [];
    const walk = document.createTreeWalker(document.querySelector("main"), window.NodeFilter.SHOW_TEXT);
    for (let node; (node = walk.nextNode());) {
      const at = node.data.indexOf("·");
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + 1);
      const dot = range.getClientRects()[0];
      if (!dot?.width) continue;
      let block = node.parentElement;
      while (getComputedStyle(block).display === "inline") block = block.parentElement;
      const all = document.createRange();
      all.selectNodeContents(block);
      const top = Math.min(...[...all.getClientRects()].filter((box) => box.width).map((box) => box.top));
      const left = block.getBoundingClientRect().left + parseFloat(getComputedStyle(block).paddingLeft);
      if (dot.top > top + dot.height * 0.8 && dot.left - left < 6) led.push(block.textContent.trim().slice(0, 80));
    }
    return led;
  });

test.describe("a refused sign-up address", { tag: "@public" }, () => {
  test.use({ allowFailedRequests: true });

  test("is marked on the email field, which takes focus until it is edited", async ({ page }) => {
    await open(page, "/", 390, 844);
    const form = page.locator("#get-started");
    const email = form.locator("#email");
    await email.fill("a@b");
    await form.getByRole("button", { name: "Start free" }).click();
    await expect(email).toHaveAttribute("aria-invalid", "true");
    await expect(email).toBeFocused();
    await expect(email).toHaveAccessibleDescription("Enter a valid email address.");
    await email.pressSequentially(".co");
    await expect(email).not.toHaveAttribute("aria-invalid");
  });

  test("in the support chat is marked on the email field", async ({ page }) => {
    await open(page, "/support", 390, 844);
    await page.waitForFunction(() => document.querySelector("#sfk-chat"));
    await page.locator("main .support-chat").click();
    await page.locator("#sfk-chat-message").fill("Can you look at my report?");
    const email = page.locator("#sfk-chat-email");
    await email.fill("a@b");
    await page.clock.fastForward(5_000);
    await page.locator("#sfk-chat .sfk-chat-send").click();
    await expect(email).toHaveAttribute("aria-invalid", "true");
    await expect(email).toBeFocused();
    await expect(email).toHaveAccessibleDescription("Enter a full email address.");
  });
});

test("a click outside the open endpoint menu closes it even when the menu holds no focus", async ({ page }) => {
  for (const [width, height] of [
    [320, 700],
    [390, 844],
    [844, 390]
  ]) {
    await open(page, "/docs/api", width, height);
    const menu = page.locator("main details.api-jump");
    await menu.locator(":scope > summary").click();
    await menu.getByRole("searchbox").click();
    await expect(menu, `at ${width}`).toHaveAttribute("open");
    const panel = await menu.boundingBox();
    await page.evaluate(() => document.activeElement.blur());
    await page.mouse.click(4, panel.y + 40);
    await expect(menu, `at ${width}`).not.toHaveAttribute("open");
  }
});

test("each week of the changelog has the same room on both sides of its panel", async ({ page }) => {
  for (const width of [1024, 1440]) {
    await open(page, "/changelog", width);
    const room = await page.locator(".changelog-week[data-band]").evaluate((panel) => {
      const box = panel.getBoundingClientRect();
      const left = panel.querySelector("h2").getBoundingClientRect().left - box.left;
      const right = box.right - panel.querySelector(".week-top").getBoundingClientRect().right;
      return { left, right };
    });
    expect(Math.abs(room.left - room.right), `at ${width} ${JSON.stringify(room)}`).toBeLessThanOrEqual(2);
  }
});

test("a week heading on the changelog never breaks inside its date", async ({ page }) => {
  for (const width of [320, 1024, 1440]) {
    await open(page, "/changelog", width);
    const dates = page.locator(".changelog-week > h2 time");
    expect(await dates.count()).toBeGreaterThan(1);
    const split = await dates.evaluateAll((nodes) =>
      nodes
        .filter((node) => new Set([...node.getClientRects()].map((box) => box.top)).size > 1 || node.offsetHeight > 45)
        .map((node) => node.textContent)
    );
    expect(split, `at ${width}`).toEqual([]);
  }
});

test("an integration marked coming soon still gives its description the whole row", async ({ page }) => {
  for (const width of [320, 390, 1440]) {
    await open(page, "/integrations", width);
    const short = await page
      .locator(".row-list a:has(em)")
      .evaluateAll((rows) =>
        rows
          .map((row) => row.getBoundingClientRect().right - row.querySelector("span").getBoundingClientRect().right)
          .filter((gap) => gap > 1)
      );
    await expect(page.locator(".row-list a:has(em)").first()).toBeVisible();
    expect(short, `at ${width}`).toEqual([]);
  }
});

test("a long comparison heading stays within the rules of the list under it", async ({ page }) => {
  for (const width of [1024, 1440]) {
    await open(page, "/vs/screaming-frog", width);
    const over = await page.locator("main #switching > h2").evaluate((heading) => {
      const range = document.createRange();
      range.selectNodeContents(heading);
      const text = Math.max(...[...range.getClientRects()].map((box) => box.right));
      return text - heading.nextElementSibling.firstElementChild.getBoundingClientRect().right;
    });
    expect(over, `at ${width}`).toBeLessThanOrEqual(1);
  }
});

test("no line starts with a separator dot", async ({ page }) => {
  test.slow();
  for (const [path, widths] of [
    ["/agent-skills", [820, 1024, 1440]],
    ["/agencies", [320]],
    ["/issues/broken-links", [320]],
    ["/docs/api", [320, 390]]
  ]) {
    for (const width of widths) {
      await open(page, path, width);
      if (path === "/docs/api")
        await page.locator("main details.api-more").evaluateAll((folds) => {
          for (const fold of folds) fold.open = true;
        });
      expect(await linesLedByADot(page), `${path} at ${width}`).toEqual([]);
    }
  }
});

test("the free check's four facts sit two to a row on a tablet and four on a desktop", async ({ page }) => {
  for (const [width, columns] of [
    [390, 1],
    [820, 2],
    [999, 2],
    [1440, 4]
  ]) {
    await open(page, "/check", width);
    const lefts = await page
      .locator(".check-facts > .panel")
      .evaluateAll((panels) => panels.map((panel) => Math.round(panel.getBoundingClientRect().left)));
    expect(new Set(lefts).size, `at ${width}`).toBe(columns);
  }
});

test("the narrow-phone screenshot of AI answers shows the owner's whole brand name", async ({ page }) => {
  await open(page, "/features/ai-answer-tracking", 320, 700);
  const shot = page.locator("main .feature-shot img");
  const inked = await shot.evaluate(async (image) => {
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(42, 912, 170, 24);
    let dark = 0;
    for (let at = 0; at < data.length; at += 4) if (data[at] + data[at + 1] + data[at + 2] < 300) dark += 1;
    return { dark, src: image.currentSrc };
  });
  expect(inked.src).toContain("-small.webp");
  expect(inked.dark, "the second line of the owner's name is drawn").toBeGreaterThan(100);
});

test("a week whose first entry is its Monday shows that date once", async ({ page }) => {
  await open(page, "/changelog", 1440);
  const repeated = await page.locator("main .changelog-week").evaluateAll((weeks) =>
    weeks.flatMap((week) => {
      const [heading, day] = [week.querySelector("h2 time"), week.querySelector("h2 + h3")];
      const same = day && heading.dateTime === day.querySelector("time").dateTime;
      return same && day.getBoundingClientRect().height > 1 ? [heading.dateTime] : [];
    })
  );
  expect(repeated).toEqual([]);
  await expect(page.locator("main .changelog-week h3.week-first-day").first()).toBeAttached();
});
