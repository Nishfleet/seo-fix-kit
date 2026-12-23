import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

async function trackedSite(page, request, testInfo, tag) {
  const email = uniqueEmail(testInfo, tag);
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await request.post("/__e2e/ai-visibility/subscribe", { data: { ownerEmail: email } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email } });
  await page.goto("/beta/ai-visibility?look=new");
  await page.getByLabel("Your site").fill("acme-widgets.example");
  await page.getByLabel(/Competitors/).fill("globex.com, initech.io");
  await page.getByRole("button", { name: "Start tracking" }).click();
  await expect(page.getByRole("button", { name: "Start tracking" })).toBeHidden();
  for (let tick = 0; tick < 4; tick += 1) await request.post("/__e2e/ai-visibility/tick");
  await page.goto("/beta/ai-visibility?look=new");
  await expect(page.getByRole("table", { name: "Each question, per engine" })).toBeVisible();
}

async function openView(page, name) {
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("button", { name: /^Insights/ }).click();
  await page
    .getByRole("dialog", { name: "Insights" })
    .getByRole("button", { name: new RegExp(`^${name}`) })
    .click();
  const dialog = page.getByRole("dialog", { name });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("AI visibility round 3: the resting page reads calmly", async ({ page, request, isMobile }, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-r3-rest");
  const figure = page.locator(".aiv-nl-rate strong");
  expect(await figure.evaluate((element) => getComputedStyle(element).fontSize)).toBe("28px");
  const noAnswer = page.locator('.aiv-nl-table .aiv-dot[data-state="error"]').first();
  if (await noAnswer.count()) {
    const style = await noAnswer.evaluate((element) => {
      const css = getComputedStyle(element);
      return { opacity: css.opacity, border: css.borderTopStyle };
    });
    expect(style).toEqual({ opacity: "1", border: "dashed" });
  }
  if (isMobile) {
    const row = page.locator(".aiv-nl-table tbody tr").first();
    const named = await row.locator(".aiv-instead").evaluate((element) => element.getBoundingClientRect().left);
    const engine = await row
      .locator(".aiv-dot-col")
      .first()
      .evaluate((element) => {
        const css = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        const inner = box.width - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
        const before = parseFloat(getComputedStyle(element, "::before").width) || 0;
        const content = before + element.querySelector(".aiv-dot").getBoundingClientRect().width + 6;
        const start = css.textAlign === "center" ? (inner - content) / 2 : 0;
        return box.left + parseFloat(css.paddingLeft) + Math.max(0, start);
      });
    expect(Math.abs(engine - named)).toBeLessThan(2);
  }
});

test("AI visibility round 3: the Sources drawer fits and has one Export per section", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-r3-sources");
  const sources = await openView(page, "Sources AI cites");
  const list = sources.getByRole("list", { name: "Cited sites ranked by value for money" });
  await expect(list).toBeVisible();
  const edge = await sources.evaluate((element) => element.getBoundingClientRect().right);
  const overflow = await list.evaluate(
    (element, right) =>
      [...element.querySelectorAll("*")]
        .filter((node) => node.getBoundingClientRect().right > right + 1)
        .map((node) => node.textContent),
    edge
  );
  expect(overflow).toEqual([]);
  expect(await sources.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("ai-sources-drawer.png") });
  for (const title of ["Sites the answers cite most", "Where to get cited, best value first"]) {
    const heading = sources.getByRole("heading", { name: title });
    const section = heading.locator("xpath=..");
    await expect(section.locator("summary", { hasText: "Export" })).toHaveCount(1);
    const [head, menu] = await Promise.all([
      heading.boundingBox(),
      section.locator(".table-export-menu").boundingBox()
    ]);
    expect(Math.abs(head.y + head.height / 2 - (menu.y + menu.height / 2))).toBeLessThan(12);
  }
});

test("AI visibility round 3: drawers open without a focus ring and have a dark scrim", async ({
  page,
  request
}, testInfo) => {
  await page.addInitScript(() => localStorage.setItem("seofixkit-appearance", "dark"));
  await trackedSite(page, request, testInfo, "aiv-r3-dark");
  const dialog = await openView(page, "Competitors");
  const ring = await dialog
    .getByRole("button", { name: "Close" })
    .evaluate((element) => element.matches(":focus-visible"));
  expect(ring).toBe(false);
  const look = await dialog.evaluate((element) => ({
    scrim: getComputedStyle(element, "::backdrop").backgroundColor,
    surface: getComputedStyle(element).backgroundColor,
    page: getComputedStyle(document.body).backgroundColor
  }));
  expect(look.scrim).toBe("rgba(2, 6, 12, 0.64)");
  expect(look.surface).not.toBe(look.page);
  expect(look.surface).toBe("rgb(26, 38, 56)");
});

test("AI visibility round 3: pills are neutral and the intent filter wraps", async ({ page, request }, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-r3-pills");
  const answers = await openView(page, "Every answer");
  const pill = answers.locator(".aiv-prompt-tags .app-badge", { hasText: /branded/i }).first();
  await expect(pill).toBeVisible();
  await expect(pill).toHaveClass(/neutral/);
  await page.keyboard.press("Escape");
  const scores = await openView(page, "Scores and trend");
  const intent = scores.getByRole("group", { name: "Intent" });
  await expect(intent).toBeVisible();
  const box = await scores.evaluate((element) => element.getBoundingClientRect().right);
  const cut = await intent
    .getByRole("button")
    .evaluateAll(
      (buttons, right) => buttons.filter((button) => button.getBoundingClientRect().right > right + 1).length,
      box
    );
  expect(cut).toBe(0);
  await page.keyboard.press("Escape");
  const changes = await openView(page, "Did a change move AI answers?");
  await expect(changes.getByRole("heading", { name: "Did a change move AI answers?", level: 3 })).toBeHidden();
});

test("AI visibility round 3: a drawer opened from a link focuses itself and dates read as a day", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-r3-link");
  await page.goto("/beta/ai-visibility?look=new&view=changes");
  const dialog = page.getByRole("dialog", { name: "Did a change move AI answers?" });
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((element) => document.activeElement === element)).toBe(true);
  await dialog.getByLabel("Or judge a day").fill("2026-12-22");
  await expect(dialog.getByText("22 Dec", { exact: true })).toBeVisible();
  await page.goto("/beta/ai-visibility?look=new&view=followups");
  await expect(
    page
      .getByRole("dialog")
      .getByText(/No suggested questions yet|after “/)
      .first()
  ).toBeVisible();
});
