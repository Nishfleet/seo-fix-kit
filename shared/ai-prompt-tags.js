export const PROMPT_INTENTS = Object.freeze(["informational", "commercial", "transactional"]);

export const INTENT_LABELS = Object.freeze({
  informational: "Informational",
  commercial: "Commercial",
  transactional: "Transactional"
});

export const BRANDING_LABELS = Object.freeze({ all: "All", nonbranded: "Non-branded", branded: "Branded" });

const TRANSACTIONAL =
  /(?<![\p{L}\p{N}])(buy|buying|purchase|order|price|prices|pricing|cost|costs|cheap|cheapest|discount|coupon|deals?|near me|nearby|book|booking|hire|subscribe|sign up|signup|free trial|quote|quotes|delivery|for sale|shop|download|install|open now)(?![\p{L}\p{N}])/iu;
const COMMERCIAL =
  /(?<![\p{L}\p{N}])(best|top|vs|versus|alternatives?|compare|comparison|compared|reviews?|recommend|recommended|recommendations?|which|worth it|legit|any good|reliable|trustworthy|pros and cons|rated|leading|better|good for|options for|should i)(?![\p{L}\p{N}])/iu;

/** @typedef {{ intent?: string, branded?: boolean }} PromptTags */
/** @typedef {{ host?: string, name?: string, aliases?: string[] }} PromptBrand */

/** @param {unknown} text @returns {string} */
export function promptIntent(text) {
  const value = String(text || "");
  if (TRANSACTIONAL.test(value)) return "transactional";
  if (COMMERCIAL.test(value)) return "commercial";
  return "informational";
}

/** @param {string} value @returns {string} */
const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** @param {PromptBrand} [brand] @returns {RegExp[]} */
function brandPatterns(brand = {}) {
  const host = String(brand.host || "").toLowerCase();
  const label = host.split(".").filter(Boolean).at(-2) || "";
  const names = [brand.name, ...(brand.aliases || []), host, label.length >= 4 ? label : ""];
  return [...new Set(names.map((name) => String(name || "").trim()).filter((name) => name.length >= 2))].map(
    (name) => new RegExp(`(?<![\\p{L}\\p{N}])${escape(name).replace(/\s+/g, "[\\s-]?")}(?![\\p{L}\\p{N}])`, "iu")
  );
}

/** @param {unknown} text @param {PromptBrand} [brand] @returns {boolean} */
export function promptBranded(text, brand) {
  const value = String(text || "");
  return brandPatterns(brand).some((pattern) => pattern.test(value));
}

/** @param {any} prompt @returns {PromptTags} */
export function cleanPromptTags(prompt) {
  if (!prompt || typeof prompt !== "object") return {};
  const auto = new Set(Array.isArray(prompt.auto) ? prompt.auto : []);
  /** @type {PromptTags} */
  const out = {};
  if (!auto.has("intent") && PROMPT_INTENTS.includes(prompt.intent)) out.intent = prompt.intent;
  if (!auto.has("branded") && typeof prompt.branded === "boolean") out.branded = prompt.branded;
  return out;
}

/** @param {any} prompt @param {PromptBrand} [brand] @returns {{ branded: boolean, intent: string, auto: string[] }} */
export function tagPrompt(prompt, brand) {
  const text = typeof prompt === "string" ? prompt : prompt?.text || "";
  const owner = cleanPromptTags(prompt);
  /** @type {string[]} */
  const auto = [];
  if (owner.branded === undefined) auto.push("branded");
  if (owner.intent === undefined) auto.push("intent");
  return {
    branded: owner.branded ?? promptBranded(text, brand),
    intent: owner.intent ?? promptIntent(text),
    auto
  };
}

/** @param {any[]} [prompts] @param {PromptBrand} [brand] @returns {any[]} */
export function tagPrompts(prompts = [], brand = {}) {
  return prompts.map((prompt) => ({ ...prompt, ...tagPrompt(prompt, brand) }));
}

/** @param {unknown} next @param {any[]} [saved] @returns {unknown} */
export function keepSavedTags(next, saved = []) {
  if (!Array.isArray(next)) return next;
  const byKey = new Map(
    saved.map((prompt) => [
      String(prompt?.text || "")
        .trim()
        .toLowerCase(),
      cleanPromptTags(prompt)
    ])
  );
  return next.map((prompt) => {
    if (typeof prompt !== "string") return prompt;
    const tags = byKey.get(prompt.trim().toLowerCase());
    return tags && Object.keys(tags).length ? { text: prompt, ...tags } : prompt;
  });
}

