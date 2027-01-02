import DEMO_REPORT from "../../shared/demo-report.json" with { type: "json" };
import { copyAndAnnounce } from "../../shared/copy-text.js";
import { escapeHtml } from "../../shared/html.js";
import { SEVERITY_STEPS, severityPenalty } from "../../shared/fix-patterns.js";

export { DEMO_REPORT };

/** @typedef {typeof DEMO_REPORT} DemoReport */
/** @typedef {DemoReport["audit"]} DemoAudit */
/** @typedef {DemoAudit["issues"][number]} DemoIssue */
/** @typedef {DemoAudit["pages"][number]} DemoPage */
/** @typedef {DemoAudit["proofs"][number]} DemoProof */
/** @typedef {DemoReport["rerun"]["fixed"][number]} DemoRerunGroup */

const SEVERITIES = /** @type {const} */ (["critical", "warning", "notice"]);
/** @type {Record<string, string>} */
const SEVERITY_LABEL = { critical: "Critical", warning: "Warning", notice: "Notice" };
/** @type {Record<string, string>} */
const SEVERITY_PLURAL = { critical: "critical", warning: "warnings", notice: "notices" };
/** @type {Record<string, string>} */
const RERUN_LABEL = { fixed: "Fixed", still_open: "Still open" };

/** @param {number} count @param {string} one @param {string} [many] */
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
/** @param {number} value */
const points = (value) => (Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0$/, ""));
/** @param {unknown} value */
const slug = (value) =>
  String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

/** @param {string} iso */
export function demoDate(iso, month = /** @type {"short" | "long"} */ ("short")) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month, year: "numeric", timeZone: "UTC" }).format(
    new Date(iso)
  );
}

/** @param {"critical" | "warning" | "notice"} severity */
export function severityRule(severity) {
  const first = severityPenalty(1, severity);
  const repeat = severityPenalty(2, severity) - first;
  const cap = severityPenalty(1000, severity);
  return { first, repeat, cap };
}

/** @param {string} severity */
const badge = (severity) =>
  `<span class="demo-sev demo-sev-${severity}">${SEVERITY_LABEL[severity] || escapeHtml(severity)}</span>`;

/** @param {string} target @param {string} label */
const copyButton = (target, label) =>
  `<button class="btn btn-secondary btn-sm demo-copy" type="button" data-copy="${target}" data-hold="${escapeHtml(label)}" hidden>${escapeHtml(label)}</button>`;

/** @param {string} origin */
const hostOf = (origin) => new URL(origin).host;

/** @param {DemoProof} proof @param {string} caption @param {string} [label] */
function proofTable(proof, caption, label = caption) {
  /** @type {Array<[string, keyof DemoProof["raw"]]>} */
  const rows = [
    ["Title", "title"],
    ["H1", "h1"],
    ["Meta description", "description"],
    ["Canonical", "canonical"],
    ["Words", "words"],
    ["Internal links", "links"]
  ];
  /** @param {string | number} value */
  const cell = (value) => (value === "" ? '<span class="demo-missing">missing</span>' : escapeHtml(value));
  return `<div class="demo-scroll" role="region" aria-label="${escapeHtml(label)}" tabindex="0">
            <table class="demo-table demo-proof">
              <caption>${escapeHtml(caption)}</caption>
              <thead><tr><th scope="col">Field</th><th scope="col">Raw HTML</th><th scope="col">After render</th></tr></thead>
              <tbody>
                ${rows
                  .map(
                    ([label, field]) =>
                      `<tr><th scope="row">${label}</th><td>${cell(proof.raw[field])}</td><td>${cell(proof.rendered[field])}</td></tr>`
                  )
                  .join("\n                ")}
              </tbody>
            </table>
          </div>`;
}

