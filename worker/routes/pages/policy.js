import { curlyQuotesHtml, escapeHtml } from "../../../shared/html.js";
import {
  AI_ANSWER_PROVIDER_NAMES,
  AI_DRAFT_USES,
  AI_GOOGLE_DATA_SENTENCE,
  AI_VISIBILITY_GOOGLE_DATA_SENTENCE,
  GOOGLE_DATA_VENDOR_SENTENCE,
  SEARCH_DATA_SUBPROCESSORS,
  AI_GOOGLE_DATA_USE_LIST,
  AI_SUBPROCESSORS
} from "../../../shared/subprocessors.js";
import { SUPPORT_REPLY_PROMISE } from "../../../shared/support-promise.js";
import {
  brandedTitle,
  fitDescription,
  legalContents,
  longDate,
  pageSocialHead,
  siteFooter,
  siteHeader,
  yearlyBillingOn
} from "./layout.js";

/** @typedef {{ eyebrow?: string, top?: string, legal?: boolean, aside?: boolean, end?: string }} PolicyPreview */

/** @type {Array<[string | null, string]>} */
const PRIVACY_DATA_ITEMS = [
  [
    "What we store",
    `<li>We store your email address, signup source, UTM fields, landing path, referrer, browser user agent, country code when Cloudflare provides it, signup timestamps, and short-lived access-link records.</li>`
  ],
  [
    null,
    `<li>Private audits store the website URL, rendered-page audit findings, screenshots or extracted page facts when available, report owner, session reference, target host, and report expiry timestamp.</li>`
  ],
  [
    null,
    `<li>Fix Pack records store checkout status, Dodo payment identifiers, payment amount and currency, fulfilment notes, final rerun report links, delivery notifications, and admin audit events. We never see or store your card details; Dodo Payments processes payment as merchant of record under its own privacy policy.</li>`
  ],
  [
    null,
    `<li>Audit widgets and score badges: when you check a site through an audit widget on someone else's website, we store the email and site address you enter, the score and problem count, and pass them to that widget's owner, who decides how to contact you. Public score badges and score pages show only a site's score, problem count and trend, never the problems themselves. Widget leads are deleted after 12 months.</li>`
  ],
  [
    "Cookies and browser storage",
    `<li>Cookies and local browser storage: we set only essential, HttpOnly session cookies (sign-in, admin login, and report-unlock state), and the dashboard may keep your access email and dashboard state in sessionStorage on your device. For the length of a browser tab, sessionStorage also keeps the campaign tag (utm or ref) and the site that linked you here; if you sign in, we save that with your email so we know which channels bring customers. No advertising, analytics, or cross-site tracking cookies are set. We measure how fast our own pages load with the same cookieless speed script our customers use: it sends the page path, phone or desktop, the referring site and timing numbers, with no cookies or identifiers.</li>`
  ],
  [
    "Processors and AI",
    `<li>Processors we use to run the service: Cloudflare (hosting, database, file storage, email delivery and browser rendering; data may be processed anywhere on Cloudflare's network) and Dodo Payments (checkout and payment webhooks as merchant of record). When you install from the Shopify App Store, Shopify bills you instead of Dodo. If you sign in with Google or Microsoft (including company single sign-on), we ask only for your email address and a verified sign-in token (<code>openid email</code>) and receive nothing else from your account. When the service hits an error, the request method, path (without its query string) and error message are written to Cloudflare's Workers logs and kept in our database for 7 days, so we can find and fix faults.</li>`
  ],
  [
    null,
    `<li>AI assistants you connect: when you connect Claude, ChatGPT or another MCP client, signing in creates an API key for that assistant, which you can revoke under Developer API. We receive only the tool requests it sends (like a site address or an audit ID), never your conversation, and send the results back to that assistant only. That includes Search Console results when you ask for them, which then fall under that assistant's own privacy terms.</li>`
  ],
  [
    null,
    `<li>AI answer checks: on Pro and Agency Workspace, AI visibility sends the questions you track, plus your brand, site and competitor names, to ${AI_ANSWER_PROVIDER_NAMES}, and stores the answers they return. ChatGPT and Gemini questions can be asked in their public apps through DataForSEO, the way a signed-out visitor would ask, and Google AI Mode questions go through DataForSEO too. When we hold no Perplexity key, Perplexity questions go to its API through DataForSEO. Those apps follow their own consumer terms, which can let the provider use questions to improve its models. The other providers get questions through their APIs, whose terms say they do not train models on API traffic. Either way we send only the questions and those names, never personal data or email addresses. A Search Console query reaches them only if you add it as a question or run the AI follow-up search check on a report, as the <a href="#google-user-data">Google user data</a> section explains.</li>`
  ],
  [
    null,
    `<li>AI drafts you ask for: when you ask for ${AI_DRAFT_USES}, we send the text that draft needs to Anthropic (Claude) through its API and keep only the draft it returns. That text can hold personal data you give us: a review's text (we leave out the reviewer's name), or the contact name you enter for an outreach email. We send nothing to Anthropic for a draft you don't ask for or turn on. Its API terms say it does not train models on API traffic.</li>`
  ],
  [
    "Data we read and accounts you connect",
    `<li>Public data we read: audits fetch the pages you ask us to check, Google PageSpeed Insights for speed data, public DNS records over Cloudflare DNS, Common Crawl's public web graph for backlinks, Wikidata to see whether your site has an entity record, and Tranco's public top-sites list and Cloudflare Radar's domain rankings, which receive only a domain name, to estimate a site's traffic. On paid plans, we send your home page address to Google Web Risk to check whether Google lists the site as unsafe. Search results, keyword volumes and keyword research come from DataForSEO, Serper and Litescrape, and from our own Google Ads and Microsoft Advertising accounts, which receive the keywords and locations each lookup needs. The <a href="#google-user-data">Google user data</a> section says which of your Search Console queries go to them. To show a competitor's ads, we look up its domain or brand name in Google's Ads Transparency Center (through DataForSEO) and in the Meta and TikTok ad libraries (through ScrapeCreators), and to see ads in ChatGPT answers we send your tracked keywords to ChatGPT through DataForSEO. None of these lookups carry personal data.</li>`
  ],
  [
    null,
    `<li>Accounts you connect: you choose each one, and nothing is connected by default.
          <ul>
            <li>Google: Search Console and Google Analytics (read-only), and if you add them, Google Business Profile, Merchant Center, Google Ads, the Indexing API and YouTube. You can also allow sitemap submission, which uses Search Console's write scope. The <a href="#google-user-data">Google user data</a> section below lists every scope.</li>
            <li>Bing Webmaster Tools (reading search data and submitting sitemaps you ask us to) and Microsoft Advertising (we read the last 30 days of campaign, search term and keyword performance, and make only the changes you approve, such as negative keywords, paused keywords, budget changes or new ads added paused; never sent to AI providers).</li>
            <li>OpenAI Ads, with the API key you paste (we read the last 30 days of ChatGPT ad campaigns, spend, impressions and clicks, and only pause campaigns you approve; never sent to AI providers).</li>
            <li>Gmail or Outlook, for link outreach: we send only the emails you approve, from your own mailbox. To mark a prospect as replied, we read the headers of those threads (Gmail metadata, or Outlook mail access); we don't read or store other email.</li>
            <li>Site and store platforms, to apply fixes you approve: GitHub, GitLab, Shopify, WordPress, Webflow, Wix, BigCommerce, Magento, Ghost, Contentful, Sanity, Storyblok and Strapi.</li>
            <li>Issue trackers and CRMs, to create tasks you send them: GitHub Issues, GitLab, Linear, Jira, Asana, ClickUp, Trello, monday.com, Notion and HubSpot. We send the issue title, the affected pages and the fix steps.</li>
            <li>Analytics and call tracking, read-only: Plausible, Matomo, Fathom and CallRail. We read visit, conversion and call counts by page and source; we don't receive callers' phone numbers or recordings.</li>
            <li>Microsoft Clarity, read-only: with the Data Export token you paste, we read once a day the 24-hour totals Clarity reports per page and per channel and source: sessions, page views, scroll depth, active time, and how many sessions had rage clicks, dead clicks, quick backs, script errors, error clicks or excessive scrolling. We don't receive recordings, heatmaps, IP addresses or anything about a single visitor.</li>
            <li>Post stack publishing, only when you press Publish: a GitHub token limited to gists, a Google Doc you allow us to create, or LinkedIn sign-in (OpenID and posting as you). We publish only the draft you approve, in your name, and record its link.</li>
            <li>Google BigQuery: with a service-account key you give us, we write your report data into tables in your own project. We don't read anything else there.</li>
            <li>Slack, for alerts you set up, and Vercel or Netlify deploy notifications, which start an audit when your site deploys. For deploy hooks we keep only the signing secret, not an access token.</li>
          </ul>
          We keep each access token or key encrypted (AES-GCM), use it only for the site you connected, and delete it when you disconnect or delete your account. Disconnecting Google also revokes our access at Google.</li>`
  ]
];

