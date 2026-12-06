import { mockFetch } from "./mock.js";

export const CLI_VERSION = "0.1.0";

const SEVERITY_RANK = { critical: 3, warning: 2, notice: 1 };
const BOOLEAN_FLAGS = new Set([
  "json",
  "mock",
  "help",
  "version",
  "no-wait",
  "wait",
  "fail-on-drop",
  "no-fail-on-drop"
]);

export const HELP = `seofixkit ${CLI_VERSION}: SEO Fix Kit on the command line

Usage: npx seofixkit <command> [options]

Commands
  audit <url>             Start an audit, wait for it and list problems by severity.
                          --max-pages <n>  --fail-on critical|warning|none (default critical)
                          --no-wait  --timeout <seconds> (default 900)
  ai-visibility [site]    Latest AI visibility for tracked sites: named, cited, moves, lost citations.
  ai-gate --site <host>   CI gate on AI visibility. Fails (exit 1) when the site is under a floor
                          or dropped by more than chance since the last check.
                          --min-named <percent>  --min-cited <percent>
                          --max-lost <n> (lost citations beyond noise, default 0)
                          --no-fail-on-drop (keep passing on a drop outside the margin)
  commands                List every API operation the CLI can call.
  call <operation>        Call any API operation by its operationId, for example
                          seofixkit call getAuditIssues --audit_id <id>
                          Path and query parameters are --name value; the JSON body is
                          --body '<json>' or --body @file.json.

Options
  --json                  Print the raw JSON result instead of text.
  --mock                  Answer from built-in sample data: no key, no network, no cost.
                          Also on when SEOFIXKIT_MOCK=1.
  --api-key <key>         API key (default: SEOFIXKIT_API_KEY). Create one under Alerts & API.
  --base-url <url>        API address (default: SEOFIXKIT_API_URL or https://seofixkit.com).
  --help, --version

Exit codes: 0 passed, 1 a gate failed, 2 a usage or API error.`;

export function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--") {
      positional.push(...argv.slice(index + 1));
      break;
    }
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const [name, inline] = arg.slice(2).split(/=(.*)/s, 2);
    if (inline !== undefined) flags[name] = inline;
    else if (BOOLEAN_FLAGS.has(name) || argv[index + 1] === undefined || argv[index + 1].startsWith("--"))
      flags[name] = true;
    else flags[name] = argv[++index];
  }
  return { flags, positional };
}

export function operations(SeoFixKit) {
  return Object.getOwnPropertyNames(SeoFixKit.prototype)
    .filter((name) => name !== "constructor" && name !== "request")
    .filter((name) => typeof SeoFixKit.prototype[name] === "function")
    .sort();
}

function signature(method) {
  const head = String(method).match(/^[^(]*\(([^)]*)\)/)?.[1] || "";
  return head
    .split(",")
    .map((part) => part.trim().split(/\s|=/)[0])
    .filter(Boolean);
}

const percent = (value) => (value === undefined || value === null ? "—" : `${value}%`);
const number = (value, name) => {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new UsageError(`--${name} needs a number.`);
  return parsed;
};

class UsageError extends Error {}

