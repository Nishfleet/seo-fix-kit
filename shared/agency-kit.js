import { unquoted } from "./quoted-value.js";
import { AUDIT_TEMPLATES, PROPOSAL_CURRENCIES } from "./agency-constants.js";
import { cleanLocale, clientTranslator, formatClientDate } from "./client-locale.js";
import { escapeHtml } from "./html.js";
import { issuePatternKey } from "./fix-patterns.js";
import { TEASER_AREAS, teaserArea } from "./report-teaser.js";
import {
  aiTrafficBody,
  brandHeader,
  DEFAULT_FOOTER_TEXT,
  fullHtml,
  implementationLine,
  metric,
  normalizeBrandingInput,
  socialMeta,
  sourceNote,
  withAbsoluteLogo
} from "./white-label-report.js";
import { clientPortalSiteHtml, shortClientDate } from "./client-look-blocks.js";
import { proposalPlan } from "./proposal-scope.js";
import { liveNextStepOn } from "./proposal-follow-up.js";
import { onSite } from "./url.js";

export { prospectRows, rankProspects } from "./agency-prospects.js";

/** @typedef {ReturnType<typeof clientTranslator>} Translator */
/** @typedef {Parameters<Translator>[1]} TranslatorVars */
/** @typedef {{ language?: string, locale?: string, timeZone?: string } | null} ClientLocale */
/** @typedef {NonNullable<Parameters<typeof normalizeBrandingInput>[0]>} BrandingInput */
/** @typedef {ReturnType<typeof normalizeBrandingInput>} Branding */
/** @typedef {keyof typeof AUDIT_TEMPLATES} AuditTemplateKey */
/** @typedef {{ title: string, description: string }} SocialCard */
/** @typedef {{ title?: string, severity?: string, area?: string, scoreGain?: unknown, fix?: string }} ProposalItem */
/** @typedef {{ items?: unknown, clientName?: string, host?: string, bookingUrl?: string, billing?: string, title?: string, note?: string, nextStep?: string, nextStepOn?: string | null, answer?: string | null, score?: number | null, projectedScore?: number | null, priceCents?: unknown, currency?: string }} Proposal */
/** @typedef {{ title?: string, pageUrl?: string, scoreGain?: unknown, [field: string]: unknown }} ScopeItem */
/** @typedef {{ id: string, createdAt?: string, date?: string, notScored?: boolean, score?: number | null }} PortalReport */
/** @typedef {{ id: string, title?: string }} PortalProposal */
/** @typedef {{ host: string, name?: string | null, implementation?: Parameters<typeof implementationLine>[0], aiTraffic?: Parameters<typeof aiTrafficBody>[0], reports: PortalReport[], proposals: PortalProposal[] }} PortalClient */
/** @typedef {{ id: string | number, title?: string, severity?: string, page?: string, change?: string }} PortalFix */
/** @typedef {{ title?: string, severity?: string, scoreGain?: unknown }} SummaryPlanItem */
/** @typedef {{ repairPlan?: unknown, reportDelta?: { previous?: { score?: number | null } | null, fixedIssues?: unknown, newIssues?: unknown } | null, url?: string, score?: unknown, summary?: { critical?: unknown, warnings?: unknown, notices?: unknown, pagesScanned?: unknown } | null, auditTemplate?: { label?: string } | null }} SummaryReport */
/** @typedef {{ keys: unknown[], at?: string }} AuditKeys */
/** @typedef {{ item?: string, status?: string, updated_at?: string }} AccessRow */
/** @typedef {{ site?: unknown, businessName?: unknown, contactEmail?: unknown, competitors?: unknown, keywords?: unknown, goals?: unknown, location?: unknown, cms?: unknown, contactName?: unknown }} IntakeInput */
/** @typedef {{ site?: string, businessName?: string, competitors?: unknown, keywords?: unknown, location?: string }} IntakeAnswers */
/** @typedef {{ senderAddress?: unknown, verifiedAt?: unknown, senderName?: unknown, replyTo?: unknown }} SenderSettings */

export { AUDIT_TEMPLATES, PROPOSAL_CURRENCIES };

export const WIDGET_AREAS = TEASER_AREAS.filter((area) => area !== "Other");

/** @param {string} key
 * @returns {key is AuditTemplateKey} */
const isTemplateKey = (key) => Object.hasOwn(AUDIT_TEMPLATES, key);

/** @param {object} object @param {unknown} key */
const hasKey = (object, key) =>
  Object.hasOwn(
    object,
    /** @type {PropertyKey} @description Object.hasOwn turns any value, undefined included, into a property key */ (key)
  );

/** @param {unknown} value
 * @returns {AuditTemplateKey | ""} */
export function auditTemplateKey(value) {
  const key = String(value || "").toLowerCase();
  return isTemplateKey(key) ? key : "";
}

/** @param {unknown} key @param {{ findings?: unknown }} [report] */
export function templateSummary(key, report = {}) {
  const templateKey = auditTemplateKey(key);
  const template = templateKey ? AUDIT_TEMPLATES[templateKey] : undefined;
  if (!template) return null;
  /** @type {Set<unknown>} */
  const focus = new Set(template.focusAreas);
  /** @type {({ severity?: string, title?: string } | null)[]} */
  const list = Array.isArray(report.findings) ? report.findings : [];
  const findings = list.filter((finding) => finding?.severity && finding.severity !== "good");
  return {
    key: auditTemplateKey(key),
    label: template.label,
    focusAreas: template.focusAreas,
    focusFindings: findings.filter((finding) => focus.has(teaserArea(finding?.title))).length
  };
}

/** @param {unknown} value */
export function cleanWidgetAreas(value) {
  /** @type {unknown[]} */
  const list = Array.isArray(value) ? value : [];
  return WIDGET_AREAS.filter((area) => list.includes(area));
}

