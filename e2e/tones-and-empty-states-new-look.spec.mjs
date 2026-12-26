import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Locator} node @param {string} token */
const tokenColour = (node, token) =>
  node.evaluate((element, name) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    element.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, token);

/** @param {import("@playwright/test").APIRequestContext} request @param {string} email */
async function busyFixPack(request, email) {
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" }
    })
  ).json();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  return id;
}

test("the Repair board's zero counts are quiet and its empty Teammates card shows a picture", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "quiet-zeros");
  await signIn(page, request, email, { look: "new" });
  const id = await busyFixPack(request, email);
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  const summary = page.locator("#report-panel-repair .team-board-summary");
  const fixed = summary.locator("> div").filter({ hasText: "Fixed" });
  await expect(fixed.locator("strong")).toHaveText("0");
  await expect(fixed).toHaveAttribute("data-metric", "empty");
  const muted = await tokenColour(summary, "--ink-3");
  for (const label of ["Drafted", "Approved", "Applied", "Fixed"]) {
    const value = summary.locator("> div").filter({ hasText: label }).locator("strong");
    await expect(value).toHaveCSS("color", muted);
    await expect(value).toHaveCSS("font-weight", "400");
  }
  const note = page.locator(".team-member-card .quiet-note[data-tone='empty']");
  await expect(note).toContainText("No teammates yet");
  const picture = await note.evaluate((element) => {
    const style = getComputedStyle(element, "::before");
    return { content: style.content, width: parseFloat(style.width) };
  });
  expect(picture.content).not.toBe("none");
  expect(picture.width).toBeGreaterThan(20);
});

test("the overview colours each problem area's bar by its worst problem", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "area-tone");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" }
    })
  ).json();
  await page.goto(`/beta/reports/${id}?look=new`);
  const critical = page.locator(".rnl-areas li[data-tone='critical']").first();
  await expect(critical).toBeVisible();
  await expect(critical.locator(".rnl-area-bar span")).toHaveCSS(
    "background-color",
    await tokenColour(critical, "--bad")
  );
});

test("Share's More ways to share marks each status with a tone dot, not grey words alone", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "share-tones");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://fernway.example/" } })
  ).json();
  await page.goto(`/beta/reports/${id}?look=new#share`);
  const states = page.locator(".share-nl-rows .share-nl-row-state");
  await expect(states.first()).not.toBeEmpty();
  const rows = await states.evaluateAll((nodes) =>
    nodes.map((node) => {
      const dot = node.querySelector(":scope > i");
      const box = dot?.getBoundingClientRect();
      return {
        tone: node.getAttribute("data-tone"),
        dot: Boolean(box && box.width >= 6 && box.height >= 6),
        ring: dot ? getComputedStyle(dot).boxShadow !== "none" : false
      };
    })
  );
  expect(rows.length).toBeGreaterThan(2);
  for (const row of rows) {
    expect(["good", "warning", "neutral"]).toContain(row.tone);
    expect(row.dot).toBe(true);
    if (row.tone === "neutral") expect(row.ring).toBe(true);
  }
});

test("empty lists show a small picture of the product, tinted by their tone, with one action", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "empty-picture"), { look: "new" });
  await page.goto("/beta/reports");
  const empty = page.locator(".app-empty-state").first();
  await expect(empty).toHaveAttribute("data-tone", "empty");
  await expect(empty.locator(".app-empty-title")).toHaveText("Run your first audit");
  const picture = empty.locator(".app-empty-visual");
  await expect(picture).toBeVisible();
  await expect(
    picture.locator("svg.app-empty-art"),
    "the picture is a drawing of the product, not an icon in a well"
  ).toBeVisible();
  await expect(picture).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  expect((await picture.boundingBox())?.width).toBeGreaterThan(40);
  await expect(empty.locator(".app-empty-action > *")).toHaveCount(1);
  await expect(empty).toHaveCSS("border-top-style", "none");

  await page.goto("/beta/developers/keys");
  const keys = page.locator(".app-empty-state").first();
  await expect(keys).toContainText("No API keys yet");
  await expect(keys.locator(".app-empty-icon")).toBeVisible();
});

test("Integrations rows lead with a mark and show their status as a tone dot", async ({ page, request }, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "integration-marks"), { look: "new" });
  await page.goto("/beta/developers/integrations");
  const rows = page.locator(".integrations-list li");
  await expect(rows.first()).toBeVisible();
  const count = await rows.count();
  expect(count).toBeGreaterThan(1);
  await expect(rows.locator(".integrations-mark svg")).toHaveCount(count);
  await expect(rows.locator(".integrations-state > i")).toHaveCount(count);
});

test("the first settings block is the primary one, in a tinted well", async ({ page, request }, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "settings-primary"), { look: "new" });
  await page.goto("/beta/settings/billing");
  const cards = page.locator(".settings-panel > .app-card");
  await expect(cards.nth(1)).toBeVisible();
  const well = await tokenColour(page.locator(".app-main"), "--surface-well");
  await expect(cards.first()).toHaveCSS("background-color", well);
  await expect(cards.nth(1)).not.toHaveCSS("background-color", well);
});

test("Insights opens with one heading and puts the overview of its tools, not a form, in a tinted well", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "insights-lead");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" }
    })
  ).json();
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await page.goto(`/beta/reports/${id}?look=new#insights`);
  const panel = page.locator("#report-panel-insights");
  const overview = panel.getByRole("navigation", { name: "Insights overview" });
  await expect(overview).toBeVisible();
  await expect(page.getByRole("heading", { name: "Insights", exact: true })).toHaveCount(1);
  await expect(overview).toHaveCSS("background-color", await tokenColour(panel, "--surface-well"));
  await expect(overview.locator("input, textarea, select")).toHaveCount(0);
  const firstTool = panel.locator(".nl-insight:visible").first();
  await expect(firstTool).not.toHaveCSS("background-color", await tokenColour(panel, "--surface-well"));
});
