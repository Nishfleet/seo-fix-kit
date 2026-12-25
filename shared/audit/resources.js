/** @description Checks the links, images, canonical and share images a rendered page declares. Callers pass in the fetcher to use, so one memoized checker can be shared across the pages of an audit. */
import { safeOrigin, withoutHash } from "../url.js";
import { RESOURCE_LIMITS } from "./limits.js";
import { isSameSiteOrigin } from "./page-helpers.js";

/** @description Whether a value is an absolute http or https address. */
export function isHttpResourceUrl(value = "") {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

/** @template {Record<string, any>} T
 * @param {T[]} items
 * @param {string} key
 * @returns {T[]} items with a value at key, first of each value only */
function uniqueResources(items = [], key) {
  const seen = new Set();
  return items.filter((item) => {
    const value = item?.[key];
    if (!value || seen.has(value)) return false;
    seen.add(value);
    return true;
  });
}

/** @template {{ url: string, label?: string, kind?: string }} R
 * @param {R} resource
 * @param {import("./types").UrlCheckResult} result */
function withResult(resource, result) {
  return {
    ...resource,
    ...result,
    redirected: result.redirectChain.length > 0
  };
}

/** @description Checks the page's links, images and canonical with checkUrl, and asks canonicalNoindex whether a same-site canonical that loads is itself noindex. */
/** @param {import("./types").RenderedPageFacts} rendered
 * @param {import("./types").UrlChecker} checkUrl
 * @param {(url: string) => Promise<boolean>} canonicalNoindex */
export async function validatePageResources(rendered, checkUrl, canonicalNoindex) {
  const pageUrl = rendered.finalUrl || "";
  const pageOrigin = pageUrl ? new URL(pageUrl).origin : "";
  const links = uniqueResources(rendered.links || [], "href")
    .slice(0, RESOURCE_LIMITS.linksPerPage)
    .map((link) => ({
      url: /** @type {string} */ (link.href),
      label: link.text || link.rawHref || link.href,
      kind: link.href && new URL(link.href).origin === pageOrigin ? "internal" : "external"
    }));
  const images = uniqueResources(
    (rendered.images || []).filter((image) => isHttpResourceUrl(image.src)),
    "src"
  )
    .slice(0, RESOURCE_LIMITS.imagesPerPage)
    .map((image) => ({
      url: /** @type {string} */ (image.src),
      label: image.alt || image.src,
      kind: "image"
    }));

  const canonicalOrigin = rendered.canonical ? safeOrigin(rendered.canonical) : "";
  const canonicalKind =
    canonicalOrigin && pageOrigin && isSameSiteOrigin(canonicalOrigin, pageOrigin) ? "internal" : "canonical";

  /** @param {{ url: string, label?: string, kind?: string }} resource */
  const checkResource = async (resource) => {
    const result = await checkUrl(resource.url);
    return result ? withResult(resource, result) : null;
  };
  const [linkChecks, imageChecks, canonicalCheck] = await Promise.all([
    Promise.all(links.map(checkResource)),
    Promise.all(images.map(checkResource)),
    rendered.canonical
      ? checkResource({ url: rendered.canonical, label: "canonical", kind: canonicalKind })
      : Promise.resolve(null)
  ]);
  if (
    canonicalCheck?.ok &&
    !canonicalCheck.redirected &&
    canonicalKind === "internal" &&
    withoutHash(rendered.canonical) !== withoutHash(pageUrl)
  )
    canonicalCheck.noindex = await canonicalNoindex(/** @type {string} */ (rendered.canonical));

  return {
    links: /** @type {NonNullable<(typeof linkChecks)[number]>[]} */ (linkChecks.filter(Boolean)),
    images: /** @type {NonNullable<(typeof imageChecks)[number]>[]} */ (imageChecks.filter(Boolean)),
    canonical: canonicalCheck
  };
}

/** @description Starts checks of the page's og, twitter and apple-touch-icon images early, so their results are ready when checkDeclaredImages reads them. */
/** @param {{ url: string, rendered: import("./types").RenderedPageFacts }} page
 * @param {import("./types").UrlChecker} checkUrl */
export function prefetchDeclaredImages({ url, rendered }, checkUrl) {
  for (const image of [rendered.openGraph?.image, rendered.twitter?.image, rendered.appleTouchIcon]) {
    if (image) checkUrl(image);
  }
  if (!rendered.appleTouchIcon && safeOrigin(url)) checkUrl(`${safeOrigin(url)}/apple-touch-icon.png`);
}

/** @description Checks every page's declared share images and touch icon once each, and probes /apple-touch-icon.png once per origin when no declared icon works. */
/** @param {{ url: string, rendered: import("./types").RenderedPageFacts }[]} pages
 * @param {import("./types").UrlChecker} fetchOnce */
export async function checkDeclaredImages(pages, fetchOnce) {
  /** @type {{ pageUrl: string, key: string, url: string, ok: boolean, status?: number | null, contentType: string, error: string, redirected: boolean }[]} */
  const results = [];
  const seen = new Set();
  const probedOrigins = new Set();
  for (const page of pages) prefetchDeclaredImages(page, fetchOnce);

  /** @param {{ url: string }} page
   * @param {{ key: string, url?: string }} candidate */
  const checkCandidate = async (page, candidate) => {
    if (!candidate.url || seen.has(candidate.url)) return null;
    seen.add(candidate.url);
    const fetched = await fetchOnce(candidate.url);
    if (!fetched) return null;
    const checked = withResult({ url: candidate.url, label: candidate.key, kind: "image" }, fetched);
    const contentType = checked.contentType.toLowerCase();
    const isImage =
      contentType.includes("image/") ||
      (!contentType && /\.(png|jpe?g|gif|webp|avif|svg)$/.test(new URL(candidate.url).pathname));
    const result = {
      pageUrl: page.url,
      key: candidate.key,
      url: candidate.url,
      ok: Boolean(checked.ok) && isImage,
      status: checked.status,
      contentType: checked.contentType,
      error: checked.error || "",
      redirected: checked.redirected
    };
    results.push(result);
    return result;
  };

  for (const page of pages) {
    const { rendered } = page;
    await checkCandidate(page, { key: "og", url: rendered.openGraph?.image });
    await checkCandidate(page, { key: "twitter", url: rendered.twitter?.image });
    const declaredIcon = await checkCandidate(page, {
      key: "apple-touch-icon",
      url: rendered.appleTouchIcon
    });
    const iconAlreadyOk =
      declaredIcon?.ok ||
      results.some((check) => check.key === "apple-touch-icon" && check.ok && check.url === rendered.appleTouchIcon);
    if (iconAlreadyOk) continue;
    let pageOrigin;
    try {
      pageOrigin = new URL(page.url).origin;
    } catch {
      continue;
    }
    if (probedOrigins.has(pageOrigin)) continue;
    probedOrigins.add(pageOrigin);
    await checkCandidate(page, {
      key: "apple-touch-icon-probe",
      url: `${pageOrigin}/apple-touch-icon.png`
    });
  }
  return results;
}
