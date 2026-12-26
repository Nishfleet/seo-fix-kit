/** @param {string} name */
const ref = (name) => ({ $ref: `#/components/responses/${name}` });
/** @param {string} description */
const anyObject = (description) => ({
  description,
  content: { "application/json": { schema: { type: "object", additionalProperties: true } } }
});
/** @param {...(400 | 401 | 402 | 404 | 409 | 429)} codes */
const errors = (...codes) =>
  Object.fromEntries(
    codes.map((code) => [
      code,
      ref(
        {
          400: "BadRequest",
          401: "Unauthorized",
          402: "PlanRequired",
          404: "NotFound",
          409: "AuditNotReady",
          429: "BadRequest"
        }[code]
      )
    ])
  );
/** @param {Record<string, unknown>} properties @param {{ required?: string[], example?: unknown }} [options] */
const jsonBody = (properties, { required = [], example } = {}) => ({
  required: true,
  content: {
    "application/json": {
      schema: { type: "object", ...(required.length ? { required } : {}), properties },
      ...(example ? { example } : {})
    }
  }
});

const AGENCY = "Agency Workspace only.";
const host = [{ $ref: "#/components/parameters/Host" }];
const audit = [{ $ref: "#/components/parameters/AuditId" }];
const summaryLists = {
  headline: { type: "string", maxLength: 300, description: "One-line headline. Leave out to keep the saved one." },
  wins: {
    type: "array",
    maxItems: 6,
    items: { type: "string", maxLength: 300 },
    description: "Up to 6 wins, in plain words. Leave out to keep the saved list."
  },
  problems: {
    type: "array",
    maxItems: 6,
    items: { type: "string", maxLength: 300 },
    description: "Up to 6 problems, in plain words. Leave out to keep the saved list."
  },
  next_steps: {
    type: "array",
    maxItems: 6,
    items: { type: "string", maxLength: 300 },
    description: "Up to 6 next steps, in plain words. Leave out to keep the saved list."
  }
};

