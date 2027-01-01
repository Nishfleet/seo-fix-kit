import { expect, test } from "./fixtures.mjs";
import { openView, unnamedSite } from "./support/ai-visibility-site.mjs";
import { signIn } from "./support/report-session.mjs";

test.beforeEach(({ isMobile }) => {
  test.skip(!isMobile, "these are phone-width layouts");
});

test("a segmented control that scrolls sideways fades the end that still hides choices", async ({
  page,
  request
}, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-segment-fade");
  await page.setViewportSize({ width: 320, height: 720 });
  const scores = await openView(page, "Scores and trend");
  const intent = scores.getByRole("group", { name: "Intent" });
  await expect.poll(() => intent.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeGreaterThan(1);
  await expect(intent).toHaveAttribute("data-more", "end");
  expect(await intent.evaluate((node) => getComputedStyle(node).maskImage)).toContain("gradient");

  await intent.evaluate((node) => (node.scrollLeft = node.scrollWidth));
  await expect(intent).toHaveAttribute("data-more", "start");

  const unmarked = await scores
    .locator(".severity-filter")
    .evaluateAll((controls) =>
      controls
        .filter((node) => node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).maskImage === "none")
        .map((node) => node.getAttribute("aria-label"))
    );
  expect(unmarked).toEqual([]);
});

test("the search field's placeholder reads whole on the narrowest phone", async ({ page, request }, testInfo) => {
  await signIn(page, request, testInfo, "search-placeholder");
  await page.setViewportSize({ width: 320, height: 720 });
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const field = page.getByRole("combobox", { name: "Jump to a client, site, report or page" });
  await expect(field).toBeVisible();
  const spare = await field.evaluate(async (/** @type {HTMLInputElement} */ input) => {
    await document.fonts.ready;
    const style = getComputedStyle(input);
    const context = document.createElement("canvas").getContext("2d");
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const room = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return room - context.measureText(input.placeholder).width;
  });
  expect(spare).toBeGreaterThanOrEqual(0);
});

test("a client panel row too long for one line puts its value whole under the label", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "client-panel-rows");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://orbitbikes.example/" } });
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/beta/agency?look=new&client=orbitbikes.example");
  const panel = page.locator("dialog.agency-nl-panel");
  await expect(panel.getByText("Language and time zone", { exact: true })).toBeVisible();
  const squeezed = await panel.locator(".agency-section > summary").evaluateAll((rows) =>
    rows
      .filter((row) =>
        [...row.children].some((part) => {
          const words = document.createRange();
          words.selectNodeContents(part);
          return new Set([...words.getClientRects()].map((rect) => Math.round(rect.top))).size > 1;
        })
      )
      .map((row) => row.textContent)
  );
  expect(squeezed).toEqual([]);
  const row = panel.locator(".agency-section > summary").filter({ hasText: "Language and time zone" });
  const [under, indent] = await row.evaluate((node) => {
    const [label, value] = [...node.children].map((part) => part.getBoundingClientRect());
    return [value.top - label.bottom, value.left - label.left];
  });
  expect(under).toBeGreaterThanOrEqual(0);
  expect(Math.abs(indent)).toBeLessThanOrEqual(2);
});

test("the silent-engine line sits as far above the divider as the next heading sits below it", async ({
  page,
  request
}, testInfo) => {
  await unnamedSite(page, request, testInfo, "aiv-band");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/beta/ai-visibility?look=new");
  await expect(page.getByRole("table", { name: "Each question, per engine" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("status", { name: "Loading AI visibility" })).toHaveCount(0);
  const named = page.locator(".aiv-nl .nl-cols-main .aiv-nl-named");
  await expect(named).toBeVisible();
  const [above, below, lines] = await named.evaluate(async (section) => {
    await document.fonts.ready;
    const caption = section.previousElementSibling.querySelector(".nl-caption");
    const range = document.createRange();
    range.selectNodeContents(caption);
    const words = [...range.getClientRects()];
    const line = section.getBoundingClientRect().top;
    const head = section.querySelector(".nl-card-head").getBoundingClientRect();
    return [
      line - Math.max(...words.map((rect) => rect.bottom)),
      head.top - line,
      new Set(words.map((r) => r.top)).size
    ];
  });
  expect(lines).toBe(1);
  expect(Math.abs(above - below), `above ${above}, below ${below}`).toBeLessThanOrEqual(6);
});
