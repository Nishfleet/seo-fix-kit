import { promptKeyOf, tagPrompt, tagPrompts } from "../../shared/ai-prompt-tags.js";
import { applyIgnoredIssues } from "../../shared/ignored-issues.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { profilePerformanceRow } from "../../shared/gbp-performance.js";
import { localSnapshotRows } from "../../shared/local-depth.js";
import { reviewThemeRows } from "../../shared/review-themes.js";
import { deriveRepairQueueItems } from "../../shared/repair-queue.js";
import { CRAWLER_HITS_KEEP_DAYS, RUM_KEEP_DAYS } from "../../shared/real-visitors.js";
import { CLARITY_KEEP_DAYS } from "../../shared/clarity.js";
import { cleanText } from "../../shared/text.js";
import { placeName, splitRankMarket } from "../../shared/rank-market.js";
import { aiTrafficRows } from "./ai-traffic.js";
import { ignoreRulesFor } from "./ignored-issues.js";
import { rankPlaceNames } from "./rank-place-names.js";
import { rankTagIndex, rankTagsFor } from "./rank-tag-index.js";
import { hydrateReportRow } from "./report-data.js";
import { openJson, secretBoxConfigured } from "./secret-box.js";
import { sha256Hex } from "./security.js";
import { parseJson } from "./text.js";
import { safeFetch } from "../../shared/url-safety.js";
import { founderOwnersSql } from "./founder-access.js";

export const BIGQUERY_SCOPE = "https://www.googleapis.com/auth/bigquery";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://bigquery.googleapis.com/bigquery/v2";
const OFFERS = ["proof_monitoring", "agency_workspace"];
const OFFER_LIST = OFFERS.map((key) => `'${key}'`).join(", ");
const PLAN_SQL = (
  founders
) => `((b.access_mode = 'founder-override' AND b.owner_email IN ${founders}) OR EXISTS (SELECT 1 FROM offer_entitlements e WHERE e.owner_email =
  b.owner_email AND e.offer_key IN (${OFFER_LIST}) AND e.status = 'active' AND e.revoked_at IS NULL))`;
const DAY_MS = 86_400_000;
const RETRY_MS = 3 * 3_600_000;
const EXPORTS_PER_TICK = 3;
export const REPORTS_PER_RUN = 10;
export const ROWS_PER_RUN = 1000;
const LOCAL_PER_RUN = 100;
const AI_TRAFFIC_REFRESH_DAYS = 3;
const INSERT_CHUNK = 500;
const ROLE_HINT = " Give the service account the BigQuery Data Editor and BigQuery Job User roles on this project.";

export class BigQueryError extends Error {}