const LONG_BLOCK = 500;
const PARAGRAPH = 360;

/** @param {string} html */
const shortParagraphs = (html) =>
  html.replace(/<(li|p)>((?:(?!<\/?(?:li|ul|p)\b)[\s\S])*)<\/\1>/g, (whole, tag, inner) => {
    const textLength = inner.split(/<[^>]+>/).join("").length;
    if (textLength <= LONG_BLOCK) return whole;
    /** @type {string[]} */
    const parts = [];
    for (const sentence of inner.split(/(?<=\.) (?=[A-Z])/)) {
      const last = parts.at(-1);
      if (last && last.length + sentence.length < PARAGRAPH) parts[parts.length - 1] = `${last} ${sentence}`;
      else parts.push(sentence);
    }
    const paragraphs = `<p>${parts.join("</p><p>")}</p>`;
    return tag === "li" ? `<li>${paragraphs}</li>` : paragraphs;
  });

/** @param {boolean} newLook @param {Array<[string, string]>} parts each a subheading and its sentences */
const underSubheads = (newLook, parts) =>
  newLook
    ? parts.map(([heading, text]) => `<h3>${heading}</h3>\n      <p>${text}</p>`).join("\n      ")
    : `<p>${parts.map(([, text]) => text).join(" ")}</p>`;

