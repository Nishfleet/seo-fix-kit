import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const WORKER = "seo-fix-kit";
const BUCKET = "seofixkit-reports";
const PROVIDER_SECRET = /ANTHROPIC|GEMINI|GOOGLE_AI|OPENAI|PERPLEXITY|XAI|GROK|META_AI|LLAMA/i;
const AI_SETTING = /MODEL|^AI_|_AI_/i;

export function dayWindow(day) {
  if (!DAY_PATTERN.test(String(day || ""))) throw new Error("Give the day as YYYY-MM-DD.");
  const from = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(from)) throw new Error("Give the day as YYYY-MM-DD.");
  const next = new Date(from + 86_400_000).toISOString().slice(0, 10);
  return { day, from, to: from + 86_400_000, fromIso: `${day}T00:00:00.000Z`, toIso: `${next}T00:00:00.000Z`, next };
}

export function spendQueries({ day, fromIso, toIso, next }) {
  return [
    {
      title: "App spend counter (vendor_spend), one running total per provider and feature",
      sql: `SELECT owner_email AS owner, vendor, calls, ROUND(usd, 4) AS usd, updated_at FROM vendor_spend
        WHERE owner_email IN ('*ai', '*ai-alert') AND month = ?1 ORDER BY usd DESC`,
      params: [day]
    },
    {
      title: "Per-call AI log by hour, feature, provider and model",
      sql: `SELECT substr(at, 12, 2) AS hour_utc, feature, provider, model, outcome, COUNT(*) AS calls,
        ROUND(SUM(usd), 4) AS usd, SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens,
        MIN(substr(at, 12, 8)) AS first, MAX(substr(at, 12, 8)) AS last FROM ai_call_log WHERE day = ?1
        GROUP BY 1, 2, 3, 4, 5 ORDER BY 1, usd DESC`,
      params: [day]
    },
    {
      title: "AI visibility answers saved, by hour, provider and model",
      sql: `SELECT substr(created_at, 12, 2) AS hour_utc, provider, model, COUNT(*) AS answers,
        SUM(CASE WHEN error IS NOT NULL AND error != '' THEN 1 ELSE 0 END) AS errors FROM ai_visibility_samples
        WHERE created_at >= ?1 AND created_at < ?2 GROUP BY 1, 2, 3 ORDER BY 1, answers DESC`,
      params: [fromIso, toIso]
    },
    {
      title: "AI visibility runs started",
      sql: `SELECT substr(started_at, 12, 2) AS hour_utc, kind, status, COUNT(*) AS runs, SUM(total) AS planned_answers
        FROM ai_visibility_runs WHERE started_at >= ?1 AND started_at < ?2 GROUP BY 1, 2, 3 ORDER BY 1`,
      params: [fromIso, toIso]
    },
    {
      title: "Report translations written, by hour and language",
      sql: `SELECT substr(updated_at, 12, 2) AS hour_utc, language, status, COUNT(*) AS reports FROM report_translations
        WHERE updated_at >= ?1 AND updated_at < ?2 GROUP BY 1, 2, 3 ORDER BY 1`,
      params: [fromIso, toIso]
    },
    {
      title: "Heartbeats of the scheduled AI tasks",
      sql: `SELECT name, last_ok_at, last_error_at, substr(error, 1, 200) AS error, updated_at FROM ops_heartbeats
        WHERE name IN ('translateMissingUiStrings', 'runAiVisibility', 'sendDailyOpsDigest', 'sendUrgentOpsAlerts')`,
      params: []
    },
    {
      title: "Daily ops digest for the day after (it reports this day's AI spend)",
      sql: `SELECT digest_key, status, sent_at, substr(error, 1, 200) AS error,
        json_extract(summary_json, '$.reliability.spend') AS spend_lines FROM ops_digest_runs WHERE digest_key = ?1`,
      params: [next]
    }
  ];
}

export function markdownTable(rows) {
  if (!Array.isArray(rows) || !rows.length) return "_No rows._";
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const cell = (value) =>
    String(value ?? "")
      .replace(/\\/g, "\\\\")
      .replace(/\|/g, "\\|")
      .replace(/\s+/g, " ")
      .slice(0, 300);
  return [
    `| ${columns.join(" | ")} |`,
    `| ${columns.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${columns.map((column) => cell(row[column])).join(" | ")} |`)
  ].join("\n");
}

export function totalsByFeature(rows) {
  const totals = new Map();
  for (const row of rows || []) {
    const feature = String(row.vendor || "").split(":")[1] || String(row.vendor || "");
    totals.set(feature, (totals.get(feature) || 0) + (Number(row.usd) || 0));
  }
  return [...totals.entries()]
    .map(([feature, usd]) => ({ feature, usd: Number(usd.toFixed(4)) }))
    .sort((left, right) => right.usd - left.usd);
}

