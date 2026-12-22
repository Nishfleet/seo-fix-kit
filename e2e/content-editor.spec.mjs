import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

test("an owner writes a draft and the content score rises as they type", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "editor");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });

  await page.goto(`/beta/reports/${id}`);
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: "Insights" }).click();
  const editor = page.getByRole("heading", { name: "Write with a live score" }).locator("..");
  await expect(editor).toBeVisible();
  await editor.getByLabel("Search term").fill("kitchen widgets");
  await editor
    .getByLabel("Competing pages, one per line")
    .fill("https://rival-one.example/\nhttps://rival-two.example/");
  await editor.getByRole("button", { name: "Start writing" }).click();

  const score = page.getByRole("complementary", { name: "Live content score" });
  await expect(score).toBeVisible();
  const meter = (name) => async () =>
    Number((await score.getByRole("progressbar", { name, exact: true }).getAttribute("value")) || 0);
  const value = meter("Content score");
  const facts = meter("Fact coverage");
  const empty = await value();
  await expect(score.getByText("You cover 0 of 3 key facts the top pages share.")).toBeVisible();
  await editor.getByLabel("Title tag").fill("Kitchen widgets: sizes and warranty");
  await editor
    .getByLabel(/^Draft/)
    .fill(
      "# Kitchen widgets\n## Widget sizes for small kitchens\nKitchen widgets come in widget sizes for every kitchen. " +
        "Check warranty claims and the stainless steel finish. Dishwasher safe. " +
        "Our kitchen widget warranty lasts 5 years from purchase."
    );
  await expect.poll(value).toBeGreaterThan(empty + 20);
  await expect.poll(facts).toBe(100);
  await expect(score.getByText("No wording to review.")).toBeVisible();
  await expect(score.getByText("✓ H1")).toBeVisible();
  await editor.screenshot({ path: testInfo.outputPath("content-editor.png") });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
