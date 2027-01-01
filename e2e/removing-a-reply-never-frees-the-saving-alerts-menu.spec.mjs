import { expect, test } from "./fixtures.mjs";
import { busyReport, openInsight, reportMenu } from "./support/report-session.mjs";

const DEPTH = {
  status: "ready",
  previousAt: "2026-12-01",
  changes: [],
  googleUpdated: [],
  statuses: [],
  sameAddress: [],
  reviewTrend: null,
  performance: null,
  voice: null,
  compare: null,
  askMaps: null,
  aiAnswers: null
};

const REPLY = {
  reviewId: "r1",
  stars: 5,
  reviewer: "Dana",
  postedAt: "2026-12-20T10:00:00.000Z",
  reply: "Thank you, Dana.",
  status: "posted"
};

const gate = () => {
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  return { held, release: () => release() };
};

test("removing an automatic reply never frees the alerts menu while its choice is still saving", async ({
  page,
  request
}, testInfo) => {
  const saving = gate();
  const removing = gate();
  const picked = [];
  await page.route(/\/api\/reports\/[^/?]+$/, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    (body.report || body).localDepth = DEPTH;
    await route.fulfill({ response, json: body });
  });
  await page.route(/\/api\/reports\/[^/]+\/reviews$/, (route) =>
    route.fulfill({ json: { ok: true, connected: true, reviews: [], waiting: 0 } })
  );
  await page.route(/\/review-watch$/, async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { ok: true, watch: { mode: "auto_positive", every: "day" }, replies: [REPLY] } });
    const { mode } = route.request().postDataJSON();
    picked.push(mode);
    await saving.held;
    return route.fulfill({ json: { ok: true, watch: { mode, every: "day" } } });
  });
  await page.route(/\/review-watch\/replies\/r1$/, async (route) => {
    await removing.held;
    await route.fulfill({ json: { ok: true } });
  });
  await busyReport(page, request, testInfo, "alerts-menu-held");
  await reportMenu(page, "Insights");
  const section = await openInsight(page, "Google profile and reviews");
  const menu = section.getByRole("combobox", { name: "New review alerts" });
  await menu.selectOption("off");
  await expect.poll(() => picked).toEqual(["off"]);
  await section.getByRole("button", { name: "Remove reply" }).click();
  const remove = section.getByRole("button", { name: /Remov/ });
  await expect(remove).toHaveText("Removing…");
  await expect(menu).toHaveAttribute("aria-disabled", "true");
  await menu.press("e");
  expect(picked).toEqual(["off"]);

  saving.release();
  await expect(menu).toHaveValue("off");
  await expect(menu).not.toHaveAttribute("aria-disabled", "true");
  await expect(remove).toHaveText("Removing…");
  removing.release();
  await expect(section.getByText("Removed", { exact: true })).toBeVisible();
});
