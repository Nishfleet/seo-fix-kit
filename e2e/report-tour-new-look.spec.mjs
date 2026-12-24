import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ showTour: true });

const luminance = (rgb) => {
  const [r, g, b] = rgb
    .match(/[\d.]+/g)
    .slice(0, 3)
    .map((value) => {
      const channel = Number(value) / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

for (const appearance of ["light", "dark"]) {
  test(`in the new look the report tour's buttons and text are readable (${appearance})`, async ({
    page,
    request
  }, testInfo) => {
    const email = uniqueEmail(testInfo, `tour-nl-${appearance}`);
    await page.addInitScript((value) => localStorage.setItem("seofixkit-appearance", value), appearance);
    await signIn(page, request, email);
    const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
    await page.goto(`/beta/reports/${id}?look=new`);
    const card = page.getByRole("dialog", { name: "Problems, worst first" });
    await expect(card).toBeVisible();
    const colours = await card.evaluate((element) => {
      const next = [...element.querySelectorAll("button")].find((button) => button.textContent.trim() === "Next");
      const style = (node) => getComputedStyle(node);
      return {
        card: style(element).backgroundColor,
        nextText: style(next).color,
        nextFill: style(next).backgroundColor,
        body: style(element.querySelector("p")).color,
        title: style(element.querySelector("h2")).color
      };
    });
    const fill =
      /rgba\(.*, 0\)$/.test(colours.nextFill) || colours.nextFill === "transparent" ? colours.card : colours.nextFill;
    expect(contrast(colours.nextText, fill), "Next label on its fill").toBeGreaterThanOrEqual(4.5);
    expect(contrast(fill, colours.card), "Next stands out from the card").toBeGreaterThanOrEqual(3);
    expect(contrast(colours.body, colours.card), "body text").toBeGreaterThanOrEqual(4.5);
    expect(contrast(colours.title, colours.card), "title").toBeGreaterThanOrEqual(4.5);
    await card.getByRole("button", { name: "Next" }).click();
    await expect(page.locator(".coach-card")).toContainText("2 of 3");
  });
}

test("the report tour stays in view when the page grows under it, and Esc closes it wherever focus is", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the wide screen is the case that went off-screen");
  await page.setViewportSize({ width: 1710, height: 1069 });
  const email = uniqueEmail(testInfo, "tour-nl-grow");
  await signIn(page, request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto(`/beta/reports/${id}?look=new`);
  const card = page.locator(".coach-card");
  await expect(card).toBeVisible();
  await expect(card.getByRole("button", { name: "Next" }), "the first step takes focus").toBeFocused();
  await page.evaluate(() => {
    const filler = document.createElement("div");
    filler.style.height = "2400px";
    document.querySelector(".report-layout").prepend(filler);
  });
  await expect
    .poll(async () => {
      const box = await card.boundingBox();
      return Boolean(box && box.y >= 0 && box.y + box.height <= 1069);
    }, "the card follows its target back into view")
    .toBe(true);
  await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
});

for (const motion of ["reduce", "no-preference"]) {
  test(`in the new look the report tour's first step takes focus (motion: ${motion})`, async ({
    page,
    request
  }, testInfo) => {
    await page.emulateMedia({ reducedMotion: motion });
    const email = uniqueEmail(testInfo, `tour-nl-focus-${motion}`);
    await signIn(page, request, email);
    const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
    await page.goto(`/beta/reports/${id}?look=new`);
    const card = page.locator(".coach-card");
    await expect(card).toBeVisible();
    await expect(card.getByRole("button", { name: "Next" })).toBeFocused();
  });
}
