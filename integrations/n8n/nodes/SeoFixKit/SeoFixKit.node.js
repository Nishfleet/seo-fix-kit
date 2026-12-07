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
      { displayName: "Question", name: "question", type: "string", required: true, default: "", ...show("askAudit") }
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
