export const GHL_API = "https://services.leadconnectorhq.com";
export const GHL_API_VERSION = "2021-07-28";
export const GHL_AUTHORIZE_URL = "https://marketplace.gohighlevel.com/oauth/chooselocation";
export const GHL_CALLBACK_PATH = "/api/gohighlevel/callback";
export const GHL_WEBHOOK_PATH = "/api/webhooks/gohighlevel";
export const GHL_SCOPES = [
  "contacts.readonly",
  "contacts.write",
  "opportunities.readonly",
  "opportunities.write",
  "locations.readonly",
  "locations/customValues.readonly",
  "locations/customValues.write",
  "oauth.readonly",
  "oauth.write"
];
export const GHL_LEAD_TAG = "seo-audit";
export const GHL_SUMMARY_FIELDS = {
  score: "SEO Fix Kit score",
  critical: "SEO Fix Kit critical problems",
  report: "SEO Fix Kit report",
  audited: "SEO Fix Kit last audit"
};
const REFRESH_EARLY_MS = 5 * 60_000;

const clean = (value, max = 300) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, max);

export function ghlAuthorizeUrl({ clientId, appId, redirectUri, state }) {
  const url = new URL(GHL_AUTHORIZE_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", GHL_SCOPES.join(" "));
  url.searchParams.set("state", state);
  if (appId) url.searchParams.set("version_id", appId);
  return url.toString();
}

export function ghlTokenForm({ clientId, clientSecret, code, refreshToken, redirectUri, userType }) {
  const form = new URLSearchParams({ client_id: clientId, client_secret: clientSecret });
  if (refreshToken) {
    form.set("grant_type", "refresh_token");
    form.set("refresh_token", refreshToken);
  } else {
    form.set("grant_type", "authorization_code");
    form.set("code", code);
    if (redirectUri) form.set("redirect_uri", redirectUri);
  }
  if (userType) form.set("user_type", userType);
  return form;
}

export function ghlTokenRecord(payload = {}, now = Date.now()) {
  if (!payload.access_token) return null;
  return {
    accessToken: String(payload.access_token),
    refreshToken: String(payload.refresh_token || ""),
    expiresAt: now + Math.max(60, Number(payload.expires_in) || 86_399) * 1000,
    userType: payload.userType === "Company" ? "Company" : "Location",
    locationId: clean(payload.locationId, 100),
    companyId: clean(payload.companyId, 100),
    scope: clean(payload.scope, 1000)
  };
}

export const ghlTokenFresh = (record, now = Date.now()) =>
  Boolean(record?.accessToken) && Number(record.expiresAt || 0) - REFRESH_EARLY_MS > now;

export function ghlHost(value = "") {
  const text = String(value || "").trim();
  if (!text) return "";
  try {
    return new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function ghlLeadContact(locationId, lead) {
  return {
    locationId,
    email: clean(lead.email, 254),
    website: clean(lead.url, 2048),
    source: "SEO Fix Kit audit widget",
    tags: [GHL_LEAD_TAG]
  };
}

export function ghlLeadOpportunity(link, contactId, lead) {
  const host = ghlHost(lead.url) || clean(lead.url, 100);
  return {
    locationId: link.locationId,
    pipelineId: link.pipelineId,
    ...(link.stageId ? { pipelineStageId: link.stageId } : {}),
    contactId,
    name: clean(`${host}: SEO score ${lead.score}/100`, 200),
    status: "open",
    source: "SEO Fix Kit audit widget"
  };
}

export function ghlLeadNote(lead, problems = [], origin = "") {
  const lines = [
    `SEO Fix Kit audit of ${lead.url}`,
    `Score: ${lead.score}/100, ${lead.problems} problems found.`,
    ...(problems.length ? ["Fix these first:", ...problems.map((item) => `- ${clean(item.title, 200)}`)] : []),
    origin ? `All your audit leads: ${origin}/beta/developers/widget` : ""
  ].filter(Boolean);
  return { body: lines.join("\n").slice(0, 5000) };
}

export function ghlSummaryValues({ score, critical, reportUrl, auditedAt }) {
  return [
    [GHL_SUMMARY_FIELDS.score, `${Number(score) || 0}/100`],
    [GHL_SUMMARY_FIELDS.critical, String(Number(critical) || 0)],
    [GHL_SUMMARY_FIELDS.report, String(reportUrl || "")],
    [GHL_SUMMARY_FIELDS.audited, String(auditedAt || "").slice(0, 10)]
  ].map(([name, value]) => ({ name, value }));
}

export function ghlPipelines(payload = {}) {
  return (Array.isArray(payload.pipelines) ? payload.pipelines : []).slice(0, 50).map((pipeline) => ({
    id: clean(pipeline.id, 100),
    name: clean(pipeline.name, 200),
    stages: (Array.isArray(pipeline.stages) ? pipeline.stages : [])
      .slice(0, 50)
      .map((stage) => ({ id: clean(stage.id, 100), name: clean(stage.name, 200) }))
  }));
}

export function ghlUninstallTarget(event = {}) {
  if (String(event?.type || "").toUpperCase() !== "UNINSTALL") return null;
  const locationId = clean(event.locationId, 100);
  const companyId = clean(event.companyId, 100);
  if (locationId) return { locationId };
  if (companyId) return { companyId };
  return null;
}
