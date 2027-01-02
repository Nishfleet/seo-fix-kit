import { expect, test } from "./fixtures.mjs";

/* Tracing snapshots the whole page at every key press, which takes minutes on the longest pages. */
test.use({ trace: "off" });

const SIZES = [
  { width: 320, height: 640 },
  { width: 1440, height: 800 }
];

const ONE_OF_EACH_TEMPLATE = [
  ...["/", "/pricing", "/check", "/demo", "/agencies", "/support", "/proof", "/checks", "/methodology"],
  ...["/tools", "/tools/meta-tags", "/tools/serp-preview", "/tools/open-graph", "/tools/schema", "/tools/llms-txt"],
  ...["/tools/redirect-checker", "/tools/seo-checklist", "/docs", "/docs/first-audit", "/docs/api"],
  ...["/blog", "/blog/soft-404-errors", "/glossary", "/glossary/canonical-tag", "/issues", "/issues/broken-links"],
  ...["/integrations", "/integrations/microsoft-clarity", "/templates", "/templates/technical-seo-checklist"],
  ...["/vs", "/vs/screaming-frog", "/best-seo-tools-for-agencies", "/changelog", "/roadmap", "/status"],
  ...["/about", "/security", "/accessibility", "/privacy", "/seo-myths", "/press", "/ai-prompts"],
  ...["/ai-answer-readiness", "/agent-skills", "/wordpress-seo-audit", "/account/recovery", "/features"],
  ...["/features/fix-pack", "/no-such-page"]
];

const STOPS_FROM_EACH_END = 80;

/** @param {import("@playwright/test").Page} page @returns {Promise<string | null>} what is wrong with the focused
 *   element, "" when it can be seen, null once focus has left the page or come round again */
const focused = (page) =>
  page.evaluate(
    () =>
      new Promise((report) => {
        const look = async () => {
          const element = document.activeElement;
          if (!element || element === document.body || element.dataset.walked === window.walk) return report(null);
          element.dataset.walked = window.walk;
          const sliding = document.querySelector(".site-skip")?.getAnimations() ?? [];
          await Promise.all(sliding.map((animation) => animation.finished));
          const words = element.textContent || element.getAttribute("aria-label") || element.getAttribute("name") || "";
          const name = `${element.tagName.toLowerCase()} "${words.trim().slice(0, 40)}"`;
          const rects = [...element.getClientRects()].filter((rect) => rect.width > 1 && rect.height > 1);
          if (!rects.length) return report("");
          const seen = rects.filter(
            (rect) =>
              rect.bottom > 1 &&
              rect.top < window.innerHeight - 1 &&
              rect.right > 1 &&
              rect.left < window.innerWidth - 1
          );
          if (!seen.length) return report(`${name} is off screen`);
          const points = seen.flatMap((rect) => {
            const top = Math.max(rect.top, 0);
            const height = Math.min(rect.bottom, window.innerHeight) - top;
            return [3, height / 2, height - 3].flatMap((down) =>
              [6, rect.width / 2, rect.width - 6].map((across) => [rect.left + across, top + down])
            );
          });
          const inView = points.filter(([x, y]) => x > 0 && x < window.innerWidth && y > 0 && y < window.innerHeight);
          const layerAt = ([x, y]) => {
            const hit = document.elementFromPoint(x, y);
            for (let node = hit; node && !element.contains(hit); node = node.parentElement) {
              if (node === document.body || !/^(sticky|fixed)$/.test(getComputedStyle(node).position)) continue;
              return node.contains(element) ? null : node;
            }
            return null;
          };
          const covers = inView.map(([x, y], index) => {
            const layer = layerAt([x, y]);
            const middle = index % 9 === 4;
            return layer && (y < window.innerHeight / 2 || middle) ? layer : null;
          });
          const taller = element.getBoundingClientRect().height > window.innerHeight - 160;
          const cover = taller && covers.some((layer) => !layer) ? null : covers.find(Boolean);
          const at = element.getBoundingClientRect();
          report(
            cover ? `${name} at ${Math.round(at.top)}..${Math.round(at.bottom)} is under .${cover.className}` : ""
          );
        };
        window.requestAnimationFrame(look);
      })
  );

/** @param {import("@playwright/test").Page} page @param {"Tab" | "Shift+Tab"} key */
async function walk(page, key) {
  await page.evaluate((back) => {
    window.walk = back ? "back" : "on";
    const start = document.createElement("span");
    start.tabIndex = -1;
    if (back) document.body.append(start);
    else document.body.prepend(start);
    window.scrollTo({ top: back ? document.body.scrollHeight : 0, behavior: "instant" });
    start.focus({ preventScroll: true });
    start.addEventListener("blur", () => start.remove(), { once: true });
  }, key === "Shift+Tab");
  const covered = [];
  let stops = 0;
  for (; stops < STOPS_FROM_EACH_END; stops += 1) {
    await page.keyboard.press(key);
    const wrong = await focused(page);
    if (wrong === null) break;
    if (wrong) covered.push(`${key}: ${wrong}`);
  }
  expect(stops, `${key} reached the page's controls`).toBeGreaterThan(3);
  return covered;
}

test.describe("keyboard focus is never left under a sticky header, tab bar or chat button", () => {
  test.use({ bypassCSP: true, allowFailedRequests: true });

  for (const path of ONE_OF_EACH_TEMPLATE) {
    for (const size of SIZES) {
      test(`on ${path} at ${size.width}x${size.height}`, async ({ page, isMobile }) => {
        test.skip(isMobile, "the sizes are set here, so one project covers them");
        test.setTimeout(90_000);
        await page.setViewportSize(size);
        await page.goto(`${path}?look=new`);
        await page.addStyleTag({ content: "* { overflow-anchor: none !important; }" });
        await expect(page.locator("footer").last()).toBeVisible();
        await page.waitForLoadState("networkidle");
        const covered = [...(await walk(page, "Shift+Tab")), ...(await walk(page, "Tab"))];
        expect(covered).toEqual([]);
      });
    }
  }
});