const field = (name, type, mode = "NULLABLE") => ({ name, type, mode });
export const BIGQUERY_TABLES = {
  audits: {
    partitionBy: "audited_at",
    fields: [
      field("report_id", "STRING", "REQUIRED"),
      field("host", "STRING", "REQUIRED"),
      field("audited_at", "TIMESTAMP", "REQUIRED"),
      field("score", "INTEGER"),
      field("critical", "INTEGER"),
      field("warnings", "INTEGER"),
      field("notices", "INTEGER"),
      field("pages_scanned", "INTEGER")
    ]
  },
  issues: {
    partitionBy: "audited_at",
    fields: [
      field("report_id", "STRING", "REQUIRED"),
      field("host", "STRING", "REQUIRED"),
      field("audited_at", "TIMESTAMP", "REQUIRED"),
      field("issue", "STRING"),
      field("severity", "STRING"),
      field("page", "STRING"),
      field("fix", "STRING"),
      field("status", "STRING")
    ]
  },
  ranks: {
    partitionBy: "checked_at",
    fields: [
      field("host", "STRING", "REQUIRED"),
      field("keyword", "STRING", "REQUIRED"),
      field("checked_at", "TIMESTAMP", "REQUIRED"),
      field("position", "INTEGER"),
      field("url", "STRING"),
      field("engine", "STRING"),
      field("location", "STRING"),
      field("market", "STRING"),
      field("device", "STRING"),
      field("place", "STRING"),
      field("place_code", "INTEGER"),
      field("tags", "STRING")
    ]
  },
  local: {
    partitionBy: "checked_at",
    fields: [
      field("host", "STRING", "REQUIRED"),
      field("checked_at", "TIMESTAMP", "REQUIRED"),
      field("keyword", "STRING"),
      field("points", "INTEGER"),
      field("top_three", "INTEGER"),
      field("top_three_share", "FLOAT"),
      field("average_rank", "FLOAT"),
      field("reviews", "INTEGER")
    ]
  },
  business_profile: {
    partitionBy: "checked_at",
    fields: [
      field("host", "STRING", "REQUIRED"),
      field("checked_at", "TIMESTAMP", "REQUIRED"),
      field("through", "DATE"),
      field("days", "INTEGER"),
      field("views", "INTEGER"),
      field("calls", "INTEGER"),
      field("website_clicks", "INTEGER"),
      field("directions", "INTEGER"),
      field("messages", "INTEGER"),
      field("bookings", "INTEGER")
    ]
  },
  review_themes: {
    partitionBy: "checked_at",
    fields: [
      field("host", "STRING", "REQUIRED"),
      field("checked_at", "TIMESTAMP", "REQUIRED"),
      field("theme", "STRING", "REQUIRED"),
      field("reviews", "INTEGER"),
      field("mentions", "INTEGER"),
      field("praise", "FLOAT"),
      field("complaints", "FLOAT"),
      field("rivals_praise", "FLOAT"),
      field("rivals_complaints", "FLOAT")
    ]
  },
  ai_visibility: {
    partitionBy: "checked_at",
    fields: [
      field("host", "STRING", "REQUIRED"),
      field("checked_at", "TIMESTAMP", "REQUIRED"),
      field("engine", "STRING"),
      field("model", "STRING"),
      field("prompt", "STRING"),
      field("mentioned", "BOOLEAN"),
      field("cited", "BOOLEAN"),
      field("position", "INTEGER"),
      field("branded", "BOOLEAN"),
      field("intent", "STRING"),
      field("sentiment", "STRING"),
      field("negative_aspects", "STRING", "REPEATED"),
      field("positive_aspects", "STRING", "REPEATED"),
      field("market", "STRING")
    ]
  },
  ai_traffic: {
    partitionBy: "day",
    fields: [
      field("day", "DATE", "REQUIRED"),
      field("host", "STRING", "REQUIRED"),
      field("engine", "STRING", "REQUIRED"),
      field("sessions", "INTEGER"),
      field("crawls", "INTEGER"),
      field("ai_impressions", "INTEGER"),
      field("ai_clicks", "INTEGER"),
      field("exported_at", "TIMESTAMP"),
      field("ai_estimated", "BOOLEAN"),
      field("clarity_sessions", "INTEGER")
    ]
  }
};

const newest = (column) =>
  `ARRAY_AGG(${column} IGNORE NULLS ORDER BY exported_at DESC LIMIT 1)[SAFE_OFFSET(0)] AS ${column}`;

export const BIGQUERY_VIEWS = {
  ai_traffic_latest: ({ projectId, datasetId }) =>
    `SELECT day, host, engine, ${["sessions", "crawls", "ai_impressions", "ai_clicks", "ai_estimated", "clarity_sessions"].map(newest).join(", ")},
      MAX(exported_at) AS exported_at FROM \`${projectId}.${datasetId}.ai_traffic\` GROUP BY day, host, engine`
};

export const AI_TRAFFIC_KEEP_DAYS = Object.freeze({
  sessions: RUM_KEEP_DAYS,
  crawls: CRAWLER_HITS_KEEP_DAYS,
  clarity_sessions: CLARITY_KEEP_DAYS
});