/** @param {string} item a list item whose sentence after a nested list reads as its own paragraph */
const closingParagraph = (item) => item.replace(/<\/ul>\s*([^<\s][^<]*)<\/li>$/, "</ul><p>$1</p></li>");

/** @param {boolean} newLook */
const privacyDataList = (newLook) => {
  if (!newLook)
    return `<ul>
        ${PRIVACY_DATA_ITEMS.map(([, item]) => item).join("\n        ")}
      </ul>`;
  /** @type {{ heading: string, items: string[] }[]} */
  const groups = [];
  for (const [heading, item] of PRIVACY_DATA_ITEMS) {
    if (heading || !groups.length) groups.push({ heading: heading || "", items: [] });
    /** @type {{ items: string[] }} */ (groups.at(-1)).items.push(item);
  }
  return groups
    .map(
      (group) => `<h2 class="legal-subhead">${group.heading}</h2>
      <ul>
        ${group.items.map(closingParagraph).join("\n        ")}
      </ul>`
    )
    .join("\n      ");
};

/** @param {string} origin @param {{ newLook?: boolean }} [options] */
export const privacyHtml = (origin, { newLook = false } = {}) => {
  const body = `<p>SEO Fix Kit ("we") collects only what we need to sign you in, run your audits, take payment, and send you repair updates. We are the data controller for this information. Contact us at <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>.</p>
      ${privacyDataList(newLook)}
      <h2 id="google-user-data">Google user data</h2>
      <p>When you connect Google, we ask for read-only access to Search Console (<code>webmasters.readonly</code>) and Google Analytics (<code>analytics.readonly</code>), plus your email address to match the connection to your account. If you choose to add them, we also read your Google Business Profile, Merchant Center and Google Ads accounts; Google only offers edit-level permissions for these (<code>business.manage</code>, <code>content</code>, <code>adwords</code>), and we only read them, except that you can approve specific Google Ads changes (adding negative keywords, pausing keywords, changing a budget or adding a paused ad) for us to make. Other optional scopes, each asked for only when you turn on the feature that needs it:</p>
      <ul>
        <li>Sitemap submission (<code>webmasters</code>): Search Console's full scope, which Google requires for submitting sitemaps. We use it only to submit or resubmit the sitemaps you choose; everything else stays read-only.</li>
        <li>Indexing API (<code>indexing</code>): we notify Google of new or removed job posting and livestream pages you pick, as Google allows only for those page types.</li>
        <li>YouTube (<code>youtube.readonly</code>, <code>yt-analytics.readonly</code>): we read your channel's videos and their views, so we can check video SEO and match videos to your pages.</li>
        <li>Google Docs (<code>drive.file</code>): only when you publish a post stack draft as a Google Doc. We create that one document in your Drive, share it with anyone with the link and publish it to the web. We can't see or open any other file in your Drive.</li>
        <li>Gmail (<code>gmail.send</code>, and <code>gmail.metadata</code> where enabled): used only for the outreach emails you approve, as described above.</li>
        <li>BigQuery (<code>bigquery</code>): used through your own service-account key, only to write report data to your project.</li>
      </ul>
      ${underSubheads(newLook, [
        [
          "What we use it for",
          `We use Google data only to show your clicks, queries, indexing status, pages, organic traffic and ad performance inside your own reports, rank the problems we find by the traffic they affect, track changes over time, check rankings and search volumes for your queries, and write the ${AI_GOOGLE_DATA_USE_LIST.slice(0, -1).join(", ")} and ${AI_GOOGLE_DATA_USE_LIST.at(-1)} you turn on or ask for.`
        ],
        [
          "What we never do with it",
          "We never sell it, use it for advertising, let people read it except with your consent, for security, to comply with law, or when it is aggregated and anonymized for internal operations, and we never use it to train AI or machine-learning models."
        ],
        ["Rankings and search volumes", GOOGLE_DATA_VENDOR_SENTENCE],
        ["AI writing", AI_GOOGLE_DATA_SENTENCE],
        ["AI answer checks", AI_VISIBILITY_GOOGLE_DATA_SENTENCE],
        [
          "AI assistants you connect",
          "It also reaches an AI assistant you connect to SEO Fix Kit when you ask that assistant for your Search Console data or ask it a question about your report."
        ]
      ])}
      ${newLook ? "<h3>Shared search terms</h3>\n      " : ""}<p>Only if you turn on Share search terms anonymously in your account, your sites' Search Console queries, with their impressions and clicks, are added to a shared keyword library other customers can search. We store them without your site or email (each is kept only as a one-way hash), leave out branded queries and queries with an email, link or long number, and show a query only once 3 different sites report it. Turning the setting off or deleting your account removes everything you shared, and shared queries expire after 90 days.</p>
      ${newLook ? "<h3>Google\u2019s API policy</h3>\n      " : ""}<p>SEO Fix Kit's use and transfer of information received from Google APIs to any other app will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener">Google API Services User Data Policy</a>, including the Limited Use requirements. Google data is kept with your reports and your keyword history so you can see change over time, and all of it is deleted when you delete your account. You can revoke access any time from your account or at <a href="https://myaccount.google.com/permissions" rel="noopener">myaccount.google.com/permissions</a>.</p>
      <h2 id="your-data">Retention, deletion and access</h2>
      <ul>
        <li>Retention: reports expire after 30 days. On Pro and Agency Workspace they are kept for 12 months, and for 30 days after the plan ends. Reports tied to a paid Fix Pack stay available while we operate the service. To show your progress over time, we keep each report’s page address, score, problem count and date for 12 months. Admin logs, payment records, and notification logs are kept for operating, support, abuse prevention, and payment reconciliation. Rate-limit counters expire automatically.</li>
        <li>We do not sell your personal data and do not send unrelated promotions.</li>
        <li>Deletion: delete your account yourself under Billing in your account (sign in with an email link first, even if you only joined the waitlist). It takes effect right away and removes your reports and stored report files, sites, checks, alerts, API keys, team, widget and badge data, settings, sign-in records and waitlist signup, and your email from other accounts' teams and repair boards. We keep only the payment records accounting and tax rules require (amounts, dates, payment, refund and dispute IDs), with your email, site and notes removed; Dodo Payments keeps its own records as merchant of record. If a Fix Pack is paid but not delivered, or a refund, dispute or subscription is still open, deletion waits until it settles. Deletion requests sent to <a href="mailto:support@seofixkit.com">support@seofixkit.com</a> run through the same process once we confirm the address is yours.</li>
        <li>Access: download a copy of your data any time with Download my data under Billing in your account, or email <a href="mailto:support@seofixkit.com">support@seofixkit.com</a> (or reply to any email we send). We answer verified requests within 30 days.</li>
        <li>Correction: you can change your email and site details in your account, or ask us to correct anything else we hold.</li>
      </ul>
      <h2 id="no-account">If you don't have an account</h2>
      <p>We may hold a little data about people who never signed up: an email on the waitlist, a message sent through the support chat, an address entered in someone's audit widget, or a visit to a shared report. To get a copy of it, correct it or delete it, email <a href="mailto:support@seofixkit.com?subject=Data%20request">support@seofixkit.com</a> from that address with the subject "Data request" and say what you want. We confirm the address is yours by replying to it, then answer within 30 days and send a copy as a file you can read. We never ask for more data than we need to find yours.</p>
      <h2>Your rights where you live</h2>
      <ul>
        <li>EU, UK and similar laws: you can ask for access, correction, deletion, a portable copy, or a restriction of processing, and object to processing based on our legitimate interests. You can also complain to your local data protection authority.</li>
        <li>India (Digital Personal Data Protection Act, 2023): you can ask for a summary of the personal data we hold and how we use it, have it corrected, completed, updated or erased, withdraw consent at any time (as easily as you gave it), and nominate someone to act for you if you die or become unable to. Send these requests and any grievance to <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>. If we don't resolve a grievance, you can complain to the Data Protection Board of India.</li>
      </ul>
      <p>Last updated: December 8, 2026.</p>`;
  return policyPageHtml({
    preview: newLook ? {} : null,
    origin,
    title: "Privacy policy: what we collect and why",
    path: "/privacy",
    description: "What SEO Fix Kit collects, why, who processes it, how long we keep it, and how to have it deleted.",
    body: newLook ? shortParagraphs(body) : body
  });
};

