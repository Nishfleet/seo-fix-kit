import { expect, test } from "./fixtures.mjs";

const WIDTHS = [820, 1024, 1440];
const EXTRA_PAGES = ["/", "/glossary/canonical-tag"];
const OWN_TEMPLATE_PREFIXES = ["tools"];
const ALLOWED = new Map();

test.skip(({ isMobile }) => isMobile, "each test sets its own screen, so one project is enough");

function onePagePerTemplate(paths) {
  const picked = new Map();
  for (const path of paths) {
    const parts = path.split("/").filter(Boolean);
    const own = parts.length < 2 || OWN_TEMPLATE_PREFIXES.includes(parts[0]) || path === "/docs/api";
    const key = own ? path : `${parts[0]}/*`;
    if (!picked.has(key)) picked.set(key, path);
  }
  return [...picked.values()];
}

function loneLastItems() {
  const named = (node) => `${node.tagName.toLowerCase()}${[...node.classList].map((name) => `.${name}`).join("")}`;
  const shown = (node) => {
    const css = getComputedStyle(node);
    const box = node.getBoundingClientRect();
    return css.position !== "absolute" && css.position !== "fixed" && box.width > 0 && box.height > 0;
  };
  const kind = (node) =>
    `${node.tagName}.${[...node.classList]
      .filter((name) => !/^(is-|enter|reveal)/.test(name))
      .sort()
      .join(".")}`;
  const pill = (node) => {
    const face = getComputedStyle(node.localName === "li" && node.firstElementChild ? node.firstElementChild : node);
    return parseFloat(face.borderTopWidth) > 0 || face.backgroundColor !== "rgba(0, 0, 0, 0)";
  };
  const found = [];
  for (const list of document.querySelectorAll("main *")) {
    const css = getComputedStyle(list);
    const grid = css.display.includes("grid");
    const wraps = css.display.includes("flex") && css.flexWrap === "wrap";
    if (!grid && !wraps) continue;
    const items = [...list.children].filter(shown);
    if (items.length < 3 || new Set(items.map(kind)).size > 1) continue;
    const rows = [];
    for (const item of items) {
      const top = Math.round(item.getBoundingClientRect().top);
      const row = rows.find((entry) => Math.abs(entry.top - top) <= 2);
      if (row) row.items.push(item);
      else rows.push({ top, items: [item] });
    }
    const widest = Math.max(...rows.map((row) => row.items.length));
    const columns = grid ? css.gridTemplateColumns.split(" ").length : widest;
    if (columns < 2 || widest < 2) continue;
    const last = rows.at(-1).items;
    if (wraps && rows.length < 2) continue;
    if (wraps) {
      const widths = rows[0].items.map((item) => item.getBoundingClientRect().width);
      if (Math.max(...widths) - Math.min(...widths) > 2 && !items.every(pill)) continue;
    }
    const inner = list.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    if (last.length === 1 && last[0].getBoundingClientRect().width < inner - 2)
      found.push({ selector: `main ${named(list)}`, rows: rows.map((row) => row.items.length).join("+") });
  }
  return found;
}

test("no card grid, link row or chip row on any template ends on a lone item next to an empty space", async ({
  browser,
  baseURL,
  request
}) => {
  test.setTimeout(240_000);
  const sitemap = await (await request.get("/sitemap.xml")).text();
  const paths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1]).pathname);
  const pages = onePagePerTemplate([...EXTRA_PAGES, ...paths]);
  expect(pages.length).toBeGreaterThan(40);
  const context = await browser.newContext({ baseURL, reducedMotion: "reduce" });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  const page = await context.newPage();
  const lone = [];
  for (const path of pages) {
    await page.goto(path);
    // The home page draws its crawl map after it loads, so wait for it or the check passes on an empty card.
    if (path === "/") await page.locator(".crawl-demo-legend").waitFor();
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      for (const { selector, rows } of await page.evaluate(loneLastItems))
        if (!ALLOWED.has(`${path} ${selector}`)) lone.push(`${width} ${path} ${selector} rows ${rows}`);
    }
  }
  await context.close();
  expect(lone).toEqual([]);
});

test("the blog index sets the posts after the featured one in full rows of narrower cards, or on a tablet as a list of wide cards", async ({
  browser,
  baseURL
}) => {
  const context = await browser.newContext({ baseURL });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  const page = await context.newPage();
  await page.goto("/blog");
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    const [featured, ...rest] = await page
      .locator("main .post-grid > .post-row")
      .evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().toJSON()));
    expect(rest.length).toBeGreaterThan(1);
    const rows = Map.groupBy(rest, (box) => Math.round(box.top));
    const list = width > 760 && width < 1024;
    for (const row of rows.values()) {
      if (list) expect(Math.abs(row[0].width - featured.width), `${width}`).toBeLessThanOrEqual(2);
      else expect(`${width}: ${row.length}`).not.toBe(`${width}: 1`);
      expect(Math.abs(Math.max(...row.map((box) => box.right)) - featured.right)).toBeLessThanOrEqual(2);
    }
  }
  await context.close();
});
