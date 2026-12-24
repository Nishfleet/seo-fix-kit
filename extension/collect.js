export async function collectPageFacts() {
  const text = (node) => (node?.textContent || "").replace(/\s+/g, " ").trim();
  const meta = (selector) => document.querySelector(selector)?.getAttribute("content")?.trim() ?? null;
  const schemaTypes = [];
  let schemaErrors = 0;
  const addTypes = (value) => {
    if (Array.isArray(value)) value.forEach(addTypes);
    else if (value && typeof value === "object") {
      if (value["@type"]) schemaTypes.push(...[].concat(value["@type"]).map(String));
      if (value["@graph"]) addTypes(value["@graph"]);
    }
  };
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      addTypes(JSON.parse(script.textContent || ""));
    } catch {
      schemaErrors += 1;
    }
  }
  const links = [...document.querySelectorAll("a[href]")];
  const internal = links.filter((link) => {
    try {
      return new URL(link.href, location.href).hostname === location.hostname;
    } catch {
      return false;
    }
  });
  const images = [...document.querySelectorAll("img")];
  const main = document.querySelector("main, article") || document.body;
  const read = async (url, method) => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      const response = await fetch(url, { method, credentials: "omit", cache: "no-store", signal: controller.signal });
      clearTimeout(timer);
      return response;
    } catch {
      return null;
    }
  };
  const [headResponse, robotsResponse] = await Promise.all([
    read(location.href, "HEAD"),
    read(`${location.origin}/robots.txt`, "GET")
  ]);
  const robotsTxt =
    robotsResponse?.ok && !/html/i.test(robotsResponse.headers.get("content-type") || "")
      ? (await robotsResponse.text().catch(() => "")).slice(0, 500000)
      : null;
  return {
    xRobotsTag: headResponse?.headers.get("x-robots-tag") || "",
    robotsTxt,
    url: location.href,
    title: document.title || "",
    titleCount: document.querySelectorAll("head title").length,
    description: meta('meta[name="description" i]'),
    descriptionCount: document.querySelectorAll('meta[name="description" i]').length,
    robots: [...document.querySelectorAll('meta[name="robots" i], meta[name="googlebot" i]')]
      .map((node) => node.getAttribute("content")?.trim())
      .filter(Boolean)
      .join(", "),
    canonical: document.querySelector('link[rel="canonical" i]')?.href || "",
    canonicalCount: document.querySelectorAll('link[rel="canonical" i]').length,
    lang: document.documentElement.getAttribute("lang") || "",
    viewport: Boolean(document.querySelector('meta[name="viewport" i]')),
    h1: [...document.querySelectorAll("h1")].map(text).filter(Boolean).slice(0, 5),
    h2Count: document.querySelectorAll("h2").length,
    hreflang: [...document.querySelectorAll('link[rel="alternate" i][hreflang]')].map((link) => ({
      lang: link.getAttribute("hreflang"),
      href: link.href
    })),
    ogTitle: meta('meta[property="og:title" i]'),
    ogImage: meta('meta[property="og:image" i]'),
    schemaTypes: [...new Set(schemaTypes)],
    schemaErrors,
    words: text(main).split(" ").filter(Boolean).length,
    links: links.length,
    internalLinks: internal.length,
    nofollowInternal: internal.filter((link) => /nofollow/i.test(link.rel)).length,
    images: images.length,
    imagesWithoutAlt: images.filter((image) => !image.hasAttribute("alt")).length,
    mainText: (main.innerText || main.textContent || "").replace(/\s+/g, " ").trim().slice(0, 12000)
  };
}
