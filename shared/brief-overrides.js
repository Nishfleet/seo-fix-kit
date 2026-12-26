export const BRIEF_NOTES_MAX = 2000;
export const BRIEF_OVERRIDE_FIELDS = [
  "notes",
  "excludedTerms",
  "extraTerms",
  "extraHeadings",
  "extraQuestions",
  "targetWords"
];
/** @typedef {{ term: string, target: number }} ExtraTerm
 * @typedef {{ notes: string, excludedTerms: string[], extraTerms: ExtraTerm[], extraHeadings: string[],
 *   extraQuestions: string[], targetWords: number | null }} BriefOverrides
 * @typedef {{ notes?: unknown, excludedTerms?: unknown, extraTerms?: unknown, extraHeadings?: unknown,
 *   extraQuestions?: unknown, targetWords?: unknown }} OverrideInput */
const SNAKE = {
  exclude_terms: "excludedTerms",
  excluded_terms: "excludedTerms",
  extra_terms: "extraTerms",
  add_terms: "extraTerms",
  extra_headings: "extraHeadings",
  add_headings: "extraHeadings",
  extra_questions: "extraQuestions",
  add_questions: "extraQuestions",
  target_words: "targetWords"
};

/** @param {Record<string, unknown> | null} [input]
 * @returns {OverrideInput} */
export function pickOverrides(input = {}) {
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [name, value] of Object.entries(input || {})) {
    const field =
      /** @type {Record<string, string | undefined>} @description looked up by any name */ (SNAKE)[name] || name;
    if (BRIEF_OVERRIDE_FIELDS.includes(field) && value !== undefined) out[field] = value;
  }
  return out;
}
const TERMS_MAX = 50;
const EXTRA_TERMS_MAX = 30;
const OUTLINE_MAX = 20;

/** @param {unknown} value
 * @param {number} max */
const line = (value, max) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/** @param {unknown} value
 * @param {number} max
 * @param {number} size */
const list = (value, max, size, lower = false) =>
  [
    ...new Set(
      (Array.isArray(value) ? value : String(value ?? "").split(/\n|,/))
        .map((item) => line(item, size))
        .map((item) => (lower ? item.toLowerCase() : item))
        .filter(Boolean)
    )
  ].slice(0, max);

/** @param {unknown} value */
function extraTerms(value) {
  const seen = new Set();
  /** @type {ExtraTerm[]} */
  const out = [];
  for (const item of Array.isArray(value) ? value : list(value, EXTRA_TERMS_MAX, 60)) {
    const term = line(typeof item === "string" ? item : item?.term, 60).toLowerCase();
    if (!term || seen.has(term)) continue;
    seen.add(term);
    const target = Math.round(Number(typeof item === "string" ? 1 : item?.target));
    out.push({ term, target: Number.isFinite(target) ? Math.max(1, Math.min(50, target)) : 1 });
  }
  return out.slice(0, EXTRA_TERMS_MAX);
}

/** @param {OverrideInput} [input]
 * @param {Partial<BriefOverrides>} [before] */
export function cleanBriefOverrides(input = {}, before = {}) {
  const next = { ...emptyOverrides(), ...before };
  if (input.notes !== undefined) {
    const notes = String(input.notes ?? "").trim();
    if (notes.length > BRIEF_NOTES_MAX) return { error: `Keep the notes under ${BRIEF_NOTES_MAX} characters.` };
    next.notes = notes;
  }
  if (input.excludedTerms !== undefined) next.excludedTerms = list(input.excludedTerms, TERMS_MAX, 60, true);
  if (input.extraTerms !== undefined) next.extraTerms = extraTerms(input.extraTerms);
  if (input.extraHeadings !== undefined) next.extraHeadings = list(input.extraHeadings, OUTLINE_MAX, 120);
  if (input.extraQuestions !== undefined) next.extraQuestions = list(input.extraQuestions, OUTLINE_MAX, 160);
  if (input.targetWords !== undefined) {
    if (input.targetWords === null || input.targetWords === "") next.targetWords = null;
    else {
      const words = Math.round(Number(input.targetWords));
      if (!Number.isFinite(words) || words < 100 || words > 20000)
        return { error: "Set the word target between 100 and 20,000, or clear it." };
      next.targetWords = words;
    }
  }
  return { overrides: next };
}

/** @returns {BriefOverrides} */
export function emptyOverrides() {
  return { notes: "", excludedTerms: [], extraTerms: [], extraHeadings: [], extraQuestions: [], targetWords: null };
}

/** @param {Partial<BriefOverrides> | null | undefined} overrides */
export const hasOverrides = (overrides) =>
  Boolean(
    overrides &&
    (overrides.notes ||
      overrides.excludedTerms?.length ||
      overrides.extraTerms?.length ||
      overrides.extraHeadings?.length ||
      overrides.extraQuestions?.length ||
      overrides.targetWords)
  );

/** @typedef {{ overrides?: Partial<BriefOverrides> | null,
 *   benchmark?: { terms?: { term: string }[], sections?: { heading: string, competitors: number }[], wordCount?: number } | null,
 *   plan?: { targetWords?: number | null, outline?: { h2: string, competitors: number, h3: string[] }[] } | null }} Brief */

/** @template T
 * @param {T} brief
 * @returns {T} */
export function customiseBrief(brief) {
  const stored = /** @type {Brief | null | undefined} @description briefs are saved as JSON in this shape */ (brief);
  if (!stored?.benchmark) return brief;
  const overrides = { ...emptyOverrides(), ...(stored.overrides || {}) };
  if (!hasOverrides(overrides))
    return /** @type {T} @description the same brief with overrides */ ({ ...brief, overrides });
  const excluded = new Set(overrides.excludedTerms);
  const added = overrides.extraTerms.filter((item) => !excluded.has(item.term));
  const addedTerms = new Set(added.map((item) => item.term));
  const terms = [
    ...added.map((item) => ({
      term: item.term,
      competitors: 0,
      typical: item.target,
      bigram: item.term.includes(" "),
      yoursOnly: true
    })),
    ...(stored.benchmark.terms || []).filter((entry) => !excluded.has(entry.term) && !addedTerms.has(entry.term))
  ];
  const sections = [
    ...[...overrides.extraHeadings, ...overrides.extraQuestions].map((heading) => ({ heading, competitors: 0 })),
    ...(stored.benchmark.sections || [])
  ];
  const wordCount = overrides.targetWords || stored.benchmark.wordCount;
  const benchmark = { ...stored.benchmark, terms, sections, wordCount };
  const plan = stored.plan
    ? {
        ...stored.plan,
        targetWords: overrides.targetWords || stored.plan.targetWords,
        outline: [
          ...(stored.plan.outline || []),
          ...overrides.extraHeadings.map((h2) => ({ h2, competitors: 0, h3: [], yours: true })),
          ...(overrides.extraQuestions.length
            ? [{ h2: "Questions to answer", competitors: 0, h3: overrides.extraQuestions, yours: true }]
            : [])
        ]
      }
    : stored.plan;
  return /** @type {T} @description the same brief, customised */ ({ ...brief, benchmark, plan, overrides });
}
