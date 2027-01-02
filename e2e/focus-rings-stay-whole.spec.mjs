import { expect, test } from "./fixtures.mjs";

test.beforeEach(({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the widths are set here, so one project is enough");
  page.setDefaultTimeout(10_000);
});

const clipped = async () => {
  const FOCUSABLE = "a[href], button, input, select, textarea, summary, iframe, [tabindex]";
  const frame = () => new Promise((resolve) => window.requestAnimationFrame(resolve));
  const clipperOf = (node) => {
    const style = getComputedStyle(node);
    const paints = /paint|strict|content/.test(style.contain) || style.contentVisibility === "auto";
    const masked = style.maskImage !== "none";
    return {
      style,
      x: paints || masked || style.overflowX !== "visible",
      y: paints || masked || style.overflowY !== "visible"
    };
  };
  const alike = new Map();
  for (const element of document.querySelectorAll(FOCUSABLE)) {
    const kind = [element, element.parentElement, element.parentElement.parentElement]
      .map((node) => `${node.tagName}.${node.className}`)
      .join(" ");
    alike.set(kind, [...(alike.get(kind) || []), element]);
  }
  const found = new Set();
  for (const element of [...alike.values()].flatMap((same) => [...new Set([...same.slice(0, 3), ...same.slice(-2)])])) {
    element.focus();
    if (document.activeElement !== element || !element.matches(":focus-visible")) continue;
    await frame();
    if (element.parentElement.closest("[data-scroll-box]")) await new Promise((resolve) => setTimeout(resolve, 50));
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    if (style.outlineStyle === "none" || box.width <= 1 || box.height <= 1) continue;
    const reach = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
    const ring = {
      left: box.left - reach,
      right: box.right + reach,
      top: box.top - reach,
      bottom: box.bottom + reach
    };
    let position = style.position;
    for (
      let node = element;
      node && node !== document.documentElement && node !== document.body;
      node = node.parentElement
    ) {
      const clip = clipperOf(node);
      if (node !== element) {
        if (position === "fixed" && clip.style.transform === "none") continue;
        if (position === "absolute" && clip.style.position === "static") continue;
        position = clip.style.position;
      } else if (clip.style.maskImage === "none") continue;
      if (!clip.x && !clip.y) continue;
      const rect = node.getBoundingClientRect();
      if (rect.width <= 1) break;
      const border = (side) => (node === element ? 0 : parseFloat(clip.style[`border${side}Width`]));
      const cut = [
        clip.x && ring.left < rect.left + border("Left") - 0.5 && "left",
        clip.x && ring.right > rect.right - border("Right") + 0.5 && "right",
        clip.y && ring.top < rect.top + border("Top") - 0.5 && "top",
        clip.y && ring.bottom > rect.bottom - border("Bottom") + 0.5 && "bottom"
      ].filter(Boolean);
      const fades = clip.style.maskImage;
      if (node !== element && fades.includes("linear-gradient(to right")) {
        const before = Number(/rgba\(0, 0, 0, 0\), rgb\(0, 0, 0\) (\d+)px/.exec(fades)?.[1] || 0);
        const after = Number(/calc\(100% - (\d+)px\)/.exec(fades)?.[1] || 0);
        if (before && box.left < rect.left + before - 8) cut.push("faded at the left");
        if (after && box.right > rect.right - after + 8) cut.push("faded at the right");
      }
      if (!cut.length) continue;
      const name = (item) => `${item.tagName.toLowerCase()}.${[...item.classList].join(".")}`;
      found.add(`${name(element)} in ${name(node)}: ${cut.join(" ")}`);
      break;
    }
  }
  return [...found];
};

const open = async (page, path) => {
  await page.goto(path);
  await page.waitForFunction(() => document.querySelector('script[src="/scroll-boxes.js"]'));
  await page.waitForLoadState("networkidle");
};

const PAGES = [
  [1440, ["/tools/meta-tags?look=new", "/docs/first-audit", "/docs/api", "/pricing", "/", "/demo", "/checks"]],
  [
    390,
    [
      "/tools/schema?look=new",
      "/best-seo-tools-for-agencies",
      "/docs/api",
      "/integrations",
      "/",
      "/support",
      "/glossary"
    ]
  ]
];

for (const [width, paths] of PAGES)
  test(`every focus ring is drawn whole at ${width} wide`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 844 });
    for (const path of paths) {
      await open(page, path);
      await page.keyboard.press("Tab");
      await expect.soft(await page.evaluate(clipped), `${path} at ${width}`).toEqual([]);
    }
  });

test("focus rings are drawn whole in the old look", async ({ page }) => {
  for (const [width, path] of [
    [1440, "/tools/meta-tags?look=old"],
    [390, "/demo?look=old"]
  ]) {
    await page.setViewportSize({ width, height: 844 });
    await open(page, path);
    await page.keyboard.press("Tab");
    expect(await page.evaluate(clipped), path).toEqual([]);
  }
});
