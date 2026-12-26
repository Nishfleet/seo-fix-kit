import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures.mjs";

test("in the new look a sign-in link being checked says so, instead of a Sending link button", async ({ page }) => {
  await page.route("**/api/access/verify", () => {});
  await page.goto("/beta?look=new&access=slow-link-token");
  await expect(page.getByRole("heading", { level: 1, name: "Signing you in…" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sending link…" })).toHaveCount(0);
});

test("in the new look a signed-out report link asks to sign in to open that report", async ({ page }) => {
  await page.goto("/beta/reports/abc123?look=new");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to open this report" })).toBeVisible();
});

for (const look of ["new", "old"]) {
  test(`sign-in in the ${look} look leads with the same green product tile as the app`, async ({ page }) => {
    await page.goto(`/beta?look=${look}`);
    await expect(page.locator(".signin-brand img")).toHaveAttribute("src", "/brand/app-icon.svg");
    await expect(page.locator(".signin-brand i")).toHaveCount(0);
  });
}

async function startConnect(page, request, name, scope = "") {
  const redirect = scope
    ? "https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/connected"
    : "http://localhost:40001/cb";
  const registered = await request.post("/oauth/register", {
    data: { client_name: name, redirect_uris: [redirect] }
  });
  const { client_id } = await registered.json();
  const query = new URLSearchParams({
    response_type: "code",
    client_id,
    redirect_uri: redirect,
    state: "st",
    code_challenge: "a".repeat(43),
    code_challenge_method: "S256",
    ...(scope ? { scope } : {})
  });
  await page.goto(`/oauth/authorize?${query}`);
  await page.waitForURL((url) => url.pathname === "/beta/connect-ai");
  expect(new URL(page.url()).search).toBe("");
}

test("signing in partway through connecting an app names the registered app, never one from the address", async ({
  page,
  request
}) => {
  await startConnect(page, request, "Claude");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to connect Claude" })).toBeVisible();
  await expect(page.getByText("Then you choose whether to allow the connection.")).toBeVisible();
  await expect(page.locator(".signin-brand img"), "the same green tile as the consent page").toHaveAttribute(
    "src",
    "/brand/app-icon.svg"
  );
  await startConnect(page, request, "SEO Fix Kit for Chrome", "extension");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to connect the Chrome extension" })).toBeVisible();
  await startConnect(page, request, `Acme Research Assistant for ${"very ".repeat(10)}large teams`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Sign in to connect Acme Research Assistant for very very…"
  );

  await page.context().clearCookies();
  await page.goto("/beta/connect-ai?app=%3Cb%3ETotally%20Official%20SEO%20Fix%20Kit%20Support%3C%2Fb%3E");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to finish connecting" })).toBeVisible();
  await expect(page.getByText("Totally Official")).toHaveCount(0);
  await page.goto("/beta/connect-ai");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to finish connecting" })).toBeVisible();
  await page.goto("/beta?app=Claude");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to SEO Fix Kit" })).toBeVisible();
});

test("the connect sign-in heading paints the app's name first and never changes after", async ({ page, request }) => {
  await page.addInitScript(() => {
    window.__headings = [];
    const record = () => {
      const heading = document.querySelector("h1");
      const text = heading && getComputedStyle(heading).visibility !== "hidden" ? heading.textContent : "";
      if (text && window.__headings.at(-1) !== text) window.__headings.push(text);
    };
    new window.MutationObserver(record).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true
    });
  });
  const asked = [];
  page.on("request", (sent) => new URL(sent.url()).pathname === "/oauth/authorize/pending" && asked.push(sent.url()));
  await page.route("**/oauth/authorize/pending", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.continue();
  });
  await startConnect(page, request, "Claude");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to connect Claude" })).toBeVisible();
  await page.waitForTimeout(900);
  expect(await page.evaluate(() => window.__headings)).toEqual(["Sign in to connect Claude"]);
  expect(asked, "the name came with the page, so nothing is fetched").toEqual([]);

  await page.context().clearCookies();
  await page.goto("/beta/connect-ai");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to finish connecting" })).toBeVisible();
  await page.waitForTimeout(900);
  expect(await page.evaluate(() => window.__headings)).toEqual(["Sign in to finish connecting"]);
});

test("in the new look the sign-in page reads clearly in dark mode", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("seofixkit-appearance", "dark"));
  await page.goto("/beta?look=new");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to SEO Fix Kit" })).toBeVisible();
  const { violations } = await new AxeBuilder({ page })
    .include(".signin-shell")
    .withRules(["color-contrast"])
    .analyze();
  expect(violations.flatMap((violation) => violation.nodes.map((node) => node.target.join(" ")))).toEqual([]);
});

test("a visitor who chose to create an account sees a page that says so, and a plain visit still says sign in", async ({
  page
}) => {
  await page.goto("/beta?signup=1");
  await expect(page.getByRole("heading", { level: 1, name: "Create your free account" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create my account" })).toBeVisible();
  await expect(page.getByText("Already have an account? The same link signs you in.")).toBeVisible();
  await expect(page).toHaveTitle("Create your free account · SEO Fix Kit");
  await page.goto("/beta");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to SEO Fix Kit" })).toBeVisible();
  await expect(page).toHaveTitle("Sign in · SEO Fix Kit");
});