export function keptTrafficRow(row, now) {
  const kept = { ...row };
  for (const [column, days] of Object.entries(AI_TRAFFIC_KEEP_DAYS))
    if (row.day < new Date(now - days * DAY_MS).toISOString().slice(0, 10)) kept[column] = null;
  return kept;
}

export const sealContext = (ownerEmail) => `bigquery:${ownerEmail}`;

export function parseServiceAccountKey(input) {
  let key = input;
  if (typeof input === "string") {
    try {
      key = JSON.parse(input);
    } catch {
      return { error: "Paste the whole JSON key file, from the first { to the last }." };
    }
  }
  if (!key || typeof key !== "object" || key.type !== "service_account")
    return { error: "That isn't a service account key. Create a JSON key for a service account in Google Cloud." };
  const clientEmail = String(key.client_email || "").trim();
  const privateKey = String(key.private_key || "");
  if (!/^[^@\s]+@[a-z0-9.-]+\.gserviceaccount\.com$/i.test(clientEmail) || !/BEGIN PRIVATE KEY/.test(privateKey))
    return { error: "That key is missing its client_email or private_key. Download a fresh JSON key." };
  return {
    key: {
      clientEmail,
      privateKey,
      privateKeyId: cleanText(key.private_key_id, 100),
      projectId: cleanText(key.project_id, 100)
    }
  };
}

export function cleanDestination(input = {}, fallbackProject = "") {
  const projectId = cleanText(input.projectId || fallbackProject, 100).toLowerCase();
  const datasetId = cleanText(input.datasetId, 1024);
  const location = cleanText(input.location || "US", 40);
  if (!/^([a-z0-9.-]+:)?[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId))
    return { error: "Enter the Google Cloud project ID, like my-project-123." };
  if (!/^[A-Za-z0-9_]{1,1024}$/.test(datasetId))
    return { error: "Enter a dataset ID using letters, numbers and underscores, like seo_fix_kit." };
  if (!/^[A-Za-z0-9-]{2,40}$/.test(location))
    return { error: "Enter a BigQuery location, like US, EU or us-central1." };
  return { destination: { projectId, datasetId, location } };
}

const encoder = new TextEncoder();

function base64Url(bytes) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const jsonPart = (value) => base64Url(encoder.encode(JSON.stringify(value)));

function pemToDer(pem) {
  const body = String(pem)
    .replace(/-----[A-Z ]+-----/g, "")
    .replace(/\\n/g, "")
    .replace(/\s+/g, "");
  return Uint8Array.from(atob(body), (character) => character.charCodeAt(0));
}

export async function signServiceAccountJwt(key, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const header = { alg: "RS256", typ: "JWT", ...(key.privateKeyId ? { kid: key.privateKeyId } : {}) };
  const claims = { iss: key.clientEmail, scope: BIGQUERY_SCOPE, aud: GOOGLE_TOKEN_URL, iat, exp: iat + 3600 };
  const input = `${jsonPart(header)}.${jsonPart(claims)}`;
  const signingKey = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(key.privateKey),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", signingKey, encoder.encode(input));
  return `${input}.${base64Url(signature)}`;
}

export async function mintAccessToken(key, fetcher = safeFetch, now = Date.now()) {
  let assertion;
  try {
    assertion = await signServiceAccountJwt(key, now);
  } catch {
    throw new BigQueryError("The private key in that file can't be read. Download a fresh JSON key.");
  }
  const response = await fetcher(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
    signal: AbortSignal.timeout(15_000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.access_token)
    throw new BigQueryError(
      cleanText(
        `Google refused the key: ${payload.error_description || payload.error || `answered ${response.status}`}`
      )
    );
  return payload.access_token;
}

export function bigQueryClient(token, fetcher = safeFetch) {
  return async (method, path, body) => {
    const response = await fetcher(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(25_000)
    });
    return { status: response.status, payload: await response.json().catch(() => ({})) };
  };
}

