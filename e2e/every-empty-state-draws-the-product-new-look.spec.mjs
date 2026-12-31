import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Page} page @param {string} kind */
const art = (page, kind) => page.locator(`.app-empty-state .app-empty-art[data-kind="${kind}"]`);

test("empty AI visibility, a site with no audit, webhooks, passkeys, teammates and payments each draw their product", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "every-empty");
  await signIn(page, request, email, { look: "new" });

  await page.goto("/beta/ai-visibility?look=new");
  await expect(page.getByRole("heading", { name: "See what AI answers say about you" })).toBeVisible();
  await expect(art(page, "answers"), "an AI answer card with brand chips").toBeVisible();

  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "every-empty.example" } });
  await page.goto("/beta/sites/every-empty.example?look=new");
  await expect(page.getByRole("heading", { name: "No audit yet" })).toBeVisible();
  await expect(art(page, "first-check"), "a site chart waiting on its first check").toBeVisible();

  await page.goto("/beta/developers/webhooks?look=new");
  await expect(page.locator(".app-empty-state").filter({ hasText: "No alerts yet" })).toBeVisible();
  await expect(art(page, "webhook"), "a chat alert").toBeVisible();

  await page.goto("/beta/settings/security?look=new");
  await expect(page.locator(".app-empty-state").filter({ hasText: /passkey/ })).toBeVisible();
  await expect(art(page, "passkey"), "a passkey prompt").toBeVisible();

  await page.goto("/beta/settings/billing?look=new");
  await expect(page.locator(".app-empty-state").filter({ hasText: "No payments yet." })).toBeVisible();
  await expect(art(page, "invoice"), "an invoice row").toBeVisible();

  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  await page.goto("/beta/settings/team?look=new");
  await expect(page.locator(".app-empty-state").filter({ hasText: "No teammates yet." })).toBeVisible();
  await expect(art(page, "team"), "a teammate row with its role").toBeVisible();
  await expect(page.locator(".app-empty-state svg.icon"), "no empty state falls back to a small icon").toHaveCount(0);
});

test("a page-level empty state is one centred composition with a large drawing, while an in-card one stays compact", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "empty-scale"), { look: "new" });
  await page.goto("/beta/reports?look=new");
  const empty = page.locator('.app-empty-state[data-size="page"]');
  await expect(empty.getByRole("heading", { level: 2, name: "Run your first audit" })).toBeVisible();
  await expect(empty.locator(".app-empty")).toHaveCount(1);
  await expect(empty.locator(".app-empty-action > *"), "one action").toHaveCount(1);
  await expect(empty.locator(".app-empty-art")).toHaveAttribute("data-kind", "report");
  await expect(empty.locator(".app-empty-art")).toBeVisible();
  const picture = await empty.locator(".app-empty-art").boundingBox();
  expect(picture?.width, "the drawing is at page scale, not a thumbnail").toBeGreaterThanOrEqual(isMobile ? 170 : 210);
  const layout = await empty.evaluate((element) => {
    const main = element.closest("main") || document.body;
    const box = element.getBoundingClientRect();
    const area = main.getBoundingClientRect();
    const parts = [...element.querySelectorAll(".app-empty-visual, .app-empty-title, .app-empty, .app-empty-action")];
    return {
      offset: Math.abs(box.left + box.width / 2 - (area.left + area.width / 2)),
      centres: parts.map((part) => {
        const rect = part.getBoundingClientRect();
        return Math.round(rect.left + rect.width / 2 - (box.left + box.width / 2));
      }),
      textAlign: getComputedStyle(element).textAlign
    };
  });
  expect(layout.offset, "centred in the page").toBeLessThan(isMobile ? 24 : 40);
  for (const centre of layout.centres) expect(Math.abs(centre), "every part on one centre line").toBeLessThan(3);
  expect(layout.textAlign).toBe("center");

  await page.goto("/beta/developers/keys?look=new");
  const keys = page.locator(".app-empty-state").filter({ hasText: "No API keys yet" });
  await expect(keys).not.toHaveAttribute("data-size", "page");
  await expect(keys.locator(".app-empty-art")).toHaveAttribute("data-kind", "key");
  await expect(keys.locator(".app-empty-art")).toBeVisible();
  const small = await keys.locator(".app-empty-art").boundingBox();
  expect(small?.width, "in a card the drawing stays small").toBeLessThan(100);
});

test("each integration leads with its partner's mark and shows its status as a toned label", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "partner-marks"), { look: "new" });
  await page.goto("/beta/developers/integrations?look=new");
  const rows = page.locator(".integrations-list li");
  await expect(rows.first()).toBeVisible();
  const count = await rows.count();
  const marks = await rows.locator(".integrations-mark svg[data-mark]").evaluateAll((svgs) =>
    svgs.map((svg) => ({
      kind: svg.getAttribute("data-mark"),
      fill: getComputedStyle(/** @type {Element} */ (svg.querySelector("rect"))).fill,
      letters: svg.textContent
    }))
  );
  expect(marks).toHaveLength(count);
  expect(new Set(marks.map((mark) => mark.kind)).size, "each partner has its own mark").toBe(count);
  for (const mark of marks) {
    const [r, g, b] = (mark.fill.match(/\d+/g) || []).map(Number);
    expect(mark.letters?.trim(), `${mark.kind} carries its initials`).toBeTruthy();
    if (mark.kind !== "github")
      expect(Math.max(r, g, b) - Math.min(r, g, b), `${mark.kind} is drawn in its brand colour`).toBeGreaterThan(40);
  }
  await expect(rows.locator(".nl-status[data-tone]")).toHaveCount(count);
});

test("a Share tab with no client links draws the report a link would open", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "share-no-links");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto(`/beta/reports/${id}#share`);
  const empty = page.locator(".client-share-list .app-empty-state");
  await expect(empty).toContainText("No client links yet. Create one above.");
  await expect(art(page, "report"), "the report a client link opens").toBeVisible();
});
