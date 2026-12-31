import { edgeWorkerScript } from "../../shared/fix-apply/edge.js";
import { comparableHost } from "../../shared/fix-apply/ops.js";
import {
  GOAL_METRICS,
  IMPACT_WINDOW_DAYS,
  fixImpact,
  goalProgress,
  splitTestGroups,
  splitTestResult
} from "../../shared/proof-forecast.js";
import { impactCalls } from "../../shared/callrail.js";
import { workedIfFor, workedIfResult } from "../../shared/fix-worked-if.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { callRailRows } from "../lib/callrail.js";
import { proofSearchData } from "../lib/google.js";
import { json, jsonNoStore } from "../lib/http.js";
import { ownerReportRow } from "../lib/report-data.js";
import { parseJson } from "../lib/text.js";
import { parseJsonBody, z } from "../lib/validation.js";
import { reportFixesUnlocked } from "./fix-kit.js";

/** @typedef {{ id: string, provider: string, changes_json: string | null, applied_at: string }} ApplicationRow */
/** @typedef {{ id: string, name: string, test_pages_json: string | null, control_pages_json: string | null, started_at: string, ended_at: string | null }} SplitTestRow */
/** @typedef {{ metric: string, target: number, by_date: string | null }} GoalRow */

const DAY_MS = 86_400_000;
const MAX_HISTORY_DAYS = 480;
const LOCKED = { error: "Proof and forecasts come with the Fix Pack for this report.", code: "PROOF_LOCKED" };
const PROVIDER_LABELS = { wordpress: "WordPress", shopify: "Shopify", webflow: "Webflow" };

const GoalBody = z.object({
  metric: z.enum(GOAL_METRICS),
  target: z.number().min(0).max(1e9),
  by: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional()
});

const SplitBody = z.object({
  name: z.string().trim().min(1).max(120),
  ops: z
    .array(z.object({ pageUrl: z.string().max(2048), key: z.string().max(40), value: z.string().max(20000) }))
    .min(2)
    .max(400)
});

async function context(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {string} */ reportId,
  { lockedAsData = false } = {}
) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const row = await ownerReportRow(env, reportId, access);
  if (!row?.target_host) return { response: json({ error: "Report not found." }, 404) };
  if (!(await reportFixesUnlocked(env, access, reportId)))
    return { response: lockedAsData ? jsonNoStore({ ok: true, locked: true, ...LOCKED }) : jsonNoStore(LOCKED, 402) };
  return { access, reportId, host: comparableHost(row.target_host) };
}

const isoDay = (/** @type {number} */ value) => new Date(value).toISOString().slice(0, 10);

async function applications(/** @type {Env} */ env, /** @type {string} */ ownerEmail, /** @type {string} */ host) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, provider, changes_json, applied_at FROM fix_applications
      WHERE owner_email = ? AND site_host IN (?, ?) AND applied_at IS NOT NULL AND rolled_back_at IS NULL
      ORDER BY applied_at DESC LIMIT 30`
  )
    .bind(ownerEmail, host, `www.${host}`)
    .all();
  return /** @type {ApplicationRow[]} */ (rows.results || []).map((row) => {
    const changes = parseJson(row.changes_json, []);
    const pages = [
      ...new Set((Array.isArray(changes) ? changes : []).map((change) => change?.pageUrl).filter(Boolean))
    ];
    const fields = [...new Set(changes.map((/** @type {{ key?: string }} */ change) => change?.key).filter(Boolean))];
    return {
      id: row.id,
      source: row.provider,
      label: `${PROVIDER_LABELS[/** @type {keyof typeof PROVIDER_LABELS} */ (row.provider)] || row.provider}: ${fields.join(", ") || "fixes"} on ${pages.length} page${pages.length === 1 ? "" : "s"}`,
      appliedAt: row.applied_at,
      pages,
      fields
    };
  });
}

async function splitTests(/** @type {Env} */ env, /** @type {string} */ ownerEmail, /** @type {string} */ host) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, name, test_pages_json, control_pages_json, started_at, ended_at FROM split_tests
      WHERE owner_email = ? AND site_host = ? ORDER BY created_at DESC LIMIT 20`
  )
    .bind(ownerEmail, host)
    .all();
  return /** @type {SplitTestRow[]} */ (rows.results || []).map((row) => ({
    id: row.id,
    name: row.name,
    testPages: parseJson(row.test_pages_json, []),
    controlPages: parseJson(row.control_pages_json, []),
    startedAt: row.started_at,
    endedAt: row.ended_at || null
  }));
}