function googleError(action, { status, payload }) {
  const message = payload?.error?.message || `BigQuery answered ${status}`;
  return new BigQueryError(cleanText(`${action}: ${message}${status === 403 ? ROLE_HINT : ""}`, 400));
}

const datasetPath = ({ projectId, datasetId }) =>
  `/projects/${encodeURIComponent(projectId)}/datasets/${encodeURIComponent(datasetId)}`;

export function tableResource(destination, tableId) {
  const spec = BIGQUERY_TABLES[tableId];
  return {
    tableReference: { projectId: destination.projectId, datasetId: destination.datasetId, tableId },
    description: `SEO Fix Kit ${tableId.replace("_", " ")}`,
    schema: { fields: spec.fields },
    timePartitioning: { type: "DAY", field: spec.partitionBy }
  };
}

const GROWN_TABLES = new Set(["ai_visibility", "ranks", "ai_traffic"]);

export async function ensureSchema(call, destination) {
  const dataset = await call("GET", datasetPath(destination));
  if (dataset.status === 404) {
    const made = await call("POST", `/projects/${encodeURIComponent(destination.projectId)}/datasets`, {
      datasetReference: { projectId: destination.projectId, datasetId: destination.datasetId },
      location: destination.location
    });
    if (made.status >= 300 && made.status !== 409) throw googleError("Creating the dataset", made);
  } else if (dataset.status >= 300) throw googleError("Opening the dataset", dataset);
  for (const tableId of Object.keys(BIGQUERY_TABLES)) {
    const resource = tableResource(destination, tableId);
    const made = await call("POST", `${datasetPath(destination)}/tables`, resource);
    if (made.status === 409 && GROWN_TABLES.has(tableId)) {
      const patched = await call("PATCH", `${datasetPath(destination)}/tables/${tableId}`, { schema: resource.schema });
      if (patched.status >= 300) throw googleError(`Adding columns to the ${tableId} table`, patched);
    } else if (made.status >= 300 && made.status !== 409) throw googleError(`Creating the ${tableId} table`, made);
  }
  for (const [tableId, query] of Object.entries(BIGQUERY_VIEWS)) {
    const view = { query: query(destination), useLegacySql: false };
    const made = await call("POST", `${datasetPath(destination)}/tables`, {
      tableReference: { projectId: destination.projectId, datasetId: destination.datasetId, tableId },
      description: `SEO Fix Kit ${tableId.replaceAll("_", " ")}`,
      view
    });
    if (made.status === 409) {
      const patched = await call("PATCH", `${datasetPath(destination)}/tables/${tableId}`, { view });
      if (patched.status >= 300) throw googleError(`Updating the ${tableId} view`, patched);
    } else if (made.status >= 300) throw googleError(`Creating the ${tableId} view`, made);
  }
}

export function nextBatch(rows, key, limit) {
  const last = rows.at(-1);
  return { rows, cursor: last ? `${last[key]}#${last._rowid}` : null, more: rows.length >= limit };
}

/** @param {unknown} cursor */
export function cursorParts(cursor) {
  const [at = "", id] = String(cursor || "").split("#");
  return [at, at, id === undefined ? Number.MAX_SAFE_INTEGER : Number(id) || 0];
}

export function hostVariants(host) {
  const bare = String(host || "")
    .toLowerCase()
    .replace(/^www\./, "");
  if (!bare) return [];
  return [...new Set([bare, `www.${bare}`, registrableDomain(bare) || bare])];
}

const toInt = (value) => (value === null || value === undefined || value === "" ? null : Math.round(Number(value)));

export function auditRow(row) {
  const summary = parseJson(row.summary_json, {});
  return {
    report_id: row.id,
    host: row.target_host,
    audited_at: row.created_at,
    score: toInt(row.score),
    critical: toInt(summary.critical),
    warnings: toInt(summary.warnings),
    notices: toInt(summary.notices),
    pages_scanned: toInt(summary.pagesScanned)
  };
}

