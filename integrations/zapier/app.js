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
function flatItem(item, prefix = "", out = {}) {
  for (const [key, value] of Object.entries(item)) {
    if (isScalar(value)) out[`${prefix}${key}`] = value;
    else if (Array.isArray(value)) out[`${prefix}${key}`] = value.filter(isScalar).join(", ");
    else if (isPlain(value) && !prefix) flatItem(value, `${key}_`, out);
  }
  return out;
}

const lineOf = (item) =>
  Object.entries(item)
    .filter(([key, value]) => key !== "id" && !key.endsWith("_id") && value !== "" && value !== null)
    .map(([, value]) => value)
    .join(" · ");

function flattenData(data, prefix = "", out = {}, depth = 0) {
  for (const [key, value] of Object.entries(data || {})) {
    const name = `${prefix}${key}`;
    if (isScalar(value)) out[name] = value;
    else if (Array.isArray(value)) {
      out[`${name}_count`] = value.length;
      if (!value.some(isPlain)) {
        out[name] = value.filter(isScalar).join("\n");
        continue;
      }
      const items = value.filter(isPlain).map((item) => flatItem(item));
      out[name] = items;
      out[`${name}_text`] = items.map(lineOf).join("\n");
      for (const [field, fieldValue] of Object.entries(items[0] || {})) out[`${name}_first_${field}`] = fieldValue;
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

const SITE_FILTER_FIELD = {
  key: "site",
  label: "Only for site",
  required: false,
  helpText:
    "A domain like example.com. Leave empty to run for every site, for example when each client has their own Zap."
};

function hookTrigger(key, noun, label, description, event, sample) {
  return {
    key,
    noun,
    display: { label, description },
    operation: {
      type: "hook",
      inputFields: [SITE_FILTER_FIELD],
      performSubscribe: async (z, bundle) => {
        const site = String(bundle.inputData?.site || "").trim();
        const response = await z.request({
          url: `${API}/v1/webhooks`,
          method: "POST",
          json: { url: bundle.targetUrl, events: [event], ...(site ? { sites: [site] } : {}) }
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

const AUDIT_FIELD = {
  key: "audit_id",
  label: "Audit ID",
  required: true,
  helpText: "From an Audit Finished trigger, Start Audit or Find Latest Audit."
};

const auditPath = (bundle, tail) => `/v1/audits/${encodeURIComponent(bundle.inputData.audit_id)}${tail}`;

function withoutOk(data) {
  const copy = { ...data };
  delete copy.ok;
  return copy;
}

function action({ key, noun, label, description, inputFields, request, result = (data) => data, sample }) {
  return {
    key,
    noun,
    display: { label, description },
    operation: {
      inputFields,
      perform: async (z, bundle) => {
        const { method = "POST", path, json } = request(bundle);
        const response = await z.request({ url: `${API}${path}`, method, ...(json ? { json } : {}) });
        return result(withoutOk(response.data || {}), bundle);
      },
      sample
    }
  };
}

const lines = (value) =>
  (Array.isArray(value) ? value : String(value || "").split(/\r?\n/))
    .map((line) => String(line).trim())
    .filter(Boolean);

const moreCreates = [
  action({
    key: "check_page",
    noun: "Page Check",
    label: "Check a Page",
    description: "Opens one page in a real browser and returns its score and top problems. Nothing is saved.",
    inputFields: [{ key: "url", label: "Page URL", required: true }],
    request: (bundle) => ({ path: "/v1/page-check", json: { url: bundle.inputData.url } }),
    result: (data) => ({
      checked_url: data.checkedUrl,
      final_url: data.finalUrl,
      score: data.score,
      projected_score: data.projectedScore,
      critical: data.issues?.critical ?? 0,
      warnings: data.issues?.warnings ?? 0,
      notices: data.issues?.notices ?? 0,
      top_issues: (data.findings || [])
        .slice(0, 10)
        .map((row) => row.title || row)
        .join("\n"),
      teaser: Boolean(data.teaser)
    }),
    sample: {
      checked_url: "https://example.com/",
      score: 74,
      critical: 1,
      warnings: 3,
      top_issues: "Missing meta description"
    }
  }),
  action({
    key: "add_site",
    noun: "Site",
    label: "Add a Site",
    description: "Adds a site to your account and returns how to verify it.",
    inputFields: [{ key: "host", label: "Site", required: true, helpText: "A domain or URL, like example.com." }],
    request: (bundle) => ({ path: "/v1/projects", json: { host: bundle.inputData.host } }),
    result: (data) => ({ id: data.project?.id || data.project?.host, ...data.project }),
    sample: { id: "example.com", host: "example.com", verified: false }
  }),
  action({
    key: "check_prospects",
    noun: "Prospect",
    label: "Check Prospect Sites",
    description: "Queues one-page checks for prospect sites and ranks them by how much help they need. Agency plan.",
    inputFields: [{ key: "urls", label: "Sites", required: true, list: true }],
    request: (bundle) => ({ path: "/v1/agency/prospects", json: { urls: lines(bundle.inputData.urls) } }),
    result: ({ queued, skipped, overLimit }) => ({ queued, skipped, over_limit: overLimit }),
    sample: { queued: 3, skipped: 0, over_limit: 0 }
  }),
  action({
    key: "send_review_requests",
    noun: "Review Request",
    label: "Send Review Requests",
    description:
      "Emails or texts customers a link to leave a review on Google, Facebook, Trustpilot or Tripadvisor, with one reminder. Customers asked in the last 90 days are skipped. Pro and Agency plans.",
    inputFields: [
      AUDIT_FIELD,
      {
        key: "customers",
        label: "Customers",
        required: true,
        list: true,
        helpText: "One customer per line: name, email, phone."
      },
      { key: "channel", label: "Send by", choices: { email: "Email", sms: "Text message" }, default: "email" },
      {
        key: "destination",
        label: "Review site",
        choices: { google: "Google", facebook: "Facebook", trustpilot: "Trustpilot", tripadvisor: "Tripadvisor" },
        helpText: "Leave empty for Google. Other sites need to be linked in the app first."
      }
    ],
    request: (bundle) => ({
      path: auditPath(bundle, "/review-requests"),
      json: {
        customers: lines(bundle.inputData.customers).join("\n"),
        channel: bundle.inputData.channel || "email",
        ...(bundle.inputData.destination ? { destination: bundle.inputData.destination } : {})
      }
    }),
    result: ({ queued, totals }) => ({
      ...queued,
      ...(totals ? { total_sent: totals.sent, total_queued: totals.queued } : {})
    }),
    sample: { queued: 2, optedOut: 0, recent: 1, skipped: 0 }
  }),
  action({
    key: "create_client_link",
    noun: "Client Link",
    label: "Create Client Report Link",
    description: "Creates a branded link and PDF of an audit for a client.",
    inputFields: [
      AUDIT_FIELD,
      { key: "client_name", label: "Client name" },
      { key: "expires_days", label: "Expires after days", type: "integer" }
    ],
    request: (bundle) => ({
      path: auditPath(bundle, "/share"),
      json: {
        ...(bundle.inputData.client_name ? { client_name: bundle.inputData.client_name } : {}),
        ...(bundle.inputData.expires_days ? { expires_days: Number(bundle.inputData.expires_days) } : {})
      }
    }),
    result: (data) => data.share || data,
    sample: {
      id: "abc",
      clientName: "Acme",
      shareUrl: "https://seofixkit.com/r/abc",
      pdfUrl: "https://seofixkit.com/r/abc.pdf"
    }
  }),
  action({
    key: "email_client_report",
    noun: "Client Report",
    label: "Email Report to Client",
    description: "Sends the branded report email to the client addresses on the site's scheduled check. Agency plan.",
    inputFields: [AUDIT_FIELD],
    request: (bundle) => ({ path: auditPath(bundle, "/send-to-clients"), json: {} }),
    result: ({ sent }) => ({
      sent: sent?.count ?? 0,
      failed: (sent?.failed || []).join("\n"),
      summary_included: Boolean(sent?.summaryIncluded)
    }),
    sample: { sent: 1, failed: "", summary_included: true }
  }),
  action({
    key: "record_outreach",
    noun: "Outreach",
    label: "Record Outreach",
    description: "Saves where you are with a site you asked for a link.",
    inputFields: [
      AUDIT_FIELD,
      { key: "domain", label: "Prospect domain", required: true },
      {
        key: "status",
        label: "Status",
        required: true,
        choices: { contacted: "Contacted", replied: "Replied", won: "Won", lost: "Lost", skipped: "Skipped" }
      },
      { key: "note", label: "Note" },
      { key: "link_url", label: "Live link URL" }
    ],
    request: (bundle) => ({
      method: "PUT",
      path: auditPath(bundle, "/outreach"),
      json: {
        domain: bundle.inputData.domain,
        status: bundle.inputData.status,
        note: bundle.inputData.note || "",
        link_url: bundle.inputData.link_url || ""
      }
    }),
    result: (data) => ({ id: data.outreach?.domain, ...data.outreach }),
    sample: { id: "blog.example", domain: "blog.example", status: "contacted" }
  }),
  action({
    key: "add_to_do_not_contact",
    noun: "Do-Not-Contact Entry",
    label: "Add to Do-Not-Contact List",
    description:
      "Stops outreach to an email address or a whole domain across every site in your account, for example when your CRM marks someone unsubscribed.",
    inputFields: [
      { key: "entry", label: "Email or domain", required: true, helpText: "Like editor@blog.com or blog.com." },
      {
        key: "reason",
        label: "Reason",
        choices: { opted_out: "Asked to be removed", refused: "Said no", manual: "Other" }
      },
      { key: "site", label: "Your site it came from" }
    ],
    request: (bundle) => ({
      path: "/v1/outreach/do-not-contact",
      json: {
        entries: bundle.inputData.entry,
        reason: bundle.inputData.reason || "opted_out",
        site: bundle.inputData.site || ""
      }
    }),
    result: (data) => ({ id: "do-not-contact", added: data.added ?? 0, count: data.count ?? 0 }),
    sample: { id: "do-not-contact", added: 1, count: 12 }
  }),
  action({
    key: "add_chart_note",
    noun: "Chart Note",
    label: "Add a Chart Note",
    description: "Adds a dated note, like a launch or a migration, to a site's charts.",
    inputFields: [
      { key: "host", label: "Site", required: true },
      { key: "day", label: "Date", required: true, helpText: "YYYY-MM-DD, not in the future." },
      { key: "text", label: "Note", required: true }
    ],
    request: (bundle) => ({
      path: `/v1/sites/${encodeURIComponent(bundle.inputData.host)}/notes`,
      json: { day: String(bundle.inputData.day).slice(0, 10), text: bundle.inputData.text }
    }),
    result: (data) => ({ site: data.site, ...data.note }),
    sample: { id: "n1", site: "example.com", day: "2026-12-05", text: "New pricing page" }
  }),
  action({
    key: "submit_urls_to_bing",
    noun: "Bing Submission",
    label: "Submit URLs to Bing",
    description: "Asks Bing to crawl up to 100 URLs of a connected site now.",
    inputFields: [
      { key: "site", label: "Site" },
      { key: "urls", label: "URLs", required: true, list: true }
    ],
    request: (bundle) => ({
      path: "/v1/bing/submit-urls",
      json: {
        ...(bundle.inputData.site ? { site: bundle.inputData.site } : {}),
        urls: lines(bundle.inputData.urls).slice(0, 100)
      }
    }),
    sample: { submitted: 2, quotaLeftToday: 98 }
  }),
  action({
    key: "ask_audit",
    noun: "Answer",
    label: "Ask About an Audit",
    description: "Answers a plain-language question from an audit's findings. Paid plans; uses the AI allowance.",
    inputFields: [AUDIT_FIELD, { key: "question", label: "Question", required: true }],
    request: (bundle) => ({ path: auditPath(bundle, "/ask"), json: { question: bundle.inputData.question } }),
    result: ({ answer, findings, reportId }) => ({
      answer,
      report_id: reportId,
      findings: (findings || []).map((row) => row.title || row).join("\n")
    }),
    sample: { answer: "Fix the missing titles on /pricing first.", report_id: "example-com-abc123" }
  })
];

const getIssues = action({
  key: "get_issues",
  noun: "Issue",
  label: "Get Audit Issues",
  description: "Lists an audit's problems with their fixes.",
  inputFields: [AUDIT_FIELD],
  request: (bundle) => ({ method: "GET", path: auditPath(bundle, "/issues") }),
  result: (data) => (data.issues || []).map((issue, index) => ({ id: issue.id || String(index), ...issue })),
  sample: { id: "missing-description", title: "Missing meta description", severity: "warning" }
});

const AI_SITE_FIELD = {
  key: "site",
  label: "Site",
  required: true,
  helpText: "A domain or URL tracked under AI visibility, like example.com."
};

const bareSite = (value) =>
  String(value || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .split(/[/?#]/, 1)[0]
    .replace(/^www\./i, "")
    .toLowerCase();

async function findAiSite(z, value) {
  const wanted = bareSite(value);
  const response = await z.request({ url: `${API}/v1/ai-visibility/sites` });
  return (response.data?.sites || []).find((site) => site.id === value || bareSite(site.host) === wanted) || null;
}

async function requireAiSite(z, value) {
  const site = await findAiSite(z, value);
  if (!site) throw new Error(`${bareSite(value)} isn't tracked under AI visibility yet. Use Track AI Questions first.`);
  return site;
}

const pct = (value) => (typeof value === "number" ? value : null);

const AI_QUESTION_LIMIT = 25;

// The API refuses more than 25 questions with PROMPT_LIMIT; say so here too, before anything is sent.
function checkQuestionRoom(host, existing, adding) {
  const key = (prompt) =>
    String(prompt?.text || prompt || "")
      .trim()
      .toLowerCase();
  const before = new Set(existing.map(key).filter(Boolean));
  const after = new Set([...before, ...adding.map(key).filter(Boolean)]);
  if (after.size <= AI_QUESTION_LIMIT) return;
  const room = Math.max(0, AI_QUESTION_LIMIT - before.size);
  throw new Error(
    `PROMPT_LIMIT: ${host} can track up to ${AI_QUESTION_LIMIT} AI questions. It tracks ${before.size}, so there is room for ${room} more, and this step adds ${after.size - before.size} new. Remove some questions first or send fewer.`
  );
}

const SEGMENT_FIELDS = [
  ["nonbranded:all", "non_branded"],
  ["branded:all", "branded"],
  ["nonbranded:commercial", "non_branded_commercial"],
  ["all:informational", "informational"],
  ["all:commercial", "commercial"],
  ["all:transactional", "transactional"]
];

// Branded questions name the brand and inflate the headline rate; these split it.
const segmentFields = (summary) =>
  Object.fromEntries(
    SEGMENT_FIELDS.flatMap(([key, name]) => {
      const cell = summary.segments?.cells?.[key];
      return [
        [`${name}_mention_rate`, cell?.mentionRate ?? null],
        [`${name}_citation_rate`, cell?.citationRate ?? null],
        [`${name}_share_of_voice`, cell?.share ?? null]
      ];
    })
  );

function aiSiteResult(site, added) {
  return {
    id: site.id,
    host: site.host,
    questions_tracked: (site.prompts || []).length,
    ...(added === undefined ? {} : { questions_added: added }),
    questions: (site.prompts || []).map((prompt) => prompt.text || prompt).join("\n"),
    can_run_now: Boolean(site.canRunNow)
  };
}

const trackAiQuestions = {
  key: "track_ai_questions",
  noun: "AI Question",
  display: {
    label: "Track AI Questions",
    description:
      "Adds questions to ask ChatGPT, Gemini and other AI engines about a site, and starts tracking the site if it isn't yet. Pro and Agency plans."
  },
  operation: {
    inputFields: [
      AI_SITE_FIELD,
      {
        key: "questions",
        label: "Questions",
        required: true,
        list: true,
        helpText: "Questions buyers ask, one per line, like best plumber in Austin."
      }
    ],
    perform: async (z, bundle) => {
      const questions = lines(bundle.inputData.questions);
      const site = await findAiSite(z, bundle.inputData.site);
      checkQuestionRoom(site?.host || bareSite(bundle.inputData.site), site?.prompts || [], questions);
      if (!site) {
        const created = await z.request({
          url: `${API}/v1/ai-visibility/sites`,
          method: "POST",
          json: { url: bareSite(bundle.inputData.site), prompts: questions }
        });
        return aiSiteResult(created.data.site, created.data.site.prompts?.length ?? questions.length);
      }
      const before = (site.prompts || []).length;
      const updated = await z.request({
        url: `${API}/v1/ai-visibility/sites/${encodeURIComponent(site.id)}`,
        method: "PATCH",
        json: { prompts: [...(site.prompts || []), ...questions] }
      });
      return aiSiteResult(updated.data.site, Math.max(0, (updated.data.site.prompts || []).length - before));
    },
    sample: {
      id: "5b0e6f3a-0000-4000-8000-000000000000",
      host: "example.com",
      questions_tracked: 12,
      questions_added: 2,
      questions: "best plumber in Austin\nemergency plumber near me",
      can_run_now: true
    }
  }
};

const runAiVisibilityCheck = {
  key: "run_ai_visibility_check",
  noun: "AI Visibility Check",
  display: {
    label: "Run AI Visibility Check",
    description:
      "Asks every tracked question on every engine within 15 minutes. Once per site per 24 hours. Use Get AI Visibility for the results once it finishes."
  },
  operation: {
    inputFields: [AI_SITE_FIELD],
    perform: async (z, bundle) => {
      const site = await requireAiSite(z, bundle.inputData.site);
      const response = await z.request({
        url: `${API}/v1/ai-visibility/sites/${encodeURIComponent(site.id)}/run`,
        method: "POST",
        json: {}
      });
      return { id: site.id, host: site.host, queued: Boolean(response.data?.queued) };
    },
    sample: { id: "5b0e6f3a-0000-4000-8000-000000000000", host: "example.com", queued: true }
  }
};

const getAiVisibility = {
  key: "get_ai_visibility",
  noun: "AI Visibility",
  display: {
    label: "Get AI Visibility",
    description: "Finds a site's latest AI visibility: how often AI engines name it, cite it and lose citations."
  },
  operation: {
    inputFields: [AI_SITE_FIELD],
    perform: async (z, bundle) => {
      const found = await findAiSite(z, bundle.inputData.site);
      if (!found) return [];
      const response = await z.request({ url: `${API}/v1/ai-visibility/sites/${encodeURIComponent(found.id)}` });
      const site = response.data?.site || found;
      const summary = site.latest?.summary || {};
      const engines = Object.entries(summary.byProvider || {});
      const lost = summary.lostCitations || [];
      return [
        {
          id: site.id,
          host: site.host,
          checked_at: site.latest?.finishedAt || null,
          mention_rate: pct(summary.mentionRate),
          citation_rate: pct(summary.citationRate),
          share_of_voice: pct((summary.shareOfVoice || []).find((entry) => entry.isBrand)?.share),
          lost_citations_count: lost.length,
          lost_citations: lost
            .map((row) => [row.source, row.prompt, (row.replacedBy || []).join(", ")].filter(Boolean).join(" · "))
            .join("\n"),
          engines: engines
            .map(
              ([engine, row]) => `${engine}: named ${pct(row.mentionRate) ?? 0}%, cited ${pct(row.citationRate) ?? 0}%`
            )
            .join("\n"),
          ...Object.fromEntries(
            engines.flatMap(([engine, row]) => [
              [`${engine}_mention_rate`, pct(row.mentionRate)],
              [`${engine}_citation_rate`, pct(row.citationRate)]
            ])
          ),
          ...segmentFields(summary),
          questions_tracked: (site.prompts || []).length,
          can_run_now: Boolean(site.canRunNow)
        }
      ];
    },
    sample: {
      id: "5b0e6f3a-0000-4000-8000-000000000000",
      host: "example.com",
      checked_at: "2026-12-06T09:00:00.000Z",
      mention_rate: 42.5,
      citation_rate: 18,
      share_of_voice: 31.2,
      lost_citations_count: 1,
      lost_citations: "openai · best plumber in Austin · rival.com",
      engines: "openai: named 50%, cited 20%",
      openai_mention_rate: 50,
      openai_citation_rate: 20,
      non_branded_mention_rate: 24,
      non_branded_citation_rate: 9,
      non_branded_share_of_voice: 18,
      branded_mention_rate: 96,
      questions_tracked: 12,
      can_run_now: true
    }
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
  creates: Object.fromEntries(
    [startAudit, ...moreCreates, trackAiQuestions, runAiVisibilityCheck].map((create) => [create.key, create])
  ),
  searches: { [findAudit.key]: findAudit, [getIssues.key]: getIssues, [getAiVisibility.key]: getAiVisibility }
};