/** @param {DemoIssue} issue */
function issueItem(issue) {
  const id = `issue-${slug(issue.key)}`;
  const pagesShown = issue.pages.length;
  const pageList = pagesShown
    ? `<ul class="demo-pages">
              ${issue.pages.map((page) => `<li><code>${escapeHtml(page.path)}</code> ${escapeHtml(page.evidence)}</li>`).join("\n              ")}
            </ul>${issue.count > pagesShown ? `\n            <p class="demo-note">And ${plural(issue.count - pagesShown, "more page")} with the same problem.</p>` : ""}`
    : `<p>${escapeHtml(issue.evidence)}</p>`;
  return `<details class="demo-issue" id="${id}" data-severity="${issue.severity}">
          <summary>
            ${badge(issue.severity)}
            <span class="demo-issue-title">${escapeHtml(issue.key)}</span>
            <span class="demo-issue-meta">${issue.count > 1 ? `${issue.count} pages · ` : ""}−${points(issue.penalty)} ${points(issue.penalty) === "1" ? "pt" : "pts"}</span>
          </summary>
          <div class="demo-issue-body">
            <p>${escapeHtml(issue.why)}</p>
            <h4>Evidence</h4>
            ${pageList}
            ${
              issue.proof
                ? proofTable(
                    issue.proof,
                    `Raw HTML and rendered page for ${issue.proof.path}`,
                    `${issue.key}: raw HTML and rendered page for ${issue.proof.path}`
                  )
                : ""
            }
            <h4>Fix</h4>
            <p>${escapeHtml(issue.fix)}</p>
            ${
              issue.snippet
                ? `<div class="demo-code-head"><span>Paste-ready code</span>${copyButton(`#${id}-code`, "Copy code")}</div>
            <pre class="code-block" id="${id}-code"><code>${escapeHtml(issue.snippet)}</code></pre>`
                : ""
            }
            <dl class="demo-facts">
              ${issue.acceptance ? `<div><dt>Done when</dt><dd>${escapeHtml(issue.acceptance)}</dd></div>` : ""}
              ${issue.effort ? `<div><dt>Effort</dt><dd>${escapeHtml(issue.effort)}</dd></div>` : ""}
              <div><dt>Confidence</dt><dd>${escapeHtml(issue.confidence === "verified" ? "Verified" : "Needs review")}</dd></div>
              <div><dt>Score gain if fixed</dt><dd>+${points(issue.gain)}</dd></div>
            </dl>
            ${issue.source ? `<p><a href="${escapeHtml(issue.source)}" rel="noopener nofollow" target="_blank">Google’s guidance<span class="sr-only"> (opens in a new tab)</span></a></p>` : ""}
            <details class="demo-prompt">
              <summary>AI fix prompt for this problem</summary>
              <div class="demo-code-head"><span>Paste into ChatGPT, Claude, Cursor or Lovable</span>${copyButton(`#${id}-prompt`, "Copy prompt")}</div>
              <pre class="code-block" id="${id}-prompt">${escapeHtml(issue.prompt)}</pre>
            </details>
          </div>
        </details>`;
}

const FOCAL_SECTIONS = 6;
/** @param {number} score */
const pageTone = (score) => (score >= 95 ? "fine" : score >= 90 ? "notice" : "warning");
/** @param {number} count */
const pagesLabel = (count) => `${count} ${count === 1 ? "page" : "pages"}`;
/** @param {string} severity @param {number} count */
const countText = (severity, count) => `${count} ${count === 1 ? severity : SEVERITY_PLURAL[severity]}`;

/** @param {string} html */
const breakable = (html) =>
  html.replace(
    /(<[^>]*>)|([^<]+)/g,
    (/** @type {string} */ whole, /** @type {string | undefined} */ tag, /** @type {string} */ text) =>
      tag ? tag : text.split(/(?<=[/.\-_])(?=\S)/).join("<wbr>")
  );

/** @param {DemoPage[]} pages */
function focalBands(pages) {
  const sorted = pages.map((page) => page.score).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  /** @type {Map<string, DemoPage[]>} */
  const sections = new Map();
  for (const page of pages) {
    const name = page.path === "/" ? "Home" : `/${page.path.split("/")[1]}`;
    sections.set(name, [...(sections.get(name) || []), page]);
  }
  const ordered = [...sections].sort(
    ([, a], [, b]) =>
      Math.min(...a.map((page) => page.score)) - Math.min(...b.map((page) => page.score)) || b.length - a.length
  );
  const key = [
    ["warning", "Below 90"],
    ["notice", "90 to 94"],
    ["fine", "95 and up"]
  ]
    .map(([tone, text]) => `<span><i data-tone="${tone}" aria-hidden="true"></i>${text}</span>`)
    .join("");
  const rows = ordered
    .slice(0, FOCAL_SECTIONS)
    .map(([name, items]) => {
      const lowest = Math.min(...items.map((page) => page.score));
      const squares = items
        .map(
          (page) => `<i data-tone="${pageTone(page.score)}" title="${escapeHtml(`${page.path} · ${page.score}`)}"></i>`
        )
        .join("");
      return `<li><span class="demo-band-name">${escapeHtml(name)}</span><span class="demo-band" role="img" aria-label="${escapeHtml(`${name}: ${pagesLabel(items.length)}, lowest page score ${lowest}`)}">${squares}</span><span class="demo-band-meta">${pagesLabel(items.length)}</span></li>`;
    })
    .join("");
  const all =
    ordered.length > FOCAL_SECTIONS
      ? `<a class="demo-band-all" href="#pages">All ${pages.length} pages in ${ordered.length} sections</a>`
      : "";
  return `<p class="demo-focal-why">The site score counts every problem on every page, so it sits below most page scores (the middle page scores ${median}).</p><div class="demo-bands"><div class="demo-bands-head"><h3>Page scores by section</h3><p class="demo-band-key"><span>Each square is a page</span>${key}</p></div><ul class="demo-band-list">${rows}</ul>${all}</div>`;
}

/** @param {DemoReport} data */
function focalCard(data) {
  const { audit, rerun } = data;
  const projected = audit.projected;
  if (!projected) return "";
  const steps = audit.queue
    .slice(0, projected.fixes)
    .filter((item) => item.gain && points(item.gain) !== "1")
    .map((item) => ({ label: item.key, gain: Number(points(item.gain)) }));
  if (!steps.length) return "";
  const score = audit.score;
  const open = SEVERITIES.reduce((sum, severity) => sum + audit.counts[severity], 0);
  const counts = SEVERITIES.map((severity) => countText(severity, audit.counts[severity])).join(" · ");
  let filled = score;
  const bar = steps
    .map((step, index) => {
      const width = Math.max(0, Math.min(step.gain, projected.to - filled));
      filled += width;
      return `<span class="demo-focal-step demo-step-${index + 1}" style="width: ${width}%;"></span>`;
    })
    .join("");
  const sum = steps.reduce((total, step) => total + step.gain, score);
  const apart =
    sum === projected.to
      ? ""
      : ` Each gain listed is for that fix alone. Rounding and the discount on repeated warnings and notices mean they don’t add up exactly.`;
  const legend = steps
    .map(
      (step, index) =>
        `<li class="demo-step-${index + 1}" title="${escapeHtml(step.label)}"><span>${escapeHtml(step.label)}</span> <strong>+${step.gain}</strong></li>`
    )
    .join("");
  return `
      <section class="demo-focal" aria-labelledby="demo-focal-title"><div class="demo-focal-head"><h2 id="demo-focal-title">Score after the first ${steps.length === 1 ? "fix" : `${steps.length} fixes`}</h2><a href="#rerun">Rerun proof</a></div><p class="demo-focal-figure" role="img" aria-label="Score ${score} now, about ${projected.to} after these fixes"><span>${score}</span><span class="demo-focal-arrow" aria-hidden="true">→</span><strong>${projected.to}</strong></p><p class="demo-focal-facts"><strong>${open.toLocaleString("en-US")}</strong> open problems: ${counts}<span class="demo-focal-ruled">${audit.counts.guarded} false alarms ruled out</span></p><div class="demo-focal-bar" aria-hidden="true"><span class="demo-focal-now" style="width: ${score}%;"></span>${bar}</div><ol class="demo-focal-steps"><li class="demo-step-now">${score} now</li>${legend}</ol>${rerun ? `<p class="demo-focal-proof">${projected.to} is the engine’s projection for ${steps.length === 1 ? "this fix" : `these ${steps.length} fixes`}. After all ${plural(rerun.changes.length, "change")} on the rerun list shipped, the rerun measured ${rerun.score}.${apart}</p>` : ""}${audit.pages.length > 1 ? focalBands(audit.pages) : ""}</section>`;
}

/** @param {DemoReport} data */
function scoreSection(data, newLook = false) {
  const { audit } = data;
  const total = audit.issues.reduce((sum, issue) => sum + issue.penalty, 0);
  const capped = Number((total - audit.penalty).toFixed(2));
  const rules = SEVERITIES.map((severity) => {
    const { first, repeat, cap } = severityRule(severity);
    return `<li>${badge(severity)} ${plural(first, "point")} for the first, ${points(repeat)} for each repeat, at most ${cap}.</li>`;
  }).join("\n            ");
  return `<section class="demo-score${newLook ? " demo-score-folded" : ""}" aria-labelledby="demo-score-title">
        <div class="demo-score-head">
          <div class="demo-score-figure">
            <h2 id="demo-score-title"><span class="sr-only">Score: </span><span class="demo-score-number">${audit.score}</span><span class="demo-score-of">/100</span></h2>
            <div class="demo-bar" aria-hidden="true"><span style="width: ${audit.score}%"></span></div>
          </div>
          <ul class="demo-counts" aria-label="What the audit found">
            ${SEVERITIES.map((severity) => `<li class="demo-count-${severity}"><strong>${audit.counts[severity]}</strong> ${audit.counts[severity] === 1 ? severity : SEVERITY_PLURAL[severity]}</li>`).join("\n            ")}
            <li class="demo-count-good"><strong>${audit.counts.guarded}</strong> false alarms ruled out</li>
          </ul>
        </div>
        ${newLook ? `<details class="demo-score-fold"><summary>How the score adds up</summary>` : "<h3>How the score adds up</h3>"}
        <p>Every audit starts at 100. Each type of problem takes points off once, then a little more each time it repeats, up to a cap. So one template bug copied onto 40 pages costs a few points, not 40 times as many.</p>
        <ul class="demo-rules">
            ${rules}
        </ul>
        <p>Warnings count in full up to ${SEVERITY_STEPS.warning} points and notices up to ${SEVERITY_STEPS.notice}. Past that, each further ${SEVERITY_STEPS.warning} points of warnings (or ${SEVERITY_STEPS.notice} of notices) counts half as much as the last, so many small problems can't sink the score. Critical problems always count in full.</p>
        <div class="demo-scroll" role="region" aria-label="Points taken off, by problem" tabindex="0">
          <table class="demo-table demo-breakdown">
            <caption>Points taken off, by problem</caption>
            <thead><tr><th scope="col">Problem</th><th scope="col">Severity</th><th scope="col">Found</th><th scope="col">Points off</th></tr></thead>
            <tbody>
              ${audit.issues
                .map(
                  (issue) =>
                    `<tr><th scope="row"><a href="#issue-${slug(issue.key)}">${escapeHtml(issue.key)}</a></th><td>${badge(issue.severity)}</td><td>${issue.count}</td><td>−${points(issue.penalty)}</td></tr>`
                )
                .join("\n              ")}
            </tbody>
            <tfoot>${capped > 0 ? `<tr><th scope="row" colspan="3">Discount on many warnings and notices</th><td>+${points(capped)}</td></tr>` : ""}<tr><th scope="row" colspan="3">Score: 100 − ${points(audit.penalty)}</th><td>${audit.score}</td></tr></tfoot>
          </table>
        </div>
        ${
          audit.projected
            ? `<p>The engine’s projection: fixing the top ${audit.projected.fixes} items in the repair queue takes the score from ${audit.projected.from} to ${audit.projected.to}.</p>`
            : ""
        }${newLook ? "</details>" : ""}
      </section>`;
}

/** @param {DemoReport} data */
function problemsPanel(data, newLook = false) {
  /** @param {string} html */
  const guardCell = (html) => (newLook ? breakable(html) : html);
  const { audit } = data;
  const groups = SEVERITIES.map((severity) => {
    const issues = audit.issues.filter((issue) => issue.severity === severity);
    if (!issues.length) return "";
    return `<div class="demo-group" data-severity="${severity}">
        <h3>${SEVERITY_LABEL[severity]} <span class="demo-group-count">${plural(issues.length, "type")}</span></h3>
        ${issues.map(issueItem).join("\n        ")}
      </div>`;
  }).join("\n      ");
  return `<section class="demo-panel" id="problems" aria-labelledby="problems-title">
      <h2 id="problems-title">Problems</h2>
      <p>${plural(audit.issues.length, "type")} of problem across ${plural(data.site.pages, "page")}, worst first. Open one to see the evidence, the fix and a prompt you can give an AI coding tool.</p>
      <div class="demo-toolbar" data-filters hidden>
        <div class="demo-filter" role="group" aria-label="Show severity">
          <button type="button" class="demo-chip" data-filter="all" aria-pressed="true">All</button>
          ${SEVERITIES.map((severity) => `<button type="button" class="demo-chip" data-filter="${severity}" aria-pressed="false">${SEVERITY_LABEL[severity]}</button>`).join("\n          ")}
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-expand aria-pressed="false">Expand all</button>
      </div>
      <p class="sr-only" aria-live="polite" data-filter-status></p>
      ${groups}
      <div class="demo-guards">
        <h3>False alarms ruled out</h3>
        <p>The raw HTML of every page is an empty app shell, so a scanner that only reads raw HTML would report each of these as broken. SEO Fix Kit checked the page after it rendered, found them in place, and left them out of the score and the repair queue.</p>
        <div class="demo-scroll" role="region" aria-label="False alarms ruled out" tabindex="0">
          <table class="demo-table">
            <caption>Checks that pass once the page renders</caption>
            <thead><tr><th scope="col">Passes after render</th><th scope="col">Pages</th><th scope="col">Example</th></tr></thead>
            <tbody>
              ${audit.guards
                .map(
                  (guard) =>
                    `<tr><th scope="row">${escapeHtml(guard.key.charAt(0).toUpperCase() + guard.key.slice(1))}</th><td>${guardCell(String(guard.count))}</td><td>${guardCell(`${guard.example.path === "/" ? "Home page" : `<code>${escapeHtml(guard.example.path)}</code>`}: ${escapeHtml(guard.example.evidence)}`)}</td></tr>`
                )
                .join("\n              ")}
            </tbody>
          </table>
        </div>
      </div>
    </section>`;
}

/** @param {DemoReport} data */
function pagesPanel(data) {
  const { audit } = data;
  return `<section class="demo-panel" id="pages" aria-labelledby="pages-title">
      <h2 id="pages-title">Pages: raw HTML vs rendered</h2>
      <p>Each page was read twice: as the raw HTML the server sends, which is what most AI crawlers see, and after a real browser ran the JavaScript, which is what Google indexes.</p>
      <div class="demo-proofs">
        ${audit.proofs.map((proof) => `<article class="panel">${proofTable(proof, proof.path === "/" ? "Homepage" : proof.path)}</article>`).join("\n        ")}
      </div>
      <div class="demo-scroll" role="region" aria-label="Every page crawled" tabindex="0">
        <table class="demo-table demo-page-table">
          <caption>All ${plural(audit.pages.length, "page")} crawled</caption>
          <thead><tr><th scope="col">Page</th><th scope="col">Page score</th><th scope="col">Words, raw → rendered</th><th scope="col">Links, raw → rendered</th><th scope="col">Problems</th></tr></thead>
          <tbody>
            ${audit.pages
              .map(
                (page) =>
                  `<tr><th scope="row"><code>${escapeHtml(page.path)}</code></th><td>${page.score}</td><td>${page.rawWords} → ${page.words}</td><td>${page.rawLinks} → ${page.links}</td><td>${page.issues}</td></tr>`
              )
              .join("\n            ")}
          </tbody>
        </table>
      </div>
    </section>`;
}

/** @param {DemoReport} data */
function queuePanel(data) {
  const { audit } = data;
  return `<section class="demo-panel" id="queue" aria-labelledby="queue-title">
      <h2 id="queue-title">Repair queue</h2>
      <p>Confirmed problems become a queue in the same order as a report’s To fix list: three to fix first, most severe first, then the rest as the audit found them, so a later item can be worth more points. Each item says when it counts as done, so a rerun can mark it fixed. Problems found across the whole site, like duplicate titles, are queued too but do not change the score.</p>
      <ol class="demo-queue">
        ${audit.queue
          .map(
            (item) => `<li>
          <div class="demo-queue-head">${badge(item.severity)} <strong>${escapeHtml(item.key)}</strong></div>
          <p>${item.pages > 1 ? `${item.pages} pages · ` : ""}${item.gain ? `+${points(item.gain)} ${points(item.gain) === "1" ? "pt" : "pts"}` : "Not scored"}${item.effort ? ` · ${escapeHtml(item.effort)}` : ""}</p>
          <p class="demo-done"><span>Done when:</span> ${escapeHtml(item.acceptance)}</p>
          <p class="demo-status demo-status-${item.rerun}"><span>After the rerun:</span> ${RERUN_LABEL[item.rerun] || "Still open"}</p>
        </li>`
          )
          .join("\n        ")}
      </ol>
    </section>`;
}

/** @param {DemoReport} data */
function promptPanel(data) {
  return `<section class="demo-panel" id="prompt" aria-labelledby="prompt-title">
      <h2 id="prompt-title">AI fix prompt</h2>
      <p>One prompt with the top problems, their evidence and the fixes, ready to paste into ChatGPT, Claude, Cursor or Lovable. It tells the AI to make the smallest change and not to invent facts. Every problem above also has its own prompt.</p>
      <div class="demo-code-head"><span>Prompt for the whole report</span>${copyButton("#demo-report-prompt", "Copy prompt")}</div>
      <pre class="code-block demo-long" id="demo-report-prompt">${escapeHtml(data.audit.prompt)}</pre>
    </section>`;
}

/** @param {string} title @param {Array<DemoRerunGroup & { afterEvidence?: string, beforeEvidence?: string }>} groups @param {string} kind */
function rerunList(title, groups, kind) {
  if (!groups.length) return "";
  return `<article class="panel demo-rerun-${kind}">
          <h3>${title} <span class="demo-group-count">${plural(groups.length, "type")}</span></h3>
          <ul>
            ${groups
              .map(
                (group) =>
                  `<li>${badge(group.severity)} <strong>${escapeHtml(group.key)}</strong> <span class="demo-delta">${group.before} → ${group.after}</span>${
                    kind === "open" && group.afterEvidence && group.afterEvidence !== group.beforeEvidence
                      ? `<span class="demo-evidence">Before: ${escapeHtml(group.beforeEvidence)}<br />Now: ${escapeHtml(group.afterEvidence)}</span>`
                      : ""
                  }</li>`
              )
              .join("\n            ")}
          </ul>
        </article>`;
}

/** @param {DemoReport} data */
function rerunPanel(data, newLook = false) {
  const { audit, rerun } = data;
  return `<section class="demo-panel" id="rerun" aria-labelledby="rerun-title">
      <h2 id="rerun-title">Rerun proof</h2>
      <p>After fixes ship, the same audit runs again and every problem is marked fixed, still open or new. For this sample we made these changes to the made-up site, then reran the engine on ${demoDate(rerun.scannedAt, newLook ? "long" : "short")}:</p>
      <ul class="demo-changes">
        ${rerun.changes.map((change) => `<li>${escapeHtml(change)}</li>`).join("\n        ")}
      </ul>
      <dl class="demo-rerun-metrics">
        <div><dt>Score</dt><dd>${audit.score} → <strong>${rerun.score}</strong></dd></div>
        <div><dt>Findings</dt><dd>${rerun.summary.issuesBefore} → <strong>${rerun.summary.issuesNow}</strong></dd></div>
        <div><dt>Fixed</dt><dd><strong>${rerun.summary.fixed}</strong></dd></div>
        <div><dt>Still open</dt><dd><strong>${rerun.summary.stillOpen}</strong></dd></div>
        <div><dt>New</dt><dd><strong>${rerun.summary.new}</strong></dd></div>
      </dl>
      <div class="demo-rerun-grid">
        ${rerunList("Fixed", rerun.fixed, "fixed")}
        ${rerunList("Still open", rerun.open, "open")}
        ${rerunList("New", rerun.new, "new")}
      </div>
      <p class="demo-note">Why are there new problems? Once the blog and marketing pages were prerendered, their text reached the HTML, so checks that read the raw HTML could look at it for the first time. A rerun reports what it finds, good or bad.</p>
    </section>`;
}

const TABS = [
  ["problems", "Problems"],
  ["pages", "Raw vs rendered"],
  ["queue", "Repair queue"],
  ["prompt", "AI fix prompt"],
  ["rerun", "Rerun proof"]
];

/** @param {DemoReport["site"]} site */
const leadIntro = (site) =>
  `This is what a full SEO Fix Kit site report looks like, here for ${escapeHtml(site.name)}, a made-up software company.`;

/** @param {DemoReport["site"]} site */
const leadDetail = (site) =>
  `Its ${site.pages}-page website is a React app built with Vite, so the server sends an empty page and the browser fills it in. Every number, problem and fix below is real output from our audit engine, run on a copy of that site we built for this sample.`;

/** @param {string} origin
 * @param {typeof DEMO_REPORT} [data] */
export function demoReportMain(origin, data = DEMO_REPORT, { newLook = false } = {}) {
  const { site, audit } = data;
  return `<section class="enter demo-hero">
        <p class="eyebrow">Sample report · made-up company</p>
        <h1>See a full SEO Fix Kit report before you sign up</h1>
        ${
          newLook
            ? `<p class="lead">${leadIntro(site)}</p>`
            : `<p class="lead">${leadIntro(site)} ${leadDetail(site)}</p>`
        }
        <div class="demo-cta">
          <a class="btn btn-primary btn-lg" href="${origin}/check">Check your own page free <span class="arrow" aria-hidden="true">→</span></a>
          <a class="btn btn-secondary btn-lg" href="${origin}/#get-started">Create a free account</a>
        </div>${
          newLook
            ? `
        <details class="fold demo-lead-more"><summary>About this sample</summary><p>${leadDetail(site)}</p></details>`
            : ""
        }
        <dl class="demo-meta">
          <div><dt>Site</dt><dd><code>${escapeHtml(hostOf(site.origin))}</code> (made up, not a real address)</dd></div>
          <div><dt>Built with</dt><dd>${escapeHtml(site.stack)}</dd></div>
          <div><dt>Pages crawled</dt><dd>${site.pages}</dd></div>
          <div><dt>Audited</dt><dd>${demoDate(audit.scannedAt, newLook ? "long" : "short")}, engine v${escapeHtml(data.engineVersion)}</dd></div>
        </dl>
      </section>${newLook ? focalCard(data) : ""}
      ${scoreSection(data, newLook)}
      <nav class="demo-tabs" aria-label="Report sections">
        <div class="demo-tablist" data-tabs>
          ${TABS.map(([id, label]) => `<a href="#${id}" id="tab-${id}" data-tab="${id}">${label}</a>`).join("\n          ")}
        </div>
      </nav>
      ${problemsPanel(data, newLook)}
      ${pagesPanel(data)}
      ${queuePanel(data)}
      ${promptPanel(data)}
      ${rerunPanel(data, newLook)}
      <section class="demo-limits" aria-labelledby="demo-limits-title">
        <h2 id="demo-limits-title">What this sample is, and is not</h2>
        <ul>
          <li>${escapeHtml(site.name)} and ${escapeHtml(hostOf(site.origin))} are made up. The .example domain is reserved, so it can never belong to a real business. No customer data is shown.</li>
          <li>The site is a set of local test pages. The audit engine crawled it the same way it crawls a live site, using a stand-in for the browser that returns each page as it looks after its JavaScript runs.</li>
          <li>Page speed checks use Google’s PageSpeed service, which cannot reach a made-up site, so they are not in this sample. A real report includes them.</li>
          <li>The before and after scores show what the engine measured on this sample site, not a result any customer got. No audit can promise rankings, traffic or AI citations.</li>
        </ul>
      </section>`;
}

export const DEMO_REPORT_STYLE = `
      .demo [hidden] { display: none !important; }
      .demo-hero h1 { font-size: var(--text-display); line-height: var(--leading-display); margin: 12px 0 20px; max-width: 820px; overflow-wrap: break-word; }
      .demo-hero .lead { font-size: 19px; max-width: 760px; }
      .demo h2 { font-size: clamp(24px, 3vw, 32px); line-height: 1.2; margin: 0 0 12px; overflow-wrap: break-word; }
      .demo h3 { color: var(--ink); font-size: 20px; line-height: 1.3; margin: 24px 0 12px; }
      .demo p, .demo li, .demo dd { color: var(--ink-soft); line-height: 1.6; overflow-wrap: break-word; }
      .demo code { overflow-wrap: anywhere; }
      .demo-score { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-xl); box-shadow: var(--shadow-sm); margin: 48px 0 0; padding: clamp(20px, 4vw, 40px); }
      .demo-limits { border-top: 1px solid var(--line); padding: 40px 0 48px; }
      .demo-cta { display: flex; flex-wrap: wrap; gap: 12px; margin: 28px 0 0; }
      .demo-meta { display: grid; gap: 12px 24px; grid-template-columns: repeat(4, minmax(0, auto)); justify-content: start; margin: 28px 0 0; }
      .demo-meta div { min-width: 0; }
      .demo-meta dt, .demo-facts dt, .demo-rerun-metrics dt { color: var(--ink-muted); font-size: 13px; }
      .demo-meta dd, .demo-facts dd, .demo-rerun-metrics dd { color: var(--ink); font-size: 15px; margin: 2px 0 0; overflow-wrap: anywhere; }
      .demo-score-head { align-items: end; display: flex; flex-wrap: wrap; gap: 24px 48px; margin-bottom: 32px; }
      .demo-score-figure h2 { align-items: baseline; display: flex; gap: 4px; margin: 0; }
      .demo-score-number { font-size: clamp(64px, 10vw, 96px); letter-spacing: -0.04em; line-height: 1; }
      .demo-score-of { color: var(--ink-muted); font-size: 24px; }
      .demo-bar { background: var(--surface-strong); border-radius: var(--radius-full); height: 8px; margin-top: 12px; overflow: hidden; width: min(280px, 70vw); }
      .demo-bar span { background: var(--warning); display: block; height: 100%; }
      .demo-counts { display: flex; flex-wrap: wrap; gap: 12px 20px; list-style: none; margin: 0; padding: 0; }
      .demo-counts li { align-items: center; display: flex; gap: 8px; }
      .demo-counts li::before { border-radius: 50%; content: ""; height: 10px; width: 10px; }
      .demo-count-critical::before { background: var(--error); }
      .demo-count-warning::before { background: var(--warning); }
      .demo-count-notice::before { background: var(--info); }
      .demo-count-good::before { background: var(--success); }
      .demo-counts strong { color: var(--ink); font-size: 20px; }
      .demo-sev { border: 1px solid currentColor; border-radius: var(--radius-full); display: inline-block; flex: none; font-family: var(--font-mono); font-size: 11px; font-weight: 600; letter-spacing: .06em; line-height: 1; padding: 4px 8px; text-transform: uppercase; }
      .demo-sev-critical { background: var(--error-surface); color: var(--error); }
      .demo-sev-warning { background: var(--warning-surface); color: var(--warning); }
      .demo-sev-notice { background: var(--info-surface); color: var(--info); }
      .demo-sev-good { background: var(--success-surface); color: var(--success); }
      .demo-rules { display: grid; gap: 8px; list-style: none; margin: 0 0 24px; padding: 0; }
      .demo-scroll { margin: 16px 0; max-width: 100%; overflow-x: auto; }
      .demo-scroll:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .demo-table { border-collapse: collapse; min-width: 520px; width: 100%; }
      .demo-table caption { color: var(--ink-muted); font-size: 14px; padding-bottom: 10px; text-align: left; }
      .demo-table th, .demo-table td { border-bottom: 1px solid var(--line); color: var(--ink-soft); font-size: 14px; overflow-wrap: break-word; padding: 10px 12px; text-align: left; vertical-align: top; }
      .demo-table thead th { color: var(--ink); font-size: 13px; }
      .demo-table tbody th, .demo-table tfoot th { color: var(--ink); font-weight: 600; }
      .demo-table tfoot th, .demo-table tfoot td { border-bottom: 0; color: var(--ink); font-weight: 700; }
      .demo-breakdown td:last-child { white-space: nowrap; }
      .demo-missing { color: var(--error); font-style: italic; }
      [data-tabbed] { scroll-margin-top: calc(var(--header-height) + 72px); }
      .demo-tabs { background: var(--bg); border-bottom: 1px solid var(--line); margin: 48px 0 0; position: sticky; top: var(--header-height); z-index: 2; }
      .demo-tablist { display: flex; gap: 4px; overflow-x: auto; }
      .demo-tabs a { border-bottom: 2px solid transparent; color: var(--ink-soft); flex: none; font-size: 15px; padding: 14px 12px; text-decoration: none; }
      .demo-tabs a:hover { color: var(--ink); }
      .demo-tabs a:focus-visible { outline-offset: -2px; }
      .demo-tabs a[aria-selected="true"] { border-bottom-color: var(--accent); color: var(--ink); }
      .demo-panel { padding: 40px 0; scroll-margin-top: calc(var(--header-height) + 64px); }
      .demo-panel:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; }
      .demo-panel + .demo-panel { border-top: 1px solid var(--line); }
      .js .demo-panel[data-tabbed] + .demo-panel { border-top: 0; }
      .demo-toolbar { align-items: center; display: flex; flex-wrap: wrap; gap: 12px; justify-content: space-between; margin: 0 0 24px; }
      .demo-filter { display: flex; flex-wrap: wrap; gap: 8px; }
      .demo-chip { background: var(--surface); border: 1px solid var(--line-strong); border-radius: var(--radius-full); color: var(--ink-soft); cursor: pointer; font: inherit; font-size: 14px; min-height: 36px; padding: 0 14px; }
      .demo-chip[aria-pressed="true"] { background: var(--accent-surface); border-color: var(--accent); color: var(--ink); }
      .demo-group { margin: 0 0 32px; }
      .demo-group-count { color: var(--ink-muted); font-size: 14px; font-weight: 400; margin-left: 6px; }
      .demo-issue { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); margin: 0 0 10px; }
      .demo-issue > summary { align-items: center; cursor: pointer; display: flex; flex-wrap: wrap; gap: 8px 12px; list-style: none; min-height: 52px; padding: 12px 16px; }
      .demo-issue > summary::-webkit-details-marker { display: none; }
      .demo-issue > summary::after { color: var(--ink-muted); content: "+"; font-size: 20px; line-height: 1; margin-left: auto; }
      .demo-issue[open] > summary::after { content: "−"; }
      .demo-issue-title { color: var(--ink); flex: 1 1 260px; font-weight: 600; min-width: 0; overflow-wrap: anywhere; }
      .demo-issue-meta { color: var(--ink-muted); font-size: 14px; white-space: nowrap; }
      .demo-issue-body { border-top: 1px solid var(--line); padding: 16px; }
      .demo-issue-body h4 { color: var(--ink); font-size: 15px; margin: 20px 0 8px; }
      .demo-pages { display: grid; gap: 6px; list-style: none; margin: 0 0 8px; padding: 0; }
      .demo-pages li { font-size: 14px; }
      .demo-note { color: var(--ink-muted); font-size: 14px; }
      .demo-code-head { align-items: center; display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; margin: 16px 0 0; }
      .demo-code-head span { color: var(--ink-muted); font-size: 13px; }
      pre.code-block { margin-top: 8px; overflow-x: auto; }
      .demo-long { max-height: 480px; overflow-y: auto; }
      .demo-facts { display: grid; gap: 12px 24px; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); margin: 20px 0 0; }
      .demo-prompt { margin-top: 20px; }
      .demo-prompt > summary { color: var(--accent); cursor: pointer; font-weight: 600; min-height: 44px; padding: 10px 0; }
      .demo-guards { border-top: 1px solid var(--line); margin-top: 40px; padding-top: 32px; }
      .demo-proofs { display: grid; gap: 16px; grid-template-columns: repeat(2, minmax(0, 1fr)); margin: 24px 0; }
      .demo-proofs .panel { padding: 8px 16px; }
      .demo-proofs .demo-table { min-width: 0; }
      .demo-queue { counter-reset: queue; display: grid; gap: 10px; list-style: none; margin: 24px 0 0; padding: 0; }
      .demo-queue li { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); counter-increment: queue; padding: 14px 16px 14px 56px; position: relative; }
      .demo-queue li::before { color: var(--ink-muted); content: counter(queue); font-family: var(--font-mono); font-size: 14px; left: 18px; position: absolute; top: 16px; }
      .demo-queue-head { align-items: center; display: flex; flex-wrap: wrap; gap: 8px 10px; }
      .demo-queue-head strong { color: var(--ink); overflow-wrap: anywhere; }
      .demo-queue p { font-size: 14px; margin: 8px 0 0; }
      .demo-done span, .demo-status span { color: var(--ink-muted); }
      .demo-status-fixed { color: var(--success); font-weight: 600; }
      .demo-status-still_open { color: var(--warning); font-weight: 600; }
      .demo-changes { display: grid; gap: 6px; margin: 0 0 24px; }
      .demo-rerun-metrics { display: grid; gap: 12px; grid-template-columns: repeat(5, minmax(0, 1fr)); margin: 0 0 24px; }
      .demo-rerun-metrics div { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); padding: 12px 14px; }
      .demo-rerun-metrics dd strong { font-size: 22px; }
      .demo-rerun-grid { display: grid; gap: 16px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .demo-rerun-grid ul { display: grid; gap: 10px; list-style: none; margin: 0; padding: 0; }
      .demo-rerun-grid li { font-size: 14px; }
      .demo-rerun-grid h3 { font-size: 17px; margin: 0 0 8px; }
      .demo-rerun-fixed { border-color: var(--line-accent); }
      .demo-delta { color: var(--ink-muted); font-family: var(--font-mono); font-size: 13px; white-space: nowrap; }
      .demo-evidence { color: var(--ink-muted); display: block; font-size: 13px; margin-top: 4px; }
      .demo-limits ul { display: grid; gap: 8px; }
      @media (max-width: 860px) {
        .demo-meta { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .demo-proofs, .demo-rerun-grid { grid-template-columns: 1fr; }
        .demo-rerun-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      }
      @media (max-width: 480px) {
        .demo-meta { grid-template-columns: 1fr; }
        .demo-cta .btn { width: 100%; }
        .demo-queue li { padding-left: 44px; }
        .demo-queue li::before { left: 14px; }
        .demo-issue > summary { padding: 12px; }
        .demo-issue-body { padding: 12px; }
      }
      @media (prefers-reduced-motion: no-preference) {
        .demo-issue[open] > .demo-issue-body { animation: sfk-enter var(--duration-slow) var(--ease-out) both; }
      }`;

export const DEMO_REPORT_SCRIPT = `(() => {
  const tablist = document.querySelector("[data-tabs]");
  const links = tablist ? [...tablist.querySelectorAll("[data-tab]")] : [];
  const panels = links.map((link) => document.getElementById(link.dataset.tab));
  if (tablist && panels.every(Boolean)) {
    tablist.setAttribute("role", "tablist");
    tablist.setAttribute("aria-label", "Report sections");
    links.forEach((link, index) => {
      link.setAttribute("role", "tab");
      link.setAttribute("aria-controls", panels[index].id);
      panels[index].setAttribute("role", "tabpanel");
      panels[index].setAttribute("aria-labelledby", link.id);
      panels[index].setAttribute("tabindex", "0");
      panels[index].dataset.tabbed = "";
    });
    const select = (index, focus) => {
      links.forEach((link, at) => {
        const on = at === index;
        link.setAttribute("aria-selected", String(on));
        link.tabIndex = on ? 0 : -1;
        panels[at].hidden = !on;
      });
      const strip = tablist.getBoundingClientRect();
      const tab = links[index].getBoundingClientRect();
      if (tab.left < strip.left) tablist.scrollLeft += tab.left - strip.left - 16;
      else if (tab.right > strip.right) tablist.scrollLeft += tab.right - strip.right + 16;
      if (focus) links[index].focus();
    };
    const fromHash = () => {
      const target = location.hash.length > 1 ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
      const index = target ? panels.findIndex((panel) => panel.contains(target)) : -1;
      if (index < 0) return false;
      select(index, false);
      if (target.tagName === "DETAILS") target.open = true;
      if (target !== panels[index]) target.scrollIntoView();
      else {
        panels[index].scrollIntoView({ block: "start" });
        links[index].focus({ preventScroll: true });
      }
      return true;
    };
    if (!fromHash()) select(0, false);
    addEventListener("hashchange", fromHash);
    links.forEach((link, index) => {
      link.addEventListener("click", (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        select(index, false);
        history.replaceState(null, "", "#" + link.dataset.tab);
      });
      link.addEventListener("keydown", (event) => {
        const last = links.length - 1;
        const next = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        select(next, true);
        history.replaceState(null, "", "#" + links[next].dataset.tab);
      });
    });
    document.querySelectorAll('a[href^="#issue-"]').forEach((link) => {
      link.addEventListener("click", (event) => {
        const target = document.getElementById(link.getAttribute("href").slice(1));
        if (!target) return;
        event.preventDefault();
        history.replaceState(null, "", link.getAttribute("href"));
        fromHash();
        target.querySelector("summary")?.focus();
      });
    });
  }
  const toolbar = document.querySelector("[data-filters]");
  if (toolbar) {
    toolbar.hidden = false;
    const status = document.querySelector("[data-filter-status]");
    const chips = [...toolbar.querySelectorAll("[data-filter]")];
    const issues = [...document.querySelectorAll("#problems .demo-issue")];
    chips.forEach((chip) => {
      chip.addEventListener("click", () => {
        const filter = chip.dataset.filter;
        chips.forEach((other) => other.setAttribute("aria-pressed", String(other === chip)));
        document.querySelectorAll("#problems .demo-group").forEach((group) => {
          group.hidden = filter !== "all" && group.dataset.severity !== filter;
        });
        const shown = issues.filter((issue) => !issue.closest(".demo-group").hidden).length;
        if (status) status.textContent = "Showing " + shown + (shown === 1 ? " type of problem" : " types of problem");
      });
    });
    const expand = toolbar.querySelector("[data-expand]");
    expand.addEventListener("click", () => {
      const open = expand.getAttribute("aria-pressed") !== "true";
      issues.forEach((issue) => (issue.open = open));
      expand.setAttribute("aria-pressed", String(open));
      expand.textContent = open ? "Collapse all" : "Expand all";
    });
  }
  ${copyAndAnnounce.toString()}
  document.querySelectorAll("[data-copy]").forEach((button) => {
    const source = document.querySelector(button.dataset.copy);
    if (!source || !navigator.clipboard) return;
    button.hidden = false;
    const label = button.textContent;
    button.addEventListener("click", async () => {
      button.textContent = (await copyAndAnnounce(source.textContent)) ? "Copied" : "Couldn't copy";
      clearTimeout(Number(button.dataset.timer));
      button.dataset.timer = String(setTimeout(() => (button.textContent = label), 2000));
    });
  });
})();`;
