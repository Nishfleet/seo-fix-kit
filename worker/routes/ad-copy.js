import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { AdCopyError, writeAdCopy } from "../lib/ad-copy.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { ownerReportRow } from "../lib/report-data.js";
import { parseJson } from "../lib/text.js";

export async function runReportAdCopy(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = decodeURIComponent(new URL(request.url).pathname.split("/")[3] || "");
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!parsed) return jsonNoStore({ error: "Report not found." }, 404);
  const body = await request.json().catch(() => ({}));
  try {
    const result = await writeAdCopy(env, {
      ownerEmail: access.ownerEmail,
      accessMode: access.accessMode,
      report: reportWithAuditRow(parsed, row, reportId),
      landingUrl: typeof body?.landingUrl === "string" ? body.landingUrl.slice(0, 2000) : "",
      keywords: Array.isArray(body?.keywords)
        ? body.keywords.filter((item) => typeof item === "string").slice(0, 30)
        : []
    });
    return jsonNoStore({ ok: true, ...result });
  } catch (error) {
    if (error instanceof AdCopyError) return jsonNoStore({ error: error.message, code: error.code }, error.status);
    return jsonNoStore({ error: "The ad writer didn't answer. Try again." }, 502);
  }
}
