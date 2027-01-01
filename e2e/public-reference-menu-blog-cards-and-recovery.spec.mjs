import { expect, test } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

test("the endpoint menu bar fits its label and the current group on one line at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/docs/api?look=new");
  const summary = page.locator("main details.api-jump > summary");
  const here = summary.locator(".api-jump-here");
  await page.evaluate(() => {
    const group = [...document.querySelectorAll("main section[id^='tag-']")].find(
      (section) => section.querySelector("h2").textContent.trim() === "Page check"
    );
    group.querySelector(".api-op").scrollIntoView();
  });
  await expect(here).toHaveText("Page check");
  const bar = await summary.evaluate((node) => {
    const range = document.createRange();
    range.selectNode(node.firstChild);
    const current = node.querySelector(".api-jump-here");
    return { lines: range.getClientRects().length, cut: current.scrollWidth - current.clientWidth };
  });
  expect(bar).toEqual({ lines: 1, cut: 0 });
});

test("an endpoint search with no match leaves no links under its message", async ({ page }) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/docs/api?look=new");
    const nav = page.getByRole("navigation", { name: "API sections" });
    if (width < 1000) await nav.locator("details.api-jump > summary").click();
    const search = nav.getByRole("searchbox", { name: "Find an endpoint" });
    await search.fill("zzzz");
    await expect(nav.getByText("Nothing matches.")).toBeVisible();
    await expect(nav.getByRole("link", { name: "Start here" })).toBeHidden();
    await expect(nav.getByRole("link", { name: "Common errors" })).toBeHidden();
    await search.fill("");
    await expect(nav.getByRole("link", { name: "Start here" })).toBeVisible();
  }
});

test("blog cards in one row start their dates and titles at the same height", async ({ page }) => {
  for (const width of [1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/blog?look=new");
    const tops = await page.evaluate(() =>
      [...document.querySelectorAll("main .post-grid > .post-row:not(:first-child)")]
        .slice(0, 3)
        .map((card) =>
          ["time", ":scope > a", ":scope > span"].map((part) =>
            Math.round(card.querySelector(part).getBoundingClientRect().top)
          )
        )
    );
    expect(tops[1], `second card at ${width}px`).toEqual(tops[0]);
    expect(tops[2], `third card at ${width}px`).toEqual(tops[0]);
  }
});

for (const [look, path] of [
  ["current", "/account/recovery"],
  ["preview", "/account/recovery?look=new"]
]) {
  test(`the account recovery form has full-size fields and names what is wrong in the ${look} look`, async ({
    page
  }) => {
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(path);
      const fields = [page.getByLabel("The account’s email"), page.getByLabel("Your email")];
      for (const field of fields) {
        const box = await field.boundingBox();
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.width).toBeLessThanOrEqual(520);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        await expect(field).toHaveCSS("font-size", "16px");
      }
      await fields[0].fill("bad@@x");
      await fields[1].fill("also bad");
      await page.locator("main form").evaluate((form) => {
        form.noValidate = true;
      });
      await page.getByRole("button", { name: "Email me a link" }).click();
      const error = page.getByRole("alert");
      await expect(error).toHaveText("Enter two full email addresses.");
      await expect(error).toHaveCSS("font-size", "14px");
      await expect(fields[0]).toHaveAttribute("aria-invalid", "true");
    }
  });
}
