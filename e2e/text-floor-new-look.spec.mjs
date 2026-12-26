import { expect, test } from "./fixtures.mjs";

const FLOOR = 13;

const ALLOWED_SMALLER = [
  {
    selector: ".report-window-frame",
    reason:
      "the home page's picture of the report screen is hidden from assistive tech and drawn to scale like a screenshot"
  },
  {
    selector: ".serp-site",
    reason:
      "the search result preview draws Google's site line and favicon at Google's own size, so the preview is true"
  },
  {
    selector: ".og-card figcaption small",
    reason: "the social card preview draws the site name at the networks' own caption size, so the preview is true"
  },
  {
    selector: ".crawl-demo-fix pre",
    reason:
      "from 721px the code in the home crawl map's fix card is sized with that card's code layout; on phones it wraps at 13px"
  }
];

const ALWAYS = ["/", "/check", "/pricing", "/docs/api", "/this-page-does-not-exist"];

async function onePagePerTemplate(request) {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  const paths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1]).pathname);
  const byTemplate = new Map();
  for (const path of [...ALWAYS, ...paths]) {
    const parts = path.split("/").filter(Boolean);
    const own = parts.length < 2 || parts[0] === "tools" || path === "/docs/api";
    const key = own ? path : `/${parts[0]}/*`;
    if (!byTemplate.has(key)) byTemplate.set(key, path);
  }
  return [...byTemplate.values()];
}

async function smallText(page, floor, allowed) {
  return page.evaluate(
    ([floor, allowed]) => {
      for (const fold of document.querySelectorAll("details:not([open])")) fold.open = true;
      const found = new Map();
      const walker = document.createTreeWalker(document.body, 4);
      const range = document.createRange();
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        if (!text.data.trim()) continue;
        const holder = text.parentElement;
        if (!holder.closest("main, header, footer") || holder.closest(`.sr-only, ${allowed}`)) continue;
        const style = getComputedStyle(holder);
        if (style.visibility === "hidden" || parseFloat(style.fontSize) >= floor - 0.05) continue;
        range.selectNodeContents(text);
        const box = range.getBoundingClientRect();
        if (box.width <= 1 || box.height <= 1) continue;
        const name = `${holder.parentElement.localName} > ${holder.localName}${[...holder.classList].map((name) => `.${name}`).join("")}`;
        if (!found.has(name)) found.set(name, `${name} ${style.fontSize} "${text.data.trim().slice(0, 30)}"`);
      }
      return [...found.values()];
    },
    [floor, allowed]
  );
}

const PARTS = 2;

for (let part = 0; part < PARTS; part += 1)
  test(`no visible text in the new look's header, page or footer is under 13px on any public template at 390 and 1440 (part ${part + 1} of ${PARTS})`, async ({
    browser,
    baseURL,
    request
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the widths are set here, so one project is enough");
    test.slow();
    const everyTemplate = await onePagePerTemplate(request);
    expect(everyTemplate.length).toBeGreaterThan(40);
    const templates = everyTemplate.filter((path, index) => index % PARTS === part);
    const allowed = ALLOWED_SMALLER.map((entry) => entry.selector).join(", ");
    const small = [];
    for (const [width, device] of [
      [390, { hasTouch: true, isMobile: true }],
      [1440, {}]
    ]) {
      const context = await browser.newContext({ ...device, baseURL, viewport: { width, height: 900 } });
      await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
      const page = await context.newPage();
      for (const path of templates) {
        await page.goto(path);
        await expect(page.locator("html")).toHaveAttribute("data-look", "new");
        if (path === "/") await page.locator("main .crawl-demo-toggle").waitFor();
        for (const text of await smallText(page, FLOOR, allowed)) small.push(`${path} @${width}: ${text}`);
      }
      await context.close();
    }
    expect(small).toEqual([]);
  });