const SUPPORT_LINKS = [
  ["Billing", "Change plan, card or invoices", "/docs/billing"],
  ["Refunds", "What can be refunded, and how", "/docs/refunds"],
  ["An email didn’t arrive", "Sign-in links and codes", "/docs/sign-in"],
  ["Delete my account", "And download your data first", "/docs/delete-account"]
];

const SUPPORT_TOP = `<section class="support-top" aria-label="Contact and common questions"><div class="support-contact"><p class="check-example-label">Contact us</p><a class="support-mail" href="mailto:support@seofixkit.com">support@seofixkit.com</a><p class="support-intro">${SUPPORT_REPLY_PROMISE.general} You can also reply to any SEO Fix Kit email.</p><a class="btn btn-secondary support-chat" href="mailto:support@seofixkit.com" data-chat-open>Chat with us</a></div><ul class="support-links">${SUPPORT_LINKS.map(
  ([name, line, href]) => `<li><a href="${href}"><strong>${name}</strong><span>${line}</span></a></li>`
).join("")}</ul></section>`;

const SUPPORT_CLOSER = `<section class="site-cta support-closer" data-theme="dark" aria-labelledby="support-closer-title"><h2 id="support-closer-title">Still need a hand?</h2><p>${SUPPORT_REPLY_PROMISE.general}</p><div class="site-cta-actions"><a class="btn btn-primary btn-lg" href="mailto:support@seofixkit.com">Email support</a><a class="btn btn-secondary btn-lg" href="/docs">Browse help articles</a></div></section>`;

