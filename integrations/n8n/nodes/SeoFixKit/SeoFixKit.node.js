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
    const id = encodeURIComponent(context.getNodeParameter("auditId", item));
    const response = await call(context, "GET", `/v1/audits/${id}/issues`);
    return response.issues || [];
  },
  async findLatestAudit(context, item) {
    const wanted = siteHost(context.getNodeParameter("site", item));
    const response = await call(context, "GET", "/v1/audits");
    const match = (response.audits || []).find((audit) => siteHost(audit.target_host || audit.url) === wanted);
    return match ? [{ ...match, report_link: reportLink(match.report_id) }] : [];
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
    description: "Start SEO audits and read their results",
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
        ...show("getAudit", "getIssues")
      },
      {
        displayName: "Site",
        name: "site",
        type: "string",
        required: true,
        default: "",
        placeholder: "example.com",
        ...show("findLatestAudit")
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
