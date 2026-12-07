const { API, reportLink, siteHost } = require("../shared.js");

const show = (...operation) => ({ displayOptions: { show: { operation } } });

async function call(context, method, url, body) {
  return context.helpers.httpRequestWithAuthentication.call(context, "seoFixKitApi", {
    method,
    url: `${API}${url}`,
    json: true,
    ...(body ? { body } : {})
  });
}

const lines = (value) =>
  String(value || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

const auditPath = (context, item, tail) =>
  `/v1/audits/${encodeURIComponent(context.getNodeParameter("auditId", item))}${tail}`;

async function findAiSite(context, value) {
  const wanted = siteHost(value);
  const response = await call(context, "GET", "/v1/ai-visibility/sites");
  return (response.sites || []).find((site) => site.id === value || siteHost(site.host) === wanted) || null;
}

async function requireAiSite(context, value) {
  const site = await findAiSite(context, value);
  if (!site) throw new Error(`${siteHost(value)} isn't tracked under AI visibility yet. Use Track AI Questions first.`);
  return site;
}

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

const aiSiteRow = (site) => ({
  id: site.id,
  host: site.host,
  questions_tracked: (site.prompts || []).length,
  questions: (site.prompts || []).map((prompt) => prompt.text || prompt),
  can_run_now: Boolean(site.canRunNow)
});

const operations = {
  async startAudit(context, item) {
    const response = await call(context, "POST", "/v1/audits", {
      url: context.getNodeParameter("url", item),
      maxPages: context.getNodeParameter("maxPages", item, 10)
    });
    return [{ ...response.audit, audit_id: response.audit_id || response.audit?.audit_id }];
  },
  async getAudit(context, item) {
    const id = encodeURIComponent(context.getNodeParameter("auditId", item));
    const response = await call(context, "GET", `/v1/audits/${id}`);
    const audit = response.audit || response;
    return [{ ...audit, report_link: reportLink(audit.report_id) }];
  },
  async getIssues(context, item) {
    const response = await call(context, "GET", auditPath(context, item, "/issues"));
    return response.issues || [];
  },
  async findLatestAudit(context, item) {
    const wanted = siteHost(context.getNodeParameter("site", item));
    const response = await call(context, "GET", "/v1/audits");
    const match = (response.audits || []).find((audit) => siteHost(audit.target_host || audit.url) === wanted);
    return match ? [{ ...match, report_link: reportLink(match.report_id) }] : [];
  },
  async checkPage(context, item) {
    const response = await call(context, "POST", "/v1/page-check", { url: context.getNodeParameter("pageUrl", item) });
    return [response];
  },
  async addSite(context, item) {
    const response = await call(context, "POST", "/v1/projects", { host: context.getNodeParameter("site", item) });
    return [response.project || response];
  },
  async checkProspects(context, item) {
    const urls = lines(context.getNodeParameter("prospects", item));
    return [await call(context, "POST", "/v1/agency/prospects", { urls })];
  },
  async sendReviewRequests(context, item) {
    const destination = context.getNodeParameter("destination", item, "");
    const response = await call(context, "POST", auditPath(context, item, "/review-requests"), {
      customers: lines(context.getNodeParameter("customers", item)).join("\n"),
      channel: context.getNodeParameter("channel", item, "email"),
      ...(destination ? { destination } : {})
    });
    return [{ ...response.queued, totals: response.totals }];
  },
  async createClientLink(context, item) {
    const clientName = context.getNodeParameter("clientName", item, "");
    const expiresDays = context.getNodeParameter("expiresDays", item, 0);
    const response = await call(context, "POST", auditPath(context, item, "/share"), {
      ...(clientName ? { client_name: clientName } : {}),
      ...(expiresDays ? { expires_days: expiresDays } : {})
    });
    return [response.share || response];
  },
  async emailClientReport(context, item) {
    const response = await call(context, "POST", auditPath(context, item, "/send-to-clients"), {});
    return [response.sent || response];
  },
  async recordOutreach(context, item) {
    const response = await call(context, "PUT", auditPath(context, item, "/outreach"), {
      domain: context.getNodeParameter("domain", item),
      status: context.getNodeParameter("status", item),
      note: context.getNodeParameter("note", item, ""),
      link_url: context.getNodeParameter("linkUrl", item, "")
    });
    return [response.outreach || response];
  },
  async addToDoNotContact(context, item) {
    const site = context.getNodeParameter("dncSite", item, "");
    const response = await call(context, "POST", "/v1/outreach/do-not-contact", {
      entries: context.getNodeParameter("entry", item),
      reason: context.getNodeParameter("reason", item, "opted_out"),
      ...(site ? { site } : {})
    });
    return [{ added: response.added ?? 0, count: response.count ?? 0 }];
  },
  async addChartNote(context, item) {
    const site = encodeURIComponent(context.getNodeParameter("site", item));
    const response = await call(context, "POST", `/v1/sites/${site}/notes`, {
      day: String(context.getNodeParameter("day", item)).slice(0, 10),
      text: context.getNodeParameter("text", item)
    });
    return [{ site: response.site, ...response.note }];
  },
  async submitUrlsToBing(context, item) {
    const site = context.getNodeParameter("bingSite", item, "");
    const urls = lines(context.getNodeParameter("urls", item)).slice(0, 100);
    return [await call(context, "POST", "/v1/bing/submit-urls", { ...(site ? { site } : {}), urls })];
  },
  async askAudit(context, item) {
    const response = await call(context, "POST", auditPath(context, item, "/ask"), {
      question: context.getNodeParameter("question", item)
    });
    return [response];
  },
  async trackAiQuestions(context, item) {
    const value = context.getNodeParameter("aiSite", item);
    const questions = lines(context.getNodeParameter("questions", item));
    const site = await findAiSite(context, value);
    checkQuestionRoom(site?.host || siteHost(value), site?.prompts || [], questions);
    if (!site) {
      const created = await call(context, "POST", "/v1/ai-visibility/sites", {
        url: siteHost(value),
        prompts: questions
      });
      return [{ ...aiSiteRow(created.site), questions_added: (created.site.prompts || []).length }];
    }
    const before = (site.prompts || []).length;
    const updated = await call(context, "PATCH", `/v1/ai-visibility/sites/${encodeURIComponent(site.id)}`, {
      prompts: [...(site.prompts || []), ...questions]
    });
    return [{ ...aiSiteRow(updated.site), questions_added: Math.max(0, (updated.site.prompts || []).length - before) }];
  },
  async runAiVisibilityCheck(context, item) {
    const site = await requireAiSite(context, context.getNodeParameter("aiSite", item));
    const response = await call(context, "POST", `/v1/ai-visibility/sites/${encodeURIComponent(site.id)}/run`, {});
    return [{ id: site.id, host: site.host, queued: Boolean(response.queued) }];
  },
  async getAiVisibility(context, item) {
    const found = await findAiSite(context, context.getNodeParameter("aiSite", item));
    if (!found) return [];
    const response = await call(context, "GET", `/v1/ai-visibility/sites/${encodeURIComponent(found.id)}`);
    const site = response.site || found;
    const summary = site.latest?.summary || {};
    return [
      {
        ...aiSiteRow(site),
        checked_at: site.latest?.finishedAt || null,
        mention_rate: summary.mentionRate ?? null,
        citation_rate: summary.citationRate ?? null,
        share_of_voice: (summary.shareOfVoice || []).find((entry) => entry.isBrand)?.share ?? null,
        engines: Object.entries(summary.byProvider || {}).map(([engine, row]) => ({
          engine,
          mention_rate: row.mentionRate,
          citation_rate: row.citationRate,
          answers: row.answers
        })),
        lost_citations: summary.lostCitations || [],
        ...segmentFields(summary)
      }
    ];
  }
};

class SeoFixKit {
  description = {
    displayName: "SEO Fix Kit",
    name: "seoFixKit",
    icon: "file:seofixkit.svg",
    group: ["transform"],
    version: 1,
    subtitle: '={{$parameter["operation"]}}',
    description: "Run SEO audits, check pages, send review requests and work with clients",
    defaults: { name: "SEO Fix Kit" },
    inputs: ["main"],
    outputs: ["main"],
    usableAsTool: true,
    credentials: [{ name: "seoFixKitApi", required: true }],
    properties: [
      {
        displayName: "Operation",
        name: "operation",
        type: "options",
        noDataExpression: true,
        default: "startAudit",
        options: [
          { name: "Start Audit", value: "startAudit", action: "Start an audit", description: "Audit a site" },
          { name: "Get Audit", value: "getAudit", action: "Get an audit", description: "Status and report link" },
          { name: "Get Issues", value: "getIssues", action: "Get audit issues", description: "One item per problem" },
          {
            name: "Find Latest Audit",
            value: "findLatestAudit",
            action: "Find the latest audit of a site",
            description: "The most recent audit for a domain"
          },
          { name: "Check a Page", value: "checkPage", action: "Check a page", description: "Score and top problems" },
          { name: "Add a Site", value: "addSite", action: "Add a site", description: "And how to verify it" },
          {
            name: "Check Prospect Sites",
            value: "checkProspects",
            action: "Check prospect sites",
            description: "Agency plan"
          },
          {
            name: "Send Review Requests",
            value: "sendReviewRequests",
            action: "Send review requests",
            description: "Email or text a Google review link"
          },
          {
            name: "Create Client Report Link",
            value: "createClientLink",
            action: "Create a client report link",
            description: "Branded link and PDF"
          },
          {
            name: "Email Report to Client",
            value: "emailClientReport",
            action: "Email a report to the client",
            description: "Agency plan"
          },
          {
            name: "Record Outreach",
            value: "recordOutreach",
            action: "Record outreach to a site",
            description: "Where you are with a link prospect"
          },
          {
            name: "Add to Do-Not-Contact",
            value: "addToDoNotContact",
            action: "Add to the do-not-contact list",
            description: "Stop outreach to an email or domain"
          },
          { name: "Add a Chart Note", value: "addChartNote", action: "Add a chart note", description: "A dated note" },
          {
            name: "Submit URLs to Bing",
            value: "submitUrlsToBing",
            action: "Submit URLs to Bing",
            description: "Ask Bing to crawl now"
          },
          {
            name: "Ask About an Audit",
            value: "askAudit",
            action: "Ask a question about an audit",
            description: "Answered from its findings"
          },
          {
            name: "Track AI Questions",
            value: "trackAiQuestions",
            action: "Track questions asked of AI engines",
            description: "Starts tracking the site if needed"
          },
          {
            name: "Run AI Visibility Check",
            value: "runAiVisibilityCheck",
            action: "Run an AI visibility check",
            description: "Once per site per 24 hours"
          },
          {
            name: "Get AI Visibility",
            value: "getAiVisibility",
            action: "Get a site's AI visibility",
            description: "Mention, citation and lost citations"
          }
        ]
      },
      {
        displayName: "Site URL",
        name: "url",
        type: "string",
        required: true,
        default: "",
        placeholder: "https://example.com",
        ...show("startAudit")
      },
      {
        displayName: "Pages to Crawl",
        name: "maxPages",
        type: "number",
        typeOptions: { minValue: 1 },
        default: 10,
        ...show("startAudit")
      },
      {
        displayName: "Audit ID",
        name: "auditId",
        type: "string",
        required: true,
        default: "",
        ...show(
          "getAudit",
          "getIssues",
          "sendReviewRequests",
          "createClientLink",
          "emailClientReport",
          "recordOutreach",
          "askAudit"
        )
      },
      {
        displayName: "Site",
        name: "site",
        type: "string",
        required: true,
        default: "",
        placeholder: "example.com",
        ...show("findLatestAudit", "addSite", "addChartNote")
      },
      {
        displayName: "Page URL",
        name: "pageUrl",
        type: "string",
        required: true,
        default: "",
        placeholder: "https://example.com/pricing",
        ...show("checkPage")
      },
      {
        displayName: "Sites",
        name: "prospects",
        type: "string",
        typeOptions: { rows: 4 },
        required: true,
        default: "",
        description: "One site per line",
        ...show("checkProspects")
      },
      {
        displayName: "Customers",
        name: "customers",
        type: "string",
        typeOptions: { rows: 4 },
        required: true,
        default: "",
        description: "One customer per line: name, email, phone. Anyone asked in the last 90 days is skipped.",
        ...show("sendReviewRequests")
      },
      {
        displayName: "Send By",
        name: "channel",
        type: "options",
        default: "email",
        options: [
          { name: "Email", value: "email" },
          { name: "Text Message", value: "sms" }
        ],
        ...show("sendReviewRequests")
      },
      {
        displayName: "Review Site",
        name: "destination",
        type: "options",
        default: "",
        description:
          "Where customers leave the review. Facebook, Trustpilot and Tripadvisor need the site linked first.",
        options: [
          { name: "Google (Default)", value: "" },
          { name: "Facebook", value: "facebook" },
          { name: "Trustpilot", value: "trustpilot" },
          { name: "Tripadvisor", value: "tripadvisor" }
        ],
        ...show("sendReviewRequests")
      },
      { displayName: "Client Name", name: "clientName", type: "string", default: "", ...show("createClientLink") },
      {
        displayName: "Expires After Days",
        name: "expiresDays",
        type: "number",
        default: 0,
        description: "0 keeps the link open",
        ...show("createClientLink")
      },
      {
        displayName: "Prospect Domain",
        name: "domain",
        type: "string",
        required: true,
        default: "",
        placeholder: "blog.example",
        ...show("recordOutreach")
      },
      {
        displayName: "Status",
        name: "status",
        type: "options",
        default: "contacted",
        options: ["contacted", "replied", "won", "lost", "skipped"].map((value) => ({
          name: value.charAt(0).toUpperCase() + value.slice(1),
          value
        })),
        ...show("recordOutreach")
      },
      { displayName: "Note", name: "note", type: "string", default: "", ...show("recordOutreach") },
      { displayName: "Live Link URL", name: "linkUrl", type: "string", default: "", ...show("recordOutreach") },
      {
        displayName: "Email or Domain",
        name: "entry",
        type: "string",
        required: true,
        default: "",
        placeholder: "editor@blog.com or blog.com",
        ...show("addToDoNotContact")
      },
      {
        displayName: "Reason",
        name: "reason",
        type: "options",
        default: "opted_out",
        options: [
          { name: "Asked to Be Removed", value: "opted_out" },
          { name: "Said No", value: "refused" },
          { name: "Other", value: "manual" }
        ],
        ...show("addToDoNotContact")
      },
      {
        displayName: "Your Site It Came From",
        name: "dncSite",
        type: "string",
        default: "",
        placeholder: "example.com",
        ...show("addToDoNotContact")
      },
      {
        displayName: "Date",
        name: "day",
        type: "dateTime",
        required: true,
        default: "",
        ...show("addChartNote")
      },
      { displayName: "Note", name: "text", type: "string", required: true, default: "", ...show("addChartNote") },
      {
        displayName: "Site",
        name: "bingSite",
        type: "string",
        default: "",
        description: "Leave empty when only one Bing site is connected",
        ...show("submitUrlsToBing")
      },
      {
        displayName: "URLs",
        name: "urls",
        type: "string",
        typeOptions: { rows: 4 },
        required: true,
        default: "",
        description: "Up to 100, one per line",
        ...show("submitUrlsToBing")
      },
      { displayName: "Question", name: "question", type: "string", required: true, default: "", ...show("askAudit") },
      {
        displayName: "Site",
        name: "aiSite",
        type: "string",
        required: true,
        default: "",
        placeholder: "example.com",
        description: "A site tracked under AI visibility",
        ...show("trackAiQuestions", "runAiVisibilityCheck", "getAiVisibility")
      },
      {
        displayName: "Questions",
        name: "questions",
        type: "string",
        typeOptions: { rows: 4 },
        required: true,
        default: "",
        description: "Questions buyers ask AI engines, one per line",
        ...show("trackAiQuestions")
      }
    ]
  };

  async execute() {
    const items = this.getInputData();
    const out = [];
    for (let item = 0; item < items.length; item += 1) {
      try {
        const rows = await operations[this.getNodeParameter("operation", item)](this, item);
        for (const row of rows) out.push({ json: row, pairedItem: { item } });
      } catch (error) {
        if (!this.continueOnFail()) throw error;
        out.push({ json: { error: error.message }, pairedItem: { item } });
      }
    }
    return [out];
  }
}

module.exports = { SeoFixKit };
