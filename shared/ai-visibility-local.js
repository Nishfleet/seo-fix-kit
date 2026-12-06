import { cleanText } from "./text.js";

export const LOCAL_LIMITS = Object.freeze({ areas: 9, areaLength: 80, category: 60, business: 60 });
export const AI_MODE_ENGINE = "google_ai_mode";

/** @type {ReadonlyArray<[string, RegExp]>} */
export const LOCAL_DIRECTORIES = Object.freeze([
  ["Google Maps", /^(maps\.google\.|google\.[a-z.]+\/maps|g\.co\/kgs|goo\.gl\/maps)/],
  ["Yelp", /(^|\.)yelp\.[a-z.]+$/],
  ["Tripadvisor", /(^|\.)tripadvisor\.[a-z.]+$/],
  ["Facebook", /(^|\.)facebook\.com$/],
  ["Nextdoor", /(^|\.)nextdoor\.com$/],
  ["Yellow Pages", /(^|\.)(yellowpages|yell|yp)\.[a-z.]+$/],
  ["BBB", /(^|\.)bbb\.org$/],
  ["Angi", /(^|\.)(angi|angieslist)\.com$/],
  ["Thumbtack", /(^|\.)thumbtack\.com$/],
  ["Houzz", /(^|\.)houzz\.[a-z.]+$/],
  ["Foursquare", /(^|\.)foursquare\.com$/],
  ["OpenTable", /(^|\.)opentable\.[a-z.]+$/],
  ["Zocdoc", /(^|\.)zocdoc\.com$/],
  ["Healthgrades", /(^|\.)healthgrades\.com$/],
  ["Avvo", /(^|\.)avvo\.com$/],
  ["Trustpilot", /(^|\.)trustpilot\.com$/],
  ["Checkatrade", /(^|\.)checkatrade\.com$/],
  ["Bark", /(^|\.)bark\.com$/],
  ["Justdial", /(^|\.)justdial\.com$/],
  ["Reddit", /(^|\.)reddit\.com$/]
]);

export function cleanLocal(input) {
  if (input === undefined) return undefined;
  if (!input || typeof input !== "object") return null;
  const category = cleanText(input.category, LOCAL_LIMITS.category);
  const areas = [
    ...new Set(
      (Array.isArray(input.areas) ? input.areas : String(input.areas || "").split("\n"))
        .map((area) => cleanText(area, LOCAL_LIMITS.areaLength))
        .filter((area) => area.length >= 2)
    )
  ].slice(0, LOCAL_LIMITS.areas);
  if (!category || !areas.length) return null;
  return { business: cleanText(input.business, LOCAL_LIMITS.business), category, areas };
}

export function localPrompts(local) {
  if (!local?.category || !local.areas?.length) return [];
  return local.areas.flatMap((area) => [
    { text: `What is the best ${local.category} in ${area}?`, area },
    { text: `Which ${local.category} near ${area} do people recommend?`, area }
  ]);
}

export function sitePrompts(site, limit = 25) {
  const prompts = [];
  const areas = [];
  const seen = new Set();
  const add = (text, area = "") => {
    const key = String(text || "")
      .trim()
      .toLowerCase();
    if (!key || seen.has(key) || prompts.length >= limit) return;
    seen.add(key);
    prompts.push(String(text).trim());
    areas.push(area);
  };
  for (const prompt of localPrompts(site.local)) add(prompt.text, prompt.area);
  for (const prompt of site.prompts || []) add(prompt.text);
  return { prompts, areas: areas.some(Boolean) ? areas : null };
}

const rate = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);

export function areaBreakdown(samples = [], plan = {}) {
  if (!Array.isArray(plan.areas)) return [];
  const areaOf = new Map(plan.prompts.map((prompt, index) => [prompt, plan.areas[index] || ""]));
  const areas = new Map();
  for (const sample of samples) {
    const area = areaOf.get(sample.prompt);
    if (!area || sample.error) continue;
    const row = areas.get(area) || { area, answers: 0, named: 0, cited: 0, aiMode: { answers: 0, named: 0 } };
    row.answers += 1;
    if (sample.mentioned) row.named += 1;
    if (sample.cited) row.cited += 1;
    if (sample.provider === AI_MODE_ENGINE) {
      row.aiMode.answers += 1;
      if (sample.mentioned) row.aiMode.named += 1;
    }
    areas.set(area, row);
  }
  return plan.areas
    .filter((area, index, list) => area && list.indexOf(area) === index && areas.has(area))
    .map((area) => {
      const row = areas.get(area);
      return { ...row, mentionRate: rate(row.named, row.answers), citationRate: rate(row.cited, row.answers) };
    });
}

export function citedDirectories(samples = []) {
  const counts = new Map();
  for (const sample of samples) {
    if (sample.error) continue;
    const seen = new Set();
    for (const citation of Array.isArray(sample.citations) ? sample.citations : []) {
      let target = "";
      try {
        const url = new URL(citation.url);
        target = `${url.hostname.replace(/^www\./, "").toLowerCase()}${url.pathname}`;
      } catch {
        continue;
      }
      const host = target.split("/")[0];
      const found = LOCAL_DIRECTORIES.find(([, pattern]) => pattern.test(host) || pattern.test(target));
      if (!found || seen.has(found[0])) continue;
      seen.add(found[0]);
      counts.set(found[0], (counts.get(found[0]) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([name, answers]) => ({ name, answers }))
    .sort((a, b) => b.answers - a.answers || a.name.localeCompare(b.name));
}

export function areaDrops(previous = [], current = []) {
  const before = new Map((Array.isArray(previous) ? previous : []).map((row) => [row.area, row]));
  const drops = [];
  for (const row of Array.isArray(current) ? current : []) {
    const was = before.get(row.area);
    if (!was?.answers || !row.answers) continue;
    const fall = was.mentionRate - row.mentionRate;
    const pooled = (was.named + row.named) / (was.answers + row.answers);
    const margin = 196 * Math.sqrt(Math.max(pooled * (1 - pooled), 0.05) * (1 / was.answers + 1 / row.answers));
    if (fall >= 10 && fall > margin) drops.push({ area: row.area, before: was.mentionRate, now: row.mentionRate });
  }
  return drops.sort((a, b) => b.before - b.now - (a.before - a.now));
}
