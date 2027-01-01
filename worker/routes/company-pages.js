import { unquoted } from "../../shared/quoted-value.js";
import { AI_ANSWER_PROVIDER_NAMES, AI_FAN_OUT_CLAUSE, AI_GOOGLE_DATA_SHORT } from "../../shared/subprocessors.js";
import { OFFER_CATALOG, OFFER_KEYS } from "../../shared/offers.js";
import { SUPPORT_REPLY_PROMISE } from "../../shared/support-promise.js";
import { publicProductPageHtml } from "./pages.js";
import { invoiceBillingEmail } from "../../shared/pricing-flags.js";
import { escapeHtml } from "../../shared/html.js";
import { readyIntegrations } from "../lib/integration-ready.js";
import { agencyBookingSection } from "../../shared/agency-booking.js";

/** @typedef {{ values?: Record<string, string>, errors?: Record<string, string>, error?: string, sent?: boolean }} FreeFix The free fix form's state */

/** @param {string} key */
const priceOf = (key, prices = /** @type {Record<string, string>} */ ({})) => prices[key] || "";

/** @param {{ price?: string, cadence?: string } | null | undefined} listed */
export function listedPriceLabel(listed) {
  if (!listed?.price) return "";
  const unit = /^Per (month|year)$/i.exec(listed.cadence || "")?.[1];
  return unit ? `${listed.price}/${unit.toLowerCase() === "month" ? "mo" : "yr"}` : listed.price;
}
const agencyLimits = () => OFFER_CATALOG.find((offer) => offer.key === OFFER_KEYS.AGENCY_WORKSPACE)?.limits || {};

const REPO = "https://github.com/Nishfleet/seo-fix-kit";

const SECURITY_QUESTIONNAIRE = [
  {
    area: "Company",
    q: "Who runs SEO Fix Kit, and where?",
    a: "SEO Fix Kit is a small, founder-run company operated from India. One person holds production access, and every change to the service goes through a reviewed pull request with automated checks."
  },
  {
    area: "Certifications",
    q: "Do you have SOC 2 or ISO 27001?",
    a: "Not yet. We will start a SOC 2 Type 1 when business customers need it. Until then this page, the data processing agreement and written answers to your questionnaire describe our controls."
  },
  {
    area: "Hosting",
    q: "Where is customer data hosted?",
    a: "On Cloudflare: Workers for the app, D1 for the database, R2 for report files, plus Cloudflare email and browser rendering. Cloudflare runs ISO 27001 and SOC 2 Type II audited data centres."
  },
  {
    area: "Encryption",
    q: "Is data encrypted in transit and at rest?",
    a: "Yes. Every connection uses HTTPS with HSTS. Cloudflare encrypts the database and file storage at rest, and we also encrypt every connected-account token with AES-GCM before storing it."
  },
  {
    area: "Authentication",
    q: "How do users sign in?",
    a: "With a passkey (Face ID, Touch ID, Windows Hello or a phone) or a one-time email link, so there are no passwords to steal or reuse. Session cookies are HttpOnly, Secure and SameSite=Strict, use the __Host- prefix and expire after 7 days. Users can see every signed-in device and sign out everywhere."
  },
  {
    area: "Access control",
    q: "Who can see customer data?",
    a: "Each account sees only its own reports and sites, and only on sites it has verified. Admin tools sit behind a separate login, and every admin action is written to an audit log."
  },
  {
    area: "Secure development",
    q: "How do you build and test changes?",
    a: "Every change runs unit and browser tests, CodeQL code scanning, secret scanning with push protection, a gitleaks scan, dependency review, npm audit and a workflow security check before it can merge. Each build produces a CycloneDX software bill of materials."
  },
  {
    area: "Vulnerabilities",
    q: "How do you handle vulnerabilities in dependencies?",
    a: "Dependabot opens updates automatically, and any change that adds a dependency with a known high or critical vulnerability fails its checks and cannot merge."
  },
  {
    area: "Backups",
    q: "Do you back up data, and can you restore it?",
    a: "The database is backed up every day, and Cloudflare D1 Time Travel can restore any minute of the last 30 days. Our restore steps are written down and tested."
  },
  {
    area: "Incidents",
    q: "How do you respond to a security incident?",
    a: "We contain it first, then tell affected customers without undue delay and within 72 hours of becoming aware, with what we know and what we are doing. Live service health is on the status page, and we publish what we changed afterwards."
  },
  {
    area: "Subprocessors",
    q: "Which subprocessors do you use?",
    a: `Cloudflare (hosting), Dodo Payments (checkout, as merchant of record), DataForSEO, Serper and Litescrape (search results, keyword volumes and research; they receive keywords and locations, which can include Search Console query text) and, for the AI features you use, ${AI_ANSWER_PROVIDER_NAMES}. AI visibility sends them questions and brand names, never personal data; a question can be one of your Search Console queries if you add it as one, ${AI_FAN_OUT_CLAUSE}, and ChatGPT and Gemini may get it through their public apps via DataForSEO. AI drafts you ask for, such as review replies and outreach emails, send Anthropic the text the draft needs, which can include a review's text or a contact's name. The data processing agreement keeps the full list.`
  },
  {
    area: "Data retention",
    q: "How long do you keep data, and can it be deleted?",
    a: "Reports expire after 30 days, or 12 months on Pro and Agency Workspace (30 days after the plan ends). Fix Pack reports are kept for good. You can delete your account yourself at any time, which removes your data right away, apart from the payment records tax law requires."
  },
  {
    area: "Privacy",
    q: "Which privacy laws do you follow?",
    a: "The EU and UK GDPR and India's Digital Personal Data Protection Act. Anyone, with or without an account, can ask for a copy of their data or its deletion, and we answer within 30 days."
  },
  {
    area: "AI",
    q: "Do you use customer data to train AI?",
    a: `No. We never train models on your data. ${AI_GOOGLE_DATA_SHORT}, and never for training. Content we write with AI is labelled as AI-generated so you review it before publishing.`
  }
];

