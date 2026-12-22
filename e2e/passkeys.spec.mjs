import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

const PORT = Number(process.env.E2E_PORT || 4321);
const HOST = `http://localhost:${PORT}`;

test("an owner adds a passkey, signs in with it, then signs out everywhere", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "one virtual authenticator run covers both layouts");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true
    }
  });

  const email = uniqueEmail(testInfo, "passkey");
  await page.goto(`${HOST}/beta`);
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByText(/check your (email|inbox)/i)).toBeVisible();
  await page.goto(`${HOST}${await signInLinkFor(request, email)}`);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  await page.goto(`${HOST}/beta/settings/security`);
  const security = page.getByRole("region", { name: "Sign-in and security" });
  await security.getByRole("button", { name: "Add a passkey" }).click();
  await expect(security.getByText(/Passkey added/)).toBeVisible();
  await expect(security.getByRole("table", { name: "Passkeys" }).getByRole("row")).toHaveCount(2);

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  await page.goto(`${HOST}/beta/settings/security`);
  const sessions = security.getByRole("table", { name: "Active sessions" });
  await expect(sessions.getByRole("row", { name: /this device/ })).toContainText("Passkey");
  await security.getByRole("button", { name: "Sign out everywhere" }).click();
  await security.getByRole("button", { name: "Yes, sign out everywhere" }).click();
  await expect(page.getByText("You’re signed out. Sign in again with a passkey or an email link.")).toBeVisible();
  expect((await page.request.get(`${HOST}/api/beta/session`)).status()).toBe(401);
});
