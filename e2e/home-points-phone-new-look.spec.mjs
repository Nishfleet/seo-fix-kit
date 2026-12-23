import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

const LOSERS = [
  [
    "/collections/outdoor-furniture-and-garden-accessories",
    6,
    "Canonical tag points at a page that redirects elsewhere"
  ],
  ["/products/teak-bench", 4, "Missing meta description"],
  ["/blog/how-to-oil-teak", 2, "Image without alt text"]
].map(([path, points, problem]) => ({
  url: `https://acme-widgets.example${path}`,
  host: "acme-widgets.example",
  points,
  problem
}));

test("new look Home on a phone: the problem under each page worth the most points shows whole", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "home-points-phone");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  for (const [daysAgo, score] of [
    [8, 70],
    [1, 72]
  ])
    await request.post("/__e2e/reports", { data: { ownerEmail: email, score, daysAgo, home: { topLosers: LOSERS } } });
  await page.goto("/beta?look=new");
  await expect(page.getByRole("heading", { name: "Pages worth the most points" })).toBeVisible();
  const subs = page.locator(".nl-home-loser-sub");
  await expect(subs.first()).toBeVisible();
  const cut = await subs.evaluateAll((items) =>
    items
      .filter(
        (item) => item.scrollWidth > item.clientWidth + 1 || item.getBoundingClientRect().right > window.innerWidth
      )
      .map((item) => item.textContent)
  );
  expect(cut, "no problem name is cut short or runs off the screen").toEqual([]);
  expect(await subs.evaluateAll((items) => items.map((item) => item.textContent))).toContainEqual(
    expect.stringMatching(/ · \w/)
  );
});
