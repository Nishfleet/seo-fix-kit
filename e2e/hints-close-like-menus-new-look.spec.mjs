import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

async function settingsHints(page, request, email) {
  await signIn(page, request, email);
  await page.goto("/beta/settings/general?look=new");
  const hints = page.locator("details.settings-hint").filter({ visible: true });
  await expect(hints.nth(1)).toBeVisible();
  return { first: hints.nth(0), second: hints.nth(1) };
}

test("a settings hint closes on Escape, on a press outside it and when focus leaves it", async ({
  page,
  request
}, testInfo) => {
  const { first } = await settingsHints(page, request, uniqueEmail(testInfo, "hint-close"));
  const button = first.locator("summary");

  await button.focus();
  await page.keyboard.press("Enter");
  await expect(first).toHaveAttribute("open", "");
  await expect(button).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(first).not.toHaveAttribute("open");
  await expect(button).toBeFocused();

  await button.click();
  await expect(first).toHaveAttribute("open", "");
  await page.mouse.click(4, 300);
  await expect(first).not.toHaveAttribute("open");

  await button.click();
  await expect(first).toHaveAttribute("open", "");
  await page.keyboard.press("Tab");
  await expect(first).not.toHaveAttribute("open");
});

test("opening a second settings hint closes the first", async ({ page, request }, testInfo) => {
  const { first, second } = await settingsHints(page, request, uniqueEmail(testInfo, "hint-one"));
  await first.locator("summary").click();
  await expect(first).toHaveAttribute("open", "");
  await second.locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(second).toHaveAttribute("open", "");
  await expect(first).not.toHaveAttribute("open");
});

test("an open hint scrolls away with its button and never covers the top bar", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "phones have no top bar");
  await page.setViewportSize({ width: 1440, height: 420 });
  const { first } = await settingsHints(page, request, uniqueEmail(testInfo, "hint-scroll"));
  await first.locator("summary").click();
  const note = first.locator(".settings-hint-text");
  await expect(note).toBeVisible();

  const covered = () =>
    note.evaluate((panel) => {
      const box = panel.getBoundingClientRect();
      const bar = document.querySelector(".nl-topbar").getBoundingClientRect();
      return [...Array(Math.floor(bar.bottom)).keys()].some((y) =>
        panel.contains(document.elementFromPoint(box.left + 20, y))
      );
    });
  const gap = () =>
    first.evaluate((menu) => {
      const button = menu.querySelector("summary").getBoundingClientRect();
      const box = menu.querySelector(".settings-hint-text").getBoundingClientRect();
      return Math.round(box.top - button.bottom);
    });
  const resting = await gap();
  for (const buttonTop of [20, -200]) {
    await first.locator("summary").evaluate((node, top) => {
      window.scrollBy(0, node.getBoundingClientRect().top - top);
    }, buttonTop);
    await expect.poll(gap, `with the button at ${buttonTop}px`).toBe(resting);
    expect(await covered(), `over the top bar with the button at ${buttonTop}px`).toBe(false);
  }
});

test("a chart note closes on Escape, on a press outside it and when focus leaves it", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "note-close");
  await signIn(page, request, email, { look: "new" });
  for (const [score, ago] of [
    [40, 30],
    [48, 20],
    [55, 0]
  ])
    await request.post("/__e2e/reports", { data: { ownerEmail: email, score, daysAgo: ago } });
  const saved = await page.request.post("/api/sites/acme-widgets.example/notes", {
    data: { day: daysAgo(10), text: "Launched the new homepage" }
  });
  expect(saved.status()).toBe(201);
  await page.goto("/beta/sites/acme-widgets.example?look=new");
  const marker = page.locator(".nl-chart .chart-note").first();
  const button = marker.locator("button");
  const note = marker.getByRole("tooltip");

  await button.focus();
  await expect(note).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(note).toBeHidden();
  await expect(button).toBeFocused();

  await button.click();
  await expect(note).toBeVisible();
  await page.mouse.click(4, 300);
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(note).toBeHidden();

  await button.focus();
  await page.keyboard.press("Enter");
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(button).toHaveAttribute("aria-expanded", "false");
});
