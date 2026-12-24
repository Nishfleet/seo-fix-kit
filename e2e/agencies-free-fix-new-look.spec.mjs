import { expect, test, uniqueEmail } from "./fixtures.mjs";

async function fillRequest(page, { agency, client, email, note = "" }) {
  await page.getByLabel(/^Your agency.s website$/).fill(agency);
  await page.getByLabel("The client site to fix").fill(client);
  await page.getByLabel("Work email").fill(email);
  if (note) await page.getByLabel("Anything we should know (optional)").fill(note);
}

for (const width of [390, 1440]) {
  test.describe(`the agencies free fix request at ${width}px in the new look`, () => {
    test.use({ viewport: { width, height: 900 }, allowFailedRequests: true });

    test("shows an error under each wrong field, then the confirmation once it is sent", async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
      await page.goto("/agencies?look=new");
      const hero = page.locator("main .hero-actions .btn-primary");
      if (width < 1024) {
        await expect(hero).toHaveText(/Get one client site fixed free/);
        await hero.click();
        await expect(page).toHaveURL(/#free-fix$/);
      }
      await expect(page.locator("#free-fix")).toBeInViewport();

      await fillRequest(page, { agency: "", client: "localhost", email: "sam@" });
      await page.locator(".free-fix-form .btn-primary").click();
      await expect(page).toHaveURL(/\/agencies\/free-fix$/);
      await expect(page).toHaveTitle(/^Error: /);
      await expect(page.locator("html")).toHaveAttribute("data-look-final", "");
      await expect(page.locator("#ff-agency-error")).toHaveText(/^Enter your agency.s website\.$/);
      await expect(page.locator("#ff-client-error")).toHaveText("Enter a public website address, like example.com.");
      await expect(page.locator("#ff-email-error")).toHaveText("Enter a work email we can reply to.");
      await expect(page.locator("#ff-client")).toHaveValue("localhost");
      await expect(page.locator("#ff-agency")).toBeFocused();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);

      await fillRequest(page, {
        agency: "brightleaf.example.com",
        client: "fernway.example.com",
        email: uniqueEmail(testInfo, "agency"),
        note: "Rank Math on this one."
      });
      await page.waitForTimeout(1600);
      await page.locator(".free-fix-form .btn-primary").click();
      await expect(page).toHaveURL(/\/agencies\?request=sent$/);
      await expect(page.locator(".free-fix-sent")).toContainText(
        "Request sent. We reply by email to the address you gave."
      );
      await expect(page.locator(".free-fix-sent")).toBeFocused();
      await expect(page.locator(".free-fix-sent")).toBeInViewport();
      await expect(page.locator(".free-fix-form")).toHaveCount(0);
      await expect(page.locator(".free-fix-mail a")).toHaveAttribute("href", /^mailto:support@seofixkit\.com/);
    });
  });
}