export function issueRows(row, report) {
  return deriveRepairQueueItems(report).map((item) => ({
    report_id: row.id,
    host: row.target_host,
    audited_at: row.created_at,
    issue: cleanText(item.title, 1000),
    severity: item.severity || "",
    page: item.pageUrl || "",
    fix: cleanText(item.fix, 4000),
    status: item.status || ""
  }));
}

export function rankRow(row, placeNames = new Map(), tagIndex = new Map()) {
  const { market, device, engine, placeCode } = splitRankMarket(row.market);
  return {
    host: row.site_domain,
    keyword: row.keyword,
    checked_at: row.checked_at,
    position: toInt(row.position) || null,
    url: row.url || null,
    engine,
    location: row.market || null,
    market: market || null,
    device,
    place: placeName(placeCode, placeNames),
    place_code: placeCode || null,
    tags: rankTagsFor(tagIndex, row.site_domain, row).join(", ") || null
  };
}

function siteTagger(row) {
  const brand = { ...parseJson(row.brand_json, {}), host: row.target_host };
  const tagged = new Map(
    tagPrompts(parseJson(row.prompts_json, []), brand).map((prompt) => [promptKeyOf(prompt.text || ""), prompt])
  );
  return (text) => tagged.get(promptKeyOf(String(text || ""))) || tagPrompt(String(text || ""), brand);
}

const ownAspects = (aspects, polarity) => [
  ...new Set(
    (Array.isArray(aspects) ? aspects : [])
      .filter((item) => !item?.who && item?.polarity === polarity && item.aspect)
      .map((item) => item.aspect)
  )
];

export function localRows(row) {
  return localSnapshotRows({
    site: row.site,
    checkedAt: row.checked_at,
    profile: parseJson(row.profile_json, null),
    grid: parseJson(row.grid_json, null)
  }).map(({ site, ...rest }) => ({ host: site, ...rest }));
}

export function businessProfileRows(row) {
  const found = profilePerformanceRow({
    site: row.site,
    checkedAt: row.checked_at,
    profile: parseJson(row.profile_json, null)
  });
  if (!found) return [];
  const { site, ...rest } = found;
  return [{ host: site, ...rest }];
}

export function reviewThemeTableRows(row) {
  return reviewThemeRows({
    site: row.site,
    checkedAt: row.checked_at,
    result: parseJson(row.result_json, null)
  }).map(({ site, ...rest }) => ({ host: site, ...rest }));
}

export function aiVisibilityRow(row, tagger = siteTagger(row)) {
  const tags = tagger(row.prompt);
  const analysis = parseJson(row.analysis_json, {});
  return {
    host: row.target_host,
    checked_at: row.created_at,
    engine: row.provider,
    model: row.model || null,
    prompt: row.prompt,
    mentioned: Boolean(row.mentioned),
    cited: Boolean(row.cited),
    position: toInt(row.position),
    branded: typeof tags.branded === "boolean" ? tags.branded : null,
    intent: tags.intent || null,
    sentiment: row.sentiment || null,
    negative_aspects: ownAspects(analysis.aspects, "negative"),
    positive_aspects: ownAspects(analysis.aspects, "positive"),
    market: row.market || null
  };
}

const inClause = (values) => values.map(() => "?").join(", ");

const dayAfter = (day) => (day ? new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10) : "");

async function aiTrafficFrom(db, owner, hosts, cursors, now) {
  const cursor = cursors.ai_traffic || "";
  if (!cursor || cursors.ai_traffic_pass) return dayAfter(cursor);
  const since = (table, column) =>
    db
      .prepare(
        `SELECT MIN(day) AS day FROM ${table} WHERE owner_email = ? AND ${column} > ?${
          hosts.length ? ` AND target_host IN (${inClause(hosts)})` : ""
        }`
      )
      .bind(owner, cursors.ai_traffic_at || "", ...hosts)
      .first();
  const [imported, cleared] = await Promise.all([
    since("gsc_ai_history", "imported_at"),
    since("gsc_ai_cleared", "cleared_at").catch(() => null)
  ]);
  const changed = { day: [imported?.day, cleared?.day].filter(Boolean).sort()[0] };
  const refresh = new Date(now - AI_TRAFFIC_REFRESH_DAYS * DAY_MS).toISOString().slice(0, 10);
  return [dayAfter(cursor), refresh, changed?.day].filter(Boolean).sort()[0];
}

