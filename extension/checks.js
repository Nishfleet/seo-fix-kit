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

const ROBOTS_SETTINGS = new Set([
  "max-snippet",
  "max-image-preview",
  "max-video-preview",
  "unavailable_after",
  "unavailable-after",
  "ai-grounding",
  "ai-training"
]);

export function headerNoindex(value, agent = "googlebot") {
  for (const line of String(value || "").split(/\n/)) {
    let target = "";
    for (const part of line.split(",")) {
      let token = part.trim().toLowerCase();
      const prefix = token.match(/^([a-z][\w-]*)\s*:\s*(.+)$/);
      if (prefix && !ROBOTS_SETTINGS.has(prefix[1])) {
        target = prefix[1];
        token = prefix[2].trim();
      }
      if ((!target || target === agent) && (token === "noindex" || token === "none")) return true;
    }
  }
  return false;
}

const robotsPattern = (path) =>
  new RegExp(
    `^${path
      .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*")
      .replace(/\\\$$/, "$")}`
  );

export function robotsTxtBlocks(text, url, agent = "googlebot") {
  if (typeof text !== "string") return null;
  const groups = [];
  let current = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const match = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!match) continue;
    const field = match[1].toLowerCase();
    const value = match[2].trim();
    if (field === "user-agent") {
      if (!lastWasAgent) groups.push((current = { agents: [], rules: [] }));
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (current && (field === "allow" || field === "disallow") && value)
        current.rules.push({ allow: field === "allow", path: value });
    }
  }
  const named = groups.filter((group) => group.agents.some((name) => name !== "*" && agent.startsWith(name)));
  const chosen = named.length ? named : groups.filter((group) => group.agents.includes("*"));
  let path;
  try {
    const parsed = new URL(url);
    path = parsed.pathname + parsed.search;
  } catch {
    return null;
  }
  let best = null;
  for (const rule of chosen.flatMap((group) => group.rules)) {
    if (!robotsPattern(rule.path).test(path)) continue;
    const length = rule.path.length;
    if (!best || length > best.length || (length === best.length && rule.allow && !best.allow))
      best = { ...rule, length };
  }
  return best && !best.allow ? best.path : null;
}

export function pageChecks(facts) {
  const checks = [];
  const add = (status, label, detail = "") => checks.push({ status, label, detail });
  const noindex = String(facts.robots || "")
    .split(",")
    .map((token) => token.trim().toLowerCase())
    .some((token) => token === "noindex" || token === "none");
  if (noindex) add("bad", "This page tells search engines not to index it", facts.robots);
  else if (headerNoindex(facts.xRobotsTag))
    add("bad", "The server's X-Robots-Tag header tells search engines not to index this page", facts.xRobotsTag);
  const blockedBy = robotsTxtBlocks(facts.robotsTxt, facts.url);
  if (blockedBy) add("bad", "robots.txt stops Googlebot from crawling this page", `Disallow: ${blockedBy}`);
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
