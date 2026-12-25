const SETTINGS = new Set([
  "max-snippet",
  "max-image-preview",
  "max-video-preview",
  "unavailable_after",
  "unavailable-after",
  "ai-grounding",
  "ai-training"
]);

const DIRECTIVES = new Set([
  "all",
  "index",
  "noindex",
  "follow",
  "nofollow",
  "none",
  "noarchive",
  "nocache",
  "nosnippet",
  "notranslate",
  "noimageindex",
  "indexifembedded",
  "noodp",
  "noydir"
]);

/** @param {string} token */
const isRule = (token) => {
  const name = token.split(":")[0].trim().toLowerCase();
  return DIRECTIVES.has(name) || SETTINGS.has(name);
};

/** @typedef {{ agent: string, name: string, value: string, carried: boolean }} RobotsEntry */

/** @param {string | null} [value] @returns {RobotsEntry[]} */
export function robotsEntries(value = "") {
  const entries = [];
  for (const line of String(value || "").split(/\r?\n/)) entries.push(...lineEntries(line));
  return entries;
}

/** @param {string} line @returns {RobotsEntry[]} */
function lineEntries(line) {
  /** @type {RobotsEntry[]} */
  const entries = [];
  let current = "";
  for (const raw of line.split(",")) {
    let token = raw.trim();
    const last = entries[entries.length - 1];
    if (last?.name.startsWith("unavailable") && /^\d/.test(token)) {
      last.value = `${last.value}, ${token}`;
      continue;
    }
    const prefixed = token.match(/^([a-z0-9_.-]+)\s*:\s*(.*)$/i);
    let carried = Boolean(current);
    if (prefixed && !SETTINGS.has(prefixed[1].toLowerCase()) && isRule(prefixed[2])) {
      current = prefixed[1].toLowerCase();
      token = prefixed[2].trim();
      carried = false;
    }
    if (!token) continue;
    const setting = token.match(/^([a-z_-]+)\s*:\s*(.*)$/i);
    const name = (setting ? setting[1] : token).toLowerCase();
    entries.push({ agent: current, name, value: setting ? setting[2].trim() : "", carried });
  }
  return entries;
}

/** @param {RobotsEntry} entry @param {string} agent */
const applies = (entry, agent) => !entry.agent || entry.agent === String(agent || "").toLowerCase();

/** @param {string | null} [value] @param {string} [agent] */
export function robotsDirectives(value = "", agent = "googlebot") {
  return new Set(
    robotsEntries(value)
      .filter((entry) => applies(entry, agent) && !SETTINGS.has(entry.name))
      .map((entry) => entry.name)
  );
}

export function robotsSetting(value = "", name = "", agent = "googlebot") {
  return robotsEntries(value).find((entry) => applies(entry, agent) && entry.name === name)?.value || "";
}

/** @param {string | null} [value] @param {string} [agent] */
export function hasNoindex(value = "", agent = "googlebot") {
  const directives = robotsDirectives(value, agent);
  return directives.has("noindex") || directives.has("none");
}

export function hasNofollow(value = "", agent = "googlebot") {
  const directives = robotsDirectives(value, agent);
  return directives.has("nofollow") || directives.has("none");
}

export function mayBeGeneralNoindex(value = "", agent = "googlebot") {
  if (hasNoindex(value, agent)) return false;
  return robotsEntries(value).some(
    (entry) => entry.carried && !applies(entry, agent) && (entry.name === "noindex" || entry.name === "none")
  );
}