async function cloudflare(path, { token, method = "GET", body } = {}) {
  // eslint-disable-next-line no-restricted-globals -- fixed vendor host: the Cloudflare API
  const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.success === false) {
    const reason = payload?.errors?.map((error) => `${error.code}: ${error.message}`).join("; ");
    throw new Error(`HTTP ${response.status}${reason ? ` (${reason})` : ""}`);
  }
  return payload?.result;
}

async function d1Rows(env, query) {
  const result = await cloudflare(`/accounts/${env.account}/d1/database/${env.database}/query`, {
    token: env.token,
    method: "POST",
    body: { sql: query.sql, params: query.params }
  });
  return (Array.isArray(result) ? result : [result]).flatMap((part) => part?.results || []);
}

async function section(lines, title, read) {
  lines.push(`## ${title}`, "");
  try {
    lines.push(await read(), "");
  } catch (error) {
    lines.push(`Could not read this: ${error.message}`, "");
  }
}

async function telemetry(env, window, needle) {
  const result = await cloudflare(`/accounts/${env.account}/workers/observability/telemetry/query`, {
    token: env.token,
    method: "POST",
    body: {
      queryId: `ai-spend-report-${needle}`,
      timeframe: { from: window.from, to: window.to },
      view: "events",
      limit: 100,
      parameters: {
        filters: [{ key: "$metadata.service", operation: "eq", type: "string", value: WORKER }],
        needle: { value: needle, isRegex: false, matchCase: false }
      }
    }
  });
  const events = result?.events?.events || [];
  const byHour = new Map();
  for (const event of events) {
    const at = new Date(Number(event.timestamp) || 0).toISOString().slice(11, 13);
    byHour.set(at, (byHour.get(at) || 0) + 1);
  }
  const rows = [...byHour.entries()].sort().map(([hour, count]) => ({ hour_utc: hour, events: count }));
  const sample = events.slice(0, 5).map((event) => ({
    at: new Date(Number(event.timestamp) || 0).toISOString(),
    message: String(event?.$metadata?.message || event?.source?.message || "").slice(0, 200)
  }));
  return `${events.length} event(s) matched (first 100 only).\n\n${markdownTable(rows)}\n\n${markdownTable(sample)}`;
}

export async function buildReport(env, day) {
  const window = dayWindow(day);
  const lines = [`# AI spend report for ${day} (UTC)`, ""];
  let counter = [];
  for (const query of spendQueries(window)) {
    await section(lines, query.title, async () => {
      const rows = await d1Rows(env, query);
      if (query.title.startsWith("App spend counter")) counter = rows.filter((row) => row.owner === "*ai");
      return markdownTable(rows);
    });
  }
  lines.push("## Spend counter totals by feature", "", markdownTable(totalsByFeature(counter)), "");
  await section(lines, "Worker deployments that day", async () => {
    const result = await cloudflare(`/accounts/${env.account}/workers/scripts/${WORKER}/deployments`, {
      token: env.token
    });
    const rows = (result?.deployments || [])
      .filter((deployment) => String(deployment.created_on || "").startsWith(day))
      .map((deployment) => ({
        created_on: deployment.created_on,
        source: deployment.source,
        message: deployment.annotations?.["workers/message"] || ""
      }));
    return markdownTable(rows);
  });
  await section(lines, "AI settings on the live Worker (secret values never shown)", async () => {
    const result = await cloudflare(`/accounts/${env.account}/workers/scripts/${WORKER}/settings`, {
      token: env.token
    });
    const rows = (result?.bindings || [])
      .filter(
        (binding) =>
          (binding.type === "plain_text" && AI_SETTING.test(binding.name)) ||
          (binding.type === "secret_text" && PROVIDER_SECRET.test(binding.name))
      )
      .map((binding) => ({
        name: binding.name,
        value: binding.type === "plain_text" ? binding.text : "secret, set"
      }));
    return markdownTable(rows);
  });
  await section(lines, "App translation dictionaries in R2", async () => {
    const result = await cloudflare(
      `/accounts/${env.account}/r2/buckets/${BUCKET}/objects?prefix=${encodeURIComponent("ui-translations/")}&per_page=100`,
      { token: env.token }
    );
    const rows = (Array.isArray(result) ? result : result?.objects || []).map((object) => ({
      key: object.key,
      bytes: object.size,
      last_modified: object.last_modified || object.uploaded
    }));
    return markdownTable(rows);
  });
  for (const needle of ["aiCall", "translat"]) {
    await section(lines, `Worker logs mentioning "${needle}"`, () => telemetry(env, window, needle));
  }
  return lines.join("\n");
}

async function main() {
  const env = {
    token: process.env.CLOUDFLARE_API_TOKEN,
    account: process.env.CLOUDFLARE_ACCOUNT_ID,
    database: process.env.DB_ID
  };
  if (!env.token || !env.account || !env.database)
    throw new Error("Cloudflare token, account and database are needed.");
  const day = process.env.REPORT_DAY || new Date().toISOString().slice(0, 10);
  const report = await buildReport(env, day);
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