/** @param {string} origin @param {Partial<Env>} [env] @param {{ newLook?: boolean }} [options] */
export const supportHtml = (origin, env = {}, { newLook = false } = {}) =>
  policyPageHtml({
    preview: newLook ? { eyebrow: "Support", top: SUPPORT_TOP, legal: false, aside: true, end: SUPPORT_CLOSER } : null,
    origin,
    title: "Support: help with audits, billing and fixes",
    path: "/support",
    description:
      "Email support@seofixkit.com for help with audits, the Fix Pack, billing, refunds or security reports.",
    body: `
      <p${newLook ? " hidden" : ""}>Email <a href="mailto:support@seofixkit.com">support@seofixkit.com</a> with any question or problem, including an email you expected that never arrived. You can also reply to any SEO Fix Kit email; we use that thread to confirm the account is yours. ${SUPPORT_REPLY_PROMISE.general}</p>

      <h2>What to include</h2>
      <p>Include your account email, the site, the report link or ID, your checkout email if it is different, and the repair-queue item you are asking about. For a rerun question, say what changed on the site and when it shipped. For billing, include the receipt email, the payment date, and the plan.</p>

      <h2>Plans, cancellation and refunds</h2>
      <ul>
        <li>The Fix Pack covers one repair pass on one report, plus reruns that confirm what got fixed.</li>
        <li>${yearlyBillingOn(env) ? "Pro and Agency Workspace renew monthly or yearly, whichever you chose, until you cancel. Yearly plans get a reminder email before each renewal." : "Pro and Agency Workspace renew monthly until you cancel. Yearly billing is coming soon; yearly plans will get a reminder email before each renewal."} Cancel or pause any time under Billing in your account; you are not charged again.</li>
        <li>Refunds: a full Fix Pack refund on request within 14 days of payment if the repair pass has not started, and a full refund of your first Pro or Agency Workspace payment on request within 14 days. The full terms are on the <a href="${origin}/terms">terms page</a>.</li>
        <li>No ranking, traffic, or revenue promise is made.</li>
      </ul>

      <h2>Delivery expectations</h2>
      <p>The Fix Pack is deliberately narrow. We review the saved report, confirm which problems have evidence, prepare repair proposals, and keep delivery notes on the report. Some fixes come as ready-to-ship files, some as draft actions you approve, and some may be marked unsupported when we can’t do them safely yet. Nothing changes on your site unless you approve it: a CMS fix runs only after you preview it in your connected WordPress, Shopify or Webflow site, and every one can be undone; a GitHub fix arrives as a pull request that you review and merge yourself. We never merge code for you or keep your passwords.</p>

      <h2>Security and abuse</h2>
      <p>Include the affected page or route, your account email if relevant, the time, your browser, and steps to reproduce. Do not send secrets, private keys, passwords, payment card numbers, or production credentials by email. If a report shows data from a site or account you do not own, stop using it and email support right away so we can lock the report.</p>

      <h2>Ownership and deletion</h2>
      <p>SEO Fix Kit is for sites you own or are authorised to audit. We may pause audits, delete reports or revoke access when ownership is unclear, the target looks abusive, or a crawl could overload someone else’s site. To delete your account and its data, use Delete account under Billing in your account. To get a copy of your data, use Download my data in the same place, or email us from your account address.</p>
      <p>Last updated: December 4, 2026.</p>
    `
  });

