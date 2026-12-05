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

const reportLink = (reportId) => (reportId ? `${API}/beta/reports/${reportId}` : "");

export function flattenEvent(payload = {}) {
  const data = payload.data || {};
  const audit = data.audit || {};
  const report = data.report || {};
  const summary = report.summary || {};
  const reportId = report.id || data.report_id || audit.report_id || "";
  const drop = data.traffic_drop || null;
  return {
    id: payload.id || audit.audit_id || reportId,
    event: payload.event || "",
    created_at: payload.created_at || audit.completed_at || "",
    site_url: report.url || data.url || audit.url || drop?.site_url || "",
    audit_id: audit.audit_id || "",
    report_id: reportId,
    report_link: reportLink(reportId),
    score: report.score ?? null,
    critical: summary.critical ?? null,
    warnings: summary.warnings ?? null,
    notices: summary.notices ?? null,
    new_issues: report.report_delta?.summary?.newIssuesCount ?? null,
    fixed_issues: report.report_delta?.summary?.fixedIssuesCount ?? null,
    score_change: report.report_delta?.summary?.scoreDelta ?? null,
    critical_changes: data.critical_count ?? null,
    critical_change_list: (data.critical || []).map((change) => change.title).join("\n"),
    error: data.error || audit.error || "",
    ...(drop
      ? {
          clicks: drop.clicks ?? null,
          baseline_clicks: drop.baseline_clicks ?? null,
          click_drop_percent: drop.click_drop_percent ?? null,
          drop_days: drop.start_day && drop.day ? `${drop.start_day} to ${drop.day}` : drop.day || "",
          likely_causes: (drop.likely_causes || []).join("\n"),
          lost_pages: (drop.top_pages || []).map((row) => row.page).join("\n"),
          lost_queries: (drop.top_queries || []).map((row) => row.query).join("\n")
        }
      : {})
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

function hookTrigger(key, noun, label, description, event) {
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
        if (event === "traffic.dropped") return [];
        const response = await z.request({ url: `${API}/v1/audits` });
        return (response.data.audits || [])
          .filter((audit) => (event === "audit.failed" ? audit.status === "failed" : audit.report_id))
          .slice(0, 3)
          .map((audit) => ({ ...sampleFromAudit(audit), event }));
      },
      sample: {
        id: "evt_1",
        event,
        created_at: "2026-12-05T09:00:00.000Z",
        site_url: "https://example.com/",
        audit_id: "3f1c2b9e-0000-4000-8000-000000000000",
        report_id: "example-com-abc123",
        report_link: "https://seofixkit.com/beta/reports/example-com-abc123",
        score: 82,
        critical: 1,
        warnings: 6,
        critical_changes: event === "page.critical_change" ? 1 : null,
        critical_change_list: event === "page.critical_change" ? "/pricing now says noindex" : ""
      }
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

const triggers = [
  hookTrigger(
    "audit_completed",
    "Audit",
    "Audit Finished",
    "Fires when an audit finishes, with the score and problem counts.",
    "audit.completed"
  ),
  hookTrigger("audit_failed", "Audit", "Audit Failed", "Fires when an audit can't finish.", "audit.failed"),
  hookTrigger(
    "critical_change",
    "Critical Change",
    "Page Broke Since Last Audit",
    "Fires when a page turns noindex, is blocked, starts erroring, redirects or loses its title.",
    "page.critical_change"
  ),
  hookTrigger(
    "traffic_dropped",
    "Traffic Drop",
    "Search Clicks Dropped",
    "Fires when Google search clicks fall well below the usual level for those weekdays.",
    "traffic.dropped"
  ),
  hookTrigger(
    "fix_regressed",
    "Fix",
    "Fixed Problem Came Back",
    "Fires when a rerun finds a problem you had fixed.",
    "repair_action.regressed"
  )
];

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
