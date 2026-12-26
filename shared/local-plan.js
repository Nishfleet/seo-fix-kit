const APP = "https://seofixkit.com";

/** @typedef {{ localDepth?: { status?: string } | null, localRankGrid?: { status?: string,
 *     keywords?: { keyword: string, summary?: { top3?: number } | null }[] } | null,
 *   serviceCity?: { status?: string, missing?: { service: string, city: string }[] } | null,
 *   multiLocation?: { status?: string } | null, findings?: { title?: string }[],
 *   reviewRequest?: { focus?: { name: string, reason: string } | null } | null,
 *   authorityTarget?: { gap?: unknown, own?: unknown, target?: unknown } | null,
 *   updateImpact?: { state?: string, name?: string, judgeAfter?: string }[] }} LocalReport */

/** @param {object} [input] an audit report
 * @returns {boolean} true when the report has local data to plan around */
export function hasLocalData(input = {}) {
  const report = /** @type {LocalReport} @description stored report data */ (input);
  return Boolean(
    report.localDepth?.status === "ready" ||
    report.localRankGrid?.status === "ready" ||
    report.serviceCity?.status === "ready" ||
    report.multiLocation?.status === "ready"
  );
}

/** @param {LocalReport} report
 * @param {RegExp} pattern */
const titles = (report, pattern) =>
  (report.findings || [])
    .filter((finding) => pattern.test(String(finding.title || "")))
    .map((finding) => finding.title);

/** @param {{ summary?: { top3?: number } | null }} row */
const top3 = (row) => row.summary?.top3 || 0;

/** @param {object} [input] an audit report
 * @returns {{ weeks: string, title: string, detail: string, tool: { label: string, href: string } }[]} a week-by-week 90-day local plan, each step linked to the tool that does it */
export function localPlan(input = {}) {
  const report = /** @type {LocalReport} @description stored report data */ (input);
  const categoryIssues = titles(report, /categor/i);
  const hoursIssues = titles(report, /hours|holiday/i);
  const missing = report.serviceCity?.missing || [];
  const weakGrid = (report.localRankGrid?.keywords || [])
    .filter((row) => row?.summary)
    .sort((a, b) => top3(a) - top3(b))
    .slice(0, 2)
    .map((row) => row.keyword);
  const focus = report.reviewRequest?.focus;
  const target = report.authorityTarget;
  const update = (report.updateImpact || []).find((card) => card.state !== "ready");
  return [
    {
      weeks: "Week 1",
      title: "Save a baseline",
      detail:
        "Save today's numbers: Business Profile calls and website clicks, Search Console clicks, the map grid and which businesses ChatGPT names for your top searches. Week 12 compares against it.",
      tool: { label: "Save baseline", href: `${APP}/docs/maps-rankings` }
    },
    {
      weeks: "Week 1",
      title: "Fix categories and hours",
      detail:
        categoryIssues.length || hoursIssues.length
          ? `The audit found: ${[...categoryIssues, ...hoursIssues].slice(0, 3).join("; ")}.`
          : "Check your primary category matches your main service as specifically as your rivals', and that regular and holiday hours are right.",
      tool: { label: "Edit your Business Profile", href: `${APP}/docs/business-profile` }
    },
    {
      weeks: "Weeks 2–3",
      title: "Wait out any Google update, then compare",
      detail: update
        ? `${update.name} is ${update.state === "rolling" ? "still rolling out" : "settling"}${update.judgeAfter ? `: judge it after ${update.judgeAfter}` : ""}. Don't change pages because of it until then.`
        : "No update is rolling out now. If one starts, wait until a week after it finishes before judging it.",
      tool: { label: "Google update cards", href: `${APP}/docs/google-search-console` }
    },
    {
      weeks: "Week 3",
      title: "Plan your service-in-town pages",
      detail: missing.length
        ? `${missing.length} service and town pairs have no page, for example ${missing
            .slice(0, 3)
            .map((row) => `${row.service} in ${row.city}`)
            .join(", ")}.`
        : "List every service you sell against every town you serve and mark the pairs with no page.",
      tool: { label: "Service-in-town check", href: `${APP}/docs/read-report` }
    },
    {
      weeks: "Weeks 4–5",
      title: "Write long-tail pages first",
      detail:
        "Start with the questions people ask about cost, time and permits in each town. They're easier to rank for and bring buyers who are close to deciding.",
      tool: { label: "Content briefs", href: `${APP}/docs/content-briefs` }
    },
    {
      weeks: "Weeks 4–12",
      title: "Route review requests",
      detail: focus
        ? `This month's requests go to ${focus.name}: ${focus.reason}`
        : "Ask every customer for a review after the job, the same way to everyone.",
      tool: { label: "Ask for reviews", href: `${APP}/docs/get-reviews` }
    },
    {
      weeks: "Weeks 6–9",
      title: "Earn local links",
      detail:
        target && target.gap
          ? `Your authority is ${target.own}; the sites you compete with sit at ${target.target}. Sponsor a local club or event, pitch local press, and win links from niche sites in your trade.`
          : "Sponsor a local club or event, pitch local press, and win links from niche sites in your trade.",
      tool: { label: "Link opportunities", href: `${APP}/docs/backlinks` }
    },
    {
      weeks: "Week 10",
      title: "Recheck the map grid",
      detail: "Run the grid again and see which areas and keywords moved.",
      tool: { label: "Maps rankings", href: `${APP}/docs/maps-rankings` }
    },
    {
      weeks: "Week 11",
      title: "Add pages where the grid is weak",
      detail: weakGrid.length
        ? `You're weakest for ${weakGrid.map((keyword) => `"${keyword}"`).join(" and ")}. Add a page or section for the areas where you don't show in the top 3.`
        : "Add a page or section for the areas and keywords where you don't show in the top 3.",
      tool: { label: "Maps rankings", href: `${APP}/docs/maps-rankings` }
    },
    {
      weeks: "Week 12",
      title: "Compare to the baseline",
      detail: "Open the baseline comparison to see calls, clicks, map grid and AI answers against week 1.",
      tool: { label: "Baseline comparison", href: `${APP}/docs/maps-rankings` }
    }
  ];
}

/** @param {object} [report] an audit report
 * @returns {string} the plan as a markdown checklist */
export function localPlanMarkdown(report = {}) {
  return localPlan(report)
    .map(
      (step) => `- [ ] **${step.weeks}: ${step.title}.** ${step.detail} Tool: [${step.tool.label}](${step.tool.href})`
    )
    .join("\n");
}