/** @param {any[]} [prompts] @returns {Record<string, PromptTags>} */
export function promptTagOverrides(prompts = []) {
  /** @type {Record<string, PromptTags>} */
  const out = {};
  for (const prompt of prompts) {
    const tags = cleanPromptTags(prompt);
    if (prompt?.text && Object.keys(tags).length) out[prompt.text] = tags;
  }
  return out;
}

/** @param {number} part @param {number} whole @returns {number | null} */
const rate = (part, whole) => (whole ? Math.round((part * 100) / whole) : null);

export const SEGMENT_KEYS = Object.freeze(
  ["all", "nonbranded", "branded"].flatMap((branding) =>
    ["all", ...PROMPT_INTENTS].map((intent) => `${branding}:${intent}`)
  )
);

/** @param {any[]} [samples] @param {any} [site] */
export function promptSegments(samples = [], site = {}) {
  const overrides = site.promptTags || {};
  /** @type {Map<string, { branded: boolean, intent: string, auto: string[] }>} */
  const tags = new Map();
  /** @param {string} text */
  const tagOf = (text) => {
    if (!tags.has(text)) tags.set(text, tagPrompt({ text, ...(overrides[text] || {}) }, site.brand));
    return /** @type {{ branded: boolean, intent: string, auto: string[] }} */ (tags.get(text));
  };
  const names = (site.competitors || []).map((/** @type {any} */ entity) => entity.name).filter(Boolean);
  const cells = Object.fromEntries(
    SEGMENT_KEYS.map((key) => [
      key,
      { prompts: /** @type {Set<string>} */ (new Set()), answers: 0, named: 0, cited: 0, rivals: 0 }
    ])
  );
  for (const sample of samples) {
    if (!sample?.prompt) continue;
    const tag = tagOf(sample.prompt);
    const branding = tag.branded ? "branded" : "nonbranded";
    for (const key of [`all:all`, `all:${tag.intent}`, `${branding}:all`, `${branding}:${tag.intent}`]) {
      const cell = cells[key];
      cell.prompts.add(sample.prompt);
      if (sample.error) continue;
      cell.answers += 1;
      if (sample.mentioned) cell.named += 1;
      if (sample.cited) cell.cited += 1;
      cell.rivals += (sample.competitors || []).filter(
        (/** @type {any} */ row) => row?.mentioned && names.includes(row.name)
      ).length;
    }
  }
  /** @type {Record<string, { prompts: number, answers: number, mentionRate: number | null, citationRate: number | null, share: number | null }>} */
  const out = {};
  for (const [key, cell] of Object.entries(cells)) {
    if (!cell.prompts.size) continue;
    const voices = cell.named + cell.rivals;
    out[key] = {
      prompts: cell.prompts.size,
      answers: cell.answers,
      mentionRate: rate(cell.named, cell.answers),
      citationRate: rate(cell.cited, cell.answers),
      share: voices ? rate(cell.named, voices) : null
    };
  }
  return {
    cells: out,
    prompts: Object.fromEntries(
      [...tags.entries()].map(([text, tag]) => [text, { branded: tag.branded, intent: tag.intent }])
    )
  };
}

/** @param {any} segments @param {string} [branding] @param {string} [intent] @returns {any} */
export function segmentRow(segments, branding = "all", intent = "all") {
  return segments?.cells?.[`${branding}:${intent}`] || null;
}

/** @param {string} text @returns {string} */
export const promptKeyOf = (text) => text.trim().toLowerCase();

/** @param {any[]} [prompts] @returns {Record<string, PromptTags>} */
export function savedTagChoices(prompts = []) {
  /** @type {Record<string, PromptTags>} */
  const out = {};
  for (const prompt of prompts) {
    const auto = new Set(prompt.auto || ["branded", "intent"]);
    /** @type {PromptTags} */
    const choice = {};
    if (!auto.has("branded") && typeof prompt.branded === "boolean") choice.branded = prompt.branded;
    if (!auto.has("intent") && prompt.intent) choice.intent = prompt.intent;
    if (Object.keys(choice).length) out[promptKeyOf(prompt.text)] = choice;
  }
  return out;
}

/** @param {string[]} texts @param {Record<string, PromptTags>} choices */
export const withTagChoices = (texts, choices) =>
  texts.map((text) => ({ text, ...(choices[promptKeyOf(text)] || {}) }));
