import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (value) => {
  const date = new Date(value);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
};

async function signIn(page, request, email) {
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
}

test("new look Home: the score chart ends on the last check's date and site rows share one height", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "home-chart-end");
  await signIn(page, request, email);
  for (const host of ["busy-rows.example", "calm-rows.example"]) {
    await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
    for (const [daysAgo, score] of [
      [15, 70],
      [8, 72],
      [1, 71]
    ])
      await request.post("/__e2e/reports", {
        data: {
          ownerEmail: email,
          score,
          daysAgo,
          reportUrl: `https://${host}/`,
          ...(host.startsWith("busy") && daysAgo === 1 ? { busy: true } : {})
        }
      });
  }
  const summary = await (await page.request.get("/api/account/summary")).json();
  const lastCheck = summary.progress
    .map((site) => site.latestAt)
    .sort()
    .at(-1);

  await page.goto("/beta?look=new");
  const axis = page.locator(".nl-home-focal .nl-chart-axis span");
  await expect(axis.last()).toHaveText(day(lastCheck));

  if (!isMobile) {
    const rows = page.locator(".nl-home-focal .nl-band-row");
    await expect(rows).toHaveCount(2);
    const heights = await rows.evaluateAll((all) => all.map((row) => Math.round(row.getBoundingClientRect().height)));
    expect(heights[0]).toBe(heights[1]);
  }
});

test("new look Home, first run: one Run an audit label, the real sample host, and even checklist circles", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "home-empty");
  await signIn(page, request, email);
  await page.goto("/beta?look=new");
  await expect(page.getByRole("button", { name: "Run an audit", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Run audit", exact: true })).toHaveCount(0);
  await expect(page.locator(".nl-home-example")).toContainText("sample-store.example");

  const marks = page.locator(".home-steps .home-step-mark");
  await expect(marks).toHaveCount(4);
  const looks = await marks.evaluateAll((all) =>
    all.map((mark) => {
      const box = mark.getBoundingClientRect();
      return `${Math.round(box.width)}x${Math.round(box.height)} ${getComputedStyle(mark).borderTopColor}`;
    })
  );
  expect(new Set(looks).size).toBe(1);
});

test("new look Home, first check: neither column stretches into an empty block", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "home-first");
  await signIn(page, request, email);
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "firstshop.example" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 72, daysAgo: 0, reportUrl: "https://firstshop.example/", busy: true }
  });
  await page.goto("/beta?look=new");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Your first check is done.");
  if (isMobile) return;
  await expect(page.locator(".nl-cols-after .heard-about"), "the next section moves up beside Fix next").toBeVisible();
  const gaps = await page.evaluate(() =>
    [".nl-home .nl-home-focal", ".nl-home .nl-side > :last-child"].map((selector) => {
      const card = document.querySelector(selector);
      const last = card.lastElementChild;
      return Math.round(card.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom);
    })
  );
  for (const gap of gaps) expect(gap).toBeLessThanOrEqual(32);
});
