import { jobScope, paidPlanKey } from "./spend-budget.js";
import { safeFetch } from "../../shared/url-safety.js";

const WEB_RISK_URL = "https://webrisk.googleapis.com/v1/uris:search";
const THREAT_TYPES = ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE"];

export async function webRiskForAudit(
  /** @type {Env} */ env,
  /** @type {{ target_url?: string, owner_email?: string, access_mode?: string }} */ row,
  { fetchImpl = safeFetch } = {}
) {
  const key = String(env.GOOGLE_WEB_RISK_API_KEY || "");
  if (!key || !row?.target_url) return null;
  try {
    if (!(await paidPlanKey(env, String(row.owner_email || ""), String(row.access_mode || ""), jobScope(row))))
      return null;
    const home = new URL("/", row.target_url).href;
    const params = new URLSearchParams({ uri: home, key });
    for (const type of THREAT_TYPES) params.append("threatTypes", type);
    const response = await fetchImpl(`${WEB_RISK_URL}?${params}`, { signal: AbortSignal.timeout(5_000) });
    if (!response.ok) return null;
    const payload = await response.json();
    return { checked: true, url: home, threats: (payload?.threat?.threatTypes || []).map(String) };
  } catch {
    return null;
  }
}
