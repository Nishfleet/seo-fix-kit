import { sellsGoods } from "./agent-readiness.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").AgentForm} AgentForm */
/** @typedef {import("./audit/types").AgentFormFacts} AgentFormFacts */
/** @typedef {{ url: string, unnamed: string[], submitNamed: boolean }} UnnamedForm */
/** @typedef {{ key: string, label: string, passed: boolean, detail?: string[] | UnnamedForm[] }} JobStep */
/** @typedef {ReturnType<typeof agentJobsCheck>["jobs"][number]} JobRow */
/** @typedef {{ status?: string, jobs?: JobRow[] }} AgentJobs */

/** @param {string} tag @param {string} name */
const attr = (tag, name) =>
  tag.match(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, "i"))?.[1] ??
  tag.match(new RegExp(`\\s${name}\\s*=\\s*'([^']*)'`, "i"))?.[1] ??
  tag.match(new RegExp(`\\s${name}\\s*=\\s*([^\\s"'>]+)`, "i"))?.[1] ??
  null;
const text = (markup = "") =>
  String(markup)
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const CAPTCHA =
  /\bg-recaptcha\b|recaptcha\/(?:api|enterprise)\.js|\bh-captcha\b|hcaptcha\.com\/1\/api\.js|\bcf-turnstile\b|challenges\.cloudflare\.com\/turnstile|\bfriendly-?captcha\b|arkoselabs\.com/i;
