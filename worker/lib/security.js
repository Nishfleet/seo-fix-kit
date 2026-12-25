/** @param {string} [prefix]
 * @returns {string}
 */
const workerLargeCrawlId = (prefix = "lc") => `${prefix}_${crypto.randomUUID()}`;

/** @typedef {Object} QuotaCheck
 * @property {string} bucket
 * @property {string} windowStart the window's key or start time, stored with the count
 * @property {number} limit
 * @property {string} error
 * @property {Date} resetAt
 * @property {boolean} [perSite] counts checks of one site rather than one visitor
 */

/** @param {Env} env
 * @param {QuotaCheck[]} checks
 * @returns {Promise<{ ok: true } | { ok: false, error: string, resetAt: string, bucket: string }>}
 */
async function checkQuotaSet(env, checks) {
  const updatedAt = new Date().toISOString();
  const counted = [];
  for (const check of checks) {
    const update = await env.WAITLIST_DB.prepare(
      `INSERT INTO audit_usage (bucket, count, window_start, updated_at) VALUES (?, 1, ?, ?) ON CONFLICT(bucket) DO
        UPDATE SET count = audit_usage.count + 1, updated_at = excluded.updated_at WHERE audit_usage.count < ?`
    )
      .bind(check.bucket, check.windowStart, updatedAt, check.limit)
      .run();

    if (Number(update?.meta?.changes || 0) !== 1) {
      await releaseQuotaBuckets(env, counted);
      return { ok: false, error: check.error, resetAt: check.resetAt.toISOString(), bucket: check.bucket };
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
 * @returns {string}
 */
function requestIp(request) {
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

/** @param {Request} request
 * @returns {Promise<string>}
 */
async function requestIpHash(request) {
  return (await sha256Hex(requestIp(request))).slice(0, 32);
}

/** @param {string} text
 * @returns {string[] | null}
 */
function ipv6Hextets(text) {
  let value = text;
  const dotted = value.match(/^(.*:)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (dotted) {
    const bytes = dotted.slice(2).map(Number);
    if (bytes.some((byte) => byte > 255)) return null;
    value = `${dotted[1]}${((bytes[0] << 8) | bytes[1]).toString(16)}:${((bytes[2] << 8) | bytes[3]).toString(16)}`;
  }
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const hextets = [...head, ...Array(Math.max(0, missing)).fill("0"), ...tail];
  return hextets.every((part) => /^[0-9a-f]{1,4}$/.test(part)) ? hextets : null;
}

/** @param {unknown} ip
 * @returns {string}
 */
function networkOf(ip) {
  const value = String(ip || "")
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/%.*$/, "");
  if (!value.includes(":")) return value || "unknown";
  const hextets = ipv6Hextets(value);
  if (!hextets) return value;
  const numbers = hextets.map((part) => parseInt(part, 16));
  if (numbers.slice(0, 5).every((part) => part === 0) && numbers[5] === 0xffff)
    return [numbers[6] >> 8, numbers[6] & 255, numbers[7] >> 8, numbers[7] & 255].join(".");
  return `${numbers
    .slice(0, 4)
    .map((part) => part.toString(16))
    .join(":")}::/64`;
}

/** @param {Request} request
 * @param {{ FIX_APPLY_ENCRYPTION_KEY?: string } | null} [env]
 * @returns {Promise<string>}
 */
async function requestNetworkHash(request, env) {
  const network = networkOf(requestIp(request));
  const secret = String(env?.FIX_APPLY_ENCRYPTION_KEY || "");
  const digest = secret ? await hmacSha256Hex(secret, `rate-limit-network:${network}`) : await sha256Hex(network);
  return digest.slice(0, 32);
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
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

export {
  checkQuotaSet,
  releaseQuotaSet,
  constantTimeEqual,
  csvCell,
  quotaTargetKey,
  hmacSha256Hex,
  networkOf,
  randomToken,
  requestIpHash,
  requestNetworkHash,
  sha256Hex,
  workerLargeCrawlId
};