export async function collectRows(env, connection, cursors = {}, now = Date.now()) {
  const db = env.WAITLIST_DB;
  const owner = connection.owner_email;
  const hosts = hostVariants(connection.target_host);
  const hostSql = (column) => (hosts.length ? ` AND ${column} IN (${inClause(hosts)})` : "");
  const audits = await db
    .prepare(
      `SELECT rowid AS _rowid, id, target_host, score, summary_json, report_json, created_at FROM audit_reports WHERE
        owner_email = ? AND (created_at > ? OR (created_at = ? AND rowid > ?))${hostSql("target_host")}
        ORDER BY created_at ASC, rowid ASC LIMIT ?`
    )
    .bind(owner, ...cursorParts(cursors.audits), ...hosts, REPORTS_PER_RUN)
    .all();
  const ranks = await db
    .prepare(
      `SELECT rowid AS _rowid, site_domain, keyword, market, checked_at, position, url FROM serp_snapshots WHERE
        owner_email = ? AND (checked_at > ? OR (checked_at = ? AND rowid > ?))${hostSql("site_domain")}
        ORDER BY checked_at ASC, rowid ASC LIMIT ?`
    )
    .bind(owner, ...cursorParts(cursors.ranks), ...hosts, ROWS_PER_RUN)
    .all();
  const answers = await db
    .prepare(
      `SELECT x.rowid AS _rowid, s.id AS site_id, s.target_host, s.brand_json, s.prompts_json, x.provider, x.model,
        x.prompt, x.mentioned, x.cited, x.position, x.sentiment, x.analysis_json, x.market, x.created_at FROM ai_visibility_samples x JOIN ai_visibility_sites s ON s.id = x.site_id WHERE s.owner_email = ?
        AND (x.created_at > ? OR (x.created_at = ? AND x.rowid > ?)) AND x.error IS NULL${hostSql("s.target_host")}
        ORDER BY x.created_at ASC, x.rowid ASC LIMIT ?`
    )
    .bind(owner, ...cursorParts(cursors.ai_visibility), ...hosts, ROWS_PER_RUN)
    .all();
  const local = await db
    .prepare(
      `SELECT rowid AS _rowid, site, checked_at, profile_json, grid_json FROM local_snapshots WHERE owner_email = ?
        AND (checked_at > ? OR (checked_at = ? AND rowid > ?))${hostSql("site")} ORDER BY checked_at ASC, rowid ASC LIMIT ?`
    )
    .bind(owner, ...cursorParts(cursors.local), ...hosts, LOCAL_PER_RUN)
    .all();
  const auditBatch = nextBatch(audits.results || [], "created_at", REPORTS_PER_RUN);
  const rankBatch = nextBatch(ranks.results || [], "checked_at", ROWS_PER_RUN);
  const aiBatch = nextBatch(answers.results || [], "created_at", ROWS_PER_RUN);
  const themes = await db
    .prepare(
      `SELECT rowid AS _rowid, site, checked_at, result_json FROM review_themes WHERE owner_email = ?
        AND (checked_at > ? OR (checked_at = ? AND rowid > ?))${hostSql("site")} ORDER BY checked_at ASC, rowid ASC LIMIT ?`
    )
    .bind(owner, ...cursorParts(cursors.review_themes), ...hosts, LOCAL_PER_RUN)
    .all();
  const trafficPass = cursors.ai_traffic_pass || new Date(now).toISOString();
  const traffic = await aiTrafficRows(env, owner, {
    hosts,
    from: await aiTrafficFrom(db, owner, hosts, cursors, now),
    cleared: true,
    to: new Date(now - DAY_MS).toISOString().slice(0, 10)
  });
  const localBatch = nextBatch(local.results || [], "checked_at", LOCAL_PER_RUN);
  const themeBatch = nextBatch(themes.results || [], "checked_at", LOCAL_PER_RUN);
  const placeNames = await rankPlaceNames(env, owner, rankBatch.rows);
  const tagIndex = await rankTagIndex(
    env,
    owner,
    rankBatch.rows.map((row) => row.site_domain)
  );
  const rulesByHost = new Map();
  const taggers = new Map();
  const issues = [];
  for (const row of auditBatch.rows) {
    if (!rulesByHost.has(row.target_host))
      rulesByHost.set(row.target_host, await ignoreRulesFor(env, owner, row.target_host));
    const hydrated = await hydrateReportRow(env, { ...row }).catch(() => null);
    const report = parseJson(hydrated?.report_json, null);
    if (report) issues.push(...issueRows(row, applyIgnoredIssues(report, rulesByHost.get(row.target_host))));
  }
  return {
    tables: {
      audits: auditBatch.rows.map(auditRow),
      issues,
      ranks: rankBatch.rows.map((row) => rankRow(row, placeNames, tagIndex)),
      ai_visibility: aiBatch.rows.map((row) => {
        if (!taggers.has(row.site_id)) taggers.set(row.site_id, siteTagger(row));
        return aiVisibilityRow(row, taggers.get(row.site_id));
      }),
      local: localBatch.rows.flatMap(localRows),
      business_profile: localBatch.rows.flatMap(businessProfileRows),
      review_themes: themeBatch.rows.flatMap(reviewThemeTableRows),
      ai_traffic: traffic.rows.map((row) => ({ ...keptTrafficRow(row, now), exported_at: new Date(now).toISOString() }))
    },
    cursors: {
      audits: auditBatch.cursor || cursors.audits || "",
      ranks: rankBatch.cursor || cursors.ranks || "",
      ai_visibility: aiBatch.cursor || cursors.ai_visibility || "",
      local: localBatch.cursor || cursors.local || "",
      review_themes: themeBatch.cursor || cursors.review_themes || "",
      ai_traffic: traffic.rows.at(-1)?.day || cursors.ai_traffic || "",
      ai_traffic_at: traffic.truncated ? cursors.ai_traffic_at || "" : trafficPass,
      ai_traffic_pass: traffic.truncated ? trafficPass : ""
    },
    more: auditBatch.more || rankBatch.more || aiBatch.more || localBatch.more || themeBatch.more || traffic.truncated
  };
}