/** @type {[string, RegExp, string][]} */
const WIDGET_HOSTS = [
  ["Calendly", /calendly\.com/i, "book"],
  ["Acuity", /acuityscheduling\.com|as\.me\//i, "book"],
  ["OpenTable", /opentable\.[a-z.]+/i, "book"],
  ["Resy", /resy\.com/i, "book"],
  ["SevenRooms", /sevenrooms\.com/i, "book"],
  ["Booksy", /booksy\.com/i, "book"],
  ["Fresha", /fresha\.com/i, "book"],
  ["SimplyBook", /simplybook\.[a-z]+/i, "book"],
  ["Square Appointments", /squareup\.com\/appointments|square\.site\/book/i, "book"],
  ["Cal.com", /cal\.com\//i, "book"],
  ["HubSpot meetings", /meetings\.hubspot\.com/i, "book"],
  ["Typeform", /typeform\.com/i, "contact"],
  ["Jotform", /jotform\.com/i, "contact"],
  ["HubSpot form", /hsforms\.(?:com|net)|share\.hsforms/i, "contact"],
  ["Google Forms", /docs\.google\.com\/forms/i, "contact"]
];

const fieldText = (form = "") =>
  String(form)
    .replace(/<textarea\b([^>]*)>[\s\S]*?<\/textarea>/gi, "<textarea$1></textarea>")
    .replace(/<option\b[^>]*>[\s\S]*?<\/option>/gi, "")
    .replace(/\svalue\s*=\s*(?:"[^"]*"|'[^']*')/gi, "");

const tagsOnly = (markup = "") => String(markup).replace(/>[^<]*</g, "><");
const submitText = (raw = "") =>
  [
    ...[...String(raw).matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/gi)].map((match) => text(match[1])),
    ...[...String(raw).matchAll(/<input\b[^>]*type=["']?submit[^>]*>/gi)].map((match) => attr(match[0], "value") || "")
  ].join(" ");

/** @description The job a form does for a visitor. A payment or checkout counts only from the form's own markup or its submit button, so a quote form that asks whether the new site should take payments stays a contact form. */
export function formKind(raw = "") {
  const form = fieldText(raw);
  const open = form.match(/<form\b[^>]*>/i)?.[0] || "";
  const action = attr(open, "action") || "";
  const all = `${open} ${text(form)}`;
  if (/type=["']?search|role=["']search|name=["'](?:q|s|query|search)["']/i.test(form)) return "search";
  if (
    /type=["']?password/i.test(form) &&
    /sign ?up|register|create (?:an? |your )?account|start (?:your )?(?:free )?trial|get started|join/i.test(all)
  )
    return "signup";
  if (/type=["']?password/i.test(form)) return "login";
  if (
    /\/cart\b|add[-_ ]?to[-_ ]?(?:cart|bag|basket)|name=["'](?:id|variant_id|product_id|quantity)["']/i.test(
      `${action} ${form}`
    )
  )
    return "buy";
  if (/checkout|card[-_ ]?number|cc-number|payment/i.test(`${action} ${tagsOnly(form)} ${submitText(raw)}`))
    return "buy";
  if (/\bbook|reserv|appointment|schedule|party size|guests|check-?in/i.test(all)) return "book";
  if (/sign ?up|register|start (?:your )?(?:free )?trial|create (?:an? )?account/i.test(all)) return "signup";
  const fields = (form.match(/<(?:input|textarea|select)\b/gi) || []).length;
  if (/type=["']?email/i.test(form) && fields <= 2 && /subscribe|newsletter|updates/i.test(all)) return "newsletter";
  const reachable = /type=["']?(?:email|tel)\b|name=["'][^"']*(?:email|phone)/i.test(form);
  if (reachable && (/<textarea\b/i.test(form) || /contact|enquir|inquir|quote|message|get in touch/i.test(all)))
    return "contact";
  return "";
}

/** @returns {AgentFormFacts} */
export function agentFormFacts(html = "") {
  const source = String(html);
  const labelled = new Set(
    [...source.matchAll(/<label\b[^>]*\sfor\s*=\s*["']?([^"'\s>]+)/gi)].map((match) => match[1])
  );
  const forms = /** @type {AgentForm[]} */ (
    [...source.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/gi)]
      .map((match) => match[0])
      .map((form) => {
        const kind = formKind(form);
        if (!kind || kind === "search" || kind === "login" || kind === "newsletter") return null;
        const wrapped = [...form.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/gi)].map((match) => match[1]).join(" ");
        const fields = [...form.matchAll(/<(?:input|select|textarea)\b[^>]*>/gi)]
          .map((match) => match[0])
          .filter((tag) => !/type\s*=\s*["']?(?:hidden|submit|button|image|reset)\b/i.test(tag));
        const unnamed = fields
          .filter((tag) => {
            const id = attr(tag, "id");
            return !(
              (id && labelled.has(id)) ||
              attr(tag, "aria-label") ||
              attr(tag, "aria-labelledby") ||
              attr(tag, "title") ||
              attr(tag, "placeholder") ||
              wrapped.includes(tag)
            );
          })
          .map((tag) => attr(tag, "name") || attr(tag, "id") || attr(tag, "type") || "field");
        const buttons = [
          ...[...form.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/gi)].map(
            (match) => text(match[1]) || attr(match[0], "aria-label") || ""
          ),
          ...[...form.matchAll(/<input\b[^>]*type\s*=\s*["']?(?:submit|image)\b[^>]*>/gi)].map(
            (match) => attr(match[0], "value") || attr(match[0], "alt") || attr(match[0], "aria-label") || ""
          )
        ];
        return {
          kind,
          fields: fields.length,
          unnamed: unnamed.slice(0, 6),
          submitNamed: buttons.some((label) => label.trim().length > 0),
          captcha: CAPTCHA.test(form),
          tool: /\stoolname\s*=/i.test(/** @type {RegExpMatchArray} */ (form.match(/<form\b[^>]*>/i))[0])
        };
      })
      .filter(Boolean)
  ).slice(0, 6);
  const widgets = [...source.matchAll(/<iframe\b[^>]*>/gi)]
    .map((match) => attr(match[0], "src") || attr(match[0], "data-src") || "")
    .flatMap((src) => WIDGET_HOSTS.filter(([, pattern]) => pattern.test(src)).map(([name, , job]) => ({ name, job })))
    .slice(0, 4);
  const scriptedWidgets = WIDGET_HOSTS.filter(
    ([, pattern, job]) =>
      job === "book" && new RegExp(`<script\\b[^>]*src=["'][^"']*(?:${pattern.source})`, "i").test(source)
  ).map(([name, , job]) => ({ name, job }));
  return {
    forms,
    captcha: CAPTCHA.test(source),
    widgets: [...widgets, ...scriptedWidgets].slice(0, 4)
  };
}

/** @type {Record<string, RegExp>} */
const JOB_LINK = {
  buy: /\b(?:shop|store|buy|products?|collections?|add to (?:cart|bag|basket)|order now)\b|\/(?:shop|store|products?|collections?)(?:\/|$)/i,
  book: /\b(?:book|reserve|reservation|appointment|schedule a|schedule your|request a (?:visit|demo|call)|book a (?:demo|call))\b|\/(?:book|booking|reserve|reservations?|appointments?|schedule)(?:\/|$)/i,
  contact:
    /\b(?:contact|get in touch|talk to (?:us|sales)|enquir|inquir|support)\b|\/(?:contact|contact-us|support)(?:\/|$)|^mailto:|^tel:/i,
  signup:
    /\b(?:sign ?up|register|start (?:your )?(?:free )?trial|get started|create (?:an? |your )?(?:free )?account|try (?:it )?free)\b|\/(?:signup|sign-up|register|join|start|trial)(?:\/|$)/i
};

/** @type {Record<string, { label: string, task: string }>} */
export const JOBS = {
  buy: { label: "Buy a product", task: "buy things" },
  book: { label: "Book a time", task: "book appointments" },
  contact: { label: "Contact you", task: "send messages to businesses" },
  signup: { label: "Sign up", task: "sign up for services" }
};

/** @param {AuditPage} page */
const pageUrl = (page) => page.finalUrl || page.url || "";
const pathLabel = (url = "") => {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return url;
  }
};
/** @type {Record<string, [RegExp, string]>} */
const SCHEMA_SIGNALS = {
  price: [/"price"\s*:/, '"price":'],
  availability: [/availability/i, "availability"],
  offers: [/"offers"\s*:/, '"offers":'],
  contact: [/ContactPoint|"telephone"\s*:|"email"\s*:/i, "ContactPoint"],
  booking: [
    /ReserveAction|ScheduleAction|openingHours|OpeningHoursSpecification|"@type"\s*:\s*"(?:Service|Reservation)"/i,
    "ReserveAction"
  ],
  returns: [
    /MerchantReturnPolicy|hasMerchantReturnPolicy|shippingDetails|OfferShippingDetails/i,
    "MerchantReturnPolicy"
  ]
};

/** @param {unknown} [schemaJson] */
export function agentSchemaSignals(schemaJson = []) {
  const joined = (Array.isArray(schemaJson) ? schemaJson : []).join(" ");
  return Object.entries(SCHEMA_SIGNALS)
    .filter(([, [pattern]]) => pattern.test(joined))
    .map(([key]) => key);
}

/** @param {AuditPage} page */
const schemaText = (page) => {
  const raw = page.rendered?.schemaJson || page.static?.schemaJson;
  if (raw?.length) return raw.join(" ");
  return (page.agentSchema?.signals || []).map((key) => SCHEMA_SIGNALS[key]?.[1] || "").join(" ");
};
/** @param {AuditPage} page */
const links = (page) => [...(page.rendered?.links || []), ...(page.static?.links || [])];
/** @param {AuditPage} page */
const bodyText = (page) => String(page.static?.bodyText || page.rendered?.bodyText || "");

/** @param {AuditPage[]} pages @param {string} job */
function jobPages(pages, job) {
  return pages.filter((page) => {
    const facts = page.static?.agent?.jobs;
    if (facts?.forms?.some((form) => form.kind === job)) return true;
    if (job !== "contact" && facts?.widgets?.some((widget) => widget.job === job)) return true;
    if (job === "buy") return sellsGoods(page);
    return (
      JOB_LINK[job].test(pathLabel(pageUrl(page))) && !/\/(?:blog|news|articles?)\//i.test(pathLabel(pageUrl(page)))
    );
  });
}

/** @param {AuditPage[]} pages @param {string} kind */
function detectJobs(pages, kind) {
  const home = pages[0];
  const homeLinks = home ? links(home) : [];
  /** @param {string} job */
  const linked = (job) =>
    homeLinks.some(
      (link) => JOB_LINK[job].test(link.text || "") || JOB_LINK[job].test(link.rawHref || link.href || "")
    );
  /** @type {Record<string, { pages: AuditPage[], linkedFromHome: boolean }>} */
  const found = {};
  for (const job of Object.keys(JOBS)) {
    const where = jobPages(pages, job);
    const offered =
      where.length > 0 ||
      (job === "contact" && linked("contact")) ||
      (job === "buy" && kind === "store") ||
      (job === "signup" && kind === "saas") ||
      (job === "book" && linked("book"));
    if (offered) found[job] = { pages: where, linkedFromHome: linked(job) };
  }
  return found;
}

/** @type {Record<string, { schema?: RegExp, link?: RegExp, text?: RegExp }>} */
const POLICY = {
  buy: {
    schema: /MerchantReturnPolicy|hasMerchantReturnPolicy|shippingDetails|OfferShippingDetails/i,
    link: /\/(?:returns?|refunds?|shipping|delivery)(?:-policy)?(?:\/|$)/i
  },
  book: { text: /cancell?ation|cancel (?:up to|at least|within)|no-show|reschedul/i },
  signup: {
    text: /cancel (?:any ?time|at any time)|refund|money-back|no credit card|terms of (?:service|use)/i,
    link: /\/(?:terms|tos|legal|refund)/i
  }
};
/** @type {Record<string, (page: AuditPage) => boolean>} */
const FACTS = {
  buy: (page) => /"price"\s*:/.test(schemaText(page)) && /availability/i.test(schemaText(page)),
  book: (page) =>
    /ReserveAction|ScheduleAction|openingHours|OpeningHoursSpecification|"@type"\s*:\s*"(?:Service|Reservation)"/i.test(
      schemaText(page)
    ),
  contact: (page) =>
    /ContactPoint|"telephone"\s*:|"email"\s*:/i.test(schemaText(page)) ||
    links(page).some((link) => /^(?:mailto|tel):/i.test(link.rawHref || link.href || "")),
  signup: (page) => /"price"\s*:|"offers"\s*:/i.test(schemaText(page))
};

const CALL_BOOKING = /\b(?:call|demo|consult(?:ation)?|discovery|strategy (?:call|session)|meeting|chat|audit)\b/i;

/** @description True when every booking link on the homepage (or, with none, every booking page) offers a sales call, demo or consultation, not a paid appointment. Such a booking has no cancellation terms or bookable-service markup to check. */
/** @param {AuditPage | undefined} home @param {AuditPage[]} where */
function bookingIsACall(home, where) {
  const bookingLinks = (home ? links(home) : []).filter(
    (link) => JOB_LINK.book.test(link.text || "") || JOB_LINK.book.test(link.rawHref || link.href || "")
  );
  const linkLabels = bookingLinks.map((link) => `${link.text || ""} ${link.rawHref || link.href || ""}`);
  const pageLabels = where.map((page) => `${pageUrl(page)} ${page.static?.title || page.rendered?.title || ""}`);
  const labels = (linkLabels.length ? linkLabels : pageLabels).filter((label) => label.trim());
  return labels.length > 0 && labels.every((label) => CALL_BOOKING.test(label));
}

/** @param {{ pages?: AuditPage[] }} [report] @param {{ kind?: string, firewall?: { agent?: string }[] }} [options] */
export function agentJobsCheck(report = {}, { kind = "content", firewall = [] } = {}) {
  const pages = (report.pages || []).filter(
    (page) => page.isHtml !== false && (page.status ?? 0) >= 200 && (page.status ?? 0) < 300
  );
  if (!pages.length) return { status: "unknown", jobs: [] };
  const found = detectJobs(pages, kind);
  const blockedAgents = /** @type {string[]} */ (firewall.map((row) => row.agent).filter(Boolean));
  const jobs = Object.entries(found).map(([job, { pages: where, linkedFromHome }]) => {
    const forms = where.flatMap((page) =>
      (page.static?.agent?.jobs?.forms || [])
        .filter((form) => form.kind === job)
        .map((form) => ({ ...form, url: pageUrl(page) }))
    );
    const widgets = where.flatMap((page) =>
      (page.static?.agent?.jobs?.widgets || [])
        .filter((widget) => widget.job === job)
        .map((widget) => ({ ...widget, url: pageUrl(page) }))
    );
    const factPages = job === "contact" || job === "signup" ? pages : where;
    const callOnly = job === "book" && bookingIsACall(pages[0], where);
    const policy = job === "buy" && kind === "saas" ? POLICY.signup : POLICY[job];
    /** @type {JobStep[]} */
    const steps = [
      {
        key: "linked",
        label: "Linked from the homepage",
        passed: linkedFromHome || (job === "buy" && where.length > 0)
      },
      { key: "open", label: "Agents aren't blocked", passed: !blockedAgents.length, detail: blockedAgents.slice(0, 4) },
      {
        key: "captcha",
        label: "No CAPTCHA in the way",
        passed: !forms.some((form) => form.captcha && !form.tool),
        detail: forms.filter((form) => form.captcha).map((form) => form.url)
      },
      {
        key: "named",
        label: "Every field and button has a name",
        passed: forms.every((form) => form.tool || (!form.unnamed.length && form.submitNamed)),
        detail: forms
          .filter((form) => !form.tool && (form.unnamed.length || !form.submitNamed))
          .map((form) => ({ url: form.url, unnamed: form.unnamed, submitNamed: form.submitNamed }))
      },
      ...(job === "book" || job === "contact"
        ? [
            {
              key: "frame",
              label: "Not only inside a third-party frame",
              passed: !widgets.length || forms.length > 0,
              detail: widgets.map((widget) => widget.name)
            }
          ]
        : []),
      ...(callOnly ? [] : [{ key: "facts", label: "Key facts are in markup", passed: factPages.some(FACTS[job]) }]),
      ...(policy && !callOnly
        ? [
            {
              key: "policy",
              label:
                job === "buy" && kind !== "saas"
                  ? "Returns and shipping are readable"
                  : job === "book"
                    ? "Cancellation terms are stated"
                    : "Cancellation, refund or terms are stated",
              passed: pages.some(
                (page) =>
                  (policy.schema && policy.schema.test(schemaText(page))) ||
                  (policy.text && where.concat(pages[0]).some((row) => row && policy.text?.test(bodyText(row)))) ||
                  (policy.link && links(page).some((link) => policy.link?.test(link.rawHref || link.href || "")))
              )
            }
          ]
        : [])
    ];
    const passed = steps.filter((step) => step.passed).length;
    return {
      job,
      label: JOBS[job].label,
      pages: where.slice(0, 5).map((page) => ({ url: pageUrl(page), label: pathLabel(pageUrl(page)) })),
      forms: forms.length,
      widgets: [...new Set(widgets.map((widget) => widget.name))],
      steps,
      passed,
      total: steps.length,
      ready: passed === steps.length
    };
  });
  return {
    status: jobs.every((row) => row.ready) ? "passed" : "needs_review",
    kind,
    jobs
  };
}

/** @type {Record<string, string>} */
const FIX = {
  linked: "Link the page from the homepage with plain words agents look for, like Book, Contact, Sign up or Shop.",
  open: "Let verified AI agents through your firewall or bot rules (allow signed agents with Web Bot Auth), or they never reach the page.",
  captcha:
    "Agents stop at CAPTCHAs. Use an invisible or managed challenge that lets verified bots through, or expose the form as a WebMCP tool with a confirm step instead.",
  named:
    "Give every field a <label> (or aria-label) and every submit button visible text, so an agent can tell what to type where.",
  frame:
    "The only way to do this sits inside a third-party frame that agents struggle to enter. Link to the provider's full booking page as well, or add a booking form on your own page.",
  facts:
    "Put the facts an agent compares in JSON-LD: price and availability on products, opening hours or a ReserveAction for bookings, a ContactPoint for contact, offers on the pricing page.",
  policy:
    "State the terms in text and markup: MerchantReturnPolicy and shippingDetails for stores, cancellation terms on the booking page, refund and cancellation on the pricing page."
};

/** @param {number} count @param {string} one */
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
/** @type {Record<string, { severity: string, title: string, issueId: string }>} */
const ISSUE_TEXT = {
  buy: { severity: "warning", title: "AI agents can't finish a purchase on your site", issueId: "agent-job-buy" },
  book: { severity: "warning", title: "AI agents can't finish a booking on your site", issueId: "agent-job-book" },
  contact: { severity: "notice", title: "AI agents can't send you a message", issueId: "agent-job-contact" },
  signup: { severity: "notice", title: "AI agents can't sign a user up", issueId: "agent-job-signup" }
};

/** @param {AgentJobs | null | undefined} check
 * @param {import("./audit/types").AddReadinessRepair} add */
export function addAgentJobRepairs(check = {}, add) {
  if (check?.status !== "needs_review") return;
  for (const row of check.jobs || []) {
    if (row.ready) continue;
    const failed = row.steps.filter((step) => !step.passed);
    const text = ISSUE_TEXT[row.job];
    const failing = failed
      .map((step) => {
        if (step.key === "named" && step.detail?.length)
          return `${step.label} (${
            /** @type {UnnamedForm[]} */ (step.detail)
              .slice(0, 2)
              .map(
                (form) =>
                  `${pathLabel(form.url)}: ${form.unnamed.length ? `unnamed ${form.unnamed.join(", ")}` : ""}${!form.submitNamed ? `${form.unnamed.length ? "; " : ""}submit button has no text` : ""}`
              )
              .join("; ")
          })`;
        if (step.key === "frame" && step.detail?.length) return `${step.label} (${step.detail.join(", ")})`;
        if (step.key === "open" && step.detail?.length) return `${step.label} (blocked: ${step.detail.join(", ")})`;
        return step.label;
      })
      .join("; ");
    add({
      issueId: text.issueId,
      severity: text.severity,
      title: text.title,
      affectedPages: row.pages.length ? row.pages : [],
      proof: forCount(
        row.total,
        `${row.label}: ${row.passed} of 1 step passes. Failing: ${failing}.`,
        `${row.label}: ${row.passed} of ${row.total} steps pass. Failing: ${failing}.`
      ),
      why: `Assistants like ChatGPT agent, Claude in Chrome, Comet and Google AI Mode now ${JOBS[row.job].task} for people. They read the page's names and markup rather than its looks, and give up at a CAPTCHA, an unnamed field or a frame they can't enter, then send the person to a site where the job works.`,
      fix: failed.map((step) => FIX[step.key]).join(" "),
      acceptance: `Rerun the audit. All ${plural(row.total, "step")} for "${row.label}" pass.`,
      estimatedEffort: failed.length > 2 ? "2-4 h" : "30-90 min",
      workType: failed.some((step) => step.key === "named" || step.key === "captcha" || step.key === "frame")
        ? "code"
        : "content",
      docsUrl: "https://developer.chrome.com/docs/ai/webmcp/declarative-api"
    });
  }
}

/** @param {AgentJobs | null | undefined} check */
export function agentJobsPenalty(check = {}) {
  if (check?.status !== "needs_review") return 0;
  return Math.min(
    8,
    (check.jobs || []).filter((row) => !row.ready && (row.job === "buy" || row.job === "book")).length * 3 +
      (check.jobs || []).filter((row) => !row.ready).length
  );
}
