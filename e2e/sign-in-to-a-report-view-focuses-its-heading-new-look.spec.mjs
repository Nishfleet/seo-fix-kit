import { expect, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";
import { seed } from "./support/report-session.mjs";

test.use({ allowFailedRequests: true });

test("signing in with a code from a signed-out link to a report view puts focus on that view's heading", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "view-sign-in");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const code = async () => {
    const messages = await (await request.get(`/__e2e/emails?to=${encodeURIComponent(email)}`)).json();
    return messages.at(-1)?.text.match(/\b\d{6}\b/)?.[0] || "";
  };
  await expect.poll(code).not.toBe("");
  await page.getByLabel("Or enter the code").fill(await code());
  await page.getByRole("button", { name: "Sign in with code" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Repair board" })).toBeFocused();
});
