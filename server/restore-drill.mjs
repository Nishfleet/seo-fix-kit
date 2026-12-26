import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

export const BACKUP_PREFIX = "d1/";
export const DEFAULT_MAX_AGE_HOURS = 36;
export const MIGRATION_LAG_LIMIT = 5;
export const IMPORT_POLL_LIMIT = 60;
export const COUNT_BATCH = 40;

/** @param {{ accountId: string, token: string, fetcher?: typeof fetch }} options */
export function cloudflareApi({ accountId, token, fetcher = fetch }) {
  const base = `https://api.cloudflare.com/client/v4/accounts/${accountId}`;
  const call = async (path, init = {}) => {
    const response = await fetcher(`${base}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) }
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || body?.success === false) {
      const reason = body?.errors?.map((error) => error.message).join("; ") || `HTTP ${response.status}`;
      throw new Error(`${init.method || "GET"} ${path.split("?")[0]}: ${reason}`);
    }
    return body;
  };
  return {
    async listBackups(bucket) {
      const objects = [];
      let cursor = "";
      do {
        const query = new URLSearchParams({ prefix: BACKUP_PREFIX, per_page: "1000", ...(cursor ? { cursor } : {}) });
        const body = await call(`/r2/buckets/${bucket}/objects?${query}`);
        objects.push(...(body.result || []));
        cursor = body.result_info?.is_truncated ? body.result_info.cursor : "";
      } while (cursor);
      return objects;
    },
    async downloadBackup(bucket, key) {
      const response = await fetcher(`${base}/r2/buckets/${bucket}/objects/${encodeURIComponent(key)}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!response.ok) throw new Error(`GET backup ${key}: HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    },
    async createDatabase(name) {
      const body = await call("/d1/database", { method: "POST", body: JSON.stringify({ name }) });
      return body.result.uuid;
    },
    async deleteDatabase(id) {
      await call(`/d1/database/${id}`, { method: "DELETE" });
    },
    async query(id, sql) {
      const body = await call(`/d1/database/${id}/query`, { method: "POST", body: JSON.stringify({ sql }) });
      return body.result?.[0]?.results || [];
    },
    async importStep(id, payload) {
      const body = await call(`/d1/database/${id}/import`, { method: "POST", body: JSON.stringify(payload) });
      return body.result || {};
    },
    async upload(url, dump) {
      const response = await fetcher(url, { method: "PUT", body: dump });
      if (!response.ok) throw new Error(`upload: HTTP ${response.status}`);
      return String(response.headers.get("etag") || "").replaceAll('"', "");
    }
  };
}

/** @param {Array<{ key: string, last_modified: string }>} objects
 * @returns {{ key: string, last_modified: string } | null} */
export function newestBackup(objects) {
  return (
    objects
      .filter((object) => object.key.startsWith(BACKUP_PREFIX) && object.key.endsWith(".sql"))
      .map((object) => ({ ...object, last_modified: object.last_modified || object.uploaded || "" }))
      .sort((a, b) => String(b.last_modified).localeCompare(String(a.last_modified)))[0] || null
  );
}

/** @param {string} sql
 * @returns {Map<string, number>} rows each table has in the dump */
export function dumpRowCounts(sql) {
  const counts = new Map();
  const tokens = /'[^']*'|"[^"]*"|--[^\n]*|\/\*[\s\S]*?\*\/|;/g;
  const read = (start, end) => {
    const statement = sql.slice(start, Math.min(end, start + 2000)).replace(/^(\s|--[^\n]*|\/\*[\s\S]*?\*\/)+/, "");
    const [, verb, name] = /^(CREATE TABLE(?: IF NOT EXISTS)?|INSERT INTO)\s+["`[]?(\w+)/i.exec(statement) || [];
    if (!name || /^(sqlite_|_cf_)/i.test(name)) return;
    counts.set(name, (counts.get(name) || 0) + (verb.toUpperCase() === "INSERT INTO" ? 1 : 0));
  };
  let start = 0;
  for (let token = tokens.exec(sql); token; token = tokens.exec(sql)) {
    if (token[0] !== ";") continue;
    read(start, token.index);
    start = tokens.lastIndex;
  }
  read(start, sql.length);
  return counts;
}

/** @param {ReturnType<typeof cloudflareApi>} api
 * @param {string} id
 * @param {Map<string, number>} expected
 * @returns {Promise<string[]>} tables whose restored row count differs */
async function tablesThatDiffer(api, id, expected) {
  const tables = [...expected.keys()];
  const differing = [];
  for (let from = 0; from < tables.length; from += COUNT_BATCH) {
    const batch = tables.slice(from, from + COUNT_BATCH);
    const [restored = {}] = await api.query(
      id,
      `SELECT ${batch.map((table) => `(SELECT COUNT(*) FROM "${table}") AS "${table}"`).join(", ")}`
    );
    differing.push(...batch.filter((table) => Number(restored[table]) !== expected.get(table)));
  }
  return differing;
}

/** @param {ReturnType<typeof cloudflareApi>} api
 * @param {string} id
 * @param {Buffer} dump
 * @param {{ wait?: (ms: number) => Promise<void> }} [options] */
export async function importDump(api, id, dump, { wait = (ms) => new Promise((done) => setTimeout(done, ms)) } = {}) {
  const etag = createHash("md5").update(dump).digest("hex");
  const init = await api.importStep(id, { action: "init", etag });
  if (!init.upload_url || !init.filename) throw new Error("import: Cloudflare gave no upload link");
  const uploaded = await api.upload(init.upload_url, dump);
  if (uploaded !== etag) throw new Error("import: the uploaded file's checksum doesn't match the backup");
  const ingest = await api.importStep(id, { action: "ingest", etag, filename: init.filename });
  let bookmark = ingest.at_bookmark;
  for (let attempt = 0; attempt < IMPORT_POLL_LIMIT; attempt += 1) {
    const poll = await api.importStep(id, { action: "poll", current_bookmark: bookmark });
    if (poll.success || poll.status === "complete") return;
    if (poll.error && poll.error !== "Not currently importing anything") throw new Error(`import: ${poll.error}`);
    if (poll.error) return;
    bookmark = poll.at_bookmark || bookmark;
    await wait(5000);
  }
  throw new Error(`import: still running after ${IMPORT_POLL_LIMIT} checks`);
}

/** @param {{ api: ReturnType<typeof cloudflareApi>, bucket: string, liveDatabaseId: string, now?: Date,
 *   maxAgeHours?: number, runId?: string, wait?: (ms: number) => Promise<void> }} options
 * @returns {Promise<{ ok: boolean, steps: string[] }>} */
export async function runRestoreDrill({
  api,
  bucket,
  liveDatabaseId,
  now = new Date(),
  maxAgeHours = DEFAULT_MAX_AGE_HOURS,
  runId = String(now.getTime()),
  wait
}) {
  const steps = [];
  const fail = (reason) => {
    steps.push(reason);
    return { ok: false, steps };
  };
  const backup = newestBackup(await api.listBackups(bucket));
  if (!backup) return fail(`no backup under r2://${bucket}/${BACKUP_PREFIX}`);
  const ageHours = (now.getTime() - Date.parse(backup.last_modified)) / 3_600_000;
  steps.push(`newest backup ${backup.key}, ${ageHours.toFixed(1)} hours old`);
  if (!(ageHours <= maxAgeHours)) {
    return fail(`older than ${maxAgeHours} hours, so the daily backup isn't running`);
  }
  const dump = await api.downloadBackup(bucket, backup.key);
  steps.push(`downloaded ${(dump.length / 1_048_576).toFixed(1)} MB`);
  const scratch = await api.createDatabase(`seofixkit-restore-drill-${runId}`);
  try {
    await importDump(api, scratch, dump, { wait });
    steps.push("imported into a new database");
    const [integrity] = await api.query(scratch, "PRAGMA quick_check");
    const integrityResult = String(Object.values(integrity || {})[0] || "");
    if (integrityResult !== "ok") return fail(`quick_check: ${integrityResult || "no answer"}`);
    const [restored] = await api.query(scratch, "SELECT COUNT(*) AS n FROM d1_migrations");
    const [live] = await api.query(liveDatabaseId, "SELECT COUNT(*) AS n FROM d1_migrations");
    const [orders] = await api.query(scratch, "SELECT COUNT(*) AS n FROM fix_requests");
    steps.push(`quick_check ok, ${restored?.n ?? 0} of ${live?.n ?? 0} migrations`);
    const lag = Number(live?.n || 0) - Number(restored?.n || 0);
    if (!Number(restored?.n) || lag < 0 || lag > MIGRATION_LAG_LIMIT) {
      return fail(`the restored schema is ${lag} migrations behind production`);
    }
    if (!Number(orders?.n)) return fail("the restored database has no orders");
    const expected = dumpRowCounts(dump.toString("utf8"));
    const differing = await tablesThatDiffer(api, scratch, expected);
    if (differing.length) return fail(`row counts differ from the backup in: ${differing.join(", ")}`);
    steps.push(`all ${expected.size} tables hold as many rows as the backup`);
    return { ok: true, steps };
  } finally {
    await api
      .deleteDatabase(scratch)
      .then(() => steps.push("deleted the drill database"))
      .catch((error) => steps.push(`couldn't delete the drill database ${scratch}: ${error.message}`));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const env = process.env;
  const missing = ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"].filter((name) => !env[name]);
  if (missing.length) {
    console.error(`restore drill needs ${missing.join(" and ")}`);
    process.exit(1);
  }
  const result = await runRestoreDrill({
    api: cloudflareApi({ accountId: env.CLOUDFLARE_ACCOUNT_ID, token: env.CLOUDFLARE_API_TOKEN }),
    bucket: env.BACKUP_BUCKET_NAME || "seofixkit-backups",
    liveDatabaseId: env.LIVE_DATABASE_ID || "887316c4-ca9d-4068-a7fa-1f530b479437",
    maxAgeHours: Number(env.RESTORE_DRILL_MAX_AGE_HOURS) || DEFAULT_MAX_AGE_HOURS,
    runId: env.GITHUB_RUN_ID || undefined
  }).catch((error) => ({ ok: false, steps: [String(error?.message || error)] }));
  for (const step of result.steps) console.log(step);
  console.log(result.ok ? "Restore drill passed." : "::error::Restore drill failed.");
  process.exit(result.ok ? 0 : 1);
}
