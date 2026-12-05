import { appendFile, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const COMMENT_MARKER = "<!-- seofixkit-regression-check -->";
export const MAX_PAGES_CAP = 25;
const FAIL_LEVELS = { critical: ["critical"], warning: ["critical", "warning"], none: [] };
const DEFAULT_IGNORE = "noindex, x-robots-tag";

export class ActionError extends Error {}

function input(env, name, fallback = "") {
  const value = env[`INPUT_${name.toUpperCase()}`];
  return value === undefined || value === "" ? fallback : String(value).trim();
}

export function stripTrailingSlashes(value) {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end -= 1;
  return value.slice(0, end);
}

function list(value) {
  return String(value || "")
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function readInputs(env) {
  const failOn = input(env, "fail-on", "critical").toLowerCase();
  if (!FAIL_LEVELS[failOn]) throw new ActionError(`fail-on must be critical, warning or none, not "${failOn}".`);
  const maxPages = Number.parseInt(input(env, "max-pages", "5"), 10);
  if (!Number.isFinite(maxPages) || maxPages < 1) throw new ActionError("max-pages must be a whole number from 1.");
  return {
    apiKey: input(env, "api-key"),
    apiUrl: stripTrailingSlashes(input(env, "api-url", "https://seofixkit.com")),
    previewUrl: input(env, "preview-url"),
    productionUrl: input(env, "production-url"),
    baselineFile: input(env, "baseline-file"),
    reportFile: input(env, "report-file", path.join(env.RUNNER_TEMP || ".", "seofixkit-report.json")),
    paths: list(input(env, "paths", "/")),
    maxPages: Math.min(maxPages, MAX_PAGES_CAP),
    failOn,
    ignore: list(input(env, "ignore", DEFAULT_IGNORE)).map((term) => term.toLowerCase()),
    comment: input(env, "comment", "true").toLowerCase() !== "false",
    githubToken: input(env, "github-token")
  };
}

function httpUrl(value, label) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ActionError(`${label} is not a valid URL: "${value}".`);
  }
  if (!/^https?:$/.test(url.protocol)) throw new ActionError(`${label} must start with http:// or https://.`);
  return url;
}

export function pageUrl(base, pagePath) {
  const root = httpUrl(base, "URL");
  const target = new URL(pagePath, root.origin);
  for (const [key, value] of root.searchParams) {
    if (!target.searchParams.has(key)) target.searchParams.set(key, value);
  }
  return target.toString();
}

export function previewFromEvent(eventName, event) {
  if (eventName !== "deployment_status") return { url: "", skip: "" };
  const status = event?.deployment_status || {};
  if (status.state && status.state !== "success") return { url: "", skip: `Deployment state is ${status.state}.` };
  return { url: status.environment_url || status.target_url || "", skip: "" };
}

export function findingKey(finding) {
  return `${finding.severity}|${String(finding.title || finding.area || "").toLowerCase()}`;
}

function isIgnored(finding, ignore) {
  const text = `${finding.title || ""} ${finding.area || ""} ${finding.evidence || ""}`.toLowerCase();
  return ignore.some((term) => text.includes(term));
}

function errorMessage(status, body, url) {
  const detail = body?.error ? ` ${body.error}` : "";
  if (status === 401 || status === 403)
    return `SEO Fix Kit refused the API key (HTTP ${status}). Check the SEOFIXKIT_API_KEY secret.${detail}`;
  if (status === 429) return `SEO Fix Kit check limit reached (HTTP 429).${detail}${body?.resetAt ? ` Resets at ${body.resetAt}.` : ""}`;
  return `SEO Fix Kit could not check ${url} (HTTP ${status}).${detail}`;
}

