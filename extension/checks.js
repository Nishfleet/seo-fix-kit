const sameUrl = (a, b) => {
  try {
    const left = new URL(a);
    const right = new URL(b);
    left.hash = "";
    right.hash = "";
    return left.href.replace(/\/$/, "") === right.href.replace(/\/$/, "");
  } catch {
    return false;
  }
};

export function pageChecks(facts) {
  const checks = [];
  const add = (status, label, detail = "") => checks.push({ status, label, detail });
  const noindex = String(facts.robots || "")
    .split(",")
    .map((token) => token.trim().toLowerCase())
    .some((token) => token === "noindex" || token === "none");
  if (noindex) add("bad", "This page tells search engines not to index it", facts.robots);
  const title = facts.title.trim();
  if (!title) add("bad", "No title tag");
  else if (title.length > 60) add("warn", `Title is ${title.length} characters, Google usually cuts it near 60`, title);
  else if (title.length < 20) add("warn", `Title is only ${title.length} characters`, title);
  else add("good", `Title, ${title.length} characters`, title);
  if (facts.titleCount > 1) add("warn", `${facts.titleCount} title tags, keep one`);
  if (facts.description === null) add("warn", "No meta description");
  else if (facts.description.length > 160)
    add("warn", `Meta description is ${facts.description.length} characters, aim for 70 to 160`, facts.description);
  else if (facts.description.length < 70)
    add("warn", `Meta description is only ${facts.description.length} characters`, facts.description);
  else add("good", `Meta description, ${facts.description.length} characters`, facts.description);
  if (facts.descriptionCount > 1) add("warn", `${facts.descriptionCount} meta descriptions, keep one`);
  if (!facts.canonical) add("warn", "No canonical link");
  else if (facts.canonicalCount > 1) add("bad", `${facts.canonicalCount} canonical links, Google may ignore them all`);
  else if (!sameUrl(facts.canonical, facts.url)) add("warn", "Canonical points to another URL", facts.canonical);
  else add("good", "Canonical points to this page");
  if (!facts.h1.length) add("warn", "No H1 heading");
  else if (facts.h1.length > 1) add("warn", `${facts.h1.length} H1 headings`, facts.h1.join(" | "));
  else add("good", "One H1", facts.h1[0]);
  if (!facts.lang) add("warn", "No lang attribute on <html>");
  if (!facts.viewport) add("bad", "No viewport meta tag, the page won't fit phones");
  if (facts.schemaErrors) add("bad", `${facts.schemaErrors} structured data block(s) aren't valid JSON`);
  if (facts.schemaTypes.length) add("good", "Structured data", facts.schemaTypes.join(", "));
  else add("warn", "No structured data");
  if (facts.imagesWithoutAlt) add("warn", `${facts.imagesWithoutAlt} of ${facts.images} images have no alt text`);
  if (facts.nofollowInternal) add("warn", `${facts.nofollowInternal} internal links are nofollow`);
  if (!facts.ogTitle || !facts.ogImage) add("warn", "Missing og:title or og:image, so shared links look plain");
  if (facts.words < 200) add("warn", `Only ${facts.words} word${facts.words === 1 ? "" : "s"} of content`);
  if (facts.hreflang.length && !facts.hreflang.some((link) => sameUrl(link.href, facts.url)))
    add("warn", "hreflang links don't include this page itself");
  const order = { bad: 0, warn: 1, good: 2 };
  return checks.sort((a, b) => order[a.status] - order[b.status]);
}

export function fullAuditUrl(pageUrl) {
  return `https://seofixkit.com/beta?url=${encodeURIComponent(pageUrl)}&utm_source=chrome-extension`;
}
