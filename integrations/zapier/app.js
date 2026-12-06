import { EVENTS } from "./events.js";

export const API = "https://seofixkit.com";
export const PLATFORM_VERSION = "19.3.0";

const authorize = (request, z, bundle) => {
  if (bundle.authData?.apiKey)
    request.headers = { ...request.headers, authorization: `Bearer ${bundle.authData.apiKey}` };
  return request;
};

const checkStatus = (response) => {
  if (response.status === 401)
    throw new Error("SEO Fix Kit didn't accept this API key. Create one under Account, API.");
  if (response.status >= 400) {
    const message = response.data?.error || response.json?.error || `SEO Fix Kit answered ${response.status}.`;
    throw new Error(message);
  }
  return response;
};

const AUDIT_SAMPLE_EVENTS = new Set([
  "audit.completed",
  "audit.failed",
  "page.critical_change",
  "repair_action.regressed"
]);

const reportLink = (reportId) => (reportId ? `${API}/beta/reports/${reportId}` : "");

const isPlain = (value) => value && typeof value === "object" && !Array.isArray(value);
const isScalar = (value) => value === null || ["string", "number", "boolean"].includes(typeof value);
const lineOf = (item) =>
  Object.values(item)
    .map((value) => (Array.isArray(value) ? value.filter(isScalar).join(", ") : value))
    .filter((value) => isScalar(value) && value !== "" && value !== null)
    .join(" · ");

function flattenData(data, prefix = "", out = {}, depth = 0) {
  for (const [key, value] of Object.entries(data || {})) {
    const name = `${prefix}${key}`;
    if (isScalar(value)) out[name] = value;
    else if (Array.isArray(value)) {
      out[name] = value.map((item) => (isPlain(item) ? lineOf(item) : item)).join("\n");
      out[`${name}_count`] = value.length;
    } else if (isPlain(value) && depth < 2) flattenData(value, `${name}_`, out, depth + 1);
  }
  return out;
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

function siteOf(data, report, audit, drop) {
  const site = data.site;
  if (typeof site === "string" && site) return { host: site, url: data.url || `https://${site}/` };
  const url =
    site?.url || report.url || data.url || audit.url || drop?.site_url || data.lead?.url || data.large_crawl?.url || "";
  const host = site?.host || drop?.site || data.large_crawl?.target_host || hostOf(url);
  return { host, url: url || (host ? `https://${host}/` : "") };
}

const EXPLICIT_KEYS = new Set(["audit", "report", "traffic_drop", "critical", "critical_count", "error", "report_id"]);

const filled = (fields) =>
  Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== null && value !== undefined && value !== "")
  );

export function flattenEvent(payload = {}) {
  const data = payload.data || {};
  const audit = data.audit || {};
  const report = data.report || {};
  const summary = report.summary || {};
  const reportId = report.id || data.report_id || audit.report_id || data.repair_action?.report_id || "";
  const drop = data.traffic_drop || null;
  const site = siteOf(data, report, audit, drop);
  return {
    ...flattenData(Object.fromEntries(Object.entries(data).filter(([key]) => !EXPLICIT_KEYS.has(key)))),
    ...filled({
      audit_id: audit.audit_id,
      report_id: reportId,
      score: report.score,
      critical: summary.critical,
      warnings: summary.warnings,
      notices: summary.notices,
      new_issues: report.report_delta?.summary?.newIssuesCount,
      fixed_issues: report.report_delta?.summary?.fixedIssuesCount,
      score_change: report.report_delta?.summary?.scoreDelta,
      critical_changes: data.critical_count,
      critical_change_list: (data.critical || []).map((change) => change.title).join("\n"),
      error: data.error || audit.error,
      ...(drop
        ? {
            clicks: drop.clicks,
            baseline_clicks: drop.baseline_clicks,
            click_drop_percent: drop.click_drop_percent,
            drop_days: drop.start_day && drop.day ? `${drop.start_day} to ${drop.day}` : drop.day,
            likely_causes: (drop.likely_causes || []).join("\n"),
            lost_pages: (drop.top_pages || []).map((row) => row.page).join("\n"),
            lost_queries: (drop.top_queries || []).map((row) => row.query).join("\n")
          }
        : {})
    }),
    id: payload.id || audit.audit_id || reportId || `${payload.event || "event"}-${payload.created_at || ""}`,
    event: payload.event || "",
    created_at: payload.created_at || audit.completed_at || "",
    site_host: site.host,
    site_url: site.url,
    report_link: reportLink(reportId)
  };
}

const sampleFromAudit = (audit) => ({
  id: audit.audit_id,
  event: "audit.completed",
  created_at: audit.completed_at || audit.updated_at,
  site_url: audit.url,
  audit_id: audit.audit_id,
  report_id: audit.report_id,
  report_link: reportLink(audit.report_id),
  score: null,
  critical: null,
  warnings: null,
  error: audit.error || ""
});