test.describe("the agencies free fix request on the first screen", () => {
  test.use({ allowFailedRequests: true });

  test("sits beside the heading on a desktop, with its send button on the first screen and no second button", async ({
    page
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/agencies?look=new");
    await expect(page.locator("form.free-fix-form")).toHaveCount(1);
    await expect(page.locator("#ff-agency")).toHaveCount(1);
    await expect(page.locator(".free-fix-form .btn-primary")).toBeInViewport({ ratio: 1 });
    await expect(page.locator("main .hero-actions")).toBeHidden();
    const [copy, form] = await Promise.all([
      page.locator("main h1").boundingBox(),
      page.locator("#free-fix").boundingBox()
    ]);
    expect(form.x).toBeGreaterThan(copy.x + copy.width);
    expect(form.y).toBeLessThan(copy.y + copy.height);
  });

  test("comes right after the opening on a phone, where the one hero button jumps to it", async ({
    page
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/agencies?look=new");
    const hero = page.locator("main .hero-actions .btn-primary");
    await expect(hero).toBeInViewport();
    await expect(page.locator("main .hero .btn-primary")).toHaveCount(2);
    const [button, form, nextBand] = await Promise.all([
      hero.boundingBox(),
      page.locator("#free-fix").boundingBox(),
      page.locator("main > .band").first().boundingBox()
    ]);
    expect(form.y).toBeGreaterThan(button.y);
    expect(form.y).toBeLessThan(nextBand.y);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

async function useUpTheHourlyLimit(page) {
  for (let sent = 0; sent < 6; sent += 1) {
    const response = await page.request.post("/agencies/free-fix", {
      form: {
        agencySite: "brightleaf.example.com",
        clientSite: "fernway.example.com",
        email: "limit@brightleaf.example.com",
        note: "",
        company: "",
        started: String(Date.now() - 9000)
      },
      headers: { origin: new URL(page.url()).origin },
      maxRedirects: 0
    });
    if (response.status() === 429) return;
    expect(response.status()).toBe(303);
  }
}

for (const javaScriptEnabled of [true, false]) {
  test.describe(`the agencies free fix request over the hourly limit with JavaScript ${javaScriptEnabled ? "on" : "off"}`, () => {
    test.use({ javaScriptEnabled, allowFailedRequests: true });

    for (const width of [390, 1440]) {
      test(`lands on the error and focuses it at ${width}px`, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
        await page.setViewportSize({ width, height: 900 });
        await page.goto("/agencies?look=new");
        await useUpTheHourlyLimit(page);
        await fillRequest(page, {
          agency: "brightleaf.example.com",
          client: "fernway.example.com",
          email: "limit@brightleaf.example.com"
        });
        await page.waitForTimeout(1600);
        await page.locator(".free-fix-form .btn-primary").click();
        await expect(page).toHaveURL(/\/agencies\/free-fix$/);
        await expect(page).toHaveTitle(/^Error: /);
        const error = page.locator("#free-fix-error");
        await expect(error).toHaveText("Too many messages from this network. Email support@seofixkit.com instead.");
        await expect(error).toBeInViewport();
        await expect(error).toBeFocused();
        await expect(error.getByRole("link", { name: "support@seofixkit.com" })).toHaveAttribute(
          "href",
          "mailto:support@seofixkit.com"
        );
        await expect(page.locator("#ff-agency")).toHaveValue("brightleaf.example.com");
      });
    }
  });
}

test.describe("the agencies free fix request without JavaScript", () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 390, height: 900 }, allowFailedRequests: true });

  test("still posts as a plain form and shows the confirmation", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await page.goto("/agencies?look=new");
    await expect(page.locator("html")).toHaveAttribute("data-look", "new");
    await fillRequest(page, { agency: "brightleaf.example.com", client: "", email: uniqueEmail(testInfo, "nojs") });
    await page.locator(".free-fix-form .btn-primary").click();
    await expect(page.locator("#ff-client-error")).toHaveText("Enter the client site you want fixed.");
    await expect(page.locator("#ff-agency")).toHaveValue("brightleaf.example.com");
    await page.getByLabel("The client site to fix").fill("fernway.example.com");
    await page.waitForTimeout(1600);
    await page.locator(".free-fix-form .btn-primary").click();
    await expect(page).toHaveURL(/\/agencies\?request=sent$/);
    await expect(page.locator(".free-fix-sent")).toContainText(
      "We unlock that report for you, with every problem it found, the evidence and the fix files."
    );
    await expect(page.locator(".free-fix-sent")).toBeFocused();
    await expect(page.locator(".free-fix-sent")).toBeInViewport();
  });
});

test.describe("the agencies free fix errors after the request", () => {
  test.use({ allowFailedRequests: true });

  test("the form-level refusal is a red alert box like the field errors, with room inside its border", async ({
    page
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/agencies?look=new");
    await fillRequest(page, { agency: "", client: "", email: "" });
    await page.locator(".free-fix-form .btn-primary").click();
    const fieldColor = await page.locator("#ff-email-error").evaluate((node) => getComputedStyle(node).color);
    await fillRequest(page, {
      agency: "brightleaf.example.com",
      client: "fernway.example.com",
      email: "quick@brightleaf.example.com"
    });
    await page
      .locator("#free-fix input[name=started]")
      .evaluate((node, later) => (node.value = later), String(Date.now() + 60_000));
    await page.locator(".free-fix-form .btn-primary").click();
    const error = page.locator("#free-fix-error");
    await expect(error).toHaveText("That was quick. Check the details, then press the button again.");
    const look = await error.evaluate((node) => {
      const style = getComputedStyle(node);
      return {
        color: style.color,
        background: style.backgroundColor,
        border: style.borderTopWidth,
        padding: parseFloat(style.paddingLeft)
      };
    });
    expect(look.color).toBe(fieldColor);
    expect(look.background).not.toBe("rgba(0, 0, 0, 0)");
    expect(look.border).toBe("1px");
    expect(look.padding).toBeGreaterThanOrEqual(12);
  });

  test("opening the error page's address again lands on the agencies form, not a missing page", async ({
    page
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/agencies?look=new");
    await fillRequest(page, { agency: "", client: "fernway.example.com", email: "sam@brightleaf.example.com" });
    await page.locator(".free-fix-form .btn-primary").click();
    await expect(page).toHaveURL(/\/agencies\/free-fix$/);
    await expect(page.locator("#ff-agency-error")).toBeVisible();
    const response = await page.goto("/agencies/free-fix");
    expect(response.status()).toBe(200);
    await expect(page).toHaveURL(/\/agencies#free-fix$/);
    await expect(page).not.toHaveTitle(/Error/);
    await expect(page.locator("form.free-fix-form")).toHaveCount(1);
    await expect(page.locator("#free-fix")).toBeInViewport();
  });
});
