/** @typedef {import("./audit/types").AuditPage} AuditPage */

const LIST = 4;

/** @param {string} [value] */
const pathOf = (value) => {
  try {
    const url = new URL(String(value));
    return `${url.pathname}${url.search}`;
  } catch {
    return String(value || "");
  }
};

/** @param {{ pages?: AuditPage[] }} [report] */
export function backgroundImageFindings({ pages = [] } = {}) {
  const hits = pages
    .filter((page) => (page.rendered?.backgroundImages || []).length)
    .map((page) => ({ page: page.finalUrl || page.url, images: page.rendered?.backgroundImages || [] }));
  if (!hits.length) return [];
  const shown = hits.slice(0, LIST).map(
    (hit) =>
      `${pathOf(hit.page)}: ${hit.images
        .slice(0, 2)
        .map((image) => `${pathOf(image.url)} (${image.width}×${image.height})`)
        .join(", ")}`
  );
  return [
    {
      type: "issue",
      severity: "notice",
      title: "Key images load only as CSS backgrounds",
      why: "Google Images doesn't index pictures set with CSS background-image, and they can't carry alt text. Large hero or product images shown that way never appear in image search and can't be picked as the page's preview image.",
      evidence: `${shown.join("; ")}${hits.length > LIST ? `; and ${hits.length - LIST} more pages` : ""}.`,
      fix: "Show each important image with an <img> or <picture> element that has descriptive alt text, and use object-fit: cover to keep the same look. Keep CSS backgrounds for decoration only.",
      acceptance:
        "The same images are <img> elements with alt text, and the page's large above-the-fold visuals no longer come from background-image.",
      source:
        "https://developers.google.com/search/docs/appearance/google-images#use-html-image-elements-to-embed-images",
      confidence: "verified",
      effort: "15-45 min",
      workType: "code"
    }
  ];
}