export const AGENCY_PATHS = {
  "/v1/agency/clients": {
    get: {
      operationId: "listAgencyClients",
      summary: "List agency clients",
      description: `Every client site with its latest score, the score before it and the change, the latest audit id, how many fixes were applied (implementation) and portal users. Pass hosts to compare up to 10 clients side by side. ${AGENCY}`,
      tags: ["Agency"],
      parameters: [
        {
          name: "hosts",
          in: "query",
          required: false,
          description: "Comma-separated client domains to compare, at most 10.",
          schema: { type: "string" }
        },
        {
          name: "archived",
          in: "query",
          required: false,
          description: "true to include archived clients.",
          schema: { type: "string", enum: ["true", "false"] }
        }
      ],
      responses: { 200: anyObject("Clients and the client portal URL."), ...errors(400, 401, 402) }
    }
  },
  "/v1/agency/clients/{host}": {
    parameters: host,
    patch: {
      operationId: "updateAgencyClient",
      summary: "Rename, archive or restore a client",
      description: `Sets a client's display name, language and time zone, or archives it (pauses its scheduled checks, AI tracking, rank checks and Autopilot) and restores it. ${AGENCY}`,
      tags: ["Agency"],
      requestBody: jsonBody(
        {
          name: {
            type: "string",
            maxLength: 120,
            description: "Display name for reports and the client portal, up to 120 characters."
          },
          archived: {
            type: "boolean",
            description: "true archives the client and pauses its scheduled work; false restores it."
          },
          language: { type: "string", maxLength: 8, description: "Language for the client's reports, like es." },
          time_zone: {
            type: "string",
            maxLength: 64,
            description: "IANA time zone, like Europe/Madrid. The client's scheduled checks move to it."
          }
        },
        { example: { name: "Acme Widgets", language: "es" } }
      ),
      responses: { 200: anyObject("The saved client."), ...errors(400, 401, 402, 404) }
    }
  },
  "/v1/agency/clients/{host}/log": {
    parameters: host,
    get: {
      operationId: "getAgencyWorkLog",
      summary: "Read a client's work log",
      description: `Everything done for a client, newest first: audits, applied fixes, client links, proposals and their first view, notes and client approvals. ${AGENCY}`,
      tags: ["Agency"],
      responses: { 200: anyObject("The work log entries."), ...errors(401, 402, 404) }
    },
    post: {
      operationId: "addAgencyWorkNote",
      summary: "Add a note to a client's work log",
      description: `Records work done outside SEO Fix Kit, like a call or a content update. Notes also feed the "what we did" list when you edit a client summary. ${AGENCY}`,
      tags: ["Agency"],
      requestBody: jsonBody(
        {
          note: { type: "string", maxLength: 500, description: "What was done, in plain words, up to 500 characters." }
        },
        { required: ["note"], example: { note: "Rewrote the service pages" } }
      ),
      responses: { 200: anyObject("The updated work log."), ...errors(400, 401, 402, 404) }
    }
  },
  "/v1/agency/clients/{host}/report": {
    parameters: host,
    put: {
      operationId: "setClientReport",
      summary: "Set who gets a client's scheduled report",
      description: `Sets the client emails (up to 5) that get a branded email after each scheduled check, the client name, and the summary mode: off, review (we draft a summary and hold the client email until you approve and send it) or publish (we write it and send it). Leave a field out to keep it. The site needs a scheduled check. ${AGENCY}`,
      tags: ["Agency"],
      requestBody: jsonBody(
        {
          emails: {
            type: "array",
            maxItems: 5,
            items: { type: "string", format: "email" },
            description: "Up to 5 client addresses that get the report email. An empty list stops the emails."
          },
          client_name: { type: "string", maxLength: 120, description: "Name used in the email's greeting." },
          summary_mode: {
            type: "string",
            enum: ["off", "review", "publish"],
            description:
              "off sends the report email without a summary; review drafts a summary and holds the client email until you approve and send it; publish writes the summary and sends it."
          },
          summary_fallback: {
            type: "string",
            enum: ["send", "skip"],
            description:
              "In review mode, what happens if nobody approves within 3 days: send without the summary, or skip."
          }
        },
        { example: { emails: ["owner@client.example"], summary_mode: "review" } }
      ),
      responses: { 200: anyObject("The saved recipients and mode."), ...errors(400, 401, 402, 404) }
    }
  },
  "/v1/agency/clients/{host}/portal-users": {
    parameters: host,
    get: {
      operationId: "listPortalUsers",
      summary: "List a client's portal logins",
      description: `The client's people who can sign in to your client portal, with when they last signed in. ${AGENCY}`,
      tags: ["Agency"],
      responses: { 200: anyObject("The portal logins."), ...errors(400, 401, 402) }
    },
    post: {
      operationId: "addPortalUser",
      summary: "Give a client a portal login",
      description: `Adds a portal login for the client and emails them a branded invite with the portal link. Up to 500 logins. ${AGENCY}`,
      tags: ["Agency"],
      requestBody: jsonBody(
        {
          email: {
            type: "string",
            format: "email",
            description: "The client's email address. They get an invite with the portal link."
          }
        },
        { required: ["email"], example: { email: "owner@client.example" } }
      ),
      responses: {
        200: anyObject("The portal URL and whether the invite went out."),
        ...errors(400, 401, 402, 404, 429)
      }
    },
    delete: {
      operationId: "removePortalUser",
      summary: "Remove a client's portal login",
      description: `Ends a portal login straight away. ${AGENCY}`,
      tags: ["Agency"],
      parameters: [
        {
          name: "email",
          in: "query",
          required: true,
          description: "The login's email address.",
          schema: { type: "string", format: "email" }
        }
      ],
      responses: { 200: anyObject("The removed login."), ...errors(400, 401, 402, 404) }
    }
  },
  "/v1/agency/intake-links": {
    post: {
      operationId: "createIntakeLink",
      summary: "Get a client intake link",
      description: `Returns the intake form link for a client (or a general one without host). New clients fill in goals, competitors, keywords and location, and the answers land on the Agency page. Calling again returns the same link; send rotate true to turn the old link off and get a new one. ${AGENCY}`,
      tags: ["Agency"],
      requestBody: jsonBody(
        {
          host: { type: "string", description: "An existing client's domain; leave out for a new-client link." },
          rotate: {
            type: "boolean",
            description: "Turn the current link off and return a new one, for a link that was shared too widely."
          }
        },
        { example: { host: "client.example" } }
      ),
      responses: { 200: anyObject("The intake link, with its id."), ...errors(400, 401, 402, 404) }
    }
  },
  "/v1/agency/intake-links/{intake_link_id}": {
    parameters: [
      {
        name: "intake_link_id",
        in: "path",
        required: true,
        description: "The intake link id from createIntakeLink.",
        schema: { type: "string" }
      }
    ],
    delete: {
      operationId: "revokeIntakeLink",
      summary: "Turn off an intake link",
      description: `Stops an intake link from taking answers. The form then says the link is gone. Get a new link with createIntakeLink. ${AGENCY}`,
      tags: ["Agency"],
      responses: { 200: anyObject("The revoked intake link."), ...errors(401, 402, 404) }
    }
  },
  "/v1/agency/proposals/{proposal_id}": {
    parameters: [
      {
        name: "proposal_id",
        in: "path",
        required: true,
        description: "The proposal id from listProposals or createProposal.",
        schema: { type: "string" }
      }
    ],
    delete: {
      operationId: "revokeProposal",
      summary: "Withdraw a proposal",
      description: `Takes a proposal page down so its link stops working. ${AGENCY}`,
      tags: ["Agency"],
      responses: { 200: anyObject("The revoked proposal."), ...errors(401, 402, 404) }
    }
  },
  "/v1/audits/{audit_id}/shares/{share_id}": {
    parameters: [
      ...audit,
      {
        name: "share_id",
        in: "path",
        required: true,
        description: "The client link id from listClientLinks or createClientLink.",
        schema: { type: "string" }
      }
    ],
    delete: {
      operationId: "revokeClientLink",
      summary: "Revoke a client link",
      description: "Stops a white-label client link and its PDF from working.",
      tags: ["Agency"],
      responses: { 200: anyObject("The revoked link."), ...errors(401, 402, 404, 409) }
    }
  },
  "/v1/agency/prospects": {
    get: {
      operationId: "listProspects",
      summary: "List the latest prospect batch",
      description: `The latest batch of prospect checks, neediest first, with each site's score and top problems. ${AGENCY}`,
      tags: ["Agency"],
      responses: { 200: anyObject("The batch and its prospects."), ...errors(401, 402) }
    },
    post: {
      operationId: "startProspects",
      summary: "Check a list of prospect sites",
      description: `Queues one-page checks for up to 50 prospect sites a day and ranks them by how much help they need. Poll listProspects for results. ${AGENCY}`,
      tags: ["Agency"],
      requestBody: jsonBody(
        {
          urls: {
            type: "array",
            maxItems: 500,
            items: { type: "string" },
            description: "Websites or bare domains to check. Up to 50 are checked a day."
          },
          list: { type: "string", description: "Or a pasted list or CSV, one site per line." }
        },
        { example: { urls: ["https://dentist-one.example", "dentist-two.example"] } }
      ),
      responses: { 202: anyObject("How many were queued and the batch so far."), ...errors(400, 401, 402, 429) }
    }
  },
  "/v1/agency/leads": {
    post: {
      operationId: "findLeads",
      summary: "Find local businesses to pitch",
      description: `Lists businesses of one type in a city from OpenStreetMap, with website, phone, email and address. 25 new searches a day; repeats within 7 days are free. ${AGENCY}`,
      tags: ["Agency"],
      requestBody: jsonBody(
        {
          category: { type: "string", description: "A type key like dentist, plumber or restaurant." },
          city: { type: "string", maxLength: 120, description: "City or town to search in, like Leeds." }
        },
        { required: ["category", "city"], example: { category: "dentist", city: "Leeds" } }
      ),
      responses: { 200: anyObject("The leads and the data attribution."), ...errors(400, 401, 402, 429) }
    }
  },
  "/v1/agency/proposals": {
    get: {
      operationId: "listProposals",
      summary: "List proposals",
      description: `Open proposals with their link, price, projected score and when the client first opened them. ${AGENCY}`,
      tags: ["Agency"],
      responses: { 200: anyObject("The proposals."), ...errors(401, 402) }
    }
  },
  "/v1/audits/{audit_id}/proposals": {
    parameters: audit,
    post: {
      operationId: "createProposal",
      summary: "Make a priced proposal from an audit",
      description: `Turns picked fixes from the audit's repair plan into a proposal page with the price, the score after the work and a booking link. You get an email and a proposal.viewed webhook when the client first opens it. ${AGENCY}`,
      tags: ["Agency"],
      requestBody: jsonBody(
        {
          title: { type: "string", maxLength: 120, description: "Proposal title. Defaults to SEO repair plan." },
          client_name: { type: "string", maxLength: 120, description: "Client name shown on the proposal." },
          items: { type: "array", maxItems: 60, items: { type: "string" }, description: "Repair plan titles." },
          price: { type: "number", description: "Price in the currency's main unit, above 0 and at most 10,000,000." },
          currency: {
            type: "string",
            maxLength: 3,
            description: "USD (the default), EUR, GBP, INR, AUD, CAD, BRL, SGD, AED or ZAR."
          },
          billing: {
            type: "string",
            enum: ["once", "month"],
            description:
              "How the price is shown on the proposal: once for a one-time price (the default), or month for a monthly one."
          },
          booking_url: { type: "string", maxLength: 500, description: "An https link where the client books a call." },
          note: { type: "string", maxLength: 800, description: "A note to the client, shown on the proposal." }
        },
        {
          required: ["price", "items"],
          example: { title: "SEO repair plan", items: ["Missing title"], price: 900, currency: "USD" }
        }
      ),
      responses: { 201: anyObject("The proposal and its link."), ...errors(400, 401, 402, 404, 409) }
    }
  },
  "/v1/audits/{audit_id}/shares": {
    parameters: audit,
    get: {
      operationId: "listClientLinks",
      summary: "List an audit's client links",
      description: "The white-label client links for this audit, with their URL, PDF URL and last view.",
      tags: ["Agency"],
      responses: { 200: anyObject("The client links."), ...errors(401, 402, 404, 409) }
    }
  },
  "/v1/audits/{audit_id}/share": {
    parameters: audit,
    post: {
      operationId: "createClientLink",
      summary: "Create a white-label client link",
      description:
        "Creates a branded link (and PDF) for the audit, on your report domain when one is verified. Optional password, hint and expiry.",
      tags: ["Agency"],
      requestBody: jsonBody(
        {
          client_name: {
            type: "string",
            maxLength: 120,
            description: "Name shown on the report. Defaults to the site's domain."
          },
          password: {
            type: "string",
            description: "Optional password, at least 10 characters, that the client enters to open the report."
          },
          password_hint: { type: "string", maxLength: 120, description: "A hint shown above the password box." },
          expires_days: {
            type: "integer",
            description: "Days until the link stops working, up to 180. Leave out for a link that doesn't expire."
          }
        },
        { example: { client_name: "Acme Widgets", expires_days: 30 } }
      ),
      responses: { 200: anyObject("The new link."), ...errors(400, 401, 402, 404, 409) }
    }
  },
  "/v1/audits/{audit_id}/client-summary": {
    parameters: audit,
    get: {
      operationId: "getClientSummary",
      summary: "Read an audit's client summary",
      description: `The plain-language summary for a language, whether it is published, the note, and recent work you can add. ${AGENCY}`,
      tags: ["Agency"],
      parameters: [
        {
          name: "language",
          in: "query",
          required: false,
          description: "Language code, like en or es.",
          schema: { type: "string", maxLength: 4 }
        }
      ],
      responses: { 200: anyObject("The summary."), ...errors(401, 402, 404, 409) }
    },
    post: {
      operationId: "draftClientSummary",
      summary: "Write a client summary draft",
      description: `Writes wins, problems and next steps in plain words in the chosen language as a draft. Clients only see it once it is published. ${AGENCY}`,
      tags: ["Agency"],
      requestBody: jsonBody(
        {
          language: {
            type: "string",
            maxLength: 4,
            description: "Language code, like en, es or de. Defaults to English."
          }
        },
        { example: { language: "en" } }
      ),
      responses: { 200: anyObject("The draft."), ...errors(400, 401, 402, 404, 409) }
    },
    put: {
      operationId: "editClientSummary",
      summary: "Edit or publish a client summary",
      description: `Edits the headline, lists and personal note, and publishes or unpublishes it. A published summary shows on client links, PDFs, the portal and scheduled report emails. ${AGENCY}`,
      tags: ["Agency"],
      requestBody: jsonBody(
        {
          language: {
            type: "string",
            maxLength: 4,
            description: "Language code of the summary to edit, like en, es or de. Defaults to English."
          },
          ...summaryLists,
          note: { type: "string", maxLength: 2000, description: "A personal note shown under the headline." },
          published: {
            type: "boolean",
            description: "true publishes the summary, false takes it down. Leave out to keep it as it is."
          },
          send: { type: "boolean", description: "With published true, email the report to the client now." }
        },
        { example: { language: "en", note: "Call me on Monday.", published: true } }
      ),
      responses: { 200: anyObject("The saved summary."), ...errors(400, 401, 402, 404, 409) }
    }
  },
  "/v1/audits/{audit_id}/send-to-clients": {
    parameters: audit,
    post: {
      operationId: "sendReportToClients",
      summary: "Email an audit's report to the client now",
      description: `Sends the branded report email to the client addresses on the site's scheduled check, with the published summary when there is one. Releases a report held for approval. 20 sends a day. ${AGENCY}`,
      tags: ["Agency"],
      responses: { 200: anyObject("How many emails were sent."), ...errors(401, 402, 404, 409, 429) }
    }
  }
};
