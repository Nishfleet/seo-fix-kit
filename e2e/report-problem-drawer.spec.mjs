import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

async function signIn(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await page.goto("/beta?look=new");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  return email;
}

async function seed(request, data) {
  return (await (await request.post("/__e2e/reports", { data })).json()).id;
}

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