/** @param {unknown} [plan] @param {unknown} [areas] @param {number} [limit] */
export function pickWidgetProblems(plan = [], areas = [], limit = 3) {
  const wanted = new Set(cleanWidgetAreas(areas));
  const seen = new Set();
  const picked = [];
  /** @type {({ title?: string, severity?: string, scoreGain?: unknown } | null)[]} */
  const items = Array.isArray(plan) ? plan : [];
  for (const item of items) {
    if (!item?.title || seen.has(item.title)) continue;
    if (wanted.size && !wanted.has(teaserArea(item.title))) continue;
    seen.add(item.title);
    picked.push({ severity: item.severity, title: item.title, scoreGain: Number(item.scoreGain) || 0 });
    if (picked.length >= limit) break;
  }
  return picked;
}

export const MAX_PROSPECTS = 100;

const HOST_LIKE =
  /^(?:https?:\/\/)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::\d{2,5})?(?:[/?#][^\s]*)?$/i;

/** @param {unknown} [input] @param {number} [limit] */
export function parseProspectList(input = "", limit = MAX_PROSPECTS) {
  const cells = String(input || "")
    .replace(/^\uFEFF/, "")
    .split(/[\r\n,;\t]+/)
    .map((cell) =>
      cell
        .trim()
        .replace(/^["']|["']$/g, "")
        .trim()
    )
    .filter(Boolean);
  const seen = new Set();
  const urls = [];
  let skipped = 0;
  let extra = 0;
  for (const cell of cells) {
    if (!HOST_LIKE.test(cell)) {
      if (/[./]/.test(cell)) skipped += 1;
      continue;
    }
    let url;
    try {
      url = new URL(/^https?:\/\//i.test(cell) ? cell : `https://${cell}`);
    } catch {
      skipped += 1;
      continue;
    }
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (seen.has(host)) continue;
    seen.add(host);
    if (urls.length >= limit) {
      extra += 1;
      continue;
    }
    urls.push({ host, url: `${url.protocol}//${url.host}${url.pathname === "/" ? "/" : url.pathname}` });
  }
  return { urls, skipped, extra };
}

/** @param {{ score?: unknown, critical?: unknown, warnings?: unknown, notices?: unknown }} [counts] */
export function prospectNeed({ score = 0, critical = 0, warnings = 0, notices = 0 } = {}) {
  /** @param {unknown} value */
  const clamp = (value) => Math.max(0, Number(value) || 0);
  const gap = Math.min(100, clamp(100 - (Number(score) || 0)));
  const raw = gap * 0.6 + clamp(critical) * 8 + clamp(warnings) * 2 + clamp(notices) * 0.5;
  return Math.min(100, Math.round(raw));
}

export const PROPOSAL_BILLING = { once: "one-time", month: "per month" };

/** @param {Parameters<typeof proposalPlan>[0]} [report] @param {unknown} [titles] */
export function proposalItems(report = {}, titles = []) {
  const wanted = new Set((Array.isArray(titles) ? titles : []).map((/** @type {unknown} */ title) => String(title)));
  return proposalPlan(report)
    .filter(
      (item) =>
        !wanted.size || wanted.has(item.title) || wanted.has(item.key) || item.titles.some((title) => wanted.has(title))
    )
    .map((item) => ({
      title: String(item.title).slice(0, 200),
      fix: String(item.fix || "").slice(0, 600),
      severity: String(item.severity || "notice"),
      area: item.area,
      scoreGain: item.scoreGain,
      pages: item.pages,
      ...(item.pageUrl ? { pageUrl: String(item.pageUrl).slice(0, 600) } : {})
    }));
}

/** @param {unknown} score @param {{ scoreGain?: unknown }[]} [items] */
export function projectedScore(score, items = []) {
  const base = Math.max(0, Math.min(100, Number(score) || 0));
  return Math.min(100, Math.round(base + items.reduce((sum, item) => sum + (Number(item.scoreGain) || 0), 0)));
}

/** @param {unknown} [items] @param {unknown} [score] @param {number | null} [projected] @param {string} [host] */
export function sentProposalScope(items = [], score = null, projected = null, host = "") {
  /** @type {Map<string, ScopeItem & { key: string, pages: number, scoreGain: number }>} */
  const groups = new Map();
  /** @type {(ScopeItem | null)[]} */
  const list = Array.isArray(items) ? items : [];
  for (const item of list) {
    if (!item?.title || (host && !onSite(item.pageUrl, `https://${host}/`))) continue;
    const key = issuePatternKey(item.title);
    const group = groups.get(key);
    if (group) {
      group.pages += 1;
      group.scoreGain = Math.max(group.scoreGain, Number(item.scoreGain) || 0);
      continue;
    }
    groups.set(key, { ...item, key, pages: 1, scoreGain: Math.max(0, Number(item.scoreGain) || 0) });
  }
  const grouped = [...groups.values()].map(({ key, ...item }) => (item.pages > 1 ? { ...item, title: key } : item));
  if (score === null || score === undefined || !Number.isFinite(Number(score)))
    return { items: grouped, projectedScore: projected };
  const fair = projectedScore(score, grouped);
  const saved = Number(projected);
  return {
    items: grouped,
    projectedScore: Number.isFinite(saved) && projected !== null ? Math.min(saved, fair) : fair
  };
}

/** @param {unknown} cents @param {string} [currency] @param {string} [locale] */
export function formatMoney(cents, currency = "USD", locale = "en") {
  const amount = Math.max(0, Number(cents) || 0) / 100;
  try {
    return new Intl.NumberFormat(cleanLocale(locale) || "en", {
      style: "currency",
      currency,
      maximumFractionDigits: amount % 1 ? 2 : 0
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

const PAGE_CSS = `<style>
  .scope { display: grid; gap: 10px; list-style: none; margin: 0; padding: 0; }
  .scope li { border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px; }
  .scope strong { display: block; }
  .scope span { color: var(--muted); font-size: 13px; }
  .price { align-items: baseline; display: flex; flex-wrap: wrap; gap: 8px; }
  .price strong { font-size: 40px; letter-spacing: -0.02em; }
  .cta { align-items: center; background: var(--brand); border-radius: 8px; color: #fff; display: inline-flex; min-height: 46px; padding: 0 20px; }
  .portal-list { display: grid; gap: 10px; list-style: none; margin: 0; padding: 0; }
  .portal-list li { align-items: center; border: 1px solid var(--line); border-radius: 10px; display: flex; flex-wrap: wrap; gap: 12px; justify-content: space-between; padding: 14px 16px; }
  .portal-form { display: grid; gap: 10px; max-width: 420px; }
  .portal-form input { border: 1px solid var(--line); border-radius: 8px; min-height: 44px; padding: 0 12px; }
  .notice { background: var(--soft); border-radius: 10px; padding: 14px 16px; }
  .next-step { margin: 16px 0; }
  .next-step p { margin: 0; }
  .next-step .next-step-text { font-size: 18px; margin: 4px 0; }
  .intake-form { display: grid; gap: 14px; max-width: 640px; }
  .intake-form label { display: grid; font-size: 14px; font-weight: 700; gap: 6px; }
  .intake-form small { color: var(--muted); font-weight: 400; }
  .intake-form input, .intake-form textarea { border: 1px solid var(--line); border-radius: 8px; font: inherit; min-height: 44px; padding: 10px 12px; }
  .intake-form textarea { min-height: 88px; resize: vertical; }
  .intake-form .pair { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
  .intake-form .trap { left: -9999px; position: absolute; }
</style>`;

/** @type {readonly unknown[]} */
const PROPOSAL_SEVERITIES = ["critical", "warning", "notice"];

/** @param {{ title: string, branding: BrandingInput, origin: string, body: string, t?: Translator, label?: string, social?: SocialCard | null, scheme?: string }} options */
function page({ title, branding, origin, body, t = clientTranslator("en"), label = "", social = null, scheme }) {
  const brand = withAbsoluteLogo(normalizeBrandingInput(branding), origin);
  return fullHtml({
    title,
    branding: brand,
    scheme,
    language: t.language,
    social: social ? socialMeta({ branding: brand, ...social }) : "",
    body: `${PAGE_CSS}<main class="shell">${brandHeader(brand, t, label)}${body}</main>`
  });
}

/** @param {Proposal} proposal @param {string | undefined} booking @param {Translator} t @param {ClientLocale} locale @param {number} now */
function nextStepHtml(proposal, booking, t, locale, now) {
  if (proposal.answer) return "";
  const step = String(proposal.nextStep || "").trim() || t(booking ? "nextStepBook" : "nextStepReply");
  const live = liveNextStepOn(proposal.nextStepOn, now);
  const day = live ? `${live}T12:00:00Z` : "";
  const tag = locale?.locale || t.language;
  const date = day ? formatClientDate(day, { locale: tag, timeZone: "UTC", time: false }) : "";
  const newDate = day ? shortClientDate(day, t.language, { year: true }) : "";
  /** @param {string} value */
  const by = (value) => escapeHtml(t("nextStepBy", { date: value }));
  const dateLine =
    newDate === date ? by(date) : `<span class="cl-old">${by(date)}</span><span class="nl-only">${by(newDate)}</span>`;
  /** @param {string} extra */
  const box = (extra) =>
    `<div class="notice next-step${extra}" role="note"><p class="eyebrow">${escapeHtml(t("nextStep"))}</p><p class="next-step-text"><strong>${escapeHtml(step)}</strong></p>${date ? `<p>${dateLine}</p>` : ""}</div>`;
  if (!booking || String(proposal.nextStep || "").trim()) return box("");
  return box(" cl-old");
}

/** @param {{ proposal: Proposal, branding?: BrandingInput, origin?: string, locale?: ClientLocale, now?: number }} options */
export function proposalHtml({ proposal, branding = {}, origin = "", locale = null, now = Date.now() }) {
  /** @type {ProposalItem[]} */
  const items = Array.isArray(proposal.items) ? proposal.items : [];
  const brand = normalizeBrandingInput(branding);
  const t = clientTranslator(locale?.language);
  /** @param {string} key @param {TranslatorVars} [vars] */
  const e = (key, vars) => escapeHtml(t(key, vars));
  const client = proposal.clientName || proposal.host;
  const booking = /^https:\/\//i.test(proposal.bookingUrl || "") ? proposal.bookingUrl : "";
  const billing = proposal.billing === "month" ? "billing_month" : "billing_once";
  /** @param {unknown} value */
  const severity = (value) =>
    PROPOSAL_SEVERITIES.includes(value)
      ? `<span class="cl-sev cl-sev-${value}">${escapeHtml(t(`sev_${value}`))}</span>`
      : `<span class="cl-sev">${escapeHtml(value)}</span>`;
  const forLine = e("proposalFor", { client, agency: brand.agencyName });
  const namedInTitle =
    Boolean(client) &&
    String(proposal.title || "")
      .toLowerCase()
      .includes(String(client).toLowerCase());
  const bookOn = liveNextStepOn(proposal.nextStepOn, now);
  const bookDay = bookOn ? `${bookOn}T12:00:00Z` : "";
  const bookTag = locale?.locale || t.language;
  const bookBy =
    !proposal.answer && !String(proposal.nextStep || "").trim() && bookDay
      ? shortClientDate(bookDay, t.language, { year: true })
      : "";
  const scoreTo = proposal.projectedScore ?? proposal.score;
  const ogScore =
    proposal.score == null
      ? ""
      : `${t("seoScore")} ${proposal.score}${scoreTo != null && scoreTo !== proposal.score ? ` → ${scoreTo}` : ""}`;
  const ogPrice = Number(proposal.priceCents) > 0 ? formatMoney(proposal.priceCents, proposal.currency, bookTag) : "";
  return page({
    title: t("proposalTitle", { title: proposal.title, client }),
    branding: brand,
    origin,
    t,
    label: t("proposalEyebrow"),
    scheme: "auto",
    social: {
      title: client && !namedInTitle ? t("proposalTitle", { title: proposal.title, client }) : proposal.title || "",
      description: [ogScore, ogPrice].filter(Boolean).join(" · ") || t("proposalBy", { agency: brand.agencyName })
    },
    body: `
    <section class="cover">
      <div>
        <p class="eyebrow cl-old">${e("proposalEyebrow")}</p>
        <h1>${escapeHtml(proposal.title)}</h1>
        <p class="client-line">${namedInTitle ? `<span class="cl-old">${forLine}</span><span class="nl-only">${e("proposalBy", { agency: brand.agencyName })}</span>` : forLine}</p>${proposal.host ? `<p class="client-line client-host nl-only">${escapeHtml(proposal.host)}</p>` : ""}
        ${proposal.note ? `<p>${escapeHtml(proposal.note)}</p>` : ""}
      </div>
      <aside class="score-card"><span>${e("scoreAfter")}</span><strong>${escapeHtml(String(proposal.projectedScore ?? proposal.score ?? 0))}</strong><small>/100</small><span class="nl-only cl-move-label" aria-hidden="true">${e("scoreNowAfter")}</span><span class="nl-only cl-move" aria-hidden="true"><b>${escapeHtml(String(proposal.score ?? 0))}</b><i>→</i><b class="cl-after">${escapeHtml(String(proposal.projectedScore ?? proposal.score ?? 0))}</b></span></aside>
    </section>
    <section class="meta-grid proposal-meta" aria-label="${e("proposalSummary")}">
      ${metric(t("scoreToday"), `${proposal.score ?? 0}/100`)}
      ${metric(t("fixesInScope"), items.length)}
      ${metric(t("critical"), items.filter((item) => item.severity === "critical").length)}
      ${metric(t("site"), proposal.host)}
    </section>
    <section class="section">
      <div class="section-title"><p class="eyebrow cl-old">${e("scopeEyebrow")}</p><h2>${e("weWillFix")}</h2></div>
      <ol class="scope">${items
        .map(
          (item) =>
            `<li><strong>${escapeHtml(issuePatternKey(item.title))}</strong><span>${escapeHtml(areaLabel(item.area, t))} · ${severity(item.severity)}${item.scoreGain ? ` · ${e("points", { points: item.scoreGain })}` : ""}</span>${item.fix ? `<p>${escapeHtml(item.fix)}</p>` : ""}</li>`
        )
        .join("")}</ol>
    </section>
    <section class="section">
      <div class="section-title"><p class="eyebrow cl-old">${e("investment")}</p><h2>${e("price")}</h2></div>
      <p class="price"><strong>${escapeHtml(formatMoney(proposal.priceCents, proposal.currency, bookTag))}</strong><span>${e(billing)}</span></p>
      <p>${e("proposalProof")}</p>
      ${nextStepHtml(proposal, booking, t, locale, now)}
      ${booking ? `<p class="actions"><a class="cta" href="${escapeHtml(booking)}" rel="noopener" target="_blank">${e("bookCall")}</a>${bookBy ? `<span class="nl-only cl-book-by">${e("bookCallBy", { date: bookBy })}</span>` : ""}</p>` : `<p class="muted">${e("replyToGoAhead")}</p>`}
    </section>
    ${proposalFooterHtml(brand, t)}`
  });
}

/** @param {unknown} area @param {Translator} t */
function areaLabel(area, t) {
  const key = `area_${area}`;
  const label = t(key);
  return label === key ? String(area || "") : label;
}

/** @param {Branding} brand @param {Translator} t */
function proposalFooterHtml(brand, t) {
  const named = escapeHtml(t("proposalFooter", { agency: brand.agencyName }));
  if (brand.footerText && brand.footerText !== DEFAULT_FOOTER_TEXT)
    return `<footer>${escapeHtml(brand.footerText)}</footer>`;
  return `<footer><span class="cl-old">${escapeHtml(brand.footerText ? t("footerDefault") : named)}</span><span class="nl-only">${named}</span></footer>`;
}

/** @param {{ branding?: BrandingInput, origin?: string, action: string, sent?: boolean, error?: string, minutes?: number, locale?: ClientLocale, confirm?: string, email?: string, notice?: string }} options */
export function portalLoginHtml({
  branding = {},
  origin = "",
  action,
  sent = false,
  error = "",
  minutes = 15,
  locale = null,
  confirm = "",
  email = "",
  notice = ""
}) {
  const brand = normalizeBrandingInput(branding);
  const t = clientTranslator(locale?.language);
  return page({
    title: t("portalTitle", { agency: brand.agencyName }),
    branding: brand,
    origin,
    t,
    label: t("clientPortal"),
    body: `
    <section class="section${sent && !confirm ? " cl-message" : ""}">
      <div class="section-title"><p class="eyebrow">${escapeHtml(t("clientPortal"))}</p><h2>${escapeHtml(t(sent && !confirm ? "checkEmail" : "signInTitle"))}</h2></div>
      ${
        confirm
          ? `<form class="portal-form" method="post" action="${escapeHtml(confirm)}">
        <button type="submit">${escapeHtml(t("loginCta"))}</button>
      </form>`
          : sent
            ? `<p class="notice">${escapeHtml(email ? t("linkSentTo", { email, minutes }) : t("linkSent", { minutes }))}</p>
      <p class="cl-again"><a href="${escapeHtml(action)}">${escapeHtml(t("useDifferentEmail"))}</a></p>`
            : `<form class="portal-form" method="post" action="${escapeHtml(action)}">
        ${notice ? `<p class="notice" role="status">${escapeHtml(notice)}</p>` : ""}
        <label for="portal-email">${escapeHtml(t("workEmail"))}</label>
        <input id="portal-email" name="email" type="text" inputmode="email" autocapitalize="off" spellcheck="false" autocomplete="email" dir="ltr"${email ? ` value="${escapeHtml(email)}"` : ""} required${error ? ' aria-invalid="true" aria-describedby="portal-email-error"' : ""} />
        <button type="submit">${escapeHtml(t("emailLink"))}</button>
        ${error ? `<p class="error" id="portal-email-error" role="alert">${escapeHtml(error)}</p>` : ""}
      </form>`
      }
    </section>`
  });
}

/** @param {{ branding?: BrandingInput, origin?: string, base: string, email: string, clients?: PortalClient[], locale?: ClientLocale }} options */
export function portalHomeHtml({ branding = {}, origin = "", base, email, clients = [], locale = null }) {
  const brand = normalizeBrandingInput(branding);
  const t = clientTranslator(locale?.language);
  const dateOptions = { locale: locale?.locale || t.language, timeZone: locale?.timeZone || "UTC", time: false };
  /** @param {PortalClient["aiTraffic"]} traffic */
  const aiTraffic = (traffic) => {
    const body = aiTrafficBody(traffic, t, { tables: false });
    return body ? `<h3>${escapeHtml(t("aiTrafficEyebrow"))}</h3>${body}` : "";
  };
  const sections = clients.map(
    (client) => `
    <section class="section">
      <div class="section-title"><p class="eyebrow">${escapeHtml(client.host)}</p><h2>${escapeHtml(client.name || client.host)}</h2></div>
      ${clientPortalSiteHtml({ client, base, locale: locale?.locale || t.language, t })}
      ${implementationLine(client.implementation ?? null, t)}
      ${aiTraffic(client.aiTraffic)}
      ${
        client.reports.length
          ? `<ul class="portal-list cl-old">${client.reports
              .map(
                (report) =>
                  `<li><span><strong>${escapeHtml(report.createdAt ? formatClientDate(report.createdAt, dateOptions) : report.date || "")}</strong> · ${escapeHtml(report.notScored ? t("notScored") : t("scoreOf", { score: report.score ?? "–" }))}</span><a href="${escapeHtml(`${base}/reports/${encodeURIComponent(report.id)}`)}">${escapeHtml(t("openReport"))}</a></li>`
              )
              .join("")}</ul>${sourceNote(t("source_crawl"), t("latestDate", { date: client.reports[0].date }), t)}`
          : `<p class="muted">${escapeHtml(t("noReports"))}</p>`
      }
      ${
        client.proposals.length
          ? `<h3>${escapeHtml(t("proposals"))}</h3><ul class="portal-list">${client.proposals
              .map(
                (proposal) =>
                  `<li><span>${escapeHtml(proposal.title)}</span><a href="${escapeHtml(`/p/${encodeURIComponent(proposal.id)}`)}">${escapeHtml(t("openProposal"))}</a></li>`
              )
              .join("")}</ul>`
          : ""
      }
    </section>`
  );
  return page({
    title: t("portalTitle", { agency: brand.agencyName }),
    branding: brand,
    origin,
    t,
    label: t("clientPortal"),
    body: `
    <section class="cover"><div><p class="eyebrow">${escapeHtml(t("clientPortal"))}</p><h1>${escapeHtml(t("yourReports"))}</h1><p class="client-line">${escapeHtml(t("signedInAs", { email }))}</p></div></section>
    ${sections.join("") || `<section class="section"><p class="muted">${escapeHtml(t("nothingShared"))}</p></section>`}
    <form method="post" action="${escapeHtml(`${base}/logout`)}" class="section cl-signout"><button type="submit">${escapeHtml(t("signOut"))}</button></form>`
  });
}

const FIXES_CSS = `<style>
  .portal-fixes { display: grid; gap: 12px; list-style: none; margin: 0; padding: 0; }
  .portal-fix { border: 1px solid var(--line); border-radius: 12px; display: grid; gap: 12px; padding: 18px 20px; }
  .portal-fix-head { display: grid; gap: 4px; }
  .portal-fix-head strong { font-size: 16px; letter-spacing: -0.01em; }
  .portal-fix-head span { color: var(--muted); font-size: 13px; }
  .portal-fix p { margin: 0; }
  .portal-fix-actions { align-items: flex-start; display: flex; flex-wrap: wrap; gap: 10px; }
  .portal-fix-actions form { margin: 0; }
  .portal-fix-actions details { flex: 0 1 auto; }
  .portal-fix-actions details[open] { flex: 1 1 220px; }
  @media (max-width: 480px) { .portal-fix-actions details[open] { flex-basis: 100%; } }
  .portal-fix-actions summary { align-items: center; border: 1px solid var(--line); border-radius: 6px; color: var(--ink); cursor: pointer; display: inline-flex; font-weight: 700; list-style: none; min-height: 44px; padding: 0 16px; }
  .portal-fix-actions summary::-webkit-details-marker { display: none; }
  .portal-reject { display: grid; gap: 8px; margin-top: 10px; max-width: 420px; }
  .portal-reject textarea { border: 1px solid var(--line); border-radius: 8px; font: inherit; min-height: 72px; padding: 10px 12px; resize: vertical; }
  .portal-reject label { color: var(--muted); font-size: 13px; }
  .portal-reject button { background: var(--ink); justify-self: start; }
  #fixes .notice { background: var(--soft); border-radius: 10px; margin: 0 0 12px; padding: 14px 16px; }
</style>`;

const DECISION_NOTICES = ["approved", "rejected", "stale", "invalid", "limit"];

/** @param {{ fixes?: PortalFix[], action: string, csrf: string, notice?: string, t?: Translator }} options */
export function portalFixesHtml({ fixes = [], action, csrf, notice = "", t = clientTranslator("en") }) {
  const message = DECISION_NOTICES.includes(notice) ? t(`fixNotice_${notice}`) : "";
  /** @param {string | undefined} value */
  const severity = (value) => {
    const label = t(`sev_${value}`);
    return `<span class="badge badge-${escapeHtml(value)}">${escapeHtml(label === `sev_${value}` ? value : label)}</span>`;
  };
  if (!fixes.length && !message) return "";
  /** @param {string | number} id */
  const hidden = (id) =>
    `<input type="hidden" name="csrf" value="${escapeHtml(csrf)}" /><input type="hidden" name="action_id" value="${escapeHtml(id)}" />`;
  const items = fixes
    .map(
      (fix) => `<li class="portal-fix">
        <div class="portal-fix-head"><strong>${escapeHtml(fix.title)}</strong><span>${/^[a-z]+$/.test(fix.severity || "") ? `${severity(fix.severity)} ` : ""}${escapeHtml(fix.page === "/" ? t("homePage") : fix.page || "")}</span></div>
        ${fix.change ? `<p>${escapeHtml(fix.change)}</p>` : ""}
        <div class="portal-fix-actions">
          <form method="post" action="${escapeHtml(action)}">${hidden(fix.id)}<input type="hidden" name="decision" value="approve" /><button type="submit">${escapeHtml(t("fixApprove"))}</button></form>
          <details><summary>${escapeHtml(t("fixReject"))}</summary>
            <form class="portal-reject" method="post" action="${escapeHtml(action)}">${hidden(fix.id)}<input type="hidden" name="decision" value="reject" />
              <label for="note-${escapeHtml(fix.id)}">${escapeHtml(t("fixNote"))}</label>
              <textarea id="note-${escapeHtml(fix.id)}" name="note" maxlength="300"></textarea>
              <button type="submit">${escapeHtml(t("fixRejectSubmit"))}</button>
            </form>
          </details>
        </div>
      </li>`
    )
    .join("");
  return `${FIXES_CSS}<section class="section print-hidden" id="fixes">
      <div class="section-title"><p class="eyebrow cl-old">${escapeHtml(t("fixApproval"))}</p><h2>${escapeHtml(t(fixes.length ? "fixesWaiting" : "fixesTitle"))}</h2></div>
      ${message ? `<p class="notice" role="status">${escapeHtml(message)}</p>` : ""}
      ${fixes.length ? `<ol class="portal-fixes">${items}</ol>` : ""}
    </section>`;
}

/** @param {{ branding?: BrandingInput, origin?: string, title: string, message: string, locale?: ClientLocale, label?: string, social?: SocialCard | null, action?: { href?: string, label?: string } | null, form?: { action: string, label: string } | null }} options */
export function portalMessageHtml({
  branding = {},
  origin = "",
  title,
  message,
  locale = null,
  label = "",
  social = null,
  action = null,
  form = null
}) {
  const t = clientTranslator(locale?.language);
  const link = action?.href
    ? `<p class="cl-again"><a href="${escapeHtml(action.href)}">${escapeHtml(action.label || t("backToReports"))}</a></p>`
    : "";
  return page({
    title,
    branding,
    origin,
    t,
    label: label || t("clientPortal"),
    social,
    body: `<section class="section cl-message"><div class="section-title"><h2>${escapeHtml(title)}</h2></div><p>${escapeHtml(message)}</p>${form ? `<form class="portal-form" method="post" action="${escapeHtml(form.action)}"><button type="submit">${escapeHtml(form.label)}</button></form>` : ""}${link}</section>`
  });
}

export const SUMMARY_SCHEMA = {
  type: "object",
  properties: {
    headline: { type: "string" },
    wins: { type: "array", items: { type: "string" } },
    problems: { type: "array", items: { type: "string" } },
    nextSteps: { type: "array", items: { type: "string" } },
    labels: {
      type: "object",
      properties: {
        eyebrow: { type: "string" },
        wins: { type: "string" },
        problems: { type: "string" },
        nextSteps: { type: "string" }
      },
      required: ["eyebrow", "wins", "problems", "nextSteps"],
      additionalProperties: false
    }
  },
  required: ["headline", "wins", "problems", "nextSteps", "labels"],
  additionalProperties: false
};

/** @param {SummaryReport} [report] */
export function summaryFacts(report = {}) {
  /** @type {SummaryPlanItem[]} */
  const plan = Array.isArray(report.repairPlan) ? report.repairPlan : [];
  /** @type {NonNullable<SummaryReport["reportDelta"]>} */
  const delta = report.reportDelta || {};
  /** @param {unknown} list */
  const titles = (list) =>
    (Array.isArray(list) ? list : [])
      .map((/** @type {unknown} */ item) =>
        String((item && typeof item === "object" && "title" in item ? item.title : undefined) || item || "")
      )
      .filter(Boolean);
  return {
    site: report.url || "",
    score: Number(report.score) || 0,
    previousScore: delta.previous?.score ?? null,
    counts: {
      critical: Number(report.summary?.critical) || 0,
      warnings: Number(report.summary?.warnings) || 0,
      notices: Number(report.summary?.notices) || 0,
      pages: Number(report.summary?.pagesScanned) || 0
    },
    fixedSinceLastAudit: titles(delta.fixedIssues).slice(0, 10),
    newSinceLastAudit: titles(delta.newIssues).slice(0, 10),
    topFixes: plan.slice(0, 8).map((item) => ({
      title: item.title,
      severity: item.severity,
      scoreGain: Number(item.scoreGain) || 0
    })),
    scope: report.auditTemplate?.label || ""
  };
}

/** @param {string} languageName @param {unknown} facts */
export function summaryPrompt(languageName, facts) {
  return [
    `Write a short SEO progress summary in ${languageName} for a business owner who is not technical. An agency sends it to its client.`,
    "Use only the facts in the JSON below. Never invent numbers, rankings, traffic or causes. If there was no earlier audit, say what the audit found instead of progress.",
    "headline: one plain sentence. wins: up to 3 short items, what is good or got better. problems: up to 3, the biggest issues in plain words. nextSteps: up to 3, what happens next, most valuable first.",
    "labels: the words for Summary, Wins, Problems and Next steps in that language.",
    "Keep URLs, brand names and technical identifiers unchanged.",
    "",
    JSON.stringify(facts)
  ].join("\n");
}

/** @param {unknown} value @param {{ maxItems?: number }} [options] */
export function cleanSummary(value, { maxItems = 3 } = {}) {
  /** @param {unknown} item @param {number} [max] */
  const text = (item, max = 300) =>
    String(item || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, max);
  /** @param {unknown} items */
  const list = (items) =>
    Array.isArray(items)
      ? items
          .map((/** @type {unknown} */ item) => text(item))
          .filter(Boolean)
          .slice(0, maxItems)
      : [];
  if (!value || typeof value !== "object") return null;
  const summary =
    /** @type {{ headline?: unknown, wins?: unknown, problems?: unknown, nextSteps?: unknown, labels?: { eyebrow?: unknown, wins?: unknown, problems?: unknown, nextSteps?: unknown } | null }} @description a model's JSON answer: an object whose fields are each cleaned below, whatever they hold */ (
      value
    );
  if (!text(summary.headline)) return null;
  const labels = summary.labels || {};
  return {
    headline: text(summary.headline),
    wins: list(summary.wins),
    problems: list(summary.problems),
    nextSteps: list(summary.nextSteps),
    labels: {
      eyebrow: text(labels.eyebrow, 40) || "Summary",
      wins: text(labels.wins, 40) || "Wins",
      problems: text(labels.problems, 40) || "Problems",
      nextSteps: text(labels.nextSteps, 40) || "Next steps"
    }
  };
}

/** @template {{ at?: unknown }} T
 * @param {T[]} [entries] @param {number} [limit] */
export function mergeWorkLog(entries = [], limit = 200) {
  return [...entries]
    .filter((entry) => entry?.at)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .slice(0, limit);
}

/** @param {unknown} [history] */
export function implementationRate(history = []) {
  /** @type {({ keys?: unknown, at?: string } | null)[]} */
  const list = Array.isArray(history) ? history : [];
  const audits = list
    .filter(
      /** @returns {audit is AuditKeys} */
      (audit) => Boolean(audit && Array.isArray(audit.keys))
    )
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));
  /** @type {Set<string>} */
  const recommended = new Set();
  /** @type {{ at: string | undefined, shipped: number, recommended: number, rate: number | null }[]} */
  const trend = [];
  audits.forEach((audit, index) => {
    const current = new Set(audit.keys.map(String));
    if (index > 0) {
      let shipped = 0;
      for (const key of recommended) if (!current.has(key)) shipped += 1;
      trend.push({
        at: audit.at,
        shipped,
        recommended: recommended.size,
        rate: recommended.size ? Math.round((shipped / recommended.size) * 100) : null
      });
    }
    for (const key of current) recommended.add(key);
  });
  const last = trend.at(-1);
  return {
    audits: audits.length,
    rate: last?.rate ?? null,
    shipped: last?.shipped || 0,
    recommended: last?.recommended || 0,
    from: audits[0]?.at || "",
    to: audits.at(-1)?.at || "",
    trend
  };
}

export const ACCESS_ITEMS = {
  "search-console": "Search Console",
  ga4: "Google Analytics 4",
  cms: "CMS login",
  bing: "Bing Webmaster Tools",
  hosting: "Hosting and DNS"
};

export const ACCESS_STATUSES = { requested: "Requested", granted: "Granted", "not-needed": "Not needed" };

/** @param {unknown} [rows] */
export function accessChecklist(rows = []) {
  /** @type {(AccessRow | null)[]} */
  const list = Array.isArray(rows) ? rows : [];
  const saved = new Map(
    list
      .filter(
        /** @returns {row is AccessRow} */
        (row) => hasKey(ACCESS_ITEMS, row?.item) && hasKey(ACCESS_STATUSES, row?.status)
      )
      .map((row) => [row.item, row])
  );
  return Object.entries(ACCESS_ITEMS).map(([item, label]) => ({
    item,
    label,
    status: saved.get(item)?.status || "",
    updatedAt: saved.get(item)?.updated_at || ""
  }));
}

export const INTAKE_LIMITS = { competitors: 5, keywords: 20 };

const EMAIL_LIKE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
/** @param {unknown} value @param {number} max */
const oneLine = (value, max) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
/** @param {unknown} value */
const listOf = (value) =>
  (Array.isArray(value) ? value : String(value ?? "").split(/[\r\n,;]+/)).map((/** @type {unknown} */ item) =>
    oneLine(item, 200)
  );

/** @param {IntakeInput} [input] */
export function cleanIntakeAnswers(input = {}) {
  const site = parseProspectList(unquoted(oneLine(input.site, 300)), 1).urls[0];
  if (!site) return { ok: false, error: "Enter your website address.", errorKey: "intakeNeedSite" };
  const businessName = oneLine(input.businessName, 120);
  if (!businessName) return { ok: false, error: "Enter your business name.", errorKey: "intakeNeedName" };
  const contactEmail = unquoted(oneLine(input.contactEmail, 200)).toLowerCase();
  if (!EMAIL_LIKE.test(contactEmail))
    return { ok: false, error: "Enter an email we can reach you at.", errorKey: "intakeNeedEmail" };
  const competitors = parseProspectList(
    listOf(input.competitors).map(unquoted).join("\n"),
    INTAKE_LIMITS.competitors + 1
  )
    .urls.filter((item) => item.host !== site.host)
    .slice(0, INTAKE_LIMITS.competitors)
    .map((item) => item.url);
  const keywords = [
    ...new Set(
      listOf(input.keywords)
        .map((item) => item.slice(0, 80))
        .filter(Boolean)
    )
  ].slice(0, INTAKE_LIMITS.keywords);
  return {
    ok: true,
    host: site.host,
    answers: {
      businessName,
      site: site.url,
      goals: String(input.goals ?? "")
        .replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, " ")
        .trim()
        .slice(0, 1000),
      competitors,
      keywords,
      location: oneLine(input.location, 160),
      cms: oneLine(input.cms, 60),
      contactName: oneLine(input.contactName, 120),
      contactEmail
    }
  };
}

/** @param {IntakeAnswers} [answers] */
export function intakeAuditBody(answers = {}) {
  /** @type {string[]} */
  const keywords = Array.isArray(answers.keywords) ? answers.keywords : [];
  /** @type {string[]} */
  const competitorUrls = Array.isArray(answers.competitors) ? answers.competitors : [];
  return {
    url: answers.site,
    competitorUrls,
    keywordRows: keywords.map((query) => ({ query })),
    ...(answers.location
      ? {
          localSeo: {
            businessName: answers.businessName || "",
            address: answers.location,
            localKeywords: keywords.join("\n")
          }
        }
      : {})
  };
}

/** @param {{ branding?: BrandingInput, origin?: string, action: string, clientName?: string, values?: Record<string, string | string[] | undefined>, sent?: boolean, error?: string, errorKey?: string, locale?: ClientLocale }} options */
export function intakeHtml({
  branding = {},
  origin = "",
  action,
  clientName = "",
  values = {},
  sent = false,
  error = "",
  errorKey = "",
  locale = null
}) {
  const brand = normalizeBrandingInput(branding);
  const t = clientTranslator(locale?.language);
  /** @param {string} key @param {TranslatorVars} [vars] */
  const e = (key, vars) => escapeHtml(t(key, vars));
  const agency = brand.agencyName;
  /** @param {string} name */
  const value = (name) => {
    const entry = values[name];
    return escapeHtml(Array.isArray(entry) ? entry.join("\n") : entry || "");
  };
  /** @param {string} hint */
  const hintOf = (hint) => (hint ? ` <small>${e(hint)}</small>` : "");
  /** @param {string} name @param {string} label @param {{ type?: string, required?: boolean, hint?: string, autocomplete?: string, dir?: string, inputmode?: string }} [options] */
  const field = (
    name,
    label,
    { type = "text", required = false, hint = "", autocomplete = "", dir = "", inputmode = "" } = {}
  ) =>
    `<label>${e(label)}${hintOf(hint)}<input name="${name}" type="${type}"${inputmode ? ` inputmode="${inputmode}" autocapitalize="off" spellcheck="false"` : ""} value="${value(name)}"${required ? " required" : ""}${autocomplete ? ` autocomplete="${autocomplete}"` : ""}${dir ? ` dir="${dir}"` : ""} /></label>`;
  /** @param {string} name @param {string} label @param {string} [hint] */
  const area = (name, label, hint = "") =>
    `<label>${e(label)}${hintOf(hint)}<textarea name="${name}">${value(name)}</textarea></label>`;
  const message = errorKey ? t(errorKey) : error;
  return page({
    title: t("intakeTitle", { agency }),
    branding: brand,
    origin,
    t,
    body: `
    <section class="cover"><div><p class="eyebrow">${e("gettingStarted")}</p><h1>${e("intakeHeading")}</h1><p class="client-line">${clientName ? e("intakeIntroFor", { agency, client: clientName }) : e("intakeIntro", { agency })}</p></div></section>
    <section class="section">
      ${
        sent
          ? `<p class="notice">${e("intakeThanks", { agency })}</p>`
          : `<form class="intake-form" method="post" action="${escapeHtml(action)}">
        ${message ? `<p class="error" role="alert">${escapeHtml(message)}</p>` : ""}
        <div class="pair">${field("businessName", "businessName", { required: true, autocomplete: "organization" })}${field("site", "website", { required: true, autocomplete: "url", hint: "example.com", dir: "ltr" })}</div>
        ${area("goals", "goals", "goalsHint")}
        ${area("competitors", "competitors", "competitorsHint")}
        ${area("keywords", "searches", "searchesHint")}
        <div class="pair">${field("location", "customersWhere", { hint: "customersHint" })}${field("cms", "platform", { hint: "platformHint" })}</div>
        <div class="pair">${field("contactName", "yourName", { autocomplete: "name" })}${field("contactEmail", "yourEmail", { inputmode: "email", required: true, autocomplete: "email", dir: "ltr" })}</div>
        <label class="trap" aria-hidden="true">${e("leaveEmpty")}<input name="website2" tabindex="-1" autocomplete="off" /></label>
        <p><button type="submit">${e("sendAnswers")}</button></p>
      </form>`
      }
    </section>
    <footer>${escapeHtml(brand.footerText === DEFAULT_FOOTER_TEXT ? t("footerDefault") : brand.footerText || agency)}</footer>`
  });
}

/** @param {unknown} [value] */
export function parseSender(value = "") {
  const text = String(value || "").trim();
  const match = text.match(/^(.*?)<([^<>\s]+@[^<>\s]+)>$/);
  if (match) return { name: match[1].replace(/^\s*"|"\s*$/g, "").trim(), email: match[2].toLowerCase() };
  return { name: "", email: EMAIL_LIKE.test(text) ? text.toLowerCase() : "" };
}

/** @param {unknown} [address] */
export function senderDomain(address = "") {
  const text = String(address || "");
  const at = text.lastIndexOf("@");
  return at > 0 ? text.slice(at + 1).toLowerCase() : "";
}

/** @param {unknown} [value] */
export function allowedSenderDomains(value = "") {
  return String(value || "")
    .split(",")
    .map((item) => item.trim().toLowerCase().replace(/^@+/, ""))
    .filter((item) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(item));
}

/** @param {unknown} [value] */
export function cleanSenderName(value = "") {
  return oneLine(String(value || "").replace(/[<>"\\]+/g, " "), 80);
}

/** @param {unknown} [value] */
export function validSenderEmail(value = "") {
  return EMAIL_LIKE.test(String(value || ""));
}

/** @param {SenderSettings} [settings] @param {string[]} [allowed] */
export function senderAddressReady(settings = {}, allowed = []) {
  const address = String(settings.senderAddress || "").toLowerCase();
  return Boolean(EMAIL_LIKE.test(address) && settings.verifiedAt && allowed.includes(senderDomain(address)));
}

/** @param {{ fallback?: unknown, settings?: SenderSettings, agencyName?: string, allowed?: string[] }} [options] */
export function resolveSender({ fallback = "", settings = {}, agencyName = "", allowed = [] } = {}) {
  const base = parseSender(fallback);
  const name = cleanSenderName(settings.senderName || agencyName) || base.name;
  const custom = senderAddressReady(settings, allowed);
  const email = custom ? String(settings.senderAddress).toLowerCase() : base.email;
  const replyTo = EMAIL_LIKE.test(String(settings.replyTo || "")) ? String(settings.replyTo).toLowerCase() : "";
  return { from: name && email ? { name, email } : email, replyTo, custom, brandName: name };
}
