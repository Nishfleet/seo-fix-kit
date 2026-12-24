import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

async function signIn(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await page.goto("/beta?look=new");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  return email;
}

async function seed(request, data) {
  return (await (await request.post("/__e2e/reports", { data })).json()).id;
}

const primaries = (page, green) =>
  page.evaluate(
    (fill) =>
      [...document.querySelectorAll(".report-layout :is(a, button, summary)")]
        .filter((element) => element.checkVisibility() && getComputedStyle(element).backgroundColor === fill)
        .map((element) => element.textContent.trim()),
    green
  );

async function openView(page, item) {
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: item, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: item, exact: true })).toBeVisible();
}

test("a report with the Fix Pack bought shows one primary button in each view, never the same download twice", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "one-primary");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  await page.goto(`/beta/reports/${id}?look=new`);
  const header = page.locator(".report-header-actions > .app-button").first();
  await expect(header).toHaveText("Download fix files");
  await expect(
    page.locator(".fix-kit-download, .cms-fix-panel, .assistant-panel").locator("visible=true"),
    "applying the fixes lives on the Repair board, so the report stays the problem list"
  ).toHaveCount(0);
  await expect(
    page.locator(".fix-status-panel").getByRole("button", { name: "Open the Repair board" }),
    "the paid strip points to where the fixes are applied"
  ).toBeVisible();
  const green = await header.evaluate((element) => getComputedStyle(element).backgroundColor);
  await expect.poll(() => primaries(page, green)).toEqual(["Download fix files"]);
  await openView(page, "Repair board");
  await expect(page.locator(".team-repair-panel .issue-board-title").first()).toBeVisible();
  await expect(page.locator(".report-header"), "the report's header and download stay with the report").toHaveCount(0);
  await expect(page.locator("#report-panel-repair .cms-fix-panel")).toBeVisible();
  const queueTop = (await page.locator(".team-repair-panel").first().boundingBox()).y;
  const applyTop = (await page.locator("#report-panel-repair .cms-fix-panel").boundingBox()).y;
  expect(queueTop, "the repair queue comes before applying the fixes").toBeLessThan(applyTop);
  const proposals = page.locator("#report-panel-repair .repair-proposal-panel");
  await expect(proposals).toBeVisible();
  expect(queueTop, "the repair queue comes before the proposed fixes").toBeLessThan((await proposals.boundingBox()).y);
  const chips = page.locator("#report-panel-repair .assistant-panel .severity-filter");
  expect(
    await chips.evaluate((element) => element.scrollWidth - element.clientWidth),
    "the suggested questions wrap instead of running off the side"
  ).toBeLessThanOrEqual(1);
  await expect(page.locator("#report-panel-repair .assistant-panel")).toBeVisible();
  await expect(page.locator(".fix-kit-download"), "the view's own Download fix files is the only download").toHaveCount(
    0
  );
  await expect.poll(() => primaries(page, green)).toEqual([]);
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link").last().click();
  await openView(page, "Share and white-label");
  await expect(page.getByRole("button", { name: "Create link" })).toBeVisible();
  await expect.poll(() => primaries(page, green)).toEqual(["Create link"]);
});

test("on the Repair board each proposed fix is one folded row, Approve outweighs Dismiss, and no eyebrow sits over a heading", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "proposal-rows");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  await page.goto(`/beta/reports/${id}?look=new`);
  const boardLink = page.locator(".fix-status-panel").getByRole("button", { name: "Open the Repair board" });
  const linkColour = await boardLink.evaluate((element) => getComputedStyle(element).color);
  const accent = await boardLink.evaluate((element) => getComputedStyle(element).getPropertyValue("--accent").trim());
  expect(accent, "the theme defines an accent").not.toBe("");
  const probe = await page.evaluate((value) => {
    const span = document.createElement("span");
    span.style.color = value;
    document.body.append(span);
    const colour = getComputedStyle(span).color;
    span.remove();
    return colour;
  }, accent);
  expect(linkColour, "the strip's one action reads as a link, in the accent colour").toBe(probe);
  await boardLink.click();
  await expect(page.getByRole("heading", { level: 1, name: "Repair board" })).toBeVisible();

  const rows = page.locator("#report-panel-repair .repair-proposal-row");
  await expect(rows.first()).toBeVisible();
  await expect(
    page.locator("#report-panel-repair .proposal-snippet").locator("visible=true"),
    "snippets stay folded until a row is opened"
  ).toHaveCount(0);
  const first = rows.first();
  const weight = (name) =>
    first.getByRole("button", { name, exact: true }).evaluate((element) => {
      const style = getComputedStyle(element);
      return { fill: style.backgroundColor, border: style.borderTopWidth };
    });
  expect(await weight("Dismiss"), "Dismiss is quiet text, not a filled button").toEqual({
    fill: "rgba(0, 0, 0, 0)",
    border: "0px"
  });
  expect((await weight("Approve")).border, "Approve keeps its button outline").toBe("1px");
  await first.locator("summary").click();
  await expect(first.locator(".proposal-row-body")).toBeVisible();
  await expect(
    page.locator("#report-panel-repair .beta-eyebrow").locator("visible=true"),
    "section headings on the board carry their meaning without an eyebrow"
  ).toHaveCount(0);
});