async function pageCheck(inputs, url, { sleep, attempts = 3 } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    let response;
    try {
      response = await fetch(`${inputs.apiUrl}/v1/page-check`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${inputs.apiKey}`,
          "content-type": "application/json",
          "user-agent": "seofixkit-github-action"
        },
        body: JSON.stringify({ url })
      });
    } catch (error) {
      throw new ActionError(`Could not reach SEO Fix Kit at ${inputs.apiUrl}: ${error.message}`);
    }
    const body = await response.json().catch(() => ({}));
    if (response.ok && body.ok) return body;
    if (response.status === 503 && attempt < attempts) {
      await sleep(Math.min(Number(body.retryAfterSeconds) || 10, 60) * 1000);
      continue;
    }
    const error = new ActionError(errorMessage(response.status, body, url));
    error.status = response.status;
    throw error;
  }
}

function summarize(body, ignore) {
  const findings = (body.findings || [])
    .filter((finding) => finding?.severity && finding.severity !== "good")
    .map((finding) => ({
      severity: finding.severity,
      title: finding.title || "",
      area: finding.area || "",
      evidence: finding.evidence || "",
      fix: finding.fix || ""
    }));
  const kept = findings.filter((finding) => !isIgnored(finding, ignore));
  const ignoredCount = (severity) => findings.filter((f) => f.severity === severity && isIgnored(f, ignore)).length;
  return {
    findings: kept,
    issues: {
      critical: Math.max(0, (body.issues?.critical || 0) - ignoredCount("critical")),
      warnings: Math.max(0, (body.issues?.warnings || 0) - ignoredCount("warning"))
    },
    score: typeof body.score === "number" ? body.score : null,
    teaser: Boolean(body.teaser)
  };
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

async function checkSite(inputs, base, paths, options) {
  return mapLimit(paths, 3, async (pagePath) => {
    const url = pageUrl(base, pagePath);
    try {
      return { path: pagePath, url, ...summarize(await pageCheck(inputs, url, options), inputs.ignore) };
    } catch (error) {
      if (error.status === 401 || error.status === 403 || error.status === 429 || !error.status) throw error;
      return { path: pagePath, url, error: error.message };
    }
  });
}

function countRise(preview, baseline, severity, listedNew) {
  const field = severity === "critical" ? "critical" : "warnings";
  const rise = (preview.issues?.[field] || 0) - (baseline.issues?.[field] || 0);
  return Math.max(0, rise - listedNew);
}

export function compare(previewPages, baselinePages, failOn) {
  const failing = FAIL_LEVELS[failOn];
  const pages = previewPages.map((preview) => {
    const baseline = baselinePages[preview.path];
    if (preview.error) return { ...preview, newProblems: [], fixed: [], unlisted: {}, failed: failOn !== "none" };
    const before = baseline && !baseline.error ? baseline : { findings: [], issues: { critical: 0, warnings: 0 } };
    const beforeKeys = new Set(before.findings.map(findingKey));
    const afterKeys = new Set(preview.findings.map(findingKey));
    const newProblems = preview.findings.filter((finding) => !beforeKeys.has(findingKey(finding)));
    const fixed = before.findings.filter((finding) => !afterKeys.has(findingKey(finding)));
    const unlisted = {};
    for (const severity of ["critical", "warning"]) {
      const listed = newProblems.filter((finding) => finding.severity === severity).length;
      const extra = countRise(preview, before, severity, listed);
      if (extra) unlisted[severity] = extra;
    }
    const failed =
      newProblems.some((finding) => failing.includes(finding.severity)) ||
      failing.some((severity) => unlisted[severity]);
    return { ...preview, noBaseline: !baseline || Boolean(baseline.error), newProblems, fixed, unlisted, failed };
  });
  const count = (severity) =>
    pages.reduce(
      (sum, page) =>
        sum + page.newProblems.filter((f) => f.severity === severity).length + (page.unlisted[severity] || 0),
      0
    );
  return {
    pages,
    failed: pages.some((page) => page.failed),
    newCritical: count("critical"),
    newWarnings: count("warning"),
    fixedCount: pages.reduce((sum, page) => sum + page.fixed.length, 0)
  };
}

function escapeMarkdown(text) {
  return String(text || "")
    .replace(/[\r\n]+/g, " ")
    .replace(/([\\`*_[\]<>|])/g, "\\$1");
}

