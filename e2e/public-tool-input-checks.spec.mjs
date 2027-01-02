import { expect, test } from "./fixtures.mjs";

test.skip(({ isMobile }) => isMobile, "the screen is set here, so one project is enough");

const open = async (page, path, look = "new", width = 320) => {
  await page.setViewportSize({ width, height: 800 });
  await page.goto(`${path}?look=${look}`);
};

test("the robots.txt tester marks a junk address on its field and shows no verdict", async ({ page }) => {
  await open(page, "/tools/robots-txt-tester", "new", 1440);
  const path = page.getByLabel("URL or path");
  const error = page.locator("#tool-path-error");
  const output = page.locator("[data-tool-output]");
  await path.fill("not a url");
  await expect(error).toHaveText("Enter a path starting with / or a full http(s) URL.");
  await expect(path).toHaveAttribute("aria-invalid", "true");
  await expect(output.locator(".verdict")).toHaveCount(0);
  await path.fill("/checkout");
  await expect(error).toBeHidden();
  await expect(path).not.toHaveAttribute("aria-invalid", "true");
  await expect(output.locator(".verdict")).toContainText("Blocked");
});

test("several paths, crawlers and arrow redirects typed in the generators are written one per rule", async ({
  page
}) => {
  await open(page, "/tools/robots-txt", "new", 1440);
  const output = page.locator("[data-tool-output]");
  await page.getByLabel("Paths to block").fill("/cart, /checkout");
  await page.getByLabel("Other crawlers to block").fill("PetalBot, SemrushBot");
  await expect(output.locator("[data-code]")).toContainText("Disallow: /cart\nDisallow: /checkout");
  await expect(output.locator("[data-code]")).toContainText("User-agent: PetalBot\nUser-agent: SemrushBot");
  await open(page, "/tools/redirects", "new", 1440);
  await page.getByLabel("Redirects").fill("Redirect 301 /a /b\n/c -> /d");
  await expect(output.locator("[data-code]")).toContainText("RewriteRule ^a$ /b [R=301,L]\nRewriteRule ^c$ /d");
  await expect(output.locator(".tool-status")).toHaveText("Ready to use");
});

for (const slug of ["meta-tags", "open-graph", "schema", "llms-txt"]) {
  test(`after Clear, ${slug} has nothing to copy or download until Example fills it again`, async ({ page }) => {
    await open(page, `/tools/${slug}`);
    const buttons = page.locator("[data-tool-output]").getByRole("button", { name: /^(Copy|Download)$/ });
    await expect(buttons).toHaveCount(2);
    await page.getByRole("button", { name: "Clear" }).click();
    for (const button of await buttons.all()) await expect(button).toBeDisabled();
    await page.getByRole("button", { name: "Example" }).click();
    for (const button of await buttons.all()) await expect(button).toBeEnabled();
  });
}

const SELECT_TOOLS = [
  "meta-tags",
  "open-graph",
  "schema",
  "robots-txt",
  "robots-txt-tester",
  "hreflang",
  "redirects",
  "utm-builder",
  "disavow"
];

for (const look of ["new", "old"]) {
  test(`every tool select shows each of its choices in full on a narrow phone in the ${look} look`, async ({
    page
  }) => {
    const cut = [];
    for (const slug of SELECT_TOOLS) {
      await open(page, `/tools/${slug}`, look);
      await expect(page.locator("[data-tool-form] select").first()).toBeAttached();
      cut.push(
        ...(await page.locator("[data-tool-form] select").evaluateAll((selects) =>
          selects.flatMap((select) => {
            select.closest("[data-field]").hidden = false;
            return [...select.options]
              .filter((option) => {
                const probe = select.cloneNode(false);
                probe.removeAttribute("id");
                probe.append(option.cloneNode(true));
                probe.style.cssText = "width:auto;min-width:0;max-width:none;position:absolute";
                select.after(probe);
                const needed = probe.offsetWidth;
                probe.remove();
                return needed > select.offsetWidth;
              })
              .map((option) => `${select.name}: ${option.text}`);
          })
        ))
      );
    }
    expect(cut).toEqual([]);
  });
}

test("pasted numbered lists and a spreadsheet FAQ are read in the browser", async ({ page }) => {
  await open(page, "/tools/robots-txt", "new", 1440);
  const code = page.locator("[data-tool-output] [data-code]");
  await page.getByLabel("Paths to block").fill("1. /cart\n2) /checkout");
  await expect(code).toContainText("Disallow: /cart\nDisallow: /checkout");
  await open(page, "/tools/schema", "new", 1440);
  await page.getByLabel("Type", { exact: true }).selectOption("FAQPage");
  await page.getByLabel("Questions and answers").fill("Do you ship?\tYes.\nDo you fit? Yes we do.");
  await expect(code).toContainText('"name": "Do you fit?"');
  await expect(code).toContainText('"text": "Yes we do."');
});

for (const slug of ["meta-tags", "word-counter", "keyword-density", "robots-txt-tester", "schema"]) {
  test(`Example puts every typed example back into ${slug}`, async ({ page }) => {
    await open(page, `/tools/${slug}`);
    const form = page.locator("[data-tool-form]");
    const typed = () => form.locator("input, textarea").evaluateAll((controls) => controls.map((c) => c.value));
    const before = await typed();
    await page.getByRole("button", { name: "Clear" }).click();
    await page.getByRole("button", { name: "Example" }).click();
    expect(await typed()).toEqual(before);
  });
}
