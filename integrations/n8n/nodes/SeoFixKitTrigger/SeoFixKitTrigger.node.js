const { API, EVENTS, verifySignature, withReportLink } = require("../shared.js");

async function call(context, method, url, body) {
  return context.helpers.httpRequestWithAuthentication.call(context, "seoFixKitApi", {
    method,
    url: `${API}${url}`,
    json: true,
    ...(body ? { body } : {})
  });
}

class SeoFixKitTrigger {
  description = {
    displayName: "SEO Fix Kit Trigger",
    name: "seoFixKitTrigger",
    icon: "file:seofixkit.svg",
    group: ["trigger"],
    version: 1,
    subtitle: '={{$parameter["events"].join(", ")}}',
    description: "Runs the workflow when an audit finishes, a page breaks or another SEO Fix Kit event happens",
    defaults: { name: "SEO Fix Kit Trigger" },
    inputs: [],
    outputs: ["main"],
    credentials: [{ name: "seoFixKitApi", required: true }],
    webhooks: [{ name: "default", httpMethod: "POST", responseMode: "onReceived", path: "webhook" }],
    properties: [
      {
        displayName: "Events",
        name: "events",
        type: "multiOptions",
        required: true,
        default: ["audit.completed"],
        options: EVENTS
      },
      {
        displayName: "Only for Site",
        name: "site",
        type: "string",
        default: "",
        placeholder: "example.com",
        description: "Leave empty to run for every site"
      }
    ]
  };

  webhookMethods = {
    default: {
      async checkExists() {
        return Boolean(this.getWorkflowStaticData("node").webhookId);
      },
      async create() {
        const site = String(this.getNodeParameter("site", "") || "").trim();
        const response = await call(this, "POST", "/v1/webhooks", {
          url: this.getNodeWebhookUrl("default"),
          events: this.getNodeParameter("events"),
          ...(site ? { sites: [site] } : {})
        });
        const data = this.getWorkflowStaticData("node");
        data.webhookId = response.webhook?.id;
        data.signingSecret = response.signingSecret || "";
        return Boolean(data.webhookId);
      },
      async delete() {
        const data = this.getWorkflowStaticData("node");
        if (data.webhookId) {
          try {
            await call(this, "DELETE", `/v1/webhooks/${encodeURIComponent(data.webhookId)}`);
          } catch (error) {
            if (error?.httpCode !== "404" && error?.response?.status !== 404) return false;
          }
        }
        delete data.webhookId;
        delete data.signingSecret;
        return true;
      }
    }
  };

  async webhook() {
    const request = this.getRequestObject();
    const { signingSecret } = this.getWorkflowStaticData("node");
    const raw = request.rawBody ? request.rawBody.toString() : JSON.stringify(this.getBodyData());
    if (!verifySignature(signingSecret, this.getHeaderData()["x-seofixkit-signature"], raw)) {
      this.getResponseObject().status(401).send("Signature check failed.");
      return { noWebhookResponse: true };
    }
    return { workflowData: [this.helpers.returnJsonArray([withReportLink(this.getBodyData())])] };
  }
}

module.exports = { SeoFixKitTrigger };
