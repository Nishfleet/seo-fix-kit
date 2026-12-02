/** @param {string} [prefix]
 * @returns {string}
 */
function workerLargeCrawlId(prefix = "lc") {
  return `${prefix}_${crypto.randomUUID()}`;
}

/** @typedef {Object} QuotaCheck
 * @property {string} bucket
 * @property {Date} windowStart
 * @property {number} limit
 * @property {string} error
 * @property {Date} resetAt
 */

/** @param {Env} env
 * @param {QuotaCheck[]} checks
 * @returns {Promise<{ ok: true } | { ok: false, error: string, resetAt: string }>}
 */
async function checkQuotaSet(env, checks) {
  const updatedAt = new Date().toISOString();
  const counted = [];
  for (const check of checks) {
    const update = await env.WAITLIST_DB.prepare(
      `INSERT INTO audit_usage (bucket, count, window_start, updated_at)
       VALUES (?, 1, ?, ?)
       ON CONFLICT(bucket) DO UPDATE SET
        count = audit_usage.count + 1,
        updated_at = excluded.updated_at
       WHERE audit_usage.count < ?`
    )
      .bind(check.bucket, check.windowStart, updatedAt, check.limit)
      .run();

    if (Number(update?.meta?.changes || 0) !== 1) {
      await releaseQuotaBuckets(env, counted);
      return {
        ok: false,
        error: check.error,
        resetAt: check.resetAt.toISOString()
      };
    }
    counted.push(check.bucket);
  }

  return { ok: true };
}

/** @param {Env} env
 * @param {string[]} buckets
 */
async function releaseQuotaBuckets(env, buckets) {
  const updatedAt = new Date().toISOString();
  for (const bucket of buckets) {
    await env.WAITLIST_DB.prepare(
      `UPDATE audit_usage SET count = count - 1, updated_at = ? WHERE bucket = ? AND count > 0`
    )
      .bind(updatedAt, bucket)
      .run();
  }
}

/** @param {Env} env
 * @param {{ bucket: string }[]} checks
 */
async function releaseQuotaSet(env, checks) {
  await releaseQuotaBuckets(
    env,
    checks.map((check) => check.bucket)
  );
}

function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** @param {Request} request
 * @returns {Promise<string>}
 */
async function requestIpHash(request) {
  const ip =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";
  return (await sha256Hex(ip)).slice(0, 32);
}

/** @param {unknown} host
 * @returns {Promise<string>}
 */
async function quotaTargetKey(host) {
  const normalized = String(host || "")
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");
  return (await sha256Hex(normalized)).slice(0, 32);
}

/** @param {unknown} value
 * @returns {Promise<string>}
 */
async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value || "")));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** @param {string} secret
 * @param {unknown} value
 * @returns {Promise<string>}
 */
async function hmacSha256Hex(secret, value) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(String(secret || "")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(value || "")));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** @param {unknown} left
 * @param {unknown} right
 * @returns {boolean}
 */
function constantTimeEqual(left, right) {
  const leftBytes = new TextEncoder().encode(String(left || ""));
  const rightBytes = new TextEncoder().encode(String(right || ""));
  const maxLength = Math.max(leftBytes.length, rightBytes.length);
  let diff = leftBytes.length ^ rightBytes.length;

  for (let index = 0; index < maxLength; index += 1) {
    diff |= (leftBytes[index] || 0) ^ (rightBytes[index] || 0);
  }

  return maxLength > 0 && diff === 0;
}

/** @param {unknown} value
 * @returns {string}
 */
function csvCell(value) {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

export {
  checkQuotaSet,
  releaseQuotaSet,
  constantTimeEqual,
  csvCell,
  quotaTargetKey,
  hmacSha256Hex,
  randomToken,
  requestIpHash,
  sha256Hex,
  workerLargeCrawlId
};
