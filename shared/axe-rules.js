/** @typedef {{ id: string; impact: string; help: string; helpUrl?: string; tags: string[]; count: number; targets?: string[] }} AxeViolation */
/** @typedef {{ evaluate: (fn: any, arg?: any) => Promise<any> }} EvaluatingPage */

export const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

export const AXE_COVERED_ELSEWHERE = new Set([
  "label",
  "button-name",
  "link-name",
  "color-contrast",
  "empty-heading",
  "frame-title",
  "tabindex",
  "target-size",
  "meta-viewport",
  "landmark-one-main",
  "image-alt",
  "duplicate-id-aria",
  "html-has-lang",
  "document-title"
]);

export const AXE_MAX_PAGES = 50;
const AXE_TIMEOUT_MS = 8000;
/** @type {Record<string, number>} */
const IMPACT_RANK = { critical: 0, serious: 1, moderate: 2, minor: 3 };

/** @description The WCAG success criteria an axe rule's tags name, such as 1.4.3, without repeats.
 * @param {string[]} [tags]
 */
export function wcagCriteria(tags = []) {
  return [
    ...new Set(
      tags
        .map((tag) => /^wcag(\d)(\d)(\d+)$/.exec(tag))
        .filter((match) => match !== null)
        .map((match) => `${match[1]}.${match[2]}.${match[3]}`)
    )
  ];
}

/** @description The WCAG level an axe rule's tags put it at: A, AA, or empty for best practice.
 * @param {string[]} [tags]
 */
export function wcagLevel(tags = []) {
  if (tags.some((tag) => /^wcag2(?:1|2)?a$/.test(tag))) return "A";
  if (tags.some((tag) => /^wcag2(?:1|2)?aa$/.test(tag))) return "AA";
  return "";
}

/** @description Runs axe in the page for our tags, skipping the rules other checks cover, and returns its violations, or null when axe is missing, fails or takes over 8 seconds.
 * @param {EvaluatingPage} page
 * @param {string | null | undefined} source the axe script to load into the page
 * @returns {Promise<AxeViolation[] | null>}
 */
export async function runAxe(page, source) {
  if (!source) return null;
  const run = async () => {
    await page.evaluate(source);
    return page.evaluate(
      /** @param {{ tags: string[]; skip: string[] }} options */
      async ({ tags, skip }) => {
        const axe = /** @type {any} */ (globalThis).axe;
        if (!axe) return null;
        const rules = Object.fromEntries(skip.map((id) => [id, { enabled: false }]));
        const result = await axe.run(/** @type {any} */ (globalThis).document, {
          runOnly: { type: "tag", values: tags },
          rules,
          resultTypes: ["violations"]
        });
        return result.violations.map((/** @type {any} */ violation) => ({
          id: violation.id,
          impact: violation.impact || "minor",
          help: violation.help,
          helpUrl: violation.helpUrl,
          tags: violation.tags,
          count: violation.nodes.length,
          targets: violation.nodes.slice(0, 3).map((/** @type {any} */ node) =>
            []
              .concat(node.target || [])
              .join(" ")
              .slice(0, 160)
          )
        }));
      },
      { tags: AXE_TAGS, skip: [...AXE_COVERED_ELSEWHERE] }
    );
  };
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  try {
    return await Promise.race([
      run(),
      /** @type {Promise<null>} */ (
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(null), AXE_TIMEOUT_MS);
        })
      )
    ]);
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** @param {string} [url] */
const pathOf = (url = "") => {
  try {
    const parsed = new URL(url);
    return parsed.pathname + parsed.search;
  } catch {
    return url;
  }
};

/** @description One finding per axe rule that failed on any checked page, worst impact first, with the pages and elements it hit.
 * @param {{ pages?: { url?: string; rendered?: { axe?: AxeViolation[] | null } }[] }} [input]
 */
export function axeFindings({ pages = [] } = {}) {
  /** @type {Map<string, AxeViolation & { pages: { url?: string; target: string }[] }>} */
  const byRule = new Map();
  let checked = 0;
  for (const page of pages) {
    const violations = page?.rendered?.axe;
    if (!Array.isArray(violations)) continue;
    checked += 1;
    for (const violation of violations) {
      if (AXE_COVERED_ELSEWHERE.has(violation.id)) continue;
      const entry = byRule.get(violation.id) || { ...violation, count: 0, pages: [] };
      if (IMPACT_RANK[violation.impact] < IMPACT_RANK[entry.impact]) entry.impact = violation.impact;
      entry.count += Number(violation.count || 0);
      entry.pages.push({ url: page.url, target: violation.targets?.[0] || "" });
      byRule.set(violation.id, entry);
    }
  }
  return [...byRule.values()]
    .sort((a, b) => IMPACT_RANK[a.impact] - IMPACT_RANK[b.impact] || b.pages.length - a.pages.length)
    .map((rule) => {
      const criteria = wcagCriteria(rule.tags);
      const level = wcagLevel(rule.tags);
      const serious = rule.impact === "critical" || rule.impact === "serious";
      const pageCount = rule.pages.length;
      const examples = rule.pages
        .slice(0, 3)
        .map((item) => `${item.target ? `${item.target} on ` : ""}${pathOf(item.url)}`)
        .join("; ");
      return {
        type: "issue",
        severity: serious && level ? "warning" : "notice",
        title: `Accessibility: ${rule.help.replace(/\.$/, "")}`,
        why: level
          ? `This fails WCAG 2.2 level ${level}${criteria.length ? ` (${criteria.join(", ")})` : ""}, the standard behind the ADA and the European Accessibility Act. People using screen readers, keyboards or zoom can't use this part of the page.`
          : "This breaks accessibility best practice. It makes the page harder to use with a screen reader or keyboard, even where no WCAG rule fails.",
        evidence: `${rule.count} element${rule.count === 1 ? "" : "s"} on ${pageCount} of ${checked} checked page${checked === 1 ? "" : "s"} (axe rule ${rule.id}, impact ${rule.impact}), e.g. ${examples}.`,
        fix: `${rule.help.replace(/\.$/, "")} on each element listed, then rerun the audit. The linked axe guide shows the exact markup that passes.`,
        acceptance: `An axe scan of these pages reports no ${rule.id} violations.`,
        source: String(rule.helpUrl || "").replace(/\?application=axeAPI$/, ""),
        effort: pageCount > 5 ? "1-3 hours" : "15-60 min",
        workType: "code"
      };
    });
}