function problemLine(finding) {
  const label = finding.title || `${finding.area || "A"} problem (titles need a paid plan)`;
  return `- **${finding.severity}**: ${escapeMarkdown(label)}`;
}

export function commentBody(result, { apiUrl, runUrl, previewUrl, compareLabel, teaser }) {
  const lines = [COMMENT_MARKER, "## SEO Fix Kit check", ""];
  const verdict = result.failed
    ? `This change adds SEO problems: ${result.newCritical} critical, ${result.newWarnings} warning.`
    : result.newCritical || result.newWarnings
      ? `This change adds ${result.newCritical} critical and ${result.newWarnings} warning problems, below the fail level.`
      : "No new SEO problems found.";
  lines.push(`**${result.failed ? "Failed" : "Passed"}.** ${verdict}`);
  lines.push("", `Preview: ${previewUrl}. Compared with ${compareLabel}.`, "");
  for (const page of result.pages) {
    lines.push(`### \`${escapeMarkdown(page.path)}\``);
    if (page.error) {
      lines.push(`Could not check this page: ${escapeMarkdown(page.error)}`, "");
      continue;
    }
    if (page.noBaseline) lines.push("No baseline for this page, so every problem counts as new.");
    if (page.newProblems.length) lines.push("New problems:", ...page.newProblems.map(problemLine));
    for (const [severity, extra] of Object.entries(page.unlisted)) {
      lines.push(`- **${severity}**: ${extra} more than before (not listed in the check)`);
    }
    if (page.fixed.length) lines.push("Fixed:", ...page.fixed.map(problemLine));
    if (!page.newProblems.length && !page.fixed.length && !Object.keys(page.unlisted).length)
      lines.push("No change.");
    lines.push(`[Full check for this page](${apiUrl}/check?url=${encodeURIComponent(page.url)})`, "");
  }
  if (teaser) lines.push(`Problem titles and fixes need a paid plan: ${apiUrl}/pricing`, "");
  if (runUrl) lines.push(`[Workflow run](${runUrl})`);
  return lines.join("\n");
}

