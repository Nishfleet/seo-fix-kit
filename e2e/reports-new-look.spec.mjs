import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

test("in the new look the report list shows each change, moves with J and K, and ends with a range", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "reports-look");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  for (const [score, daysAgo] of [
    [77, 9],
    [71, 1]
  ]) {
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score, daysAgo, reportUrl: "https://fernway.example/" }
    });
  }

  await page.goto("/beta/reports?look=new");
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  await expect(page.getByRole("tab", { name: /All\s*2/ })).toHaveAttribute("aria-selected", "true");
  const newest = page.getByRole("row").filter({ hasText: "71" });
  await expect(newest).toContainText("fernway.example");
  if (!isMobile) {
    await expect(newest).toContainText("−6");
    await expect(page.getByRole("columnheader", { name: "To fix" })).toBeVisible();
    await expect(newest.getByRole("cell").nth(4)).toHaveText("5");
    const gaps = await page
      .locator("thead th.nl-num")
      .evaluateAll((cells) => cells.map((cell) => Math.round(cell.getBoundingClientRect().width)));
    expect(new Set(gaps).size).toBe(1);
  } else {
    await expect(newest.locator(".rl-sub")).toHaveText("−6 · 5 to fix");
  }
  await expect(newest.locator(".rl-host")).toHaveCSS("font-weight", "400");
  await expect(page.getByText("1 – 2 of 2 reports")).toBeVisible();
  const listed = await (await page.request.get("/api/reports")).json();
  expect(listed.reports.map((report) => report.toFix)).toEqual([5, 5]);

  await page.getByPlaceholder("Search by site or page").fill("nothing-like-this");
  await expect(page.getByText("No reports match “nothing-like-this”.")).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(page.getByText("1 – 2 of 2 reports")).toBeVisible();

  await page.getByRole("button", { name: "Score" }).click();
  await expect(page.getByRole("row").nth(1)).toContainText("77");
  await page.getByRole("button", { name: "Score" }).click();
  await expect(page.getByRole("row").nth(1)).toContainText("71");

  await page.getByRole("link", { name: "fernway.example" }).first().focus();
  await page.keyboard.press("j");
  await expect(page.getByRole("link", { name: "fernway.example" }).nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/beta\/reports\/[^/?]+/);

  await page.goto("/beta/reports?look=old");
  await expect(page.getByRole("heading", { level: 2, name: "Saved reports" })).toBeVisible();
  if (!isMobile) {
    await expect(page.getByRole("row").filter({ hasText: "71" }).getByRole("cell").nth(3)).toHaveText("5");
  }
});

test("in the new look sorting orders every report, not only the first page", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "reports-sort-all");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  for (let index = 0; index < 26; index += 1) {
    await request.post("/__e2e/reports", {
      data: {
        ownerEmail: email,
        score: index === 25 ? 12 : 60 + (index % 30),
        daysAgo: index === 25 ? 28 : index,
        reportUrl: `https://site-${index}.example/`
      }
    });
  }

  await page.goto("/beta/reports?look=new");
  await expect(page.getByText("1 – 25 of 26 reports")).toBeVisible();
  const previous = page.getByRole("button", { name: "Previous" });
  const next = page.getByRole("button", { name: "Next" });
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(page.getByText("26 – 26 of 26 reports")).toBeVisible();
  await expect(page.locator("tbody .rl-row")).toHaveCount(1);
  await expect(page.locator("tbody .rl-row")).toContainText("site-25.example");
  await expect(next).toBeDisabled();
  await previous.click();
  await expect(page.getByText("1 – 25 of 26 reports")).toBeVisible();
  await expect(page.locator("tbody .rl-row")).toHaveCount(25);

  await page.getByRole("button", { name: "Score" }).click();
  await page.getByRole("button", { name: "Score" }).click();
  await expect(page.getByRole("row").nth(1)).toContainText("site-25.example");
  await expect(page.getByText("1 – 25 of 26 reports")).toBeVisible();
});

test("in the new look an audit that hit an error page reads Not scored and the next change skips it", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "reports-error-page");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  const seed = (data) =>
    request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://fernway.example/", ...data } });
  await seed({ score: 72, daysAgo: 9 });
  await seed({ score: 0, daysAgo: 5, servedError: { code: "challenge", title: "A bot check answered" } });
  await seed({ score: 80, daysAgo: 1 });

  await page.goto("/beta/reports?look=new");
  const blocked = page.getByRole("row").filter({ hasText: "Not scored" });
  await expect(blocked).toHaveCount(1);
  await expect(blocked).toContainText("fernway.example");
  if (!isMobile) {
    await expect(blocked.getByRole("cell").nth(2)).toHaveText("–");
    await expect(blocked.getByRole("cell").nth(4)).toHaveText("–");
    await expect(page.getByRole("row").filter({ hasText: "80" })).toContainText("+8");
  }
  await page.getByRole("button", { name: "Score" }).click();
  await expect(page.getByRole("row").last()).toContainText("Not scored");
});

test("on a phone the new look's small text controls still give a finger 24px to hit", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "tap targets are a phone path");
  const email = uniqueEmail(testInfo, "reports-targets");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, busy: true } })).json();

  const tooSmall = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("main a[href], main button")]
        .map((element) => ({ element, box: element.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 0 && box.height > 0 && (box.height < 24 || box.width < 24))
        .map(({ element, box }) => `${Math.round(box.width)}x${Math.round(box.height)} ${element.textContent?.trim()}`)
    );
  await page.goto("/beta/reports?look=new");
  await expect(page.getByRole("button", { name: /Date/ })).toBeVisible();
  expect(await tooSmall()).toEqual([]);
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.getByRole("button", { name: /All 6 sections/ })).toBeVisible();
  expect(await tooSmall()).toEqual([]);
});

test("in the new look a printed report keeps its problem list and section chart and drops the controls", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "printing is checked once, on desktop");
  const email = uniqueEmail(testInfo, "report-print");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, busy: true } })).json();

  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.locator(".finding-row-button").first()).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".finding-row-button").first()).toBeVisible();
  await expect(page.locator(".rnl-band-row").first()).toBeVisible();
  await expect(page.getByRole("tab", { name: /^To fix/ })).toBeVisible();
  await expect(page.getByRole("tab", { name: /^History/ })).toBeHidden();
  await expect(page.locator(".rnl-toolbar")).toBeHidden();
  const mainHeight = await page.locator(".app-main").evaluate((element) => getComputedStyle(element).minHeight);
  expect(mainHeight).toBe("0px");
});

test("in the new look the report search is 32px on a desktop and 40px with 16px text on a phone", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "reports-search-size");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await request.post("/__e2e/reports", { data: { ownerEmail: email } });
  await page.goto("/beta/reports?look=new");
  const search = page.getByRole("searchbox", { name: "Search reports" });
  await expect(search).toBeVisible();
  const size = await search.evaluate((input) => ({
    height: Math.round(input.closest(".rl-search").getBoundingClientRect().height),
    font: getComputedStyle(input).fontSize
  }));
  expect(size).toEqual(isMobile ? { height: 40, font: "16px" } : { height: 32, font: "14px" });
});