function hostOf(value) {
  const text = String(value || "")
    .trim()
    .toLowerCase();
  try {
    return new URL(/^[a-z]+:\/\//.test(text) ? text : `https://${text}`).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

async function readBody(value, io) {
  if (value === undefined || value === true) return undefined;
  const text = String(value).startsWith("@") ? await io.readFile(String(value).slice(1)) : String(value);
  try {
    return JSON.parse(text);
  } catch {
    throw new UsageError("--body must be JSON, or @file.json.");
  }
}

function moveLine(label, move) {
  if (!move) return null;
  const sign = move.change > 0 ? "+" : "";
  return `${label} ${sign}${move.change} points (margin ±${move.margin})${move.withinNoise ? ", within noise" : ""}`;
}

export function gateResult(site, { minNamed, minCited, maxLost = 0, failOnDrop = true } = {}) {
  const summary = site?.latest?.summary;
  const failures = [];
  if (!summary) return { passed: false, failures: ["No finished AI visibility check yet."], summary: null };
  if (minNamed !== undefined && summary.mentionRate < minNamed)
    failures.push(`Named in ${summary.mentionRate}% of answers, under the ${minNamed}% floor.`);
  if (minCited !== undefined && summary.citationRate < minCited)
    failures.push(`Cited in ${summary.citationRate}% of answers, under the ${minCited}% floor.`);
  const lost = (summary.lostCitations || []).filter((row) => !row.withinNoise);
  if (lost.length > maxLost)
    failures.push(
      `${lost.length} citation${lost.length === 1 ? "" : "s"} lost beyond noise: ${lost
        .slice(0, 3)
        .map((row) => `“${row.prompt}” (${row.source})`)
        .join(", ")}.`
    );
  if (failOnDrop)
    for (const [metric, label] of [
      ["mentionRate", "Named"],
      ["citationRate", "Cited"]
    ]) {
      const move = site.moves?.[metric];
      if (move && move.change < 0 && !move.withinNoise)
        failures.push(`${label} fell ${Math.abs(move.change)} points, more than the ±${move.margin} margin.`);
    }
  return {
    passed: failures.length === 0,
    failures,
    summary: {
      host: site.host,
      checkedAt: site.latest.finishedAt,
      named: summary.mentionRate,
      cited: summary.citationRate,
      lostBeyondNoise: lost.length
    }
  };
}

function gateMarkdown(result) {
  const head = result.passed ? "✅ AI visibility gate passed" : "❌ AI visibility gate failed";
  const rows = result.summary
    ? `\n\n| Site | Named | Cited | Lost beyond noise | Checked |\n| --- | --- | --- | --- | --- |\n| ${result.summary.host} | ${percent(result.summary.named)} | ${percent(result.summary.cited)} | ${result.summary.lostBeyondNoise} | ${result.summary.checkedAt || "—"} |`
    : "";
  const reasons = result.failures.length ? `\n\n${result.failures.map((line) => `- ${line}`).join("\n")}` : "";
  return `## ${head}${rows}${reasons}\n`;
}

async function trackedSites(client, wanted) {
  const data = await client.listAiVisibilitySites();
  const sites = data?.sites || [];
  return { data, sites: wanted ? sites.filter((site) => hostOf(site.host) === hostOf(wanted)) : sites };
}

const sleep = (ms, io) => (io.sleep ? io.sleep(ms) : new Promise((resolve) => setTimeout(resolve, ms)));

async function audit(client, flags, positional, io, json) {
  const url = positional[0] || flags.url;
  if (!url) throw new UsageError("Give the page or site to audit, like seofixkit audit https://example.com.");
  const failOn = String(flags["fail-on"] || "critical");
  if (!["critical", "warning", "none"].includes(failOn))
    throw new UsageError("--fail-on is critical, warning or none.");
  const maxPages = number(flags["max-pages"], "max-pages");
  const started = await client.createAudit({ url, ...(maxPages ? { max_pages: maxPages } : {}) });
  const auditId = started.audit_id || started.audit?.audit_id;
  if (flags["no-wait"]) {
    if (json) io.out(JSON.stringify(started, null, 2));
    else io.out(`Audit ${auditId} started. Check it with: seofixkit call getAudit --audit_id ${auditId}`);
    return 0;
  }
  const deadline = Date.now() + (number(flags.timeout, "timeout") ?? 900) * 1000;
  let current = started.audit || {};
  while (current.status !== "complete" && current.status !== "failed") {
    if (Date.now() > deadline) throw new Error(`Audit ${auditId} is still ${current.status || "running"}.`);
    await sleep(io.pollMs ?? 5000, io);
    current = (await client.getAudit({ audit_id: auditId })).audit || {};
  }
  if (current.status === "failed") throw new Error(current.error || `Audit ${auditId} failed.`);
  const result = await client.getAuditIssues({ audit_id: auditId });
  const issues = result.issues || [];
  const counts = { critical: 0, warning: 0, notice: 0 };
  for (const issue of issues) if (counts[issue.severity] !== undefined) counts[issue.severity] += 1;
  const floor = SEVERITY_RANK[failOn] || Infinity;
  const failing = issues.filter((issue) => (SEVERITY_RANK[issue.severity] || 0) >= floor).length;
  if (json) io.out(JSON.stringify({ audit: current, counts, failing, ...result }, null, 2));
  else {
    io.out(`Audit ${auditId}: ${counts.critical} critical, ${counts.warning} warning, ${counts.notice} notice.`);
    for (const issue of issues.slice(0, 20))
      io.out(`  [${issue.severity || "locked"}] ${issue.title || "Locked issue"}`);
    if (result.teaser) io.out("Full evidence and fixes need a paid plan.");
    if (current.report_url) io.out(`Report: ${current.report_url}`);
  }
  return failing > 0 ? 1 : 0;
}

async function aiVisibility(client, positional, io, json) {
  const { data, sites } = await trackedSites(client, positional[0]);
  if (json) {
    io.out(JSON.stringify(positional[0] ? { ...data, sites } : data, null, 2));
    return 0;
  }
  if (!sites.length) {
    io.out(positional[0] ? `${positional[0]} isn't tracked. Add it at /beta/ai-visibility.` : "No tracked sites yet.");
    return positional[0] ? 2 : 0;
  }
  for (const site of sites) {
    const summary = site.latest?.summary;
    io.out(
      `${site.host}: ${summary ? `named ${percent(summary.mentionRate)}, cited ${percent(summary.citationRate)}` : "no finished check yet"}`
    );
    for (const line of [moveLine("  Named", site.moves?.mentionRate), moveLine("  Cited", site.moves?.citationRate)])
      if (line) io.out(line);
    const lost = summary?.lostCitations || [];
    if (lost.length)
      io.out(`  Lost citations: ${lost.length} (${lost.filter((row) => !row.withinNoise).length} beyond noise)`);
  }
  return 0;
}

async function aiGate(client, flags, io, json) {
  const host = flags.site;
  if (!host || host === true) throw new UsageError("Give the tracked site: seofixkit ai-gate --site example.com.");
  const { sites } = await trackedSites(client, host);
  const result = sites.length
    ? gateResult(sites[0], {
        minNamed: number(flags["min-named"], "min-named"),
        minCited: number(flags["min-cited"], "min-cited"),
        maxLost: number(flags["max-lost"], "max-lost") ?? 0,
        failOnDrop: !flags["no-fail-on-drop"]
      })
    : { passed: false, failures: [`${host} isn't tracked in AI visibility on this account.`], summary: null };
  if (io.env.GITHUB_STEP_SUMMARY && io.appendFile)
    await io.appendFile(io.env.GITHUB_STEP_SUMMARY, gateMarkdown(result)).catch(() => {});
  if (json) io.out(JSON.stringify(result, null, 2));
  else {
    io.out(result.passed ? `AI visibility gate passed for ${host}.` : `AI visibility gate failed for ${host}:`);
    if (result.summary)
      io.out(
        `  Named ${percent(result.summary.named)}, cited ${percent(result.summary.cited)}, checked ${result.summary.checkedAt}.`
      );
    for (const line of result.failures) io.out(`  - ${line}`);
  }
  return result.passed ? 0 : 1;
}

async function call(client, SeoFixKit, flags, positional, io) {
  const name = positional[0];
  if (!name || !operations(SeoFixKit).includes(name))
    throw new UsageError(`Unknown operation${name ? ` "${name}"` : ""}. See: seofixkit commands`);
  const params = Object.fromEntries(
    Object.entries(flags).filter(([key]) => !["json", "mock", "api-key", "base-url", "body"].includes(key))
  );
  const body = await readBody(flags.body, io);
  const args = signature(SeoFixKit.prototype[name]);
  const values = args.map((arg) => (arg === "body" ? body : params));
  const result = await client[name](...values);
  io.out(typeof result === "string" ? result : JSON.stringify(result, null, 2));
  return 0;
}

export async function run(argv, io) {
  const { flags, positional } = parseArgs(argv);
  const command = positional.shift();
  const json = Boolean(flags.json);
  if (flags.version) {
    io.out(CLI_VERSION);
    return 0;
  }
  if (flags.help || !command || command === "help") {
    io.out(HELP);
    return command && command !== "help" ? 2 : 0;
  }
  if (command === "commands") {
    const names = operations(io.SeoFixKit);
    io.out(json ? JSON.stringify(names, null, 2) : names.join("\n"));
    return 0;
  }
  const mock = Boolean(flags.mock) || io.env.SEOFIXKIT_MOCK === "1";
  const apiKey = mock ? "mock" : String(flags["api-key"] || io.env.SEOFIXKIT_API_KEY || "");
  if (!apiKey) {
    io.err("Set SEOFIXKIT_API_KEY (Alerts & API in the app), or try --mock.");
    return 2;
  }
  try {
    const client = new io.SeoFixKit({
      apiKey,
      baseUrl: String(flags["base-url"] || io.env.SEOFIXKIT_API_URL || "https://seofixkit.com"),
      ...(mock ? { fetch: mockFetch } : io.fetch ? { fetch: io.fetch } : {})
    });
    if (command === "audit") return await audit(client, flags, positional, io, json);
    if (command === "ai-visibility") return await aiVisibility(client, positional, io, json);
    if (command === "ai-gate") return await aiGate(client, flags, io, json);
    if (command === "call") return await call(client, io.SeoFixKit, flags, positional, io);
    throw new UsageError(`Unknown command "${command}". Run seofixkit --help.`);
  } catch (error) {
    if (json) io.out(JSON.stringify({ ok: false, error: error.message, status: error.status, code: error.code }));
    else io.err(error.message);
    return 2;
  }
}
