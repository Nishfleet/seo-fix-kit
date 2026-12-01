import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

test("an owner with a Fix Pack connects WordPress, previews, applies and undoes a fix", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "cms");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });

  await page.route("https://acme-widgets.example/wp-admin/authorize-application.php*", (route) => {
    const success = new URL(new URL(route.request().url()).searchParams.get("success_url"));
    success.searchParams.set("site_url", "https://acme-widgets.example");
    success.searchParams.set("user_login", "editor");
    success.searchParams.set("password", "abcd efgh ijkl");
    const local = new URL(success.pathname + success.search, page.url());
    return route.fulfill({ status: 302, headers: { location: local.href } });
  });

  await page.goto(`/beta/reports/${id}`);
  const panel = page.getByRole("region", { name: "Apply fixes in your CMS" });
  await expect(panel.getByRole("heading", { name: "Apply the fixes in your CMS" })).toBeVisible();
  await panel.getByRole("button", { name: "Connect WordPress" }).click();
  await expect(panel.getByText("WordPress is connected.")).toBeVisible();
  await expect(panel.getByText(/Connected to WordPress/)).toBeVisible();

  await panel.getByRole("button", { name: /^Preview \d+ fix/ }).click();
  const aboutField = panel.getByRole("textbox", { name: "New meta description for /about" });
  await expect(aboutField).toBeVisible();
  await panel.screenshot({ path: testInfo.outputPath("cms-preview.png") });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  if (isMobile) return;
  await expect(panel.getByText("Old about text")).toBeVisible();
  await aboutField.fill("Acme makes hand-finished widgets in small batches.");

  await panel.getByRole("button", { name: /^Apply \d+ change/ }).click();
  await expect(panel.getByText(/^Applied/)).toBeVisible();
  await panel.getByRole("button", { name: "Check it worked" }).click();
  await expect(panel.getByText(/fields show on the live page/)).toBeVisible();
  await panel.screenshot({ path: testInfo.outputPath("cms-applied.png") });

  await panel.getByRole("button", { name: "Undo" }).click();
  await expect(panel.getByText(/^Undone/)).toBeVisible();
});
