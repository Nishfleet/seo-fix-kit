import { cleanText } from "./text.js";

export const ASSISTANT_LIMITS = { questionChars: 500, historyTurns: 6, findings: 80, pages: 40 };

export const ASSISTANT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["answer", "findings"],
  properties: {
    answer: { type: "string" },
    findings: { type: "array", items: { type: "string" } }
  }
};

/** @type {Record<string, number | undefined>} */
const SEVERITY_ORDER = { critical: 0, warning: 1, notice: 2 };

/** @typedef {{ title?: string, type?: string, severity?: string, evidence?: unknown, fix?: unknown, effort?: unknown }} AssistantFinding */
/** @typedef {{ url?: string, status?: number, ok?: boolean, static?: { title?: string }, rendered?: { title?: string } }} AssistantPage */
/** @typedef {{ url?: string, score?: number | null, findings?: AssistantFinding[],
 *   pages?: AssistantPage[], summary?: { critical?: number, warnings?: number, notices?: number } }} AssistantReport */

/** @param {AssistantReport} [report] @returns {string} */
export function reportDigest(report = {}) {
  const findings = (report.findings || [])
    .filter((finding) => finding?.title && finding.type !== "pass")
    .sort((a, b) => (SEVERITY_ORDER[String(a.severity)] ?? 3) - (SEVERITY_ORDER[String(b.severity)] ?? 3))
    .slice(0, ASSISTANT_LIMITS.findings)
    .map((finding) =>
      [
        `- [${finding.severity || "info"}] ${cleanText(finding.title, 160)}`,
        finding.evidence ? `  Evidence: ${cleanText(finding.evidence, 320)}` : "",
        finding.fix ? `  Fix: ${cleanText(finding.fix, 240)}` : "",
        finding.effort ? `  Effort: ${cleanText(finding.effort, 40)}` : ""
      ]
        .filter(Boolean)
        .join("\n")
    );
  const pages = (report.pages || []).slice(0, ASSISTANT_LIMITS.pages).map((page) => {
    const facts = page.static || page.rendered || {};
    return `- ${cleanText(page.url, 300)} (${page.status || (page.ok ? 200 : "error")}): ${cleanText(facts.title || "no title", 120)}`;
  });
  const summary = report.summary || {};
  return [
    `Site: ${cleanText(report.url || "", 300)}`,
    `Score: ${report.score ?? "n/a"}. Critical: ${summary.critical || 0}, warnings: ${summary.warnings || 0}, notices: ${summary.notices || 0}.`,
    `Findings (${(report.findings || []).length} in total, most severe first):`,
    ...findings,
    `Pages crawled (${(report.pages || []).length} in total):`,
    ...pages
  ].join("\n");
}

/** @param {AssistantReport} report @param {unknown} question
 * @param {{ question?: unknown, answer?: unknown }[]} [history] the earlier turns, oldest first @returns {string} */
export function assistantPrompt(report, question, history = []) {
  const turns = history
    .slice(-ASSISTANT_LIMITS.historyTurns)
    .map((turn) => `Q: ${cleanText(turn.question, ASSISTANT_LIMITS.questionChars)}\nA: ${cleanText(turn.answer, 1200)}`)
    .join("\n\n");
  return `You answer questions about one SEO audit report for the site owner. Use only the report data below. If the report does not hold the answer, say so plainly and suggest what to check. Write short plain English for a busy owner: lead with the answer, name the pages and fixes, and order steps by impact. Put the exact titles of the findings you relied on in "findings".

<report>
${reportDigest(report)}
</report>
${turns ? `\n<earlier_questions>\n${turns}\n</earlier_questions>\n` : ""}
Question: ${cleanText(question, ASSISTANT_LIMITS.questionChars)}`;
}

/** @param {{ answer?: unknown, findings?: string[] } | null | undefined} payload the model's answer, shaped by ASSISTANT_SCHEMA
 * @param {AssistantReport} [report] @returns {{ answer: string, findings: string[] } | null} */
export function assistantAnswer(payload, report = {}) {
  const answer = String(payload?.answer || "")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 4000);
  if (!answer) return null;
  const titles = new Set((report.findings || []).map((finding) => finding.title));
  const findings = [...new Set((payload?.findings || []).filter((title) => titles.has(title)))].slice(0, 8);
  return { answer, findings };
}