async function github(env, token, method, route, body) {
  const base = stripTrailingSlashes(env.GITHUB_API_URL || "https://api.github.com");
  const response = await fetch(`${base}${route}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "seofixkit-github-action",
      ...(body ? { "content-type": "application/json" } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ActionError(`GitHub API ${method} ${route} failed (HTTP ${response.status}).`);
  return data;
}

async function pullNumber(env, event, token) {
  if (event?.pull_request?.number) return event.pull_request.number;
  const sha = event?.deployment?.sha || env.GITHUB_SHA;
  if (!sha || !token) return 0;
  const pulls = await github(env, token, "GET", `/repos/${env.GITHUB_REPOSITORY}/commits/${sha}/pulls`);
  return pulls.find((pull) => pull.state === "open")?.number || 0;
}

export async function upsertComment(env, token, number, body) {
  const repo = env.GITHUB_REPOSITORY;
  for (let page = 1; page <= 10; page += 1) {
    const comments = await github(env, token, "GET", `/repos/${repo}/issues/${number}/comments?per_page=100&page=${page}`);
    const mine = comments.find((comment) => String(comment.body || "").startsWith(COMMENT_MARKER));
    if (mine) return github(env, token, "PATCH", `/repos/${repo}/issues/comments/${mine.id}`, { body });
    if (comments.length < 100) break;
  }
  return github(env, token, "POST", `/repos/${repo}/issues/${number}/comments`, { body });
}

async function readBaseline(file) {
  let data;
  try {
    data = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    throw new ActionError(`Could not read baseline-file ${file}: ${error.message}`);
  }
  return data.pages || {};
}

export async function run({ env = process.env, log = console.log, sleep } = {}) {
  const wait = sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const inputs = readInputs(env);
  if (!inputs.apiKey) throw new ActionError("api-key is empty. Add your key as the SEOFIXKIT_API_KEY secret.");
  const event = env.GITHUB_EVENT_PATH ? JSON.parse(await readFile(env.GITHUB_EVENT_PATH, "utf8")) : {};
  const fromEvent = previewFromEvent(env.GITHUB_EVENT_NAME, event);
  if (fromEvent.skip) {
    log(`Skipped: ${fromEvent.skip}`);
    return { skipped: true };
  }
  const previewUrl = inputs.previewUrl || fromEvent.url;
  if (!previewUrl) throw new ActionError("No preview URL. Set preview-url, or run on deployment_status events.");
  httpUrl(previewUrl, "preview-url");
  if (!inputs.productionUrl && !inputs.baselineFile)
    throw new ActionError("Set production-url or baseline-file to compare the preview against.");
  const paths = inputs.paths.slice(0, inputs.maxPages);
  if (inputs.paths.length > paths.length) log(`Checking the first ${paths.length} of ${inputs.paths.length} paths.`);

  const options = { sleep: wait };
  const previewPages = await checkSite(inputs, previewUrl, paths, options);
  let baselinePages;
  let compareLabel;
  if (inputs.baselineFile) {
    baselinePages = await readBaseline(inputs.baselineFile);
    compareLabel = `the baseline in ${inputs.baselineFile}`;
  } else {
    httpUrl(inputs.productionUrl, "production-url");
    const rows = await checkSite(inputs, inputs.productionUrl, paths, options);
    baselinePages = Object.fromEntries(rows.map((row) => [row.path, row]));
    compareLabel = `production (${inputs.productionUrl})`;
  }
  const result = compare(previewPages, baselinePages, inputs.failOn);
  const report = { version: 1, previewUrl, checkedAt: new Date().toISOString(), pages: {} };
  for (const page of previewPages) report.pages[page.path] = page;
  await writeFile(inputs.reportFile, `${JSON.stringify(report, null, 2)}\n`);

  const runUrl = env.GITHUB_RUN_ID
    ? `${env.GITHUB_SERVER_URL || "https://github.com"}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`
    : "";
  const teaser = previewPages.some((page) => page.teaser);
  const body = commentBody(result, { apiUrl: inputs.apiUrl, runUrl, previewUrl, compareLabel, teaser });
  if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, `${body}\n`);

  let commentUrl = "";
  if (inputs.comment && inputs.githubToken) {
    try {
      const number = await pullNumber(env, event, inputs.githubToken);
      if (number) commentUrl = (await upsertComment(env, inputs.githubToken, number, body)).html_url || "";
      else log("No open pull request for this commit, so no comment was posted.");
    } catch (error) {
      log(`::warning::Could not post the PR comment: ${error.message} Give the job pull-requests: write.`);
    }
  }
  return { ...result, commentUrl, reportFile: inputs.reportFile, body };
}

async function setOutputs(env, outputs) {
  if (!env.GITHUB_OUTPUT) return;
  const text = Object.entries(outputs)
    .map(([key, value]) => `${key}=${String(value).replace(/[\r\n]+/g, " ")}`)
    .join("\n");
  await appendFile(env.GITHUB_OUTPUT, `${text}\n`);
}

export async function main(env = process.env) {
  try {
    const result = await run({ env });
    if (result.skipped) return 0;
    await setOutputs(env, {
      result: result.failed ? "fail" : "pass",
      "new-critical": result.newCritical,
      "new-warnings": result.newWarnings,
      fixed: result.fixedCount,
      "comment-url": result.commentUrl,
      "report-file": result.reportFile
    });
    console.log(result.body);
    if (result.failed) {
      console.log(`::error::SEO Fix Kit found new problems: ${result.newCritical} critical, ${result.newWarnings} warning.`);
      return 1;
    }
    return 0;
  } catch (error) {
    console.log(`::error::${error instanceof ActionError ? error.message : `Unexpected error: ${error.stack || error}`}`);
    return 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = await main();
}