/** @param {string} origin @param {{ newLook?: boolean }} [options] */
export const dpaHtml = (origin, { newLook = false } = {}) =>
  policyPageHtml({
    preview: newLook ? {} : null,
    origin,
    title: "Data processing agreement",
    path: "/dpa",
    description:
      "The data processing agreement for agencies and businesses using SEO Fix Kit on client sites: roles, subprocessors, security, breaches and deletion.",
    body: `
      <p>This agreement applies when you (the "customer") use SEO Fix Kit to process personal data on behalf of your own clients or users, for example their Search Console data, team members' emails or audit-widget leads. It forms part of the <a href="${origin}/terms">terms</a>. It needs no signature; email <a href="mailto:support@seofixkit.com">support@seofixkit.com</a> if your procurement needs a countersigned copy.</p>

      <h2>Roles and scope</h2>
      <ul>
        <li>You are the controller. SEO Fix Kit is your processor and processes personal data only to provide the service, on your documented instructions, which are these terms and the settings you choose.</li>
        <li>Data subjects: your team members, your clients' staff whose data appears in connected accounts, and people who submit the audit widget on your site.</li>
        <li>Data types: email addresses, names you enter, site URLs and page content, Search Console and Google Analytics metrics, widget submissions, and access logs.</li>
        <li>Duration: while your account is active, then until deletion as described below.</li>
      </ul>

      <h2>Our commitments</h2>
      <ul>
        <li>Confidentiality: only people who need access to run or support the service can reach your data, and they are bound to keep it confidential.</li>
        <li>Security: all traffic uses TLS; connected-account tokens are encrypted with AES-GCM; access to admin tools needs a separate login; reports are private to your account unless you share them; the database is backed up daily.</li>
        <li>Personal data breaches: we tell you without undue delay, and within 72 hours of becoming aware, with what we know and what we are doing about it.</li>
        <li>Assistance: we help you answer data subject requests (access, correction, deletion) and with data protection impact assessments, as far as the service allows.</li>
        <li>Audits: we answer reasonable written security questionnaires once a year, or after a breach.</li>
        <li>Deletion: when you delete your account, we delete your personal data right away, except the payment records the law requires us to keep. Backup copies are used only to recover the service after a failure; if one is ever restored, deleted accounts are deleted again.</li>
      </ul>

      <h2>Subprocessors</h2>
      <p>You authorise these subprocessors. We tell you by email at least 30 days before adding a new one, and you may object or cancel with a pro-rated refund.</p>
      <ul>
        <li>Cloudflare, Inc.: hosting, database, storage, email delivery and browser rendering.</li>
        <li>Dodo Payments: checkout and billing as merchant of record (Shopify for stores that install from the Shopify App Store).</li>
${[...SEARCH_DATA_SUBPROCESSORS, ...AI_SUBPROCESSORS].map((row) => `        <li>${row.name}: ${row.purpose}</li>`).join("\n")}
      </ul>
      <p>Transfers outside your country rely on the Standard Contractual Clauses each subprocessor offers. SEO Fix Kit is operated from India.</p>
      <p>Last updated: December 8, 2026.</p>
    `
  });

/** @param {string} origin @param {Date} [now] */
export const securityTxt = (origin, now = new Date()) => {
  const expires = new Date(now.getTime() + 180 * 86_400_000);
  expires.setUTCHours(0, 0, 0, 0);
  return `Contact: mailto:support@seofixkit.com
Expires: ${expires.toISOString().replace(".000Z", "Z")}
Preferred-Languages: en
Policy: ${origin}/support
Canonical: ${origin}/.well-known/security.txt
`;
};

