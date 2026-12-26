import { checkQuotaSet, requestNetworkHash } from "../lib/security.js";
import { hourWindow } from "../lib/text.js";
import { body, number, parseJsonBody, text } from "../lib/validation.js";

const CLIENT_ERROR_METHOD = "BROWSER";
const CLIENT_ERRORS_PER_NETWORK_HOUR = 5;
const KINDS = new Set(["error", "rejection", "react-uncaught", "react-caught"]);

const ClientErrorBody = body({
  kind: text(20),
  message: text(300),
  stack: text(1500),
  path: text(300),
  source: text(300),
  line: number(),
  column: number(),
  look: text(10)
});

/** @param {string} value @param {string} origin */
function isOwnOrigin(value, origin) {
  if (!value) return true;
  try {
    return new URL(value, origin).origin === origin;
  } catch {
    return false;
  }
}

/** @param {string} stack @param {string} origin */
function firstOwnFrame(stack, origin) {
  const match = stack.match(/https?:\/\/[^\s)]+/g)?.find((url) => url.startsWith(origin));
  return match ? match.slice(origin.length, origin.length + 160) : "";
}

/** @param {Request} request @param {Env} env */
async function recordClientError(request, env) {
  const parsed = await parseJsonBody(request, ClientErrorBody);
  if (parsed.error) return new Response(null, { status: 204 });
  const report = parsed.data;
  const origin = new URL(request.url).origin;
  if (!KINDS.has(report.kind) || !report.message || /^Script error\.?$/i.test(report.message)) {
    return new Response(null, { status: 204 });
  }
  if (!isOwnOrigin(report.source, origin)) return new Response(null, { status: 204 });
  const hour = hourWindow(new Date());
  const quota = await checkQuotaSet(env, [
    {
      bucket: `client-error:ip:${hour.key}:${await requestNetworkHash(request, env)}`,
      limit: CLIENT_ERRORS_PER_NETWORK_HOUR,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many error reports from this network."
    }
  ]);
  if (!quota.ok) return new Response(null, { status: 204 });
  const where = report.source
    ? `${report.source.replace(origin, "")}:${report.line || 0}:${report.column || 0}`
    : firstOwnFrame(report.stack, origin);
  const path = `${report.path || "/"} [${report.kind}${report.look ? `, ${report.look} look` : ""}]`;
  const message = where ? `${report.message} at ${where}` : report.message;
  await env.WAITLIST_DB.prepare(`INSERT INTO server_errors (created_at, method, path, message) VALUES (?, ?, ?, ?)`)
    .bind(new Date().toISOString(), CLIENT_ERROR_METHOD, path.slice(0, 300), message.slice(0, 300))
    .run()
    .catch(() => {});
  return new Response(null, { status: 204 });
}

export { CLIENT_ERROR_METHOD, CLIENT_ERRORS_PER_NETWORK_HOUR, recordClientError };