function hookTrigger(key, noun, label, description, event, sample) {
  return {
    key,
    noun,
    display: { label, description },
    operation: {
      type: "hook",
      performSubscribe: async (z, bundle) => {
        const response = await z.request({
          url: `${API}/v1/webhooks`,
          method: "POST",
          json: { url: bundle.targetUrl, events: [event] }
        });
        return response.data.webhook;
      },
      performUnsubscribe: async (z, bundle) => {
        const response = await z.request({
          url: `${API}/v1/webhooks/${encodeURIComponent(bundle.subscribeData.id)}`,
          method: "DELETE"
        });
        return response.data;
      },
      perform: (z, bundle) => [flattenEvent(bundle.cleanedRequest)],
      performList: async (z) => {
        if (!AUDIT_SAMPLE_EVENTS.has(event)) return [];
        const response = await z.request({ url: `${API}/v1/audits` });
        return (response.data.audits || [])
          .filter((audit) => (event === "audit.failed" ? audit.status === "failed" : audit.report_id))
          .slice(0, 3)
          .map((audit) => ({ ...sampleFromAudit(audit), event }));
      },
      sample: flattenEvent({ id: "evt_1", event, created_at: "2026-12-05T09:00:00.000Z", data: sample })
    }
  };
}

const startAudit = {
  key: "start_audit",
  noun: "Audit",
  display: {
    label: "Start Audit",
    description: "Audits a site and returns the audit ID. A trigger fires when it finishes."
  },
  operation: {
    inputFields: [
      {
        key: "url",
        label: "Site URL",
        required: true,
        helpText: "The page or site to audit, like https://example.com."
      },
      { key: "max_pages", label: "Pages to crawl", type: "integer", required: false, default: "10" }
    ],
    perform: async (z, bundle) => {
      const response = await z.request({
        url: `${API}/v1/audits`,
        method: "POST",
        json: { url: bundle.inputData.url, maxPages: Number(bundle.inputData.max_pages || 10) }
      });
      return { id: response.data.audit_id, ...response.data.audit };
    },
    sample: {
      id: "3f1c2b9e-0000-4000-8000-000000000000",
      audit_id: "3f1c2b9e-0000-4000-8000-000000000000",
      status: "queued",
      url: "https://example.com/"
    }
  }
};

const findAudit = {
  key: "find_audit",
  noun: "Audit",
  display: { label: "Find Latest Audit", description: "Finds the most recent audit of a site." },
  operation: {
    inputFields: [{ key: "site", label: "Site", required: true, helpText: "A URL or domain, like example.com." }],
    perform: async (z, bundle) => {
      const wanted = String(bundle.inputData.site || "")
        .replace(/^https?:\/\//, "")
        .replace(/^www\./, "")
        .replace(/\/.*$/, "")
        .toLowerCase();
      const response = await z.request({ url: `${API}/v1/audits` });
      const match = (response.data.audits || []).find(
        (audit) =>
          String(audit.target_host || "")
            .replace(/^www\./, "")
            .toLowerCase() === wanted
      );
      return match ? [{ id: match.audit_id, report_link: reportLink(match.report_id), ...match }] : [];
    },
    sample: { id: "3f1c2b9e-0000-4000-8000-000000000000", status: "completed", url: "https://example.com/" }
  }
};

const TRIGGER_KEYS = {
  "page.critical_change": "critical_change",
  "repair_action.regressed": "fix_regressed"
};

const NOUNS = {
  audit: "Audit",
  page: "Critical Change",
  lead: "Lead",
  rank: "Ranking",
  repair_action: "Fix",
  traffic: "Traffic Drop",
  site: "Site",
  ai_visibility: "AI Visibility",
  crawlers: "Crawler",
  connection: "Connection",
  review: "Review",
  link: "Link",
  large_crawl: "Large Crawl",
  comment: "Comment",
  content: "Content Grade",
  client_report: "Client Report",
  proposal: "Proposal",
  portal: "Portal Comment"
};

const lowerFirst = (text) => text.charAt(0).toLowerCase() + text.slice(1);

export const triggers = EVENTS.map(({ name, value, description, sample }) =>
  hookTrigger(
    TRIGGER_KEYS[value] || value.replace(/\./g, "_"),
    NOUNS[value.split(".")[0]] || "Event",
    name,
    `Triggers when ${lowerFirst(description)}`,
    value,
    sample
  )
);

export default {
  version: "1.0.0",
  platformVersion: PLATFORM_VERSION,
  authentication: {
    type: "custom",
    fields: [
      {
        key: "apiKey",
        label: "API key",
        required: true,
        type: "password",
        helpText: "In SEO Fix Kit, open Account, API and create a key."
      }
    ],
    test: { url: `${API}/v1/projects` },
    connectionLabel: "SEO Fix Kit"
  },
  beforeRequest: [authorize],
  afterResponse: [checkStatus],
  triggers: Object.fromEntries(triggers.map((trigger) => [trigger.key, trigger])),
  creates: { [startAudit.key]: startAudit },
  searches: { [findAudit.key]: findAudit }
};