/** @param {string} origin @param {Partial<Env>} [env] @param {{ newLook?: boolean }} [options] */
export const termsHtml = (origin, env = {}, { newLook = false } = {}) =>
  policyPageHtml({
    preview: newLook ? {} : null,
    origin,
    title: "Terms of service for audits and subscriptions",
    path: "/terms",
    description:
      "The terms for using SEO Fix Kit: audits, the Fix Pack, Pro and Agency Workspace plans, renewals, cancellation, refunds and liability.",
    body: `
      <p>These terms govern your use of SEO Fix Kit at seofixkit.com ("the service", "we", "us"). By creating an account, running an audit, or buying a Fix Pack or a plan you agree to them. Contact: <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>.</p>

      <h2>The service</h2>
      <ul>
        <li>SEO Fix Kit provides SEO audits, a one-time Fix Pack (one repair pass on the confirmed problems in one report, plus reruns that confirm the fixes), and plans billed ${yearlyBillingOn(env) ? "monthly or yearly" : "monthly (yearly billing is coming soon)"}: Pro, which unlocks every report you run, and Agency Workspace, which adds client branding, the audit widget and more client sites. The <a href="${origin}/pricing">pricing page</a> lists what each includes.</li>
        <li>Fixes reach your site only when you approve them: a previewed CMS change you can undo, or a GitHub pull request you merge yourself.</li>
        <li>Reports are diagnostic. They reflect what the crawl and browser render could observe at scan time and may miss issues outside that scope.</li>
        <li>No ranking, indexing, traffic, revenue, or search-engine outcome is promised or implied, before or after repairs.</li>
        <li>We improve the service continuously. If we remove a feature a paid plan includes, we tell you first and you may cancel with a pro-rated refund.</li>
      </ul>

      <h2>Acceptable use</h2>
      <ul>
        <li>Audit only sites you own or are explicitly authorised to audit. Site verification exists to enforce this.</li>
        <li>Self-serve audits are rate-limited and may be paused for abuse, excessive load, security concerns, or unsupported sites.</li>
        <li>Do not use the service to probe, attack, or overload third-party sites or infrastructure.</li>
      </ul>

      <h2 id="refunds">Payments and refunds</h2>
      <ul>
        <li>Checkout, payment processing, currency handling, refunds, and disputes are processed by Dodo Payments as merchant of record. The price shown at checkout is the price charged.</li>
        <li>Referral discounts, when offered: someone who signs up through your referral link gets one discount on their first Fix Pack, and when they pay you get one discount on your next Fix Pack or first month of Pro. Discounts are applied at checkout, can't be exchanged for cash, and are not earned on your own purchases, test orders or refunded payments.</li>
        <li>If your Fix Pack repair pass has not started, you may request a full refund within 14 days of payment by emailing <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>.</li>
        <li>After repair work has started or been delivered, refund requests are reviewed against the payment record, the report proof, and the fulfilment state, and may be granted in full, in part, or declined.</li>
        <li>If payment succeeds but the repair queue cannot start, you are entitled to a full refund.</li>
        <li>If you install from the Shopify App Store, Shopify bills you under its own terms and these refund rules apply to what Shopify lets us refund.</li>
      </ul>

      <h2>Pro and Agency Workspace plans</h2>
      <ul>
        <li>${yearlyBillingOn(env) ? "You choose monthly or yearly billing at checkout." : "Plans are billed monthly today. Yearly billing is coming soon; once it is offered you choose monthly or yearly at checkout."} Monthly plans are billed in advance and renew automatically on the same day each month. Yearly plans are billed for the whole year in advance and renew automatically for another year on the same date. Both renew until you cancel, at the price shown at checkout plus any tax. Where yearly billing is offered it costs less than twelve monthly payments; the <a href="${origin}/pricing">pricing page</a> shows the prices.</li>
        <li>We email yearly subscribers 15 to 45 days before each yearly renewal with the date, the amount and how to cancel, and we email monthly subscribers a reminder of their renewal terms once a year.</li>
        <li>Cancel any time under Billing in your account, in one step, or by emailing support. Cancelling stops all future charges and your plan stays on until the end of the period you paid for. We email you to confirm the cancellation. Payments already made for a started month or year are not refunded, except as below or where the law requires.</li>
        <li>You can pause a monthly or yearly plan for 1 to 3 months instead of cancelling. You are not charged while paused, and the plan resumes automatically at the end of the pause.</li>
        <li>When we offer a free Pro trial, checkout shows its length. You add a card, nothing is charged during the trial, and Pro then renews automatically at the price shown at checkout unless you cancel before the trial ends. We email you a couple of days before it ends. One trial per person. During a trial the paid-data allowance is $1 and AI visibility tracks one site.</li>
        <li>You may request a full refund of your first plan payment within 14 days of paying, monthly or yearly.</li>
        <li>We refund in full any charge made after you cancelled, and any duplicate charge.</li>
        <li>If a payment fails, we retry it and email you; the plan goes on hold until the card is updated.</li>
        <li>If a renewal price goes up, we email you at least 30 days before the higher price applies, so you can cancel first.</li>
        <li>On Pro and Agency Workspace, every report is kept for 12 months after it runs. When a plan ends, reports you ran on it stay readable for 14 days and are kept for 30 days, then deleted; start a plan again within those 30 days and they are kept for 12 months again. Features that need the plan lock again.</li>
      </ul>

      <h2>Your data and connected accounts</h2>
      <ul>
        <li>You own your reports and the data you import. The <a href="${origin}/privacy">privacy page</a> says what we collect and who processes it, and the <a href="${origin}/dpa">data processing agreement</a> applies when you use the service for clients.</li>
        <li>Connected accounts (Google, Bing, GitHub, Shopify, WordPress, Webflow) are used only for the site you connect, and you can disconnect them at any time.</li>
      </ul>

      <h2>Liability</h2>
      <ul>
        <li>The service is provided "as is" without warranties of any kind to the extent permitted by law.</li>
        <li>You remain responsible for changes you (or your developers) make to your site, including changes based on our reports and briefs.</li>
        <li>To the extent permitted by law, our total liability for any claim related to the service is limited to the amount you paid us in the three months before the claim, and we are not liable for indirect, incidental, or consequential damages, including lost profits or lost rankings.</li>
      </ul>

      <h2>General</h2>
      <ul>
        <li>We may update these terms; material changes will be reflected on this page with a new date. Continued use after a change means acceptance.</li>
        <li>These terms are governed by the laws of India, without regard to conflict-of-law rules.</li>
        <li>Questions about these terms or your account: <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>.</li>
      </ul>
      <p>Last updated: December 5, 2026.</p>
    `
  });

