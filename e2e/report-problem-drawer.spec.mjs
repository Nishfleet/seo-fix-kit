import { expect, test } from "./fixtures.mjs";
import { signIn, seed, busyReport } from "./support/report-session.mjs";

test("the problem drawer shows one plain code block with a sentence-case label that scrolls sideways", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await busyReport(page, request, testInfo, "r4-code");
  await page.locator(".rnl-row .finding-row-button").first().click();
  const block = page.locator(".problem-panel .code-block").first();
  await expect(block).toBeVisible();
  const label = block.locator(".code-block-bar > span");
  await expect(label).toHaveCSS("text-transform", "none");
  expect(await label.innerText()).toBe("Code");
  await expect(block).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(block.getByRole("button", { name: "Copy code" })).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(block.getByRole("button", { name: "Copy code" })).toHaveCSS("border-top-style", "none");
  const pre = block.locator("pre");
  await expect(pre).toHaveCSS("overflow-x", "auto");
  await expect(pre).toHaveCSS("white-space", "pre");
  const fade = await pre.evaluate((element) => getComputedStyle(element).maskImage);
  expect(fade).toContain("gradient");
  if (isMobile) expect(await pre.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
});

test("the Developers Docs tab uses the problem drawer's code block", async ({ page, request }, testInfo) => {
  await signIn(page, request, testInfo, "r5-docs");
  await page.goto("/beta/developers?look=new");
  await page.getByRole("tab", { name: "Docs" }).click();
  const block = page.locator(".code-block").first();
  await expect(block.locator(".code-block-bar > span")).toHaveCSS("text-transform", "none");
  const copy = block.getByRole("button", { name: "Copy code" });
  await expect(copy).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(copy).toHaveCSS("border-top-style", "none");
});

test("the problem drawer speaks of one page when the problem is on one page", async ({ page, request }, testInfo) => {
  const email = await signIn(page, request, testInfo, "r6-drawer-copy");
  const finding = (id, title, path, why, fix) => ({
    id,
    severity: "critical",
    title: `${title} on ${path}`,
    pageUrl: `https://orbitbikes.example${path}`,
    finalUrl: `https://orbitbikes.example${path}`,
    pageLabel: path,
    type: "issue",
    confidence: "verified",
    why,
    evidence: "Seen on the page.",
    fix
  });
  const why = "Search engines may index the staging site instead of these pages.";
  const fix = "Point the canonical at the live URL of each page.";
  const findings = [
    finding("r6-one", "Canonical tag points to the staging site", "/collections/ash-shelf-2", why, fix),
    finding("r6-two-a", "Hreflang points to the staging site", "/a", why, fix),
    finding("r6-two-b", "Hreflang points to the staging site", "/b", why, fix)
  ];
  const id = await seed(request, { ownerEmail: email, reportUrl: "https://orbitbikes.example/", findings });
  await page.goto(`/beta/reports/${id}?look=new`);
  await page.locator(".rnl-row .finding-row-button", { hasText: "Canonical tag" }).click();
  const drawer = page.locator(".problem-panel");
  await expect(drawer.locator(".finding-why")).toContainText("instead of this page.");
  await expect(drawer.locator(".finding-fix")).toContainText("the live URL of the page.");
  await expect(drawer).not.toContainText(/these pages|each page/);
  await drawer.getByRole("button", { name: "Close" }).click();
  await expect(drawer).toBeHidden();
  await page.locator(".rnl-row .finding-row-button", { hasText: "Hreflang" }).click();
  await expect(drawer.locator(".finding-why")).toContainText("instead of these pages.");
  await expect(drawer.locator(".finding-fix")).toContainText("the live URL of each page.");
});

test("the problem drawer says how many pages it saw a problem on, then lists them", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "drawer-seen");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await page.locator(".rnl-row .finding-row-button", { hasText: "Canonical tag" }).click();
  const evidence = page.locator(".problem-panel").getByRole("region", { name: "What we saw" });
  await expect(evidence).toBeVisible();
  await expect(evidence).not.toContainText("Seen on /collections/oak-shelf-1.");
  await expect(evidence.locator("p").first()).toHaveText("Seen on 2 pages:");
  await expect(evidence.locator(".rnl-evidence-pages li")).toHaveText([
    "/collections/oak-shelf-1",
    "/collections/ash-shelf-2"
  ]);
});

test("a problem drawer's code line that runs past the edge fades out there and scrolls sideways", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "drawer-code-fade");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await page.locator(".rnl-row .finding-row-button", { hasText: "Product schema" }).click();
  const pre = page.locator(".problem-panel .code-block pre").first();
  await expect(pre).toBeVisible();
  expect(await pre.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  await expect(pre).toHaveCSS("overflow-x", "auto");
  expect(await pre.evaluate((element) => getComputedStyle(element).maskImage)).toContain("linear-gradient");
});