/** @param {unknown} value */
const csvCell = (value) => `"${String(value).replace(/"/g, '""')}"`;

function securityQuestionnaireCsv() {
  const rows = [["Area", "Question", "Answer"], ...SECURITY_QUESTIONNAIRE.map((item) => [item.area, item.q, item.a])];
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

/** @param {string} origin */
function securityHtml(origin, { newLook = false } = {}) {
  return publicProductPageHtml({
    origin,
    mainClass: newLook ? "nl-prose nl-reading nl-long-read" : "",
    closing: newLook ? "light" : "band",
    withContents: newLook,
    withContentsJump: newLook,
    path: "/security",
    title: "Security and trust",
    description:
      "How SEO Fix Kit protects accounts, connected sites and report data, how we build and test it, which laws we follow, and answers to common security questionnaires.",
    eyebrow: "Security and trust",
    heading: "Security: how we look after your sites and data.",
    lead: "SEO Fix Kit reads public pages, and only touches your site or your Google data when you connect it. Here is what we do to keep that safe, stated plainly, with answers your security review will ask for.",
    faq: SECURITY_QUESTIONNAIRE.map(({ q, a }) => ({ q, a })),
    body: `
      <section class="grid three${newLook ? " at-a-glance" : ""}" aria-label="At a glance">
        <article class="panel proof"><strong>No passwords</strong><p>Sign in with a passkey or a one-time email link. Nothing to leak, guess or reuse.</p></article>
        <article class="panel"><strong>Encrypted tokens</strong><p>Every connected-account token is encrypted with AES-GCM before it is stored.</p></article>
        <article class="panel"><strong>Checked on every change</strong><p>Code scanning, secret scanning and dependency checks run before anything ships.</p></article>
      </section>
      <section class="band">
        <h2>Accounts and sign-in</h2>
        <ul class="check-list">
          <li><strong>No passwords to steal.</strong> You sign in with a passkey or a one-time link sent to your email. The session cookie is HttpOnly and SameSite=Strict, so page scripts and other sites can't read or send it.</li>
          <li><strong>Passkeys.</strong> Add a passkey and sign in with Face ID, Touch ID, Windows Hello or your phone. Passkeys can't be phished, because they only work on seofixkit.com.</li>
          <li><strong>See every device.</strong> Billing lists every browser signed in to your account, with its country and how it signed in. Sign one out, or sign out everywhere at once.</li>
          <li><strong>Only verified sites get full audits.</strong> Site audits, monitoring and fixes run only on sites you prove you own, with a meta tag, a DNS record or a file.</li>
          <li><strong>API keys are stored hashed.</strong> We keep a SHA-256 hash of each key, never the key itself, and you can revoke one at any time.</li>
        </ul>
      </section>
      <section class="band">
        <h2>Connected accounts</h2>
        <ul class="check-list">
          <li><strong>Encrypted tokens.</strong> Access tokens for Google, Bing, GitHub, Shopify, WordPress and Webflow are encrypted with AES-GCM before they are stored, and used only for the site you connected.</li>
          <li><strong>Read-only where possible.</strong> Search Console and Analytics access is read-only. Fixes to your site are written only after you approve each one, and each can be undone.</li>
          <li><strong>Disconnect any time.</strong> Disconnecting deletes the token; for Google we also revoke our access at Google.</li>
        </ul>
      </section>
      <section class="band">
        <h2>Infrastructure and data</h2>
        <ul class="check-list">
          <li><strong>Runs on Cloudflare.</strong> The app, database, file storage, email and browser rendering run on Cloudflare, with HTTPS everywhere and strict security headers.</li>
          <li><strong>Payments never touch us.</strong> Dodo Payments handles checkout as merchant of record. We never see or store card details.</li>
          <li><strong>Backed up daily.</strong> The database is backed up every day and can be restored to any minute of the last 30 days.</li>
          <li><strong>Short retention.</strong> Reports expire after 30 days, or 12 months on Pro and Agency Workspace. Fix Pack reports are kept for good. Error logs are kept for 7 days. Details are in the <a href="${origin}/privacy">privacy policy</a>.</li>
          <li><strong>Delete everything yourself.</strong> Deleting your account under Billing removes your reports, sites, connections and keys right away, apart from the payment records tax rules require.</li>
        </ul>
      </section>
      <section class="band">
        <h2>How we build it</h2>
        <ul class="check-list">
          <li><strong>Open code.</strong> The <a href="${REPO}" rel="noopener">source code is public</a>, so anyone can read how your data is handled.</li>
          <li><strong>Scanned on every change.</strong> CodeQL code scanning, GitHub secret scanning with push protection, a gitleaks scan and a workflow security check run on every pull request.</li>
          <li><strong>Dependencies gated.</strong> A change that adds a package with a known high or critical vulnerability fails its checks. Dependabot keeps packages current.</li>
          <li><strong>Software bill of materials.</strong> Every build produces a CycloneDX SBOM, and the full <a href="${REPO}/network/dependencies" rel="noopener">dependency graph</a> is public.</li>
          <li><strong>Tested before it ships.</strong> Unit, property and browser tests, including automated accessibility checks, must pass before a change merges, and a failed production check rolls the deploy back.</li>
        </ul>
      </section>
      <section class="band">
        <h2>Privacy and compliance</h2>
        <ul class="check-list">
          <li><strong>GDPR and UK GDPR.</strong> Agencies and businesses can rely on our <a href="${origin}/dpa">data processing agreement</a>, which lists every subprocessor.</li>
          <li><strong>India's DPDP Act.</strong> The <a href="${origin}/privacy">privacy policy</a> explains your rights and how to use them.</li>
          <li><strong>Requests from anyone.</strong> With or without an account, you can ask for a copy of your data or its deletion; we answer within 30 days. <a href="${origin}/privacy#no-account">How to ask</a>.</li>
          <li><strong>EU AI Act transparency.</strong> AI-written ads and translations are labelled, and <a href="${origin}/methodology#ai">where we use AI</a> is written down.</li>
          <li><strong>Accessibility.</strong> We aim for WCAG 2.2 AA; our <a href="${origin}/accessibility">accessibility statement</a> lists what we test and what we know is still missing.</li>
          <li><strong>SOC 2.</strong> Not yet. We start a SOC 2 Type 1 when business customers need one. Until then, the answers below cover the common questionnaire.</li>
        </ul>
      </section>
      <section class="band">
        <h2>If something goes wrong</h2>
        <ul class="check-list">
          <li><strong>Contain first.</strong> We stop the problem, revoke anything exposed and keep evidence.</li>
          <li><strong>Tell you fast.</strong> If your data is affected, we email you without undue delay and within 72 hours of becoming aware.</li>
          <li><strong>Show our work.</strong> Live health is on the <a href="${origin}/status">status page</a>, and we publish what we changed afterwards.</li>
        </ul>
      </section>
      <section class="band">
        <h2>Security questionnaire</h2>
        <p>The answers below cover the usual vendor security review. <a href="${origin}/security/questionnaire.csv" download>Download them as a spreadsheet</a> to paste into your own questionnaire, or email <a href="mailto:support@seofixkit.com">support@seofixkit.com</a> and we will fill in yours.</p>
      </section>
      <section class="band">
        <h2>Report a vulnerability</h2>
        <p>Email <a href="mailto:support@seofixkit.com">support@seofixkit.com</a> with the details, or see <a href="${origin}/.well-known/security.txt">security.txt</a>. ${SUPPORT_REPLY_PROMISE.security}, keep you updated while we fix it, and won't take action against good-faith research that avoids other people's data and doesn't disrupt the service.</p>
      </section>`
  });
}

/** @param {string} origin */
function accessibilityHtml(origin, { newLook = false } = {}) {
  return publicProductPageHtml({
    origin,
    mainClass: newLook ? "nl-prose nl-reading band-split" : "",
    closing: newLook ? "light" : "band",
    path: "/accessibility",
    title: "Accessibility statement",
    description:
      "SEO Fix Kit aims to meet WCAG 2.2 AA. What we test on every change, the gaps we know about, and how to tell us about a barrier.",
    eyebrow: "Accessibility",
    heading: "Everyone should be able to fix their site.",
    lead: "We build SEO Fix Kit to meet the Web Content Accessibility Guidelines (WCAG) 2.2 at level AA, on the public site, in the app and in the reports you share.",
    body: `
      <section class="band">
        <h2>What we do</h2>
        <ul class="check-list">
          <li><strong>Automated checks on every change.</strong> axe-core scans the public pages and the app in a real browser on every pull request, and a change that adds a serious or critical issue cannot merge.</li>
          <li><strong>Accessible code by default.</strong> Our code is linted with accessibility rules, and we design every screen for keyboard and screen-reader use.</li>
          <li><strong>Readable everywhere.</strong> We check text against AA contrast, layouts reflow on small phones, and animation stops when your system asks for reduced motion.</li>
        </ul>
      </section>
      <section class="band">
        <h2>Known gaps</h2>
        <ul class="check-list">
          <li><strong>Charts.</strong> Score and traffic charts give their numbers as text beside them, but some are not yet described in full for screen readers.</li>
          <li><strong>Machine translation.</strong> Translated screens and reports are machine-made and may read awkwardly. English is always available.</li>
          <li><strong>PDFs.</strong> Report PDFs are not yet tagged for screen readers. The same report is always available as a web page.</li>
        </ul>
      </section>
      <section class="band">
        <h2>Tell us about a barrier</h2>
        <p>If anything stops you from using SEO Fix Kit, email <a href="mailto:support@seofixkit.com">support@seofixkit.com</a> with the page and what happened. ${SUPPORT_REPLY_PROMISE.general} We can send any report in another format while we fix it.</p>
        <p>This statement was prepared on 5 December 2026 from our own testing, and is reviewed every time we change how the app is tested.</p>
      </section>`
  });
}

const AGENCY_STYLE = `
      .hero-actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 28px; }
      .free-fix-offer { color: var(--ink); font-size: 18px; }
      .free-fix-steps { margin: 0 0 24px; padding-left: 22px; }
      .free-fix-form { display: grid; gap: 16px; max-width: 560px; }
      .free-fix-field { display: grid; gap: 6px; }
      .free-fix-field label { color: var(--ink); font-weight: 600; }
      .free-fix-field textarea.field { min-height: 96px; padding: 12px 14px; resize: vertical; }
      .free-fix-form .btn { justify-self: start; text-wrap: balance; }
      .free-fix-trap { height: 1px; left: -10000px; overflow: hidden; position: absolute; width: 1px; }
      .field-error, .free-fix-error { color: var(--bad, #b42318); font-size: 14px; margin: 0; }
      .free-fix-sent { background: var(--surface-sunken); border: 1px solid var(--line); border-radius: var(--radius-lg); margin: 0 0 16px; max-width: 560px; padding: 16px 20px; scroll-margin-top: calc(var(--header-height, 65px) + 96px); }
      .free-fix-mail { color: var(--ink-muted); font-size: 14px; margin-top: 20px; }
      details.fold > summary { cursor: pointer; font-weight: 600; padding: 16px 0; }`;

const CLIENT_REPORT_FIXES = [
  ["Product pages: price added to the schema", "+5"],
  ["Collections: one main heading per page", "+4"],
  ["Home: faster fonts and styles", "+2"]
];

const CLIENT_REPORT = `<section class="client-report" aria-label="Example client report"><div class="client-report-top"><span class="client-logo">Your logo</span><span class="client-domain">reports.youragency.com</span></div><div class="client-score"><p class="check-example-label">Example with made-up numbers · fernwaysupply.example · rerun 18 December</p><p class="client-figure">71 → 82</p><p>Three fixes shipped and confirmed by a fresh audit of the live pages.</p></div><ul class="client-fixes">${CLIENT_REPORT_FIXES.map(
  ([text, gain]) =>
    `<li><span class="client-fixed">Fixed</span><span>${text}</span><span class="client-gain">${gain}</span></li>`
).join(
  ""
)}</ul><p class="check-example-note">Example report with made-up numbers, not a real client. Client reports, share links and PDFs carry your logo and colours.</p></section>`;

const FREE_FIX_FIELDS = [
  {
    name: "agencySite",
    id: "ff-agency",
    label: "Your agency's website",
    attrs: 'type="text" inputmode="url" autocomplete="url" maxlength="300" placeholder="youragency.com"'
  },
  {
    name: "clientSite",
    id: "ff-client",
    label: "The client site to fix",
    attrs: 'type="text" inputmode="url" autocomplete="off" maxlength="300" placeholder="clientsite.com"'
  },
  {
    name: "email",
    id: "ff-email",
    label: "Work email",
    attrs: 'type="email" autocomplete="email" maxlength="254" placeholder="you@youragency.com"'
  }
];

const FREE_FIX_ACTION = "Get one client site fixed free";

/** @param {{ name: string, id: string, label: string, attrs: string }} input
 * @param {Record<string, string>} values
 * @param {Record<string, string>} errors
 * @param {boolean} focus */
function freeFixField({ name, id, label, attrs }, values, errors, focus) {
  const error = errors[name];
  const described = error ? ` aria-invalid="true" aria-describedby="${id}-error"` : "";
  return `<div class="free-fix-field"><label for="${id}">${escapeHtml(label)}</label><input class="field" id="${id}" name="${name}" ${attrs} value="${escapeHtml(values[name] || "")}"${described}${focus ? " autofocus" : ""} />${
    error ? `<p class="field-error" id="${id}-error">${escapeHtml(error)}</p>` : ""
  }</div>`;
}

/** @param {unknown} value
 * @param {number} now */
const firstStart = (value, now) =>
  /^\d{1,15}$/.test(String(value ?? "")) && Number(value) <= now ? Number(value) : now;

const SUPPORT_ADDRESS = "support@seofixkit.com";

/** @param {string} text */
const withSupportLink = (text) =>
  escapeHtml(text).replace(SUPPORT_ADDRESS, `<a href="mailto:${SUPPORT_ADDRESS}">${SUPPORT_ADDRESS}</a>`);

const FREE_FIX_URL_SCRIPT = `<script nonce="__SFK_NONCE__">if(location.pathname!=="/agencies")history.replaceState(history.state,"","/agencies"+location.hash)</script>`;

/** @param {string} origin
 * @param {FreeFix} [input] */
function freeFixForm(origin, { values = {}, errors = {}, error = "" } = {}, now = Date.now()) {
  const startedAt = firstStart(values.started, now);
  const firstInvalid = FREE_FIX_FIELDS.find((field) => errors[field.name])?.name;
  return `<form class="free-fix-form" method="post" action="${origin}/agencies/free-fix" novalidate>${
    error
      ? `<p class="free-fix-error" id="free-fix-error" role="alert" tabindex="-1"${firstInvalid ? "" : " autofocus"}>${withSupportLink(error)}</p>`
      : ""
  }${error || firstInvalid ? FREE_FIX_URL_SCRIPT : ""}${FREE_FIX_FIELDS.map((field) => freeFixField(field, values, errors, field.name === firstInvalid)).join("")}<div class="free-fix-field"><label for="ff-note">Anything we should know (optional)</label><textarea class="field" id="ff-note" name="note" rows="3" maxlength="1000">${escapeHtml(values.note || "")}</textarea></div><div class="free-fix-trap" aria-hidden="true"><label for="ff-company">Leave this empty</label><input id="ff-company" name="company" tabindex="-1" autocomplete="off" /></div><input type="hidden" name="started" value="${startedAt}" /><button class="btn btn-primary" type="submit">${FREE_FIX_ACTION}</button></form>`;
}

const FREE_FIX_EMAIL_KEY = "sfk-free-fix-email";

const FREE_FIX_KEEP_EMAIL_SCRIPT = `<script nonce="__SFK_NONCE__">(function(){try{var form=document.currentScript.previousElementSibling;sessionStorage.removeItem("${FREE_FIX_EMAIL_KEY}");form.addEventListener("submit",function(){var email=(${unquoted.toString()})(form.elements.email&&form.elements.email.value);if(/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email))sessionStorage.setItem("${FREE_FIX_EMAIL_KEY}",email)})}catch(e){}})()</script>`;

const FREE_FIX_SHOW_EMAIL_SCRIPT = `<script nonce="__SFK_NONCE__">(function(){try{var email=sessionStorage.getItem("${FREE_FIX_EMAIL_KEY}");sessionStorage.removeItem("${FREE_FIX_EMAIL_KEY}");var to=document.querySelector(".free-fix-sent [data-reply-to]");if(email&&to)to.textContent=email}catch(e){}})()</script>`;

/** @param {string} origin */
const freeFixSent = (origin, newLook = false) =>
  `<div class="free-fix-sent" role="status" tabindex="-1" autofocus><p><strong>Request sent.</strong> We reply by email to ${newLook ? `<span data-reply-to>the address you gave</span>` : "the address you gave"}. ${SUPPORT_REPLY_PROMISE.general}</p><p>Next, create a free account and run a check on the client site. We unlock that report for you, with every problem it found, the evidence and the fix files.</p><p class="free-fix-next"><a class="btn btn-primary" href="${origin}/#get-started">Create a free account</a></p></div>${newLook ? FREE_FIX_SHOW_EMAIL_SCRIPT : ""}`;

/** @param {string} origin
 * @param {string} price
 * @param {FreeFix} [freeFix] */
function freeFixSection(origin, price, freeFix = {}, inHero = false) {
  const sent = freeFix.sent ? freeFixSent(origin, inHero) : "";
  return `
      <section class="${inHero ? "free-fix hero-aside" : "band free-fix"}" id="free-fix" aria-labelledby="free-fix-title">
        <h2 id="free-fix-title">One client site, fixed free</h2>${sent ? `\n        ${sent}` : ""}
        <p class="free-fix-offer">For the first 10 agencies, we fix one client site free. ${price ? `Then Agency Workspace is ${price}, cancel any time.` : `Then it moves to the Agency Workspace plan on the <a href="${origin}/pricing#plans">pricing page</a>.`}</p>
        <ol class="free-fix-steps">
          <li>Tell us your agency and the client site.</li>
          <li>We reply by email.</li>
          <li>You create a free account and run a check on the client site.</li>
          <li>We unlock that client site's report at no cost: every problem it found, the evidence and the fix files.</li>
        </ol>
        ${
          sent
            ? ""
            : `${freeFixForm(origin, freeFix)}${inHero ? FREE_FIX_KEEP_EMAIL_SCRIPT : ""}
        <p class="free-fix-mail">Prefer email? Write to <a href="mailto:support@seofixkit.com?subject=Free%20fix%20request">support@seofixkit.com</a> with your agency and the client site.</p>`
        }
      </section>`;
}

const AGENCY_PLUGINS = "Yoast SEO, Rank Math, SEOPress or All in One SEO";

/** @param {boolean} wordpressLive
 * @param {boolean} newLook */
function agencyFixSteps(wordpressLive, newLook) {
  const apply = wordpressLive
    ? `<li><strong>Puts it in the client's own SEO plugin.</strong> The free connector plugin writes titles, meta descriptions, canonical URLs and social share tags into ${AGENCY_PLUGINS}, whichever the site uses. You approve each change first, and each one can be undone.</li>`
    : `<li><strong>Sets it up for the client's SEO plugin.</strong> Each fix names the field it belongs in, so your team can paste it into ${AGENCY_PLUGINS}.</li>`;
  return `
      <section class="band${newLook ? " agency-band" : ""}">
        <h2>What SEO Fix Kit does</h2>
        <ol class="check-list agency-steps">
          <li><strong>Finds the problem.</strong> It loads each page in a real browser and lists only the problems it can show, page by page.</li>
          <li><strong>Writes the fix.</strong> The exact title, description, canonical, social tags or structured data each page needs.</li>
          ${apply}
          <li><strong>Reruns to prove it worked.</strong> It checks the live page after each change and reruns the audit, so the client sees before and after.</li>
        </ol>${
          wordpressLive
            ? `
        <p class="agency-note">If you remove our plugin, what was written into ${AGENCY_PLUGINS} stays, because it belongs to that plugin. Structured data, and fields on sites with no SEO plugin, are kept by our plugin and go with it.</p>`
            : ""
        }
      </section>`;
}

const freeFixHasErrors = ({ error = "", errors = {} } = {}) => Boolean(error) || Object.keys(errors).length > 0;

/** @param {string} origin */
function agenciesHtml(origin, env = {}, prices = {}, { newLook = false, freeFix = /** @type {FreeFix} */ ({}) } = {}) {
  const limits = agencyLimits();
  const invoiceEmail = invoiceBillingEmail(env);
  const price = priceOf(OFFER_KEYS.AGENCY_WORKSPACE, prices);
  const wordpressLive = readyIntegrations(env).has("wordpress");
  return publicProductPageHtml({
    origin,
    withHeroActions: !freeFix.sent,
    ...(freeFix.sent ? { closing: "none" } : {}),
    path: "/agencies",
    title: `${freeFixHasErrors(freeFix) ? "Error: " : ""}Finished SEO fixes for agencies`,
    description:
      "SEO fixes for agencies, finished: SEO Fix Kit finds on-page problems on each client site, writes the fix into the client's SEO plugin and reruns to prove it.",
    eyebrow: "For SEO agencies",
    heading: "Finished SEO fixes for every client site, not another audit to hand over.",
    lead: wordpressLive
      ? "Every month your team makes the same on-page fixes on every client's WordPress site. SEO Fix Kit finds the problem, writes the fix, puts it into the client's own SEO plugin and reruns to prove it worked."
      : "Every month your team makes the same on-page fixes on every client's WordPress site. SEO Fix Kit finds the problem, writes the fix for the client's own SEO plugin and reruns to prove it worked.",
    softwareDescription:
      "SEO fix software for agencies: finds on-page problems on client sites, writes each fix, applies it in the client's SEO plugin, reruns to confirm it, and sends white-label client reports.",
    extraStyle: AGENCY_STYLE,
    heroAside: newLook
      ? `${freeFixSection(origin, price, freeFix, true)}
      ${CLIENT_REPORT}`
      : "",
    body: `
      <section class="band${newLook ? " agency-band" : ""}">
        <h2>The same fixes, on every client site, every month</h2>
        <ul class="check-list">
          <li><strong>Titles and meta descriptions</strong> that are missing, too long or repeated across pages.</li>
          <li><strong>Canonical tags</strong> that are missing or point at the wrong page.</li>
          <li><strong>Social share tags</strong> that leave a shared link with no title, description or image.</li>
          <li><strong>Structured data</strong> that is missing or broken.</li>
        </ul>
        <p>Finding them is the quick part. Writing each fix, putting it in place on every client site and showing the client it worked is what eats the retainer.</p>
        <p class="agency-fit">Running a couple of dozen client sites with a team? Agency Workspace covers up to ${limits.clientSites} client sites and ${limits.teamSeats} team seats on one plan, with white-label client reports. <a href="${origin}/best-seo-tools-for-agencies">Compare it with other agency tools</a>.</p>
      </section>${agencyFixSteps(wordpressLive, newLook)}${newLook ? "" : freeFixSection(origin, price, freeFix)}${agencyBookingSection(origin, env)}
      <details class="fold"><summary>White-label reports, client sites, team seats and the audit widget</summary>
      <section class="grid three" aria-label="What you get">
        <article class="panel proof"><strong>Your brand on every report</strong><p>Your logo, colours and domain on client reports, share links and PDFs, on up to ${limits.reportDomains} report domains.</p></article>
        <article class="panel"><strong>${limits.clientSites} client sites, ${limits.teamSeats} seats</strong><p>Weekly monitoring on every client site, and teammates who work in the same workspace.</p></article>
        <article class="panel"><strong>A widget that finds clients</strong><p>Put the audit widget on your site. Visitors check their own site, and you get their email, score and problem count.</p></article>
      </section>
      <section class="band">
        <h2>Why agencies use it</h2>
        <ul class="check-list">
          <li><strong>Proof, not promises.</strong> Each fix is confirmed by a fresh audit of the live page, so the client sees before and after, not a ticked box.</li>
          <li><strong>Fewer false alarms to explain.</strong> Pages are checked in a real browser, so problems a raw-HTML crawler would invent are ruled out before they reach the client.</li>
          <li><strong>Fix files for every report.</strong> The exact change for each problem, ready for your developers or for one-click apply on supported platforms.</li>
          <li><strong>Client share links.</strong> Up to ${limits.clientLinksPerReport} links per report, so each stakeholder gets their own and you can revoke it.</li>
        </ul>
      </section>
      <section class="band">
        <h2>Start</h2>
        <p>${price ? `Agency Workspace is ${price}, cancel any time. ` : ""}See <a href="${origin}/pricing#plans">pricing</a>, or try the <a href="${origin}/check">free page check</a> on a client site first. Running more sites, or want to resell? Email <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>.</p>${
          invoiceEmail
            ? `
        <p>Prefer to pay yearly by invoice or bank transfer? Email <a href="mailto:${invoiceEmail}">${invoiceEmail}</a>.</p>`
            : ""
        }
      </section>
      </details>`,
    faq: [
      {
        q: "What does the free fix include?",
        a: "For the first 10 agencies, we unlock the report for one client site at no cost. Send the request below and we reply by email. You create a free account and run a check on that site, and we unlock that report: every problem it found, the evidence and the fix files."
      },
      ...(wordpressLive
        ? [
            {
              q: "Which SEO plugins does it write into?",
              a: `Yoast SEO, Rank Math, SEOPress and All in One SEO. The connector plugin writes titles, meta descriptions, canonical URLs and social share tags into whichever one is active. On a site with none, our plugin keeps those fields itself.`
            },
            {
              q: "What happens if we remove the plugin?",
              a: "Titles, descriptions, canonicals and social tags written into Yoast SEO, Rank Math, SEOPress or All in One SEO stay, because they belong to that plugin. Structured data, and fields on sites with no SEO plugin, are removed with our plugin. Undo a change from the report first if you want it back as it was."
            }
          ]
        : []),
      {
        q: "Can clients see SEO Fix Kit branding?",
        a: "No. Client reports, share links and PDFs carry your logo, colours and domain."
      },
      {
        q: "Do I need access to each client's site?",
        a: "Site audits run on sites you verify, with a meta tag, DNS record or file the client or you add once. The free page check works on any public page."
      }
    ]
  });
}

const BRAND_FILES = [
  ["/brand/logo.svg", "Logo (SVG)"],
  ["/brand/logo-dark.svg", "Logo for dark backgrounds"],
  ["/brand/mark.svg", "Mark (SVG)"],
  ["/brand/mark-mono.svg", "One-colour mark"],
  ["/brand/app-icon-512.png", "App icon (PNG, 512 px)"],
  ["/og-image.png", "Product image (PNG)"]
];

/** @param {string} origin */
const brandPreviews = (origin) =>
  `<ul class="brand-previews">${BRAND_FILES.map(
    ([path, label]) =>
      `<li><a href="${origin}${path}" class="${/dark/.test(path) ? "on-dark" : ""}"><img src="${origin}${path}" alt="" loading="lazy">${label}</a></li>`
  ).join("")}</ul>`;

const LOGO_COLOURS = [
  ["Green", "#0f7a56"],
  ["Mint", "#d3ebdf"],
  ["Ink", "#0b1210"]
];

const UI_COLOURS = [
  ["Buttons", "#00704a"],
  ["Links and accents", "#007a50"],
  ["Text", "#1a2b42"],
  ["Secondary text", "#45566d"],
  ["Tinted panels", "#f5f7fa"]
];

/** @param {string} title @param {string[][]} colours */
const swatches = (title, colours) =>
  `<div><h3>${title}</h3><ul class="swatch-list">${colours
    .map(([name, hex]) => `<li><i style="background:${hex}"></i><span>${name}</span><code>${hex}</code></li>`)
    .join("")}</ul></div>`;

const coloursSection = () => `
      <section class="band" id="colours">
        <h2>Colours</h2>
        <div class="press-colours">${swatches("Logo", LOGO_COLOURS)}${swatches("Website and app", UI_COLOURS)}</div>
        <p>The logo colours are for the logo only. The website and app use their own green for buttons and links, and navy for text.</p>
      </section>`;

/** @param {string} origin */
function pressHtml(origin, prices = {}, { newLook = false } = {}) {
  return publicProductPageHtml({
    origin,
    ...(newLook ? { mainClass: "band-split" } : {}),
    path: "/press",
    title: "Press kit",
    description: "SEO Fix Kit press kit: a short description, the facts, logos and a contact for press and partners.",
    eyebrow: "Press kit",
    heading: "SEO Fix Kit, in brief.",
    lead: "SEO Fix Kit is an SEO audit that checks its own work. It renders every page in a real browser, lists the problems it can prove, gives the fix for each one, and reruns the audit to confirm the fix worked.",
    body: `
      <section class="band">
        <h2>Facts</h2>
        <ul class="check-list">
          <li>Operated from India, sold worldwide.</li>
          <li>Free one-page check with no account; site audits of up to 1,000 pages for verified sites.</li>
          <li>Pricing: a one-time Fix Pack per report, ${priceOf(OFFER_KEYS.MONITORING, prices) && priceOf(OFFER_KEYS.AGENCY_WORKSPACE, prices) ? `Pro at ${priceOf(OFFER_KEYS.MONITORING, prices)} and Agency Workspace at ${priceOf(OFFER_KEYS.AGENCY_WORKSPACE, prices)}` : "and the Pro and Agency Workspace plans, with the price shown at checkout"}. Current prices are on the <a href="${origin}/pricing">pricing page</a>.</li>
          <li>Built on Cloudflare. Payments by Dodo Payments as merchant of record.</li>
        </ul>
      </section>
      <section class="band">
        <h2>Logos</h2>
        <ul class="check-list"${newLook ? " hidden" : ""}>
          <li><a href="${origin}/brand/logo.svg">Logo (SVG)</a> and <a href="${origin}/brand/logo-dark.svg">logo for dark backgrounds</a></li>
          <li><a href="${origin}/brand/mark.svg">Mark (SVG)</a>, <a href="${origin}/brand/mark-mono.svg">one-colour mark</a> and <a href="${origin}/brand/app-icon-512.png">app icon (PNG, 512 px)</a></li>
          <li><a href="${origin}/og-image.png">Product image (PNG)</a></li>
        </ul>${newLook ? brandPreviews(origin) : ""}
        <p>Please don't change the logo's colours or proportions.</p>
      </section>${newLook ? coloursSection() : ""}
      <section class="band">
        <h2>Contact</h2>
        <p>Press, partnerships and interviews: <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>. See it work on a real site: <a href="${origin}/proof">the case study</a> and <a href="${origin}/demo">a sample report</a>.</p>
      </section>`
  });
}

export { accessibilityHtml, agenciesHtml, pressHtml, securityHtml, securityQuestionnaireCsv, SECURITY_QUESTIONNAIRE };
