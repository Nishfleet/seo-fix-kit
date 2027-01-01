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
const REVIEWS = ["r1", "r2"].map((id) => ({ id, starRating: "FIVE", reviewer: id, comment: "Great shop" }));

function gate() {
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  return { held, release };
}

test("drafting and each reply's posting stay held until their own answer, and no reply is posted twice", async ({
  page,
  request
}, testInfo) => {
  const drafting = gate();
  const posting = { r1: gate(), r2: gate() };
  const posted = [];
  let drafts = 0;
  await page.route(/\/api\/reports\/[^/?]+$/, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    (body.report || body).localDepth = DEPTH;
    await route.fulfill({ response, json: body });
  });
  await page.route(/\/api\/reports\/[^/]+\/reviews$/, (route) =>
    route.fulfill({ json: { ok: true, connected: true, reviews: REVIEWS, waiting: 0 } })
  );
  await page.route(/\/review-drafts$/, async (route) => {
    drafts += 1;
    if (drafts > 1) await drafting.held;
    await route.fulfill({ json: { ok: true, replies: REVIEWS.map(({ id }) => ({ id, reply: `Thanks ${id}` })) } });
  });
  await page.route(/\/reviews\/(r\d)\/reply$/, async (route) => {
    const id = route.request().url().split("/").at(-2);
    posted.push(id);
    await posting[id].held;
    await route.fulfill({ json: { ok: true } });
  });
  await busyReport(page, request, testInfo, "replies-held");
  await reportMenu(page, "Insights");
  const section = await openInsight(page, "Google profile and reviews");
  const draft = section.getByRole("button", { name: /Draft 2 replies|Drafting/ });
  await draft.click();
  const reply = (id) => section.locator("article").filter({ hasText: id }).getByRole("button", { name: /Post/ });

  await reply("r1").click();
  await reply("r2").click();
  await expect(reply("r2")).toHaveText("Posting…");
  await expect(reply("r1")).toHaveText("Posting…");
  await draft.click();
  await expect(draft).toHaveText("Drafting…");
  await expect(reply("r1")).toHaveText("Posting…");

  posting.r2.release();
  await expect(section.getByText("Posted on Google.")).toHaveCount(1);
  await expect(draft).toHaveText("Drafting…");
  await expect(reply("r1")).toHaveText("Posting…");

  drafting.release();
  await expect(draft).toHaveText("Draft 2 replies");
  await expect(reply("r1")).toHaveText("Posting…");
  await reply("r1").click({ force: true });
  posting.r1.release();
  await expect(section.getByText("Posted on Google.")).toHaveCount(2);
  expect(posted).toEqual(["r1", "r2"]);
});