const INSERT_KEYS = {
  audits: ["report_id"],
  issues: ["report_id", "issue", "page"],
  ranks: ["host", "keyword", "location", "checked_at"],
  ai_visibility: ["host", "engine", "prompt", "checked_at"],
  local: ["host", "keyword", "checked_at"],
  business_profile: ["host", "checked_at"],
  review_themes: ["host", "checked_at", "theme"],
  ai_traffic: ["host", "day", "engine", "exported_at"]
};

export async function insertRequests(destination, tableId, rows) {
  const requests = [];
  for (let start = 0; start < rows.length; start += INSERT_CHUNK) {
    const chunk = rows.slice(start, start + INSERT_CHUNK);
    requests.push({
      path: `${datasetPath(destination)}/tables/${tableId}/insertAll`,
      body: {
        ignoreUnknownValues: true,
        rows: await Promise.all(
          chunk.map(async (json) => ({
            insertId: (await sha256Hex(`${tableId}|${INSERT_KEYS[tableId].map((key) => json[key]).join("|")}`)).slice(
              0,
              40
            ),
            json
          }))
        )
      }
    });
  }
  return requests;
}

async function sendRows(call, destination, tableId, rows) {
  for (const request of await insertRequests(destination, tableId, rows)) {
    const answer = await call("POST", request.path, request.body);
    if (answer.status >= 300) throw googleError(`Sending ${tableId.replace("_", " ")}`, answer);
    const failed = answer.payload?.insertErrors || [];
    if (failed.length)
      throw new BigQueryError(
        cleanText(
          `BigQuery turned down ${failed.length} ${tableId.replace("_", " ")} rows: ${failed[0]?.errors?.[0]?.message || "unknown reason"}`,
          400
        )
      );
  }
}

