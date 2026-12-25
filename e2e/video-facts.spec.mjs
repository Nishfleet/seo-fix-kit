import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { reportMenu } from "./support/report-session.mjs";

const linkProfile = {
  status: "ready",
  builtAt: "2026-11-01T00:00:00Z",
  source: "Common Crawl web graph",
  target: { domain: "acme-widgets.example", authority: 21, referringDomains: 40, rank: 0, topReferringDomains: [] },
  competitors: [
    { domain: "rival-widgets.com", authority: 48, referringDomains: 300, rank: 0, topReferringDomains: [] }
  ],
  linkGap: [{ domain: "widget-reviews.net", authority: 62, linksTo: ["rival-widgets.com"] }]
};

async function openLinks(page, request, testInfo, name) {
  const email = uniqueEmail(testInfo, name);
  await signIn(page, request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, linkProfile } })).json();
  return { id };
}

test("with the feature off, no prospect offers facts from a video", async ({ page, request }, testInfo) => {
  const { id } = await openLinks(page, request, testInfo, "video-off");
  await page.goto(`/beta/reports/${id}`);
  await reportMenu(page, "Insights");
  const prospect = page
    .getByRole("region", { name: "Who to ask for a link next" })
    .getByRole("article")
    .filter({ hasText: "widget-reviews.net" });
  await expect(prospect.getByRole("button", { name: "Contacted" })).toBeVisible();
  await expect(prospect.getByRole("button", { name: "Facts from their video" })).toHaveCount(0);
});

test("when it is on, a prospect's video gives timestamped facts that link to each moment", async ({
  page,
  request
}, testInfo) => {
  const { id } = await openLinks(page, request, testInfo, "video-on");
  const sent = [];
  await page.route(`**/api/reports/${id}/link-outreach/video-facts`, async (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { ok: true, on: true } });
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        ok: true,
        video: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        readSeconds: 1200,
        facts: [
          {
            fact: "Their widget tests now cover 40 brands",
            timestamp: "3:05",
            seconds: 185,
            quote: "we now test forty brands",
            url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=185s"
          }
        ]
      }
    });
  });
  await page.goto(`/beta/reports/${id}`);
  await reportMenu(page, "Insights");
  const prospect = page
    .getByRole("region", { name: "Who to ask for a link next" })
    .getByRole("article")
    .filter({ hasText: "widget-reviews.net" });
  await prospect.getByRole("button", { name: "Facts from their video" }).click();
  await prospect.getByLabel("Link to one of their recent YouTube videos").fill("https://youtu.be/dQw4w9WgXcQ");
  await prospect.getByRole("button", { name: "Find facts" }).click();
  const moment = prospect.getByRole("link", { name: "3:05" });
  await expect(moment).toHaveAttribute("href", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=185s");
  await expect(prospect.getByText("Their widget tests now cover 40 brands")).toBeVisible();
  await expect(prospect.getByRole("button", { name: "Copy facts" })).toBeVisible();
  expect(sent).toEqual([{ videoUrl: "https://youtu.be/dQw4w9WgXcQ", domain: "widget-reviews.net" }]);
});