async function goals(/** @type {Env} */ env, /** @type {string} */ ownerEmail, /** @type {string} */ host) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT metric, target, by_date FROM site_goals WHERE owner_email = ? AND site_host = ? ORDER BY metric`
  )
    .bind(ownerEmail, host)
    .all();
  return /** @type {GoalRow[]} */ (rows.results || []).map((row) => ({
    metric: row.metric,
    target: Number(row.target),
    by: row.by_date || ""
  }));
}

export async function getProof(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ id: string }} */ params
) {
  const loaded = await context(request, env, params.id, { lockedAsData: true });
  if (loaded.response) return loaded.response;
  const { ownerEmail } = loaded.access;
  const now = Date.now();
  const [applied, tests, siteGoals] = await Promise.all([
    applications(env, ownerEmail, loaded.host),
    splitTests(env, ownerEmail, loaded.host),
    goals(env, ownerEmail, loaded.host)
  ]);
  const starts = [...applied.map((item) => item.appliedAt), ...tests.map((item) => item.startedAt)].map(Date.parse);
  const earliest = Math.max(
    now - MAX_HISTORY_DAYS * DAY_MS,
    Math.min(now, ...starts) - (IMPACT_WINDOW_DAYS + 1) * DAY_MS
  );
  const pages = [
    ...applied.flatMap((item) => item.pages),
    ...tests.flatMap((item) => [...item.testPages, ...item.controlPages])
  ];
  const data = await proofSearchData(env, ownerEmail, loaded.host, {
    pages,
    startDate: isoDay(Math.min(earliest, now - 31 * DAY_MS)),
    endDate: isoDay(now)
  }).catch(
    () =>
      /** @type {Awaited<ReturnType<typeof proofSearchData>>} */ ({
        connected: false,
        searchConsole: false,
        hasAnalytics: false,
        daily: [],
        analytics: [],
        history: []
      })
  );
  const calls = await callRailRows(env, ownerEmail, loaded.host, isoDay(earliest)).catch(() => []);
  return jsonNoStore({
    ok: true,
    connected: Boolean(data.searchConsole),
    hasAnalytics: data.hasAnalytics,
    hasCalls: calls.length > 0,
    impact: impactCalls(fixImpact(applied, data.daily, { now }), applied, calls, loaded.host).map((row) => {
      const test = workedIfFor(applied.find((item) => item.id === row.id)?.fields || []);
      return { ...row, workedIf: { ...test, result: workedIfResult(test, row) } };
    }),
    splitTests: tests.map((test) => ({
      id: test.id,
      name: test.name,
      startedAt: test.startedAt,
      endedAt: test.endedAt,
      testPages: test.testPages.length,
      controlPages: test.controlPages.length,
      ...splitTestResult(test, data.daily, { now })
    })),
    goals: siteGoals.map((goal) =>
      goalProgress(goal, {
        history: data.searchConsole ? data.history : null,
        analytics: data.hasAnalytics ? data.analytics : null,
        now
      })
    )
  });
}

export async function saveGoal(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ id: string }} */ params
) {
  const loaded = await context(request, env, params.id);
  if (loaded.response) return loaded.response;
  const parsed = await parseJsonBody(request, GoalBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const { metric, target, by } = parsed.data;
  if (!target) {
    await env.WAITLIST_DB.prepare(`DELETE FROM site_goals WHERE owner_email = ? AND site_host = ? AND metric = ?`)
      .bind(loaded.access.ownerEmail, loaded.host, metric)
      .run();
    return jsonNoStore({ ok: true, removed: true });
  }
  await env.WAITLIST_DB.prepare(
    `INSERT INTO site_goals (owner_email, site_host, metric, target, by_date, updated_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(owner_email, site_host, metric) DO UPDATE SET target = excluded.target, by_date = excluded.by_date,
      updated_at = excluded.updated_at`
  )
    .bind(loaded.access.ownerEmail, loaded.host, metric, target, by || null, new Date().toISOString())
    .run();
  return jsonNoStore({ ok: true });
}

export async function startSplitTest(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ id: string }} */ params
) {
  const loaded = await context(request, env, params.id);
  if (loaded.response) return loaded.response;
  const parsed = await parseJsonBody(request, SplitBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const ops = parsed.data.ops.filter((op) => comparableHost(op.pageUrl) === loaded.host);
  const id = crypto.randomUUID();
  const groups = splitTestGroups(
    ops.map((op) => op.pageUrl),
    id
  );
  if (!groups.control.length)
    return jsonNoStore({ error: "A split test needs at least two pages on this site.", code: "SPLIT_TOO_SMALL" }, 400);
  const testKeys = new Set(groups.test);
  const testOps = ops.filter((op) => testKeys.has(op.pageUrl));
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO split_tests (id, owner_email, site_host, report_id, name, test_pages_json, control_pages_json, ops_json,
      started_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      loaded.access.ownerEmail,
      loaded.host,
      loaded.reportId,
      parsed.data.name,
      JSON.stringify(groups.test),
      JSON.stringify(groups.control),
      JSON.stringify(testOps),
      now,
      now
    )
    .run();
  return jsonNoStore(
    {
      ok: true,
      splitTest: { id, name: parsed.data.name, startedAt: now, testPages: groups.test, controlPages: groups.control },
      script: edgeWorkerScript(testOps, { siteHost: loaded.host, generatedAt: now.slice(0, 10) })
    },
    201
  );
}

export async function endSplitTest(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ id: string, testId?: string }} */ params
) {
  const loaded = await context(request, env, params.id);
  if (loaded.response) return loaded.response;
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE split_tests SET ended_at = ? WHERE id = ? AND owner_email = ? AND site_host = ? AND ended_at IS NULL`
  )
    .bind(new Date().toISOString(), String(params.testId || ""), loaded.access.ownerEmail, loaded.host)
    .run();
  if (!result.meta?.changes) return jsonNoStore({ error: "Split test not found or already ended." }, 404);
  return jsonNoStore({ ok: true });
}