const LAST_UPDATED = /\n\s*<p>(Last updated: [^<]*)<\/p>/;

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
];

/** @param {string} line */
export const updatedByline = (line) => {
  const [, month, day, year] = /^Last updated: (\w+) (\d{1,2}), (\d{4})\.?$/.exec(line) || [];
  const index = MONTH_NAMES.indexOf(month);
  if (index < 0) return line;
  const iso = `${year}-${String(index + 1).padStart(2, "0")}-${day.padStart(2, "0")}`;
  return `Last updated: <time datetime="${iso}">${longDate(iso)}</time>`;
};

/** @param {PolicyPreview & { title: string, body: string }} page */
const policyPreviewMain = ({ title, body, eyebrow = "Legal", top = "", legal = true, aside = false, end = "" }) => {
  const updated = LAST_UPDATED.exec(body)?.[1];
  const rest = body.replace(LAST_UPDATED, "");
  const heading = `<p class="eyebrow">${eyebrow}</p>
      <h1>${escapeHtml(title)}</h1>${updated ? `<p class="byline">${updatedByline(updated)}</p>` : ""}`;
  if (aside)
    return `<main class="hero-light nl-prose aside-page" id="main"><div class="aside-page-head">
      ${heading}
    </div>${top}<div class="aside-page-body">
      ${rest}
    </div>${end}</main>`;
  const head = `${heading}${top}`;
  if (!legal)
    return `<main class="hero-light nl-prose" id="main">
      ${head}
      ${rest}
    </main>`;
  const contents = legalContents(rest);
  return `<main class="hero-light legal-page nl-prose" id="main"><div class="legal-body">
      ${head}${contents.jump}
      ${contents.body}
    </div>${contents.toc}</main>`;
};

/** @param {{ origin: string, title: string, description: string, body: string, path?: string, preview?: PolicyPreview | null }} page */
export const policyPageHtml = ({ origin, title, description, body: copy, path = "/", preview = null }) => {
  const body = curlyQuotesHtml(copy);
  return `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(brandedTitle(title))}</title>
    <meta name="description" content="${escapeHtml(fitDescription(description))}" />
${pageSocialHead({ origin, title: brandedTitle(title), description: fitDescription(description), path })}
    <style>
      body { margin: 0; min-width: 0; }
      main { margin: 0 auto; max-width: 760px; padding: clamp(40px, 6vw, 72px) 22px 24px; min-width: 0; }
      .eyebrow { margin: 0 0 16px; }
      h1 { font-size: clamp(36px, 5.5vw, 56px); line-height: var(--leading-heading); margin: 0 0 32px; overflow-wrap: break-word; }
      h2 { font-size: clamp(20px, 3vw, 24px); line-height: 1.25; margin: 40px 0 12px; overflow-wrap: break-word; }
      p, li { color: var(--ink-soft); font-size: 17px; line-height: 1.65; overflow-wrap: anywhere; }
      ul { padding-left: 22px; }
      li + li { margin-top: 8px; }
      @media (max-width: 760px) { main { padding-top: 32px; } }
    </style>
  </head>
  <body data-site-header>
    ${siteHeader(origin, path)}
    ${
      preview
        ? policyPreviewMain({ title, body, ...preview })
        : `<main class="hero-light" id="main">
      <h1>${escapeHtml(title)}</h1>
      ${body}
    </main>`
    }
    ${siteFooter(origin)}
  </body>
</html>`;
};
