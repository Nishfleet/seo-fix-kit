import AxeBuilder from "@axe-core/playwright";
import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

async function faults(page) {
  const { violations } = await new AxeBuilder({ page })
    .include("[role=dialog], dialog[open]")
    .withRules(["color-contrast", "link-in-text-block"])
    .analyze();
  return violations.flatMap((violation) => violation.nodes.map((node) => `${violation.id}: ${node.html.slice(0, 90)}`));
}

/** @description The words of each button filled like a primary button that are not in the primary button's ink. */
async function offInk(page) {
  return page.getByRole("dialog").evaluate((dialog) => {
    const probe = dialog.appendChild(document.createElement("i"));
    probe.style.background = "var(--btn-primary-bg)";
    probe.style.color = "var(--accent-ink)";
    const { color, backgroundColor, backgroundImage } = getComputedStyle(probe);
    const filled = [...dialog.querySelectorAll(".app-button, .app-button-secondary")].filter((button) => {
      const style = getComputedStyle(button);
      return style.backgroundColor === backgroundColor && style.backgroundImage === backgroundImage;
    });
    const wrong = filled
      .filter((button) => getComputedStyle(button).color !== color)
      .map((button) => `${button.textContent} is ${getComputedStyle(button).color}, not ${color}`);
    probe.remove();
    return wrong;
  });
}

for (const scheme of /** @type {const} */ (["light", "dark"])) {
  test(`every connection drawer's buttons and links can be read in ${scheme} mode`, async ({
    page,
    request
  }, testInfo) => {
    test.slow();
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const email = uniqueEmail(testInfo, `drawers-${scheme}`);
    await signIn(page, request, email, { look: "new" });
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://drawers.example/" } });
    await page.evaluate((value) => localStorage.setItem("seofixkit-appearance", value), scheme);
    await page.goto("/beta/sites/drawers.example#connections");
    const rows = page.locator(".site-connection-row");
    await expect(rows.first()).toBeVisible();
    const found = [];
    for (let index = 0; index < (await rows.count()); index += 1) {
      await rows.nth(index).click();
      const drawer = page.getByRole("dialog");
      await expect(drawer).toBeVisible();
      await expect(drawer.locator(".side-panel-body > :not(.site-connection-blurb)").first()).toBeAttached();
      await expect(drawer.locator(".app-skeleton, [aria-busy=true]")).toHaveCount(0);
      found.push(...(await faults(page)), ...(await offInk(page)));
      await page.keyboard.press("Escape");
      await expect(drawer).toHaveCount(0);
    }
    expect([...new Set(found)]).toEqual([]);
  });
}
