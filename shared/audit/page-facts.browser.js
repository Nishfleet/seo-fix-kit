/** @description Reads the rendered facts of the page it runs in, for extractRenderedFacts in shared/audit/render-page.js.
 * The engine passes this function itself to page.evaluate, and Playwright sends only its source to the browser, so it
 * must stay self-contained: browser globals and its own locals only, nothing imported and nothing from module scope.
 * @returns {object} The rendered facts read from the live DOM. */
export function pageFacts() {
  /** @param {string} value */
  const parses = (value) => {
    try {
      return Boolean(new URL(value));
    } catch {
      return false;
    }
  };
  /** @param {string | null | undefined} value */
  const absolute = (value) => {
    try {
      return value ? new URL(value, document.baseURI || location.href).href : null;
    } catch {
      return value || null;
    }
  };
  /** @param {string} name */
  const metaByName = (name) => document.querySelector(`meta[name="${name}" i]`)?.getAttribute("content") || null;
  /** @param {string} name */
  const metaAllByName = (name) =>
    [...document.querySelectorAll(`meta[name="${name}" i]`)]
      .map((node) => (node.getAttribute("content") || "").trim())
      .filter(Boolean)
      .join(", ") || null;
  /** @param {string} property */
  const metaByProperty = (property) =>
    document.querySelector(`meta[property="${property}" i]`)?.getAttribute("content") || null;
  /** @param {Node | null | undefined} node */
  const text = (node) => (node?.textContent || "").trim().replace(/\s+/g, " ");
  /** @type {ShadowRoot[]} */
  const shadowRoots = [];
  /** @param {Document | ShadowRoot} root */
  const collectShadowRoots = (root) => {
    for (const node of root.querySelectorAll("*")) {
      if (!node.shadowRoot || shadowRoots.length >= 500) continue;
      shadowRoots.push(node.shadowRoot);
      collectShadowRoots(node.shadowRoot);
    }
  };
  collectShadowRoots(document);
  /** @param {string} selector @returns {Element[]} */
  const deepQueryAll = (selector) => [
    ...document.querySelectorAll(selector),
    ...shadowRoots.flatMap((root) => [...root.querySelectorAll(selector)])
  ];
  const headings = deepQueryAll("h1,h2,h3,h4,h5,h6").map((node) => ({
    level: node.tagName.toLowerCase(),
    text: text(node),
    ...(node.getClientRects().length && !node.closest("[hidden], [aria-hidden=true]") ? {} : { hidden: true }),
    ...(node.closest("footer, aside, nav, dialog, [role=contentinfo], [role=complementary], [role=dialog]")
      ? { chrome: true }
      : {})
  }));
  const links = deepQueryAll("a[href]")
    .map((node) => ({
      text: text(node),
      href: absolute(node.getAttribute("href")),
      rawHref: node.getAttribute("href"),
      rel: node.getAttribute("rel") || "",
      nav: Boolean(node.closest("nav, header, [role=navigation]")),
      position: node.closest("nav, [role=navigation]")
        ? "nav"
        : node.closest("header, [role=banner]")
          ? "header"
          : node.closest("footer, [role=contentinfo]")
            ? "footer"
            : node.closest("aside, [role=complementary]")
              ? "sidebar"
              : "content"
    }))
    .filter((link) => link.href && link.href.startsWith("http") && parses(link.href));
  const images = deepQueryAll("img").map((node) => {
    const alt = node.getAttribute("alt");
    return {
      src: absolute(node.getAttribute("src")),
      alt: alt || "",
      hasAlt: node.hasAttribute("alt"),
      role: node.getAttribute("role") || "",
      ariaHidden: node.getAttribute("aria-hidden") === "true",
      width: node.getAttribute("width") || null,
      height: node.getAttribute("height") || null,
      loading: (node.getAttribute("loading") || "").toLowerCase(),
      fetchpriority: (node.getAttribute("fetchpriority") || "").toLowerCase(),
      responsive: node.hasAttribute("srcset") || Boolean(node.closest("picture")),
      naturalWidth: /** @type {HTMLImageElement} */ (node).naturalWidth || 0,
      displayWidth: Math.round(node.getBoundingClientRect().width) || 0,
      top: Math.round(node.getBoundingClientRect().top + window.scrollY)
    };
  });
  const scripts = [...document.querySelectorAll("script[src]")].map((node) => ({
    src: absolute(node.getAttribute("src")),
    type: node.getAttribute("type") || "",
    async: node.hasAttribute("async"),
    defer: node.hasAttribute("defer")
  }));
  const stylesheets = [...document.querySelectorAll('link[rel~="stylesheet"][href]')].map((node) => ({
    href: absolute(node.getAttribute("href")),
    media: node.getAttribute("media") || ""
  }));
  /** @param {unknown} value */
  const schemaTypesFor = (value) => {
    /** @type {string[]} */
    const types = [];
    /** @param {any} item */
    const visit = (item) => {
      if (!item || typeof item !== "object") return;
      const type = item["@type"];
      if (Array.isArray(type)) types.push(...type.filter(Boolean));
      else if (type) types.push(type);
      for (const key of [
        "@graph",
        "itemListElement",
        "mainEntity",
        "hasPart",
        "review",
        "offers",
        "aggregateRating",
        "breadcrumb",
        "video"
      ]) {
        const child = item[key];
        if (Array.isArray(child)) child.forEach(visit);
        else visit(child);
      }
    };
    if (Array.isArray(value)) value.forEach(visit);
    else visit(value);
    return types;
  };
  const schemaResults = deepQueryAll('script[type="application/ld+json"]').map((node, index) => {
    try {
      const parsed = JSON.parse(node.textContent || "{}");
      const values = Array.isArray(parsed) ? parsed : [parsed];
      return {
        index: index + 1,
        types: schemaTypesFor(parsed),
        missingContext: values.some((item) => item && !item["@context"])
      };
    } catch {
      return {
        index: index + 1,
        types: ["invalid-json"],
        error: "JSON-LD could not be parsed."
      };
    }
  });
  /** @param {Element} node */
  const inHead = (node) => Boolean(node.closest("head"));
  /** @param {Element} node */
  const outsideSvg = (node) => !node.closest("svg");
  const canonicalNodes = [...document.querySelectorAll('link[rel~="canonical" i]')];
  const titleNodes = [...document.querySelectorAll("title")].filter(outsideSvg);
  const descriptionNodes = [...document.querySelectorAll('meta[name="description" i]')];
  const robotsNodes = [...document.querySelectorAll('meta[name="robots" i]')];
  const headTags = {
    canonicals: canonicalNodes.filter(inHead).map((node) => absolute(node.getAttribute("href"))),
    title: titleNodes.filter(inHead).length,
    description: descriptionNodes.filter(inHead).length,
    robots: robotsNodes.filter(inHead).length,
    inBody: [
      ...canonicalNodes.filter((node) => !inHead(node)).map(() => "canonical link"),
      ...robotsNodes.filter((node) => !inHead(node)).map(() => "robots meta"),
      ...descriptionNodes.filter((node) => !inHead(node)).map(() => "meta description"),
      ...titleNodes.filter((node) => !inHead(node)).map(() => "title")
    ]
  };
  const metaRefresh = document.querySelector('meta[http-equiv="refresh" i]')?.getAttribute("content") || "";
  const schemaJson = deepQueryAll('script[type="application/ld+json"]')
    .slice(0, 20)
    .map((node) => (node.textContent || "").slice(0, 50_000));
  /** @param {Element} node */
  const accessibleName = (node) =>
    (
      node.getAttribute("aria-label") ||
      (node.getAttribute("aria-labelledby") || "")
        .split(/\s+/)
        .map((id) => (id && document.getElementById(id) ? text(document.getElementById(id)) : ""))
        .join(" ") ||
      text(node) ||
      [...node.querySelectorAll("img[alt], svg title")]
        .map((item) => item.getAttribute("alt") || text(item))
        .join(" ") ||
      node.getAttribute("title") ||
      ""
    ).trim();
  /** @param {Element} node */
  const visible = (node) => {
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden" || node.closest("[hidden], [aria-hidden=true]"))
      return false;
    const box = node.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  };
  /** @param {Element} node */
  const describe = (node) => (node.outerHTML || "").replace(/\s+/g, " ").slice(0, 120);
  const labelledIds = new Set(
    [...document.querySelectorAll("label[for]")]
      .filter((label) => text(label))
      .map((label) => label.getAttribute("for"))
  );
  /** @param {Element} node */
  const controlLabel = (node) =>
    accessibleName(node) ||
    (node.id && labelledIds.has(node.id) ? "label" : "") ||
    (node.closest("label") ? text(node.closest("label")) : "") ||
    node.getAttribute("placeholder") ||
    "";
  const unlabeledControls = [
    ...document.querySelectorAll(
      "input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]), select, textarea"
    )
  ]
    .filter(visible)
    .filter((node) => !controlLabel(node))
    .map(describe);
  const unnamedButtons = [
    ...document.querySelectorAll('button, [role="button"], input[type=submit], input[type=button], input[type=reset]')
  ]
    .filter(visible)
    .filter((node) => !accessibleName(node) && !(node.getAttribute("value") || "").trim())
    .map(describe);
  /** @param {string} selector */
  const unnamed = (selector) =>
    [...document.querySelectorAll(selector)]
      .filter(visible)
      .filter((node) => !accessibleName(node))
      .map(describe);
  const positiveTabindex = [...document.querySelectorAll("[tabindex]")]
    .filter((node) => Number(node.getAttribute("tabindex")) > 0)
    .map(describe);
  const viewportContent = (metaByName("viewport") || "").toLowerCase();
  const maxScale = Number((viewportContent.match(/maximum-scale\s*=\s*([\d.]+)/) || [])[1]);
  const zoomBlocked =
    /user-scalable\s*=\s*(no|0)\b/.test(viewportContent) || (Number.isFinite(maxScale) && maxScale < 2);
  /** @param {unknown} value */
  const parseColor = (value) => {
    const match = String(value).match(/rgba?\(([^)]+)\)/);
    if (!match) return null;
    const parts = match[1]
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map(Number);
    return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
  };
  /** @param {{ r: number; g: number; b: number }} color */
  const luminance = ({ r, g, b }) => {
    /** @param {number} value */
    const channel = (value) => {
      const v = value / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };
  /** @param {Element} node */
  const backgroundOf = (node) => {
    for (let current = /** @type {Element | null} */ (node); current; current = current.parentElement) {
      const style = getComputedStyle(current);
      if (style.backgroundImage && style.backgroundImage !== "none") return null;
      const media =
        current !== node &&
        current.querySelector(
          ":scope > img, :scope > video, :scope > picture, :scope > canvas, :scope > * > img, :scope > * > video, :scope > * > picture"
        );
      if (media && !media.contains(node)) return null;
      const color = parseColor(style.backgroundColor);
      if (color && color.a === 1) return color;
      if (color && color.a > 0) return null;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  };
  const lowContrast = [];
  let contrastChecked = 0;
  for (const node of document.body ? document.body.querySelectorAll("*") : []) {
    if (contrastChecked >= 400 || lowContrast.length >= 20) break;
    const ownText = [...node.childNodes]
      .filter((child) => child.nodeType === 3)
      .map((child) => child.textContent)
      .join("")
      .trim();
    if (!ownText || !visible(node) || node.closest("svg, [disabled], [aria-disabled=true]")) continue;
    contrastChecked += 1;
    const style = getComputedStyle(node);
    if (Number(style.opacity) < 1) continue;
    const foreground = parseColor(style.color);
    const background = backgroundOf(node);
    if (!foreground || foreground.a !== 1 || !background) continue;
    const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    const ratio = (light + 0.05) / (dark + 0.05);
    const size = parseFloat(style.fontSize) || 16;
    const bold = Number(style.fontWeight) >= 700;
    const needed = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    if (ratio < needed) {
      lowContrast.push({ text: ownText.slice(0, 60), ratio: Math.round(ratio * 100) / 100, needed });
    }
  }
  /** @template T @param {T[]} list */
  const sample = (list) => ({ count: list.length, examples: list.slice(0, 5) });
  const targets = [...document.querySelectorAll("a[href], button, input:not([type=hidden]), select, [role=button]")]
    .filter(visible)
    .map((node) => ({ node, box: node.getBoundingClientRect() }))
    .filter(({ box }) => box.width && box.height);
  /** @param {{ box: DOMRect }} target */
  const centre = ({ box }) => [box.left + box.width / 2, box.top + box.height / 2];
  const smallTargets = targets
    .filter((target) => target.box.width < 24 || target.box.height < 24)
    .filter((target) => {
      const [x, y] = centre(target);
      return targets.some((other) => {
        if (other === target) return false;
        const [ox, oy] = centre(other);
        return Math.hypot(ox - x, oy - y) < 24;
      });
    })
    .map(({ node }) => describe(node));
  let focusOutlineRemoved = false;
  for (const sheet of document.styleSheets) {
    /** @type {any} */
    let rules;
    try {
      rules = sheet.cssRules || [];
    } catch {
      continue;
    }
    for (const rule of rules)
      if (
        /:focus(?!-visible|-within)/.test(rule.selectorText || "") &&
        !/:not\(\s*:focus-visible\s*\)/.test(rule.selectorText || "") &&
        /^(none|0(px)?)$/.test(
          rule.style?.getPropertyValue?.("outline-style") || rule.style?.getPropertyValue?.("outline") || ""
        ) &&
        !rule.style.getPropertyValue("box-shadow")
      )
        focusOutlineRemoved = true;
  }
  /** @param {Element} node */
  const shortTag = (node) =>
    `<${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ""}${
      typeof node.className === "string" && node.className.trim()
        ? `.${node.className.trim().split(/\s+/).slice(0, 2).join(".")}`
        : ""
    }>`;
  const viewWidth = window.innerWidth;
  const viewHeight = window.innerHeight;
  /** @type {Element[]} */
  const fixedBars = [];
  let barsChecked = 0;
  for (const node of document.body ? document.body.querySelectorAll("*") : []) {
    if (barsChecked >= 3000 || fixedBars.length >= 6) break;
    barsChecked += 1;
    const position = getComputedStyle(node).position;
    if (position !== "fixed" && position !== "sticky") continue;
    if (fixedBars.some((bar) => bar.contains(node)) || !visible(node)) continue;
    const box = node.getBoundingClientRect();
    if (box.width < viewWidth * 0.5 || box.height < 30 || box.height > viewHeight * 0.4) continue;
    if (/cookie|consent|gdpr/i.test(`${node.id} ${node.className} ${(node.textContent || "").slice(0, 400)}`)) continue;
    fixedBars.push(node);
  }
  const focusObscured = [];
  if (fixedBars.length) {
    const [startX, startY] = [window.scrollX, window.scrollY];
    const focusables = [
      ...document.querySelectorAll(
        "a[href], button, input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex='-1'])"
      )
    ].filter((node) => !fixedBars.some((bar) => bar.contains(node)) && visible(node));
    /** @param {Element} node */
    const hiddenBehind = (node) => {
      const box = node.getBoundingClientRect();
      const points = [
        [box.left + 1, box.top + 1],
        [box.right - 1, box.top + 1],
        [box.left + 1, box.bottom - 1],
        [box.right - 1, box.bottom - 1],
        [box.left + box.width / 2, box.top + box.height / 2]
      ].filter(([x, y]) => x >= 0 && y >= 0 && x < viewWidth && y < viewHeight);
      let cover = null;
      for (const [x, y] of points) {
        const hit = document.elementFromPoint(x, y);
        const bar = hit && fixedBars.find((item) => item.contains(hit));
        if (!bar) return null;
        cover = bar;
      }
      return cover;
    };
    const step = Math.max(1, Math.floor(focusables.length / 12));
    for (let index = 0; index < focusables.length && focusObscured.length < 5; index += step) {
      const node = focusables[index];
      for (const block of /** @type {const} */ (["start", "end"])) {
        node.scrollIntoView({ block, inline: "nearest", behavior: /** @type {ScrollBehavior} */ ("instant") });
        const bar = hiddenBehind(node);
        if (bar) {
          focusObscured.push(`${describe(node).slice(0, 80)} hides behind ${shortTag(bar)}`);
          break;
        }
      }
    }
    window.scrollTo(startX, startY);
  }
  const pasteBlocked = [];
  for (const field of document.querySelectorAll(
    "input[type=password], input[autocomplete~='one-time-code'], input[autocomplete~='username'], input[type=email], input[name*=user i]"
  )) {
    if (pasteBlocked.length >= 5) break;
    const signIn =
      /** @type {HTMLInputElement} */ (field).type === "password" ||
      /one-time-code/.test(field.getAttribute("autocomplete") || "") ||
      Boolean(/** @type {HTMLInputElement} */ (field).form?.querySelector("input[type=password]"));
    if (!signIn || !visible(field)) continue;
    let blocked = /return\s+false|preventDefault/.test(field.getAttribute("onpaste") || "");
    if (!blocked) {
      try {
        const paste = new window.ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: new window.DataTransfer()
        });
        field.dispatchEvent(paste);
        blocked = paste.defaultPrevented;
      } catch {
        blocked = false;
      }
    }
    if (blocked) pasteBlocked.push(describe(field));
  }
  const dragLists = new Set();
  for (const node of document.querySelectorAll(
    "[draggable=true], .ui-sortable > *, .ui-draggable, [data-rbd-draggable-id], [aria-roledescription*=sortable i], [data-swapy-item], [data-sortable-id]"
  )) {
    if (dragLists.size >= 20) break;
    if (["A", "IMG"].includes(node.tagName) || !visible(node) || !node.parentElement) continue;
    dragLists.add(node.parentElement);
  }
  const dragOnly = [...dragLists]
    .filter((list) => {
      const parent = list.parentElement;
      const area =
        parent &&
        parent !== document.body &&
        parent.querySelectorAll("*").length <= list.querySelectorAll("*").length + 20
          ? parent
          : list;
      return ![...area.querySelectorAll("button, select, input:not([type=hidden]), [role=button]")].some(
        (control) =>
          visible(control) &&
          !control.matches(
            "[draggable=true], [data-rbd-drag-handle-draggable-id], [aria-roledescription*=draggable i], .handle, .drag-handle"
          )
      );
    })
    .map(shortTag);
  const accessibility = {
    unlabeledControls: sample(unlabeledControls),
    unnamedButtons: sample(unnamedButtons),
    unnamedLinks: sample(unnamed("a[href]")),
    emptyHeadings: sample(unnamed("h1,h2,h3,h4,h5,h6")),
    untitledFrames: sample(unnamed("iframe")),
    positiveTabindex: sample(positiveTabindex),
    lowContrast: sample(lowContrast),
    zoomBlocked,
    contrastChecked,
    smallTargets: sample(smallTargets),
    focusObscured: sample(focusObscured),
    pasteBlocked: sample(pasteBlocked),
    dragOnly: sample(dragOnly),
    noMainLandmark: !document.querySelector("main, [role=main]"),
    focusOutlineRemoved,
    statementLink: [...document.querySelectorAll("a[href]")].some((node) =>
      /accessibility|accesibilidad|barrierefreiheit|accessibilit[ée]/i.test(
        `${node.textContent} ${node.getAttribute("href")}`
      )
    )
  };
  const shadowText = shadowRoots
    .flatMap((root) => [...root.children])
    .filter((node) => !/^(?:SLOT|STYLE|SCRIPT|TEMPLATE)$/.test(node.tagName))
    .map((node) => {
      const shown = /** @type {HTMLElement} */ (node).innerText;
      return typeof shown === "string" ? shown : text(node);
    })
    .join(" ");
  const bodyLines = `${
    typeof document.body?.innerText === "string" ? document.body.innerText : text(document.body)
  } ${shadowText}`
    .trim()
    .split(/\s*\n\s*/)
    .map((line) => line.replace(/\s+/g, " "))
    .filter(Boolean);
  const bodyText = bodyLines.join(" ");
  const leadText =
    [...(document.querySelector("main, article, [role=main]") || document.body).querySelectorAll("p")]
      .filter((node) => !node.closest("nav, header, footer, aside, [role=navigation]"))
      .map(text)
      .find((value) => value.split(" ").length >= 8) || "";
  const origin = location.origin;
  /** @param {unknown} value */
  const number = (value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
  };
  const navigation = /** @type {PerformanceNavigationTiming | null} */ (
    performance.getEntriesByType("navigation")[0] || null
  );
  const navigationTiming = navigation
    ? {
        startTimeMs: number(navigation.startTime),
        responseStartMs: number(navigation.responseStart),
        responseEndMs: number(navigation.responseEnd),
        domInteractiveMs: number(navigation.domInteractive),
        domContentLoadedMs: number(navigation.domContentLoadedEventEnd),
        loadEventMs: number(navigation.loadEventEnd),
        durationMs: number(navigation.duration),
        transferSize: number(navigation.transferSize),
        encodedBodySize: number(navigation.encodedBodySize),
        decodedBodySize: number(navigation.decodedBodySize),
        protocol: navigation.nextHopProtocol || ""
      }
    : {};
  const allResourceTimings = performance
    .getEntriesByType("resource")
    .map((/** @type {any} */ entry) => ({
      name: entry.name,
      initiatorType: entry.initiatorType || "",
      startTime: number(entry.startTime),
      responseStart: number(entry.responseStart),
      responseEnd: number(entry.responseEnd),
      duration: number(entry.duration),
      transferSize: number(entry.transferSize),
      encodedBodySize: number(entry.encodedBodySize),
      decodedBodySize: number(entry.decodedBodySize),
      renderBlockingStatus: entry.renderBlockingStatus || "",
      nextHopProtocol: entry.nextHopProtocol || ""
    }))
    .sort((a, b) => a.startTime - b.startTime || b.duration - a.duration);
  const resourceTimings = allResourceTimings.slice(0, 150);

  return {
    source: "rendered-dom",
    finalUrl: location.href,
    title: document.title || "",
    description: metaByName("description"),
    generator: metaByName("generator"),
    robots: metaAllByName("robots"),
    googlebotRobots: metaAllByName("googlebot"),
    canonical: absolute(document.querySelector('link[rel="canonical"]')?.getAttribute("href")),
    lang: document.documentElement.getAttribute("lang") || null,
    viewport: metaByName("viewport"),
    charset: document.characterSet || null,
    doctype: document.doctype ? document.doctype.name : null,
    hreflangs: [...document.querySelectorAll('link[rel="alternate"][hreflang]')].map((node) => ({
      hreflang: node.getAttribute("hreflang"),
      href: absolute(node.getAttribute("href")),
      rawHref: node.getAttribute("href")
    })),
    h1s: headings.filter((heading) => heading.level === "h1").map((h) => h.text),
    headings,
    links,
    phoneHrefs: [
      ...new Set(
        [...document.querySelectorAll("a[href]")]
          .map((node) => node.getAttribute("href") || "")
          .filter((href) => /^tel:/i.test(href))
          .map((href) => href.slice(4, 44))
      )
    ].slice(0, 10),
    internalLinks: links.filter((link) => new URL(/** @type {string} */ (link.href)).origin === origin),
    externalLinks: links.filter((link) => new URL(/** @type {string} */ (link.href)).origin !== origin),
    images,
    imagesMissingAlt: images.filter((image) => !image.hasAlt),
    scripts,
    stylesheets,
    openGraph: {
      title: metaByProperty("og:title"),
      siteName: metaByProperty("og:site_name"),
      description: metaByProperty("og:description"),
      image: absolute(metaByProperty("og:image")),
      url: absolute(metaByProperty("og:url")),
      type: metaByProperty("og:type")
    },
    twitter: {
      card: metaByName("twitter:card"),
      title: metaByName("twitter:title"),
      description: metaByName("twitter:description"),
      image: absolute(metaByName("twitter:image"))
    },
    favicon: absolute(
      [...document.querySelectorAll('link[rel~="icon" i][href]')]
        .map((node, order) => {
          const href = node.getAttribute("href") || "";
          const sizes = node.getAttribute("sizes") || "";
          const widths = [...sizes.matchAll(/(\d+)x\d+/gi)].map((m) => Number(m[1]));
          const vector =
            /svg/i.test(node.getAttribute("type") || "") || /\.svg(?:[?#]|$)/i.test(href) || /\bany\b/i.test(sizes);
          return { href, size: vector ? Infinity : widths.length ? Math.max(...widths) : 0, order };
        })
        .sort((a, b) => b.size - a.size || a.order - b.order)[0]?.href
    ),
    appleTouchIcon: absolute(document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href")),
    schemaTypes: schemaResults.flatMap((item) => item.types || []),
    schemaErrors: schemaResults
      .filter((item) => item.error || item.missingContext)
      .map((item) => item.error || `JSON-LD block ${item.index} is missing @context.`),
    headTags,
    metaRefresh,
    schemaJson,
    accessibility,
    navigationTiming,
    resourceTimings,
    resourceTimingsTotal: allResourceTimings.length,
    wordCount: (() => {
      if (!bodyText) return 0;
      if (
        /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(
          bodyText
        ) &&
        typeof Intl.Segmenter === "function"
      ) {
        let count = 0;
        for (const segment of new Intl.Segmenter(undefined, { granularity: "word" }).segment(bodyText))
          if (segment.isWordLike) count += 1;
        return count;
      }
      return bodyText.split(/\s+/).filter(Boolean).length;
    })(),
    bodyText: bodyText.slice(0, 6000),
    bodySample: bodyText.slice(0, 280),
    leadText: leadText.slice(0, 600),
    tableCount: document.querySelectorAll("table").length,
    buyingMarkup:
      /^\/(?:index\.html?|home|[a-z]{2}(?:-[a-z]{2})?)?\/?$|\/(?:pricing|plans|prices|price|plans-and-pricing|plans-pricing|pricing-plans|tarifs|preise|precios|prezzi|prijzen)(?:\.html?)?\/?$/i.test(
        location.pathname
      )
        ? document.documentElement.outerHTML.slice(0, 1500000)
        : "",
    firstScreen: (() => {
      const fold = window.innerHeight || 800;
      /** @param {Element} node */
      const shown = (node) => {
        const box = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.display !== "none";
      };
      /** @param {Element} node */
      const above = (node) => node.getBoundingClientRect().top + window.scrollY < fold;
      const chrome = 'nav, footer, [role="navigation"], [class*="cookie" i], [id*="cookie" i], [class*="consent" i]';
      /** @param {Element} node */
      const label = (node) =>
        (node.textContent || /** @type {HTMLInputElement} */ (node).value || "").trim().replace(/\s+/g, " ");
      const ctas = [
        ...document.querySelectorAll(
          'button, input[type="submit"], a[role="button"], a[class*="btn" i], a[class*="button" i], a[class*="cta" i]'
        )
      ].filter(
        (node) =>
          shown(node) && above(node) && label(node) && !node.closest(chrome) && !node.closest("form[role=search]")
      );
      const h1 = document.querySelector("h1");
      /** @param {HTMLFormElement} form */
      const fieldsOf = (form) =>
        [...form.elements].filter(
          (/** @type {any} */ field) =>
            /^(INPUT|SELECT|TEXTAREA)$/.test(field.tagName) &&
            !/^(hidden|submit|button|image|reset)$/i.test(field.type || "") &&
            shown(field)
        ).length;
      return {
        fold,
        ctas: ctas.slice(0, 3).map((node) => label(node).slice(0, 60)),
        h1Above: Boolean(h1 && shown(h1) && above(h1)),
        leadAbove: [...document.querySelectorAll("p")].some(
          (node) => shown(node) && above(node) && !node.closest(chrome) && label(node).split(" ").length >= 8
        ),
        forms: [...document.forms]
          .filter((form) => form.getAttribute("role") !== "search" && !form.querySelector('input[type="search"]'))
          .filter((form) => !form.hasAttribute("toolname"))
          .slice(0, 10)
          .map((form) => ({ fields: fieldsOf(form), action: (form.getAttribute("action") || "").slice(0, 120) }))
          .filter((form) => form.fields > 0),
        proof:
          Boolean(
            document.querySelector(
              '[class*="testimonial" i], [id*="testimonial" i], [class*="logos" i], [class*="customers" i], [class*="trusted" i], [class*="clients" i], [class*="review" i] blockquote'
            )
          ) ||
          /\b(trusted by|loved by|what (our )?(customers|clients) say|testimonials?)\b/i.test(bodyText.slice(0, 20000))
      };
    })(),
    domHygiene: (() => {
      const counts = new Map();
      for (const node of document.querySelectorAll("[id]")) counts.set(node.id, (counts.get(node.id) || 0) + 1);
      const referenced = new Set();
      for (const node of document.querySelectorAll(
        "label[for], [aria-labelledby], [aria-describedby], [aria-controls]"
      ))
        for (const value of [
          node.getAttribute("for"),
          node.getAttribute("aria-labelledby"),
          node.getAttribute("aria-describedby"),
          node.getAttribute("aria-controls")
        ])
          for (const id of String(value || "").split(/\s+/)) if (id) referenced.add(id);
      return {
        domNodes: document.getElementsByTagName("*").length,
        duplicateIds: [...referenced].filter((id) => (counts.get(id) || 0) > 1).slice(0, 5),
        autoplaySound: [...document.querySelectorAll("video[autoplay], audio[autoplay]")].filter(
          (node) => !(/** @type {HTMLMediaElement} */ (node).muted) && !node.hasAttribute("muted")
        ).length,
        overlays: (() => {
          const width = window.innerWidth || 0;
          const height = window.innerHeight || 0;
          if (!width || !height) return [];
          const seen = new Set();
          const found = [];
          for (const [x, y] of [
            [0.5, 0.5],
            [0.25, 0.3],
            [0.75, 0.3],
            [0.25, 0.75],
            [0.75, 0.75],
            [0.5, 0.92]
          ]) {
            let node = document.elementFromPoint(width * x, height * y);
            while (node && node !== document.body && node !== document.documentElement) {
              const style = getComputedStyle(node);
              if (style.position === "fixed" || style.position === "sticky") {
                if (!seen.has(node)) {
                  seen.add(node);
                  const box = node.getBoundingClientRect();
                  const area =
                    Math.max(0, Math.min(box.right, width) - Math.max(box.left, 0)) *
                    Math.max(0, Math.min(box.bottom, height) - Math.max(box.top, 0));
                  if (style.visibility !== "hidden" && Number(style.opacity) > 0.1)
                    found.push({
                      cover: Math.round((100 * area) / (width * height)),
                      text: String(/** @type {HTMLElement} */ (node).innerText || "")
                        .replace(/\s+/g, " ")
                        .trim()
                        .slice(0, 160),
                      label: `${node.id || ""} ${String(node.className || "")}`.trim().slice(0, 80)
                    });
                }
                break;
              }
              node = node.parentElement;
            }
          }
          return found.filter((item) => item.cover >= 15).slice(0, 4);
        })(),
        adDensity: (() => {
          const width = window.innerWidth || 0;
          const height = window.innerHeight || 0;
          const slots = [
            ...document.querySelectorAll(
              'ins.adsbygoogle, [id^="div-gpt-ad"], [data-ad-slot], [data-ad-unit], [data-google-query-id], iframe[src*="doubleclick.net"], iframe[src*="googlesyndication.com"], iframe[src*="amazon-adsystem.com"], iframe[src*="adnxs.com"], iframe[src*="criteo"], iframe[src*="taboola.com"], iframe[src*="outbrain.com"], iframe[id^="google_ads_iframe"]'
            )
          ].filter(
            (node, index, all) => !all.some((other, at) => at !== index && other !== node && other.contains(node))
          );
          const visible = slots
            .map((node) => node.getBoundingClientRect())
            .filter((box) => box.width >= 50 && box.height >= 30);
          if (!visible.length) return null;
          const main = document.querySelector("main, article, [role='main']");
          const mainBox = main?.getBoundingClientRect();
          const inMain = mainBox
            ? visible.filter((box) => box.bottom > mainBox.top && box.top < mainBox.bottom).length
            : 0;
          const foldArea = visible.reduce(
            (sum, box) =>
              sum +
              Math.max(0, Math.min(box.right, width) - Math.max(box.left, 0)) *
                Math.max(0, Math.min(box.bottom, height) - Math.max(box.top, 0)),
            0
          );
          const mainWords = String(/** @type {HTMLElement | null} */ (main)?.innerText || "")
            .split(/\s+/)
            .filter(Boolean).length;
          return {
            slots: visible.length,
            inMain,
            mainWords,
            aboveFoldShare: width && height ? Math.min(100, Math.round((100 * foldArea) / (width * height))) : 0
          };
        })()
      };
    })(),
    ads: (() => {
      const AD_HINT =
        /AW-\d|gtag\(|fbq\(|uetq|ttq\.|lintrk|_linkedin|pintrk|twq\(|rdt\(|['"]consent['"]|google_tag|dataLayer/;
      const inline = [...document.querySelectorAll("script:not([src])")]
        .map((node) => node.textContent || "")
        .filter((source) => AD_HINT.test(source))
        .join("\n")
        .slice(0, 200_000);
      const inlinePixels = [
        ["Meta Pixel", /fbq\(\s*['"]init['"]/],
        ["Microsoft Advertising UET", /uetq|bat\.bing\.com/],
        ["TikTok Pixel", /ttq\.load\(/],
        ["LinkedIn Insight Tag", /_linkedin_partner_id|lintrk\(/],
        ["Pinterest Tag", /pintrk\(\s*['"]load['"]/],
        ["X (Twitter) Pixel", /twq\(\s*['"](config|init)['"]/],
        ["Reddit Pixel", /rdt\(\s*['"]init['"]/]
      ]
        .filter(([, pattern]) => /** @type {RegExp} */ (pattern).test(inline))
        .map(([name]) => name);
      let consentCommands = 0;
      let consentV2Live = false;
      try {
        for (const entry of Array.from(/** @type {any} */ (window).dataLayer || []))
          if (entry && entry[0] === "consent") {
            consentCommands += 1;
            if (entry[2] && typeof entry[2] === "object" && "ad_user_data" in entry[2]) consentV2Live = true;
          }
      } catch {
        consentCommands = 0;
      }
      const consentState = (() => {
        try {
          return Boolean(Object.keys(/** @type {any} */ (window).google_tag_data?.ics?.entries || {}).length);
        } catch {
          return false;
        }
      })();
      const cta =
        /\b(buy|book|order|get started|start (free|now|trial)|sign ?up|subscribe|contact|get (a )?(quote|demo|started)|request|schedule|call (us|now)|add to (cart|bag|basket)|checkout|enquire|inquire|apply|try (it|free|now)|download|join|register|shop now)\b/i;
      const controls = [...document.querySelectorAll('button, input[type="submit"], a[href], [role="button"]')].filter(
        (node) => cta.test(text(node) || node.getAttribute("value") || node.getAttribute("aria-label") || "")
      );
      return {
        googleAdsIds: [...new Set(inline.match(/\bAW-\d{6,12}\b/g) || [])].slice(0, 5),
        conversionEvents: (inline.match(/AW-\d{6,12}\/[\w-]{6,}/g) || []).length,
        consentDefault: /['"]consent['"]\s*,\s*['"]default['"]/.test(inline),
        consentV2: consentV2Live || /ad_user_data|ad_personalization/.test(inline),
        inlinePixels,
        consentCommands,
        consentState,
        globals: ["fbq", "uetq", "ttq", "lintrk", "pintrk", "twq", "rdt"].filter(
          (name) => typeof (/** @type {any} */ (window)[name]) !== "undefined"
        ),
        forms: [...document.querySelectorAll("form")].filter((form) =>
          form.querySelector('input:not([type="hidden"]):not([type="search"]), textarea, select')
        ).length,
        phoneLinks: document.querySelectorAll('a[href^="tel:"]').length,
        emailLinks: document.querySelectorAll('a[href^="mailto:"]').length,
        ctaCount: controls.length,
        ctaSample: controls.slice(0, 3).map((node) => (text(node) || node.getAttribute("value") || "").slice(0, 60)),
        adRequests: allResourceTimings
          .map((entry) => entry.name)
          .filter((name) =>
            /googleadservices\.com|google\.com\/pagead|doubleclick\.net\/pagead|facebook\.com\/tr|bat\.bing\.com\/action|px\.ads\.linkedin\.com|analytics\.tiktok\.com\/api|ct\.pinterest\.com|alb\.reddit\.com|analytics\.twitter\.com|t\.co\/i\/adsct/.test(
              name
            )
          )
          .map((name) => name.slice(0, 160))
          .slice(0, 12)
      };
    })(),
    libraries: (() => {
      /** @type {{ name: string; version: string }[]} */
      const found = [];
      /** @param {string} name @param {unknown} version */
      const add = (name, version) => typeof version === "string" && version && found.push({ name, version });
      try {
        const $ = /** @type {any} */ (window).jQuery;
        add("jQuery", $?.fn?.jquery);
        add("jQuery UI", $?.ui?.version);
        add(
          "Bootstrap",
          /** @type {any} */ (window).bootstrap?.Tooltip?.VERSION || $?.fn?.tooltip?.Constructor?.VERSION
        );
        add("AngularJS", /** @type {any} */ (window).angular?.version?.full);
        const _ = /** @type {any} */ (window)._;
        if (_?.VERSION) add(typeof _.cloneDeep === "function" ? "Lodash" : "Underscore", _.VERSION);
        add("Moment.js", /** @type {any} */ (window).moment?.version);
      } catch {
        return found;
      }
      return found;
    })(),
    viewportHeight: window.innerHeight || 0,
    fontsWithoutDisplay: (() => {
      const families = new Set();
      for (const sheet of document.styleSheets) {
        /** @type {any} */
        let rules;
        try {
          rules = sheet.cssRules || [];
        } catch {
          continue;
        }
        for (const rule of rules) {
          const display = rule.style?.getPropertyValue?.("font-display") || "";
          if (rule.constructor?.name === "CSSFontFaceRule" && (!display || display === "auto"))
            families.add(rule.style.getPropertyValue("font-family").replace(/["']/g, "").trim());
        }
      }
      return [...families].slice(0, 10);
    })(),
    videoEmbeds: [...document.querySelectorAll("iframe[src]")]
      .map((node) => absolute(node.getAttribute("src")))
      .filter(Boolean)
      .slice(0, 20),
    backgroundImages: (() => {
      const imgSources = new Set(
        [...document.images].flatMap((node) => [node.currentSrc, node.src].filter(Boolean).map(absolute))
      );
      /** @type {{ url: string; width: number; height: number }[]} */
      const found = [];
      const fold = (window.innerHeight || 800) * 1.5;
      for (const node of document.body ? document.body.querySelectorAll("*") : []) {
        if (found.length >= 5) break;
        const rect = node.getBoundingClientRect();
        if (rect.width * rect.height < 120_000 || rect.top > fold || rect.bottom < 0) continue;
        const url = getComputedStyle(node).backgroundImage.match(/url\(["']?([^"')]+)["']?\)/)?.[1];
        if (!url || /^data:/i.test(url) || /\.svg(?:$|\?)/i.test(url)) continue;
        const full = absolute(url);
        if (!full || imgSources.has(full) || found.some((item) => item.url === full)) continue;
        const covered = [...node.querySelectorAll("img, picture, video")].some((child) => {
          const box = child.getBoundingClientRect();
          return box.width * box.height >= rect.width * rect.height * 0.5;
        });
        if (!covered) found.push({ url: full, width: Math.round(rect.width), height: Math.round(rect.height) });
      }
      return found;
    })()
  };
}

/** @description Resolves once the page's DOM has had no mutation for quietMs, or after maxMs at most, for
 * waitForDomQuiet in shared/audit/render-page.js. Like pageFacts, it runs in the page and must stay self-contained.
 * @param {{ quietMs: number, maxMs: number }} limits The quiet window and the ceiling, in milliseconds.
 * @returns {Promise<boolean>} Always true once the wait ends. */
export function waitForQuietDom({ quietMs, maxMs }) {
  return new Promise((resolve) => {
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let quiet;
    const done = () => {
      observer.disconnect();
      clearTimeout(quiet);
      clearTimeout(cap);
      resolve(true);
    };
    const observer = new window.MutationObserver(() => {
      clearTimeout(quiet);
      quiet = setTimeout(done, quietMs);
    });
    observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    quiet = setTimeout(done, quietMs);
    const cap = setTimeout(done, maxMs);
  });
}

/** @description Reads what a phone visitor sees before scrolling, once the tab has been resized to a phone screen: a number they can tap, a booking or quote button, and a rating or review line. Like pageFacts, it runs in the page and must stay self-contained.
 * @returns {{ width: number, fold: number, call: string, book: string, proof: string }} */
export function phoneFirstScreenFacts() {
  const fold = window.innerHeight || 844;
  const chrome = '[class*="cookie" i], [id*="cookie" i], [class*="consent" i]';
  /** @param {Element} node */
  const visible = (node) => {
    const box = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return (
      box.width > 0 &&
      box.height > 0 &&
      box.top < fold &&
      box.bottom > 0 &&
      style.visibility !== "hidden" &&
      style.display !== "none" &&
      Number(style.opacity) > 0 &&
      !node.closest(chrome)
    );
  };
  /** @param {Element} node */
  const label = (node) =>
    (node.textContent || node.getAttribute("aria-label") || /** @type {HTMLInputElement} */ (node).value || "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 60);
  const call = [...document.querySelectorAll('a[href^="tel:" i]')].find(visible);
  const book = [...document.querySelectorAll('a, button, input[type="submit"]')].find(
    (node) =>
      visible(node) &&
      /\b(book|booking|schedule|appointment|reserve|get (a |your )?(free )?(quote|estimate)|request (a )?(quote|estimate|call)|free (quote|estimate|consultation)|call (us|now|today))\b/i.test(
        label(node)
      )
  );
  const rating =
    /(★|⭐|\b[1-5](?:\.\d)?\s*(?:\/\s*5|out of 5|stars?)\b|\b\d[\d,]*\+?\s*(?:google |5-star |five-star )?reviews\b|\brated\s+[1-5](?:\.\d)?\b)/i;
  let proof = "";
  const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node && !proof; node = walker.nextNode()) {
    const text = String(node.textContent || "");
    const match = text.match(rating);
    if (match && node.parentElement && visible(node.parentElement))
      proof = text.trim().replace(/\s+/g, " ").slice(0, 60);
  }
  if (!proof) {
    const badge = [
      ...document.querySelectorAll(
        '[class*="rating" i], [class*="stars" i], [class*="review" i] img, [aria-label*="stars" i]'
      )
    ].find(visible);
    if (badge) proof = label(badge) || "a rating badge";
  }
  return {
    width: window.innerWidth,
    fold,
    call: call ? label(call) || String(call.getAttribute("href")).slice(4, 30) : "",
    book: book ? label(book) : "",
    proof
  };
}