export function destinationOf(row) {
  return { projectId: row.project_id, datasetId: row.dataset_id, location: row.location };
}

export async function exportConnection(env, row, { fetcher = safeFetch, now = Date.now() } = {}) {
  let key;
  try {
    key = await openJson(env, row.key_sealed, sealContext(row.owner_email));
  } catch {
    throw new BigQueryError("Reconnect BigQuery. The saved key can't be read.");
  }
  const call = bigQueryClient(await mintAccessToken(key, fetcher, now), fetcher);
  const destination = destinationOf(row);
  await ensureSchema(call, destination);
  const collected = await collectRows(env, row, parseJson(row.cursors_json, {}), now);
  let sent = 0;
  for (const [tableId, rows] of Object.entries(collected.tables)) {
    if (!rows.length) continue;
    await sendRows(call, destination, tableId, rows);
    sent += rows.length;
  }
  return { rows: sent, cursors: collected.cursors, more: collected.more };
}

export async function runExport(env, row, options = {}) {
  const now = options.now || Date.now();
  const at = new Date(now).toISOString();
  try {
    const result = await exportConnection(env, row, { ...options, now });
    await env.WAITLIST_DB.prepare(
      `UPDATE bigquery_exports SET cursors_json = ?, last_export_at = ?, last_rows = ?, last_error = NULL,
        next_export_at = ?, updated_at = ? WHERE owner_email = ?`
    )
      .bind(
        JSON.stringify(result.cursors),
        at,
        result.rows,
        new Date(result.more ? now : now + DAY_MS).toISOString(),
        at,
        row.owner_email
      )
      .run();
    return { ok: true, rows: result.rows, more: result.more };
  } catch (error) {
    const message =
      error instanceof BigQueryError ? error.message : "BigQuery didn't answer. We'll try again in a few hours.";
    if (!(error instanceof BigQueryError)) console.error("BigQuery export failed", error?.name || "error");
    await env.WAITLIST_DB.prepare(
      `UPDATE bigquery_exports SET last_error = ?, next_export_at = ?, updated_at = ? WHERE owner_email = ?`
    )
      .bind(message, new Date(now + RETRY_MS).toISOString(), at, row.owner_email)
      .run();
    return { ok: false, error: message };
  }
}

export async function bigQueryIncluded(env, access) {
  if (access.accessMode === "founder-override") return true;
  if (!access.ownerEmail) return false;
  const row = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS included FROM offer_entitlements WHERE owner_email = ? AND offer_key IN (${OFFER_LIST}) AND status =
      'active' AND revoked_at IS NULL LIMIT 1`
  )
    .bind(access.ownerEmail)
    .first();
  return Boolean(row);
}

export async function runBigQueryExports(env, options = {}) {
  if (!secretBoxConfigured(env)) return { exported: 0 };
  const now = options.now || Date.now();
  const founders = await founderOwnersSql(env, "bigquery_exports");
  const due = await env.WAITLIST_DB.prepare(
    `SELECT b.* FROM bigquery_exports b WHERE b.next_export_at <= ? AND ${PLAN_SQL(founders)} ORDER BY b.next_export_at ASC
      LIMIT ?`
  )
    .bind(new Date(now).toISOString(), EXPORTS_PER_TICK)
    .all();
  let exported = 0;
  for (const row of due.results || []) {
    if ((await runExport(env, row, { ...options, now })).ok) exported += 1;
  }
  return { exported };
}
