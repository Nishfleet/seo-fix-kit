import { buildRedirectMap, legacyUrls } from "../../shared/migration-kit.js";
import { TRACE_MAX_HOPS, siteRedirects, traceSummary } from "../../shared/redirect-paths.js";
import { fetchPublicUrl, normalizeHttpUrl, resolvesToPrivateAddress, safeFetch } from "../../shared/url-safety.js";
import { withApiAccess } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { body, parseJsonBody, text, z } from "../lib/validation.js";
import { applyCmsFixes, cmsFixSession, previewCmsFixes, reportContext } from "./cms-fixes.js";

const UA = "Mozilla/5.0 (compatible; SEOFixKitTools/1.0; +https://seofixkit.com/bot)";
const HOP_TIMEOUT_MS = 8000;

/** @typedef {import("./ai-fixes.js").FixContext} FixContext */

/** @param {string} url a public address
 * @param {typeof fetch} [fetcher] the network
 * @returns {Promise<object>} the redirect path, one request per hop so a loop still shows every hop before it
 */
export async function traceRedirects(url, fetcher = safeFetch) {
  /** @type {{ from: string, to: string, status: number }[]} */
  const hops = [];
  let current = url;
  for (let count = 0; count <= TRACE_MAX_HOPS; count += 1) {
    let step;
    try {
      step = await fetchPublicUrl(
        fetcher,
        current,
        {
          method: "GET",
          headers: { "user-agent": UA, accept: "text/html,*/*;q=0.5" },
          signal: AbortSignal.timeout(HOP_TIMEOUT_MS)
        },
        {
          maxRedirects: 1,
          stopRedirect: () => true,
          privateAddressResolver: (/** @type {string} */ host) => resolvesToPrivateAddress(host, fetcher)
        }
      );
    } catch (error) {
      return traceSummary({
        url,
        finalUrl: current,
        status: 0,
        hops,
        error: String(/** @type {Error | undefined} */ (error)?.message || error)
      });
    }
    await step.response.body?.cancel().catch(() => {});
    if (!step.stoppedAt) return traceSummary({ url, finalUrl: step.finalUrl, status: step.response.status, hops });
    hops.push({ from: step.finalUrl, to: step.stoppedAt, status: step.response.status });
    if (step.stoppedAt === step.finalUrl || hops.some((hop) => hop.from === step.stoppedAt))
      return traceSummary({ url, finalUrl: step.stoppedAt, status: step.response.status, hops, loop: true });
    current = step.stoppedAt;
  }
  return traceSummary({ url, finalUrl: current, status: 0, hops, tooMany: true });
}

export const apiTraceRedirect = withApiAccess(async function apiTraceRedirect(request) {
  const raw = new URL(request.url).searchParams.get("url") || "";
  const url = normalizeHttpUrl(raw);
  if (!url) return jsonNoStore({ error: "Pass url, a public http or https address.", field: "url" }, 400);
  return jsonNoStore({ ok: true, ...(await traceRedirects(url)) });
});

/** @param {unknown} value */
const hostOf = (value) => {
  try {
    return new URL(/** @type {string} new URL throws on anything else, which the catch handles */ (value)).hostname
      .toLowerCase()
      .replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** @param {Request} request @param {Env} env @param {{ id: string }} params */
export async function apiListRedirects(request, env, params) {
  const context = /** @type {FixContext} */ (await reportContext(request, env, params.id));
  if (context.response) return context.response;
  const compare = new URL(request.url).searchParams.get("compare") || "";
  /** @type {(import("../../shared/redirect-paths.js").MigrationRow | null)[]} */
  let migrationRows = [];
  let migration = null;
  if (compare) {
    const other = /** @type {FixContext} */ (await reportContext(request, env, compare));
    if (other.response) return other.response;
    const map = buildRedirectMap(legacyUrls(context.report), other.report, {
      sameSite: hostOf(context.report.url) === hostOf(other.report.url)
    });
    migrationRows = map.rows || [];
    migration = { newSite: other.report.url || "", reportId: other.reportId };
  }
  return jsonNoStore({
    ok: true,
    reportId: context.reportId,
    ...siteRedirects(context.report, { migrationRows }),
    ...(migration ? { migrationAgainst: migration } : {})
  });
}

const RedirectBody = body({
  connectionId: text(64),
  from: z.string().min(1).max(2048),
  to: z.string().min(1).max(2048),
  expectedBefore: z.string().max(2048).nullable().optional(),
  publish: z.boolean().optional()
});

/** @param {Request} request @param {unknown} payload */
function delegated(request, payload) {
  const headers = new Headers(request.headers);
  headers.set("content-type", "application/json");
  headers.delete("content-length");
  return new Request(request.url, { method: "POST", headers, body: JSON.stringify(payload) });
}

/** @param {Request} request POST /v1/audits/:id/redirects/preview with connectionId, from and to
 * @param {Env} env worker env
 * @param {{ id: string }} params the audit or report id
 * @returns {Promise<Response>} what the connected CMS holds for that address now (its current redirect, as before)
 *   and whether it can store the new one; writes nothing
 */
export async function apiPreviewRedirect(request, env, params) {
  const signedIn = await cmsFixSession(request, env);
  if (signedIn.response) return signedIn.response;
  const parsed = await parseJsonBody(request, RedirectBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const { connectionId, from, to } = parsed.data;
  return previewCmsFixes(
    delegated(request, { connectionId, ops: [{ pageUrl: from, key: "redirect", value: to }] }),
    env,
    params
  );
}

/** @param {Request} request POST /v1/audits/:id/redirects with connectionId, from, to and expectedBefore
 * @param {Env} env worker env
 * @param {{ id: string }} params the audit or report id
 * @returns {Promise<Response>} the CMS fix application: creates or changes one redirect after
 *   the owner approved it. expectedBefore is the preview's before value, so a redirect changed since is not
 *   overwritten; the old value is saved so the CMS fix rollback undoes it
 */
export async function apiSetRedirect(request, env, params) {
  const signedIn = await cmsFixSession(request, env);
  if (signedIn.response) return signedIn.response;
  const parsed = await parseJsonBody(request, RedirectBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const { connectionId, from, to, expectedBefore, publish } = parsed.data;
  return applyCmsFixes(
    delegated(request, {
      connectionId,
      ops: [{ pageUrl: from, key: "redirect", value: to }],
      ...(expectedBefore !== undefined
        ? { expectedBefore: [{ pageUrl: from, key: "redirect", before: expectedBefore }] }
        : {}),
      ...(publish ? { publish } : {})
    }),
    env,
    params
  );
}
