const SETTINGS = new Set([
  "max-snippet",
  "max-image-preview",
  "max-video-preview",
  "unavailable_after",
  "unavailable-after"
]);

export function robotsDirectives(value = "", agent = "googlebot") {
  const wanted = String(agent || "").toLowerCase();
  const found = new Set();
  let current = "";
  for (const raw of String(value || "").split(",")) {
    let token = raw.trim().toLowerCase();
    const prefixed = token.match(/^([a-z0-9_.-]+)\s*:\s*(.*)$/);
    if (prefixed && !SETTINGS.has(prefixed[1])) {
      current = prefixed[1];
      token = prefixed[2].trim();
    }
    if (!token || SETTINGS.has(token.split(":")[0].trim())) continue;
    if (!current || current === wanted) found.add(token);
  }
  return found;
}

export function hasNoindex(value = "", agent = "googlebot") {
  const directives = robotsDirectives(value, agent);
  return directives.has("noindex") || directives.has("none");
}

export function hasNofollow(value = "", agent = "googlebot") {
  const directives = robotsDirectives(value, agent);
  return directives.has("nofollow") || directives.has("none");
}
