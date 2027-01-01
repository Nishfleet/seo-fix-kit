import { cleanTimeZone, clientTranslator, formatClientDate, htmlLangAttributes } from "./client-locale.js";
import { escapeHtml } from "./html.js";
import { reportServedError } from "./served-error.js";
import { competitorBenchmarkSummaryCopy } from "./competitor-benchmark.js";
import { crawlIntelligenceSummaryCopy } from "./crawl-intelligence.js";
import { aiAnswerReadinessSummaryCopy } from "./ai-answer-readiness.js";
import { growthOpportunitiesSummaryCopy } from "./growth-opportunities.js";
import { formatWaterfallBytes, resourceWaterfallSummaryCopy } from "./resource-waterfall.js";
import { renderedCrawlScaleSummaryCopy } from "./rendered-crawl-scale.js";
import { keywordRankAuditSummaryCopy } from "./keyword-rank-audit.js";
import { platformSeoSummaryCopy } from "./platform-seo-audit.js";
import { publicUrlStatus } from "./url-safety.js";
import { cleanText, signed } from "./text.js";
import { bareHost } from "./url.js";
import { NEW_LOOK_ON } from "./new-look-switch.js";
import { CLIENT_LOOK_CSS, CLIENT_LOOK_SCRIPT, darkReadable } from "./client-look.js";
import { clientReportTopHtml, shortClientDate } from "./client-look-blocks.js";
import { rankTrend } from "./rank-trend.js";
import { reportReviewThemes } from "./review-themes.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./repair-types").StoredReport} StoredReport */
/** @typedef {import("./repair-types").StoredFinding} StoredFinding */
/** @typedef {import("./repair-types").StoredReportDelta} StoredReportDelta */
/** @typedef {import("./repair-types").BrandingInput} BrandingInput */
/** @typedef {import("./repair-types").ReportShare} ReportShare */
/** @typedef {import("./repair-types").ReportLocale} ReportLocale */
/** @typedef {import("./repair-types").ClientSummary} ClientSummary */
/** @typedef {import("./repair-types").ImplementationRate} ImplementationRate */
/** @typedef {import("./repair-types").PeerBenchmark} PeerBenchmark */
/** @typedef {import("./repair-types").AiTraffic} AiTraffic */
/** @typedef {import("./repair-types").ClientAiVisibility} ClientAiVisibility */
/** @typedef {import("./client-locale.js").ClientTranslator} ClientTranslator */
/** @template T @typedef {import("./repair-types").MaybeSection<T>} MaybeSection */
/** @typedef {import("./resource-waterfall.js").ResourceWaterfall} ResourceWaterfall */
/** @typedef {ReturnType<typeof normalizeBrandingInput>} Branding */
/** @typedef {Parameters<typeof import("./review-themes.js").reportReviewThemes>[0]} ReviewThemesResult */
/** @typedef {NonNullable<ReturnType<typeof import("./review-themes.js").reportReviewThemes>>} ReportReviewThemes */
/** @typedef {{ title?: string, estimatedEffort?: string, workType?: string, proof?: string, fix?: string, acceptance?: unknown }} RepairOpportunity */

const DEFAULT_BRAND_COLOR = "#163f5f";
const DEFAULT_ACCENT_COLOR = "#0f9f6e";
const STOCK_LOGO = "/brand/mark.svg";

export { brandHeader, fullHtml, metric, socialMeta, withAbsoluteLogo };

export { dayLabel, implementationLine, peerBenchmarkSection, rangeLabel, sourceNote };

export const DEFAULT_FOOTER_TEXT = "Prepared for your team.";

export function defaultBranding() {
  return normalizeBrandingInput({
    agencyName: "SEO Fix Kit",
    logoUrl: STOCK_LOGO,
    brandColor: DEFAULT_BRAND_COLOR,
    accentColor: DEFAULT_ACCENT_COLOR,
    footerText: DEFAULT_FOOTER_TEXT
  });
}

/** @param {BrandingInput} [input] @param {BrandingInput} [fallback] */
export function normalizeBrandingInput(input = {}, fallback = {}) {
  return {
    agencyName:
      cleanText(input.agencyName ?? input.agency_name ?? fallback.agencyName ?? fallback.agency_name ?? "", 120) ||
      "SEO Fix Kit",
    logoUrl: cleanPublicAssetUrl(input.logoUrl ?? input.logo_url ?? fallback.logoUrl ?? fallback.logo_url ?? ""),
    brandColor:
      cleanColor(input.brandColor ?? input.brand_color ?? fallback.brandColor ?? fallback.brand_color ?? "") ||
      DEFAULT_BRAND_COLOR,
    accentColor:
      cleanColor(input.accentColor ?? input.accent_color ?? fallback.accentColor ?? fallback.accent_color ?? "") ||
      DEFAULT_ACCENT_COLOR,
    customDomain: cleanDomain(
      input.customDomain ?? input.custom_domain ?? fallback.customDomain ?? fallback.custom_domain ?? ""
    ),
    footerText:
      cleanText(input.footerText ?? input.footer_text ?? fallback.footerText ?? fallback.footer_text ?? "", 180) ||
      DEFAULT_FOOTER_TEXT
  };
}

/** @param {{ report?: StoredReport, branding?: BrandingInput, share?: ReportShare }} [input] */
export function whiteLabelReportFilename({ report = {}, branding = {}, share = {} } = {}) {
  const brand = normalizeBrandingInput(branding);
  const host = bareHost(report.url || report.origin || "") || "seo-report";
  const client = cleanText(share.clientName || share.client_name || "", 80);
  const pieces = [client || host, brand.agencyName, "seo-audit-report"]
    .filter(Boolean)
    .map((value) =>
      String(value || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 80)
    )
    .filter(Boolean);
  return `${pieces.join("-") || "seo-audit-report"}.pdf`;
}

/** @typedef {{ report?: StoredReport, branding?: BrandingInput, share?: ReportShare, origin?: string, locked?: boolean, gone?: boolean, error?: string, includeDraftBriefs?: boolean, clientSummary?: ClientSummary | null, implementation?: ImplementationRate | null, peerBenchmark?: PeerBenchmark | null, aiVisibility?: ClientAiVisibility | null, aiTraffic?: AiTraffic | null, reviewThemes?: ReviewThemesResult, extraSection?: string, locale?: ReportLocale | null }} WhiteLabelReportInput */

/** @param {WhiteLabelReportInput} [input] */
export function buildWhiteLabelReportHtml({
  report = {},
  branding = {},
  share = {},
  origin = "",
  locked = false,
  gone = false,
  error = "",
  includeDraftBriefs = false,
  clientSummary = null,
  implementation = null,
  peerBenchmark = null,
  aiVisibility = null,
  aiTraffic = null,
  reviewThemes = null,
  extraSection = "",
  locale = share.locale || null
} = {}) {
  const t = clientTranslator(locale?.language);
  const cleanBrand = withAbsoluteLogo(normalizeBrandingInput(branding), origin);
  const host = bareHost(report.url || report.origin || "");
  const renderedCrawlScale = report.renderedCrawlScale || report.rendered_crawl_scale || null;
  const title = locked
    ? t("titleLocked", { agency: cleanBrand.agencyName })
    : t("titleReport", { agency: cleanBrand.agencyName, host: host || t("clientSite") });
  const clientName = cleanText(share.clientName || share.client_name || "", 120);
  const shareId = cleanText(share.id || "", 160);
  const reportUrl = shareId ? `${origin || ""}/r/${encodeURIComponent(shareId)}` : "";
  const pdfUrl = shareId ? `${origin || ""}/r/${encodeURIComponent(shareId)}.pdf` : "";
  const lockedSocial = socialMeta({
    branding: cleanBrand,
    title: t("reportLabel"),
    description: t("ogShared", { agency: cleanBrand.agencyName }),
    url: reportUrl
  });

  if (locked && gone) {
    return fullHtml({
      title: t("goneEyebrow"),
      branding: cleanBrand,
      language: t.language,
      social: socialMeta({
        branding: cleanBrand,
        title: t("reportLabel"),
        description: t("goneTitle"),
        url: reportUrl
      }),
      body: `
        <main class="shell locked-shell">
          ${brandHeader(cleanBrand, t)}
          <section class="cover locked-cover cl-message">
            <h1>${escapeHtml(t("goneTitle"))}</h1>
            <p>${escapeHtml(error)}</p>
          </section>
        </main>
      `
    });
  }

  if (locked) {
    const describedBy = [share.passwordHint && "report-password-hint", error && "report-password-error"]
      .filter(Boolean)
      .join(" ");
    return fullHtml({
      title,
      branding: cleanBrand,
      language: t.language,
      social: lockedSocial,
      body: `
        <main class="shell locked-shell">
          ${brandHeader(cleanBrand, t)}
          <section class="cover locked-cover">
            <p class="eyebrow cl-old">${escapeHtml(t("lockedEyebrow"))}</p>
            <h1>${escapeHtml(t("lockedTitle", { name: clientName || t("thisReport") }))}</h1>
            <p>${escapeHtml(t("lockedIntro"))}</p>
            <form class="password-form" action="/r/${escapeHtml(encodeURIComponent(shareId))}/unlock" method="post">
              <label for="report-password">${escapeHtml(t("password"))}</label>
              <div>
                <input id="report-password" name="password" type="password" autocomplete="current-password" required${error ? ' aria-invalid="true"' : ""}${describedBy ? ` aria-describedby="${describedBy}"` : ""} />
                <button type="submit">${escapeHtml(t("openReport"))}</button>
              </div>
              ${share.passwordHint ? `<p class="hint" id="report-password-hint">${escapeHtml(t("hint", { hint: share.passwordHint }))}</p>` : ""}
              ${error ? `<p class="error" id="report-password-error" role="alert">${escapeHtml(error)}</p>` : ""}
            </form>
          </section>
        </main>
      `
    });
  }

  const rtl = htmlLangAttributes(t.language).includes('dir="rtl"');
  /** @param {string} html */
  const untranslated = (html) =>
    rtl ? html.replace(/<(h2|h3|p|li|span|strong|small|td|th)\b/g, '<$1 dir="auto"') : html;
  const served = reportServedError(report);
  const findings = (report.findings || []).filter((finding) => finding?.severity !== "good");
  const criticalCount = Number(report.summary?.critical || 0);
  const warningCount = Number(report.summary?.warnings || 0);
  const noticeCount = Number(report.summary?.notices || 0);
  const pagesScanned = Number(report.summary?.pagesScanned || report.pages?.length || 0);
  const maxPages = Number(report.summary?.maxPages || pagesScanned || 0);
  const topFindings = findings.slice(0, 12);
  const repairPlan = (report.repairPlan || []).slice(0, 10);
  const timeZone = cleanTimeZone(locale?.timeZone) || "UTC";
  /** @param {string | undefined} value */
  const shortDay = (value) => (validDate(value) ? shortClientDate(value, t.language, { year: true, timeZone }) : "");
  const crawlDay = shortDay(report.scannedAt || report.createdAt || "");
  const pdfInHeading = Boolean(topFindings.length && !served);
  /** @param {string} html @param {string} [source] */
  const crawled = (html, source = t("source_crawl")) => withSource(html, source, crawlDay, t);
  const performance = report.performance || null;
  const resourceWaterfall = report.resourceWaterfall || report.pages?.[0]?.resourceWaterfall || null;
  const crawlIntelligence = report.crawlIntelligence || report.crawl_intelligence || null;
  const keywordRankAudit = report.keywordRankAudit || report.keyword_rank_audit || null;
  const platformSeoAudit = report.platformSeoAudit || report.platform_seo_audit || null;
  const aiAnswerReadiness = report.aiAnswerReadiness || report.ai_answer_readiness || null;
  const growthOpportunities = includeDraftBriefs
    ? report.growthOpportunities || report.growth_opportunities || null
    : null;

  const checkedOn = formatClientDate(report.scannedAt || report.createdAt || "", {
    locale: locale?.locale || t.language,
    timeZone: locale?.timeZone || "UTC",
    time: false
  });
  const social = socialMeta({
    branding: cleanBrand,
    title: host ? t("ogReportTitle", { host }) : t("reportLabel"),
    description:
      served || !checkedOn
        ? t("ogShared", { agency: cleanBrand.agencyName })
        : t("ogReportDescription", {
            score: Number(report.score || 0),
            date: shortClientDate(report.scannedAt || report.createdAt, t.language, { year: true })
          }),
    url: reportUrl
  });
  return fullHtml({
    title,
    branding: cleanBrand,
    language: t.language,
    social,
    body: `
      <main class="shell">
        ${brandHeader(cleanBrand, t)}
        <section class="cover">
          <div>
            <p class="eyebrow">${escapeHtml(t("reportEyebrow"))}</p>
            <h1${String(host || report.url || "").length > 14 ? ' class="long-title"' : ""}${host && host.length <= 32 ? ` data-domain style="--cl-len: ${host.length}"` : ""}>${breakable(host || report.url || t("websiteAudit"))}</h1>
            ${clientName ? `<p class="client-line">${escapeHtml(t("preparedFor", { name: clientName }))}</p>` : ""}
            ${report.auditTemplate?.label ? `<p class="client-line">${escapeHtml(t("scope", { label: report.auditTemplate.label }))}</p>` : ""}
            <p>${escapeHtml(t("intro"))}</p>
            ${pdfInHeading ? `<p class="cl-head-actions nl-only print-hidden">${pdfUrl ? `<a href="${escapeHtml(pdfUrl)}">${escapeHtml(t("downloadPdf"))}</a>` : `<button type="button" data-print>${escapeHtml(t("print"))}</button>`}<button type="button" data-listen data-stop-label="${escapeHtml(t("stopListening"))}" aria-pressed="false" hidden>${escapeHtml(t("listenSummary"))}</button></p>` : ""}
          </div>
          <aside class="score-card">
            <span>${escapeHtml(t("seoScore"))}</span>
            ${
              served
                ? `<strong class="not-scored">${escapeHtml(t("notScored"))}</strong>`
                : `<strong>${escapeHtml(String(Number(report.score || 0)))}</strong>
            <small>/100</small>`
            }
          </aside>
        </section>
        ${clientReportTopHtml({ report, served: Boolean(served), pagesScanned, maxPages, crawlDay, t, timeZone })}

        <section class="meta-grid" aria-label="${escapeHtml(t("auditSummary"))}">
          ${metric(t("pages"), `${pagesScanned}${maxPages ? `/${maxPages}` : ""}`)}
          ${metric(t("critical"), criticalCount)}
          ${metric(t("warnings"), warningCount)}
          ${metric(t("notices"), noticeCount)}
        </section>
        ${sourceNote(t("source_crawl"), crawlDay, t)}

        ${extraSection}

        <section class="section${topFindings.length ? " cl-lead" : ""}${pdfInHeading ? " cl-pdf-moved" : ""}">
          <div class="section-title${topFindings.length ? " cl-old" : ""}">
            <p class="eyebrow cl-old">${escapeHtml(t("executiveSummary"))}</p>
            <h2 data-speak>${escapeHtml(topFindings.length ? t("problemsToFix") : t("noProblems"))}</h2>
          </div>
          <p${served ? "" : ' class="cl-old"'} data-speak>${escapeHtml(served ? t("unreachableLine", { host: host || report.url || "" }) : summaryCopy({ report, findings, pagesScanned, t }))}</p>
          <div class="actions print-hidden">
            <button type="button" data-print>${escapeHtml(t("print"))}</button>
            <button type="button" data-listen data-stop-label="${escapeHtml(t("stopListening"))}" aria-pressed="false" hidden>${escapeHtml(t("listenSummary"))}</button>
            ${reportUrl ? `<a class="cl-self-link" href="${escapeHtml(reportUrl)}">${escapeHtml(t("clientLink"))}</a>` : ""}
            ${pdfUrl ? `<a href="${escapeHtml(pdfUrl)}">${escapeHtml(t("downloadPdf"))}</a>` : ""}
          </div>
        </section>

        ${clientSummarySection(clientSummary, t)}

        ${progressSection(implementation, peerBenchmark, report, t)}

        ${untranslated(`
        ${searchPerformanceSection(report.searchPerformance)}

        ${performance ? performanceWithSource(performance, crawlDay) : ""}

        ${cruxSection(report.cruxHistory)}

        ${crawled(resourceWaterfallSection(resourceWaterfall))}

        ${crawled(crawlInventorySection(report.crawlInventory), "Sitemap and site crawl")}

        ${crawled(renderedCrawlScaleSection(renderedCrawlScale))}

        ${crawled(crawlIntelligenceSection(crawlIntelligence))}
        `)}

        ${withSource(reportDeltaSection(report.reportDelta, t), t("source_audits"), deltaDates(report, t, shortDay), t)}

        ${untranslated(`
        ${crawled(competitorBenchmarkSection(report.competitorBenchmark), "Crawl of competitor homepages")}

        ${crawled(backlinkAuditSection(report.backlinkAudit), report.backlinkAudit?.source === "bing-webmaster" ? "Bing Webmaster Tools" : "Backlinks import")}

        ${crawled(localSeoAuditSection(report.localSeoAudit), "Site crawl and the business details you entered")}

        ${withSource(localResultsSection(report, reportReviewThemes(reviewThemes)), "Google Maps checks and Business Profile", dayLabel(report.scannedAt || report.createdAt || ""))}

        ${crawled(keywordRankAuditSection(keywordRankAudit), "Keyword import")}

        ${withSource(rankingsSection(report.rankTracking || report.rank_tracking), "Rank checks", dayLabel((report.rankTracking || report.rank_tracking)?.checkedAt || ""))}

        ${withSource(bingOrganicSection(report.bingOrganic || report.bing_organic), "Bing Webmaster Tools")}

        ${crawled(platformSeoAuditSection(platformSeoAudit))}

        ${crawled(aiAnswerReadinessSection(aiAnswerReadiness, Boolean(aiVisibility)))}

        ${withSource(aiVisibilitySection(aiVisibility), "Answers sampled from AI engines", dayLabel(aiVisibility?.at || ""))}
        `)}

        ${aiTrafficSection(aiTraffic, t)}

        ${untranslated(`
        ${crawled(growthOpportunitiesSection(growthOpportunities), "Audit data")}
        `)}


        ${
          repairPlan.length || !topFindings.length
            ? `<section class="section cl-old">
          <div class="section-title">
            <p class="eyebrow cl-old">${escapeHtml(t("actionPlan"))}</p>
            <h2>${escapeHtml(t("fixInOrder"))}</h2>
          </div>
          ${
            repairPlan.length
              ? `<ol class="repair-list">${repairPlan
                  .map(
                    (fix) => `
    <li>
      <strong>${escapeHtml(fix.title || t("repairFallback"))}</strong>
      ${untranslated(repairEffortLine(fix))}
      <p>${escapeHtml(fix.fix || fix.detail || t("repairFixFallback"))}</p>
    </li>
  `
                  )
                  .join("")}</ol>`
              : `<p class="muted">${escapeHtml(t("nothingToFix"))}</p>`
          }
        </section>`
            : ""
        }

        <section class="section">
          <div class="section-title">
            <p class="eyebrow cl-old">${escapeHtml(t("technicalFindings"))}</p>
            <h2>${escapeHtml(t("findingsTitle"))}</h2>
          </div>
          ${topFindings.length ? `<div class="finding-list">${topFindings.map((finding) => findingItem(finding, t)).join("")}</div>` : `<p class="muted">${escapeHtml(t("noFindings"))}</p>`}
        </section>

        ${pagesSection(report.pageSummaries?.length ? report.pageSummaries : report.pages || [], t)}

        ${reportFooterHtml(cleanBrand, t, crawlDay)}
      </main>
    `
  });
}

/** @param {import("./repair-types").StoredRepairPlanItem} [fix] */
function repairEffortLine(fix = {}) {
  const effort = String(fix.estimatedEffort || "").replace(/(\d)\s*-\s*(\d)/g, "$1–$2");
  const work = String(fix.workType || "");
  const parts = [effort, work && work[0].toUpperCase() + work.slice(1)].filter(Boolean);
  return parts.length ? `<span>${escapeHtml(parts.join(" · "))}</span>` : "";
}

/** @param {Branding} brand @param {ClientTranslator} t @param {string} day */
function reportFooterHtml(brand, t, day) {
  const note =
    brand.footerText && brand.footerText !== DEFAULT_FOOTER_TEXT
      ? escapeHtml(brand.footerText)
      : escapeHtml(`${brand.agencyName} · ${t("reportLabel")}`);
  const scanned = day ? escapeHtml(t("scanned", { date: day })) : "";
  return `<footer><span>${note}</span>${scanned ? `<span>${scanned}</span>` : ""}</footer>`;
}

/** @param {{ branding: Branding, title: string, description: string, url?: string }} input */
function socialMeta({ branding, title, description, url = "" }) {
  /** @param {string} property @param {string} content */
  const tag = (property, content) => `<meta property="${property}" content="${escapeHtml(content)}" />`;
  return [
    tag("og:type", "website"),
    tag("og:site_name", branding.agencyName),
    tag("og:title", title),
    tag("og:description", description),
    /^https?:\/\//i.test(url) ? tag("og:url", url) : "",
    /^https:\/\//i.test(branding.logoUrl || "") ? tag("og:image", branding.logoUrl) : "",
    `<meta name="twitter:card" content="summary" />`
  ]
    .filter(Boolean)
    .join("\n    ");
}

/** @param {{ title: string, branding: BrandingInput, body: string, language?: string, social?: string, scheme?: string }} input */
function fullHtml({ title, branding, body, language = "en", social = "", scheme = "light" }) {
  const brand = normalizeBrandingInput(branding);
  const auto = scheme === "auto";
  return `<!doctype html>
<html ${htmlLangAttributes(language)}${NEW_LOOK_ON ? ' data-look="new"' : ""}${auto ? ' data-scheme="auto"' : ""}>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <meta name="color-scheme" content="${auto ? "light dark" : "light"}" />
    ${social}
    <title>${escapeHtml(title)}</title>
    <style>
      :root {
        color-scheme: light;
        --brand: ${brand.brandColor};
        --accent: ${brand.accentColor};${auto ? `\n        --brand-ink: ${darkReadable(brand.brandColor)};\n        --accent-ink: ${darkReadable(brand.accentColor, 3)};` : ""}
        --ink: #18212b;
        --muted: #657282;
        --line: #dfe6ec;
        --paper: #ffffff;
        --soft: #f4f7f9;
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        color: var(--ink);
        background: #eef3f7;
      }
      * { box-sizing: border-box; }
      body { margin: 0; min-width: 320px; overflow-wrap: break-word; }
      a { color: var(--brand); font-weight: 750; text-decoration: none; }
      button, input { font: inherit; }
      [data-listen][hidden] { display: none !important; }
      button {
        align-items: center;
        background: var(--brand);
        border: 0;
        border-radius: 6px;
        color: #fff;
        cursor: pointer;
        display: inline-flex;
        font-weight: 800;
        justify-content: center;
        min-height: 44px;
        padding: 0 16px;
      }
      .shell {
        background: var(--paper);
        margin: 28px auto;
        max-width: 1040px;
        min-height: calc(100vh - 56px);
        padding: 38px;
      }
      .brand-header {
        align-items: center;
        border-bottom: 1px solid var(--line);
        display: flex;
        justify-content: space-between;
        gap: 18px;
        padding-bottom: 22px;
      }
      .brand-lockup { align-items: center; display: flex; gap: 12px; min-width: 0; }
      .brand-logo {
        align-items: center;
        background: var(--brand);
        border-radius: 8px;
        color: #fff;
        display: inline-flex;
        flex: 0 0 42px;
        font-weight: 900;
        height: 42px;
        justify-content: center;
        overflow: hidden;
        width: 42px;
      }
      .brand-logo img { height: 100%; object-fit: contain; width: 100%; }
      .brand-lockup strong { display: block; font-size: 20px; overflow-wrap: anywhere; }
      .brand-lockup span { color: var(--muted); display: block; font-size: 13px; margin-top: 2px; }
      .brand-lockup .brand-logo { color: #fff; display: inline-flex; font-size: 15px; margin-top: 0; }
      .cover {
        align-items: stretch;
        display: grid;
        gap: 26px;
        grid-template-columns: minmax(0, 1fr) minmax(190px, 240px);
        padding: 52px 0 28px;
      }
      .cover h1 {
        font-size: clamp(38px, 6vw, 72px);
        letter-spacing: 0;
        line-height: .96;
        margin: 0 0 18px;
        overflow-wrap: anywhere;
      }
      .cover p { color: var(--muted); font-size: 18px; line-height: 1.6; margin: 0; max-width: 760px; }
      .cover h1.long-title { font-size: clamp(30px, 4.4vw, 52px); line-height: 1.05; }
      .client-line { color: var(--brand) !important; font-weight: 800; margin-bottom: 12px !important; }
      .eyebrow {
        color: var(--accent) !important;
        font-size: 12px !important;
        font-weight: 900;
        letter-spacing: .08em;
        margin: 0 0 12px !important;
        text-transform: uppercase;
      }
      .score-card {
        background: var(--brand);
        border-radius: 8px;
        color: #fff;
        display: flex;
        flex-direction: column;
        justify-content: center;
        min-height: 190px;
        padding: 24px;
      }
      .score-card span, .score-card small { color: rgba(255,255,255,.78); font-weight: 800; }
      .score-card strong { font-size: 72px; line-height: .9; margin: 10px 0 2px; }
      .score-card strong.not-scored { font-size: 34px; line-height: 1.05; }
      .meta-grid {
        display: grid;
        gap: 12px;
        grid-template-columns: repeat(5, minmax(0, 1fr));
        margin: 18px 0 34px;
      }
      .metric {
        background: var(--soft);
        border: 1px solid var(--line);
        border-radius: 8px;
        padding: 16px;
      }
      .metric { min-width: 0; }
      .metric strong { display: block; font-size: 26px; overflow-wrap: anywhere; }
      .metric-long { grid-column: span 2; }
      .metric-long strong { font-size: 20px; line-height: 1.3; }
      .metric span { color: var(--muted); display: block; font-size: 13px; font-weight: 750; margin-top: 4px; }
      .section {
        border-top: 1px solid var(--line);
        padding: 34px 0;
      }
      .section-title { margin-bottom: 18px; }
      .summary-note { border-left: 3px solid var(--brand); margin: 0 0 18px; padding: 2px 0 2px 14px; }
      .section h2 { font-size: 28px; margin: 0; }
      .section p, .finding p, .repair-list p { color: var(--muted); font-size: 16px; line-height: 1.62; }
      .actions { align-items: center; display: flex; flex-wrap: wrap; gap: 12px; margin-top: 20px; }
      .actions a {
        align-items: center;
        border: 1px solid var(--line);
        border-radius: 6px;
        display: inline-flex;
        min-height: 44px;
        padding: 0 14px;
      }
      .ai-trend { display: block; height: auto; margin: 18px 0 4px; width: 100%; }
      .ai-key { border-top: 3px solid var(--brand); display: inline-block; margin-inline: 8px 6px; vertical-align: middle; width: 18px; }
      .ai-key-cited { border-top: 3px dashed var(--accent); }
      .repair-list { display: grid; gap: 12px; margin: 0; padding-inline-start: 22px; }
      .repair-list li, .finding {
        background: #fff;
        border: 1px solid var(--line);
        border-radius: 8px;
        padding: 18px;
      }
      .repair-list li, .finding, footer span { overflow-wrap: anywhere; }
      .repair-list strong, .finding strong { display: block; font-size: 17px; margin-bottom: 8px; }
      .repair-list span, .finding-meta { color: var(--muted); display: block; font-size: 13px; font-weight: 750; margin-bottom: 8px; }
      .finding-list { display: grid; gap: 12px; }
      .url-list { color: var(--muted); display: grid; gap: 8px; margin: 18px 0 0; overflow-wrap: anywhere; padding-inline-start: 22px; }
      .finding h3 { font-size: 20px; margin: 0 0 8px; }
      .badge {
        background: color-mix(in srgb, var(--accent) 14%, white);
        border-radius: 999px;
        color: var(--brand);
        display: inline-flex;
        font-size: 12px;
        font-weight: 900;
        margin-bottom: 10px;
        padding: 5px 9px;
        text-transform: uppercase;
      }
      .badge-critical { background: color-mix(in srgb, #c23a2f 10%, #fff); color: color-mix(in srgb, #c23a2f 80%, #000); }
      .badge-warning { background: color-mix(in srgb, #c27a12 10%, #fff); color: color-mix(in srgb, #c27a12 65%, #000); }
      .cell-missing { color: #c23a2f; }
      table { border-collapse: collapse; width: 100%; }
      th, td { border-bottom: 1px solid var(--line); font-size: 14px; padding: 12px 10px; text-align: start; vertical-align: top; }
      th { color: var(--muted); font-size: 12px; text-transform: uppercase; }
      td { overflow-wrap: anywhere; }
      .muted, .hint { color: var(--muted); }
      .source-note { color: var(--muted); font-size: 12px; margin: 10px 0 0; }
      .impl-line { font-size: 16px; margin: 0; }
      .impl-line strong { font-size: 22px; letter-spacing: -0.01em; }
      footer {
        border-top: 1px solid var(--line);
        color: var(--muted);
        display: flex;
        flex-wrap: wrap;
        font-size: 13px;
        gap: 12px;
        justify-content: space-between;
        padding-top: 20px;
      }
      .locked-shell { max-width: 760px; }
      .locked-cover { display: block; padding-bottom: 16px; }
      .password-form {
        background: var(--soft);
        border: 1px solid var(--line);
        border-radius: 8px;
        margin-top: 24px;
        padding: 18px;
      }
      .password-form label { display: block; font-weight: 850; margin-bottom: 8px; }
      .password-form div { display: flex; gap: 10px; }
      .password-form input {
        border: 1px solid var(--line);
        border-radius: 6px;
        flex: 1;
        min-height: 44px;
        min-width: 0;
        padding: 0 12px;
      }
      .error { color: #b3261e !important; font-weight: 800; }
      @media (max-width: 780px) {
        .shell { margin: 0; min-height: 100vh; padding: 24px 18px; }
        .brand-header, footer { align-items: flex-start; flex-direction: column; }
        .cover { grid-template-columns: minmax(0, 1fr); padding-top: 34px; }
        .score-card { min-height: 150px; }
        .meta-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .password-form div { flex-direction: column; }
      }
      @media screen and (max-width: 780px) {
        .meta-grid.cl-history { grid-template-columns: repeat(6, minmax(0, 1fr)); }
        .cl-history .metric { grid-column: span 2; }
        .cl-history .metric:nth-child(n + 4) { grid-column: span 3; }
      }
      @media screen and (prefers-color-scheme: dark) {
        :root { background: #14181d; }
        .shell { border-radius: 12px; box-shadow: 0 0 0 1px rgb(255 255 255 / 6%), 0 24px 48px rgb(0 0 0 / 45%); }
      }
      @media screen and (prefers-color-scheme: dark) and (max-width: 780px) {
        .shell { margin: 12px; min-height: calc(100vh - 24px); }
      }
      @media print {
        :root { background: #fff; }
        .shell { margin: 0; max-width: none; min-height: 0; padding: 0; }
        .print-hidden { display: none !important; }
        .section-title, h2, h3 { break-after: avoid; }
        .section-title { break-inside: avoid; }
        .section { break-inside: avoid; }
        .section:has(table, .finding-list) { break-inside: auto; }
        .section.cl-delta { break-inside: auto; }
        .cl-delta > p:has(+ .cl-history) { break-after: avoid; }
        .cl-history { break-inside: avoid; }
        tr, .finding { break-inside: avoid; }
        .pages-table tbody:is(.pages-lead, .pages-tail) { break-inside: avoid; }
        .meta-grid.cl-history { grid-template-columns: repeat(5, minmax(0, 1fr)); }
        .pages-table td .cl-old { display: none; }
        .pages-table td .nl-only { display: inline; }
        .pages-table .cl-num { text-align: end; white-space: nowrap; }
        a { color: inherit; }
      }
    </style>
    ${CLIENT_LOOK_CSS}
    ${CLIENT_LOOK_SCRIPT}
  </head>
  <body>
    ${body}
    <script nonce="__SFK_NONCE__">
      document.querySelectorAll("[data-print]").forEach((button) => button.addEventListener("click", () => window.print()));
      (() => {
        const buttons = [...document.querySelectorAll("[data-listen]")];
        const voice = window.speechSynthesis;
        if (!buttons.length || !voice || typeof SpeechSynthesisUtterance === "undefined") return;
        const text = [...document.querySelectorAll("[data-speak]")]
          .map((node) => [...node.querySelectorAll("h2, h3, p, li")].concat(node.matches("h2, p") ? [node] : []))
          .flat()
          .map((node) => node.textContent.replace(/\\s+/g, " ").trim())
          .filter(Boolean)
          .join(". ");
        if (!text) return;
        const listenLabel = buttons[0].textContent;
        const show = (speaking) =>
          buttons.forEach((button) => {
            button.textContent = speaking ? button.dataset.stopLabel : listenLabel;
            button.setAttribute("aria-pressed", String(speaking));
          });
        const toggle = () => {
          if (voice.speaking) {
            voice.cancel();
            return show(false);
          }
          const line = new SpeechSynthesisUtterance(text);
          line.lang = document.documentElement.lang || "en";
          line.onend = line.onerror = () => show(false);
          voice.speak(line);
          show(true);
        };
        buttons.forEach((button) => {
          button.hidden = false;
          button.addEventListener("click", toggle);
        });
        window.addEventListener("pagehide", () => voice.cancel());
      })();
    </script>
  </body>
</html>`;
}

/** @param {ClientSummary | null} summary @param {ClientTranslator} [t] */
function clientSummarySection(summary, t = clientTranslator("en")) {
  if (!summary?.headline) return "";
  /** @param {string} title @param {string[] | undefined} items */
  const list = (title, items) =>
    items?.length
      ? `<h3>${escapeHtml(title)}</h3><ul class="url-list">${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
      : "";
  return `
        <section class="section" data-speak>
          <div class="section-title">
            <p class="eyebrow">${escapeHtml(summary.labels?.eyebrow || t("summary"))}</p>
            <h2>${escapeHtml(summary.headline)}</h2>
          </div>
          ${summary.note ? `<p class="summary-note">${escapeHtml(summary.note).replace(/\n/g, "<br>")}</p>` : ""}
          ${list(summary.labels?.wins || t("wins"), summary.wins)}
          ${list(summary.labels?.problems || t("problems"), summary.problems)}
          ${list(summary.labels?.nextSteps || t("nextSteps"), summary.nextSteps)}
        </section>`;
}

/** @template {{ logoUrl: string }} B @param {B} branding @param {string} origin @returns {B} */
function withAbsoluteLogo(branding, origin) {
  if (!origin || !branding.logoUrl?.startsWith("/") || branding.logoUrl.startsWith("//")) return branding;
  const stockLogo = branding.logoUrl === STOCK_LOGO;
  return { ...branding, stockLogo, logoUrl: `${origin.replace(/\/+$/, "")}${branding.logoUrl}` };
}

/** @param {Branding & { stockLogo?: boolean }} branding @returns {string} the header's logo. Branding nobody has changed
 *   carries the app's green tile beside the old mark, one for each look. */
function brandLogo(branding) {
  if (!branding.logoUrl) return `<span class="brand-logo">${escapeHtml(initials(branding.agencyName))}</span>`;
  const image = (/** @type {string} */ url, look = "") => `<img${look} src="${escapeHtml(url)}" alt="" />`;
  const stock = (branding.stockLogo || branding.logoUrl === STOCK_LOGO) && branding.brandColor === DEFAULT_BRAND_COLOR;
  if (!stock) return `<span class="brand-logo">${image(branding.logoUrl)}</span>`;
  const tile = branding.logoUrl.replace(STOCK_LOGO, "/brand/app-icon.svg");
  return `<span class="brand-logo" data-stock>${image(branding.logoUrl, ' class="cl-old"')}${image(tile, ' class="nl-only"')}</span>`;
}

/** @param {Branding} branding @param {ClientTranslator} [t] @param {string} [label] */
function brandHeader(branding, t = clientTranslator("en"), label = "") {
  const logo = brandLogo(branding);
  return `
    <header class="brand-header">
      <div class="brand-lockup">
        ${logo}
        <div>
          <strong>${escapeHtml(branding.agencyName)}</strong>
          ${branding.customDomain ? `<span>${escapeHtml(branding.customDomain)}</span>` : label ? `<span class="cl-old">${escapeHtml(t("reportLabel"))}</span><span class="nl-only">${escapeHtml(label)}</span>` : `<span>${escapeHtml(t("reportLabel"))}</span>`}
        </div>
      </div>
    </header>
  `;
}

/** @template T @param {T[]} repairs @param {string} empty @param {(item: T) => string[]} lines @param {string} [listClass] */
const repairList = (repairs, empty, lines, listClass = "repair-list") =>
  repairs.length
    ? `<ol class="${listClass}">${repairs
        .map(
          (item) => `
    <li>
      ${lines(item).join("\n      ")}
    </li>
  `
        )
        .join("")}</ol>`
    : `<p class="muted">${empty}</p>`;

/** @param {RepairOpportunity[]} repairs @param {string} title @param {string} effort @param {string} work @param {string} proof @param {string} empty @param {string} [listClass] */
const effortRepairs = (repairs, title, effort, work, proof, empty, listClass) =>
  repairList(
    repairs,
    empty,
    (item) => [
      `<strong>${escapeHtml(item.title || title)}</strong>`,
      `<span>${escapeHtml(item.estimatedEffort || effort)} | ${escapeHtml(item.workType || work)}</span>`,
      `<p>${escapeHtml(item.proof || item.fix || proof)}</p>`
    ],
    listClass
  );

/** @param {unknown} value */
const breakable = (value) => escapeHtml(String(value)).replace(/\.(?=[a-z])/gi, ".<wbr>");

/** @param {string} label @param {unknown} value */
const metric = (label, value) =>
  `<div class="metric${String(value).length > 12 ? " metric-long" : ""}"><strong>${breakable(value)}</strong><span>${escapeHtml(label)}</span></div>`;

/** @param {{ report: StoredReport, findings: StoredFinding[], pagesScanned: number, t?: ClientTranslator }} input */
function summaryCopy({ report, findings, pagesScanned, t = clientTranslator("en") }) {
  const critical = Number(report.summary?.critical || 0);
  const warnings = Number(report.summary?.warnings || 0);
  const pages = pagesScanned || 1;
  return findings.length ? t("summaryIssues", { pages, critical, warnings }) : t("summaryClean", { pages });
}

/** @param {MaybeSection<StoredReport["crawlInventory"]>} [inventory] */
function crawlInventorySection(inventory = {}) {
  if (!inventory || !["ready", "empty"].includes(inventory.status)) return "";
  /** @type {{ urlsDiscovered?: number, renderedPagesCovered?: number, renderedPagesScanned?: number, coveragePercent?: number, sitemapsFetched?: number, inventoryLimit?: number }} */
  const summary = inventory.summary || {};
  const sampleUrls = (inventory.sampleUrls || []).slice(0, 8);
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">Crawl inventory</p>
        <h2>${summary.urlsDiscovered ? `${escapeHtml(String(summary.urlsDiscovered))} sitemap ${forCount(summary.urlsDiscovered, "URL", "URLs")} discovered` : "No URLs found in the sitemap"}</h2>
      </div>
      <p>URLs listed in the sitemap, compared with the pages this audit loaded. Fixes cover only the pages loaded.</p>
      <div class="meta-grid">
        ${metric("Inventory URLs", summary.urlsDiscovered || 0)}
        ${metric("Pages loaded", `${summary.renderedPagesCovered || 0}/${summary.renderedPagesScanned || 0}`)}
        ${metric("Coverage", `${summary.coveragePercent || 0}%`)}
        ${metric("Sitemaps", summary.sitemapsFetched || 0)}
        ${metric("Inventory cap", summary.inventoryLimit || 50000)}
      </div>
      ${sampleUrls.length ? `<ul class="url-list">${sampleUrls.map((item) => `<li>${escapeHtml(item.url || "")}</li>`).join("")}</ul>` : `<p class="muted">Add a sitemap to compare its URLs with the pages this audit loaded.</p>`}
    </section>
  `;
}

/** @param {MaybeSection<StoredReport["renderedCrawlScale"]>} [plan] */
function renderedCrawlScaleSection(plan = {}) {
  if (plan?.status !== "ready") return "";
  const summary = plan.summary || {};
  const repairs = plan.repairOpportunities || [];
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">Rendered crawl scale</p>
        <h2>${escapeHtml(String(summary.plannedBatches || 0))} staged rendered ${summary.plannedBatches === 1 ? "batch" : "batches"}</h2>
      </div>
      <p>${escapeHtml(renderedCrawlScaleSummaryCopy(plan))}</p>
      <div class="mini-grid">
        <div><strong>${escapeHtml(String(summary.renderedPages || 0))}</strong><span>Rendered now</span></div>
        <div><strong>${escapeHtml(String(summary.requestedTargetPages || 0))}</strong><span>Target</span></div>
        <div><strong>${escapeHtml(String(summary.inventoryUrlsAvailable || 0))}</strong><span>Inventory</span></div>
        <div><strong>${escapeHtml(String(summary.renderedCoveragePercent || 0))}%</strong><span>Coverage</span></div>
      </div>
      ${repairList(repairs, "No large-crawl actions needed.", (item) => [
        `<strong>${escapeHtml(item.title || "Rendered crawl scale action")}</strong>`,
        `<p>${escapeHtml(item.proof || item.fix || "Finish the queued batches, then rerun.")}</p>`,
        `<small>${escapeHtml(item.acceptance || "Every batch has results for each page before you report the full crawl as done.")}</small>`
      ])}
    </section>
  `;
}

/** @param {MaybeSection<StoredReport["crawlIntelligence"]>} [audit] */
function crawlIntelligenceSection(audit = {}) {
  if (audit?.status !== "ready") return "";
  const summary = audit.summary || {};
  const repairs = (audit.repairOpportunities || []).slice(0, 5);
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">Crawl intelligence</p>
        <h2>${summary.repairOpportunityCount ? `${escapeHtml(String(summary.repairOpportunityCount))} crawl repair ${summary.repairOpportunityCount === 1 ? "action" : "actions"} found` : "No link structure problems found"}</h2>
      </div>
      <p>${escapeHtml(crawlIntelligenceSummaryCopy(audit))}</p>
      <div class="meta-grid">
        ${metric("Edges", summary.linkedEdges || 0)}
        ${metric("Max depth", summary.maxDepth || 0)}
        ${metric("Orphans", summary.orphanInventoryCandidates || 0)}
        ${metric("Duplicate pairs", summary.duplicateContentPairs || 0)}
        ${metric("Cannibalization", summary.cannibalizationGroups || 0)}
      </div>
      ${effortRepairs(repairs, "Crawl repair", "30-90 min", "technical", "Fix this, then rerun the audit.", "No link structure problems found on the pages checked.")}
    </section>
  `;
}

/** @param {MaybeSection<StoredReportDelta>} [delta] @param {ClientTranslator} [t] */
function reportDeltaSection(delta = {}, t = clientTranslator("en")) {
  if (!delta || !["ready", "first_run"].includes(delta.status)) return "";
  /** @type {{ scoreDelta?: number, issuesDelta?: number, fixedIssuesCount?: number, newIssuesCount?: number, persistentIssuesCount?: number }} */
  const summary = delta.summary || {};
  if (delta.status === "first_run") {
    return `
      <section class="section">
        <div class="section-title">
          <p class="eyebrow">${escapeHtml(t("historyEyebrow"))}</p>
          <h2>${escapeHtml(t("historyFirstTitle"))}</h2>
        </div>
        <p>${escapeHtml(t("historyFirstLine"))}</p>
      </section>
    `;
  }
  const fixedIssues = (delta.fixedIssues || []).slice(0, 5);
  const newIssues = (delta.newIssues || []).slice(0, 5);
  /** @type {[string, number | undefined, ((value: number) => string)?][]} */
  const rows = [
    ["tileScoreChange", summary.scoreDelta, signed],
    ["tileIssueChange", summary.issuesDelta, signed],
    ["tileFixed", summary.fixedIssuesCount],
    ["tileNew", summary.newIssuesCount],
    ["tileStillOpen", summary.persistentIssuesCount]
  ];
  const shown = rows.filter(([, value]) => typeof value === "number");
  const tiles = (shown.length === 1 && shown[0][0] === "tileScoreChange" ? [] : shown)
    .map(([label, value, format]) => metric(t(label), format ? format(Number(value)) : value))
    .join("");
  /** @param {{ title?: string, pageLabel?: string | null }[]} issues */
  const issueList = (issues) =>
    `<ul class="url-list">${issues.map((issue) => `<li>${escapeHtml(issue.title || t("issueFallback"))}${issue.pageLabel ? ` - ${escapeHtml(issue.pageLabel)}` : ""}</li>`).join("")}</ul>`;
  const points = { points: Math.abs(Number(summary.scoreDelta) || 0) };
  return `
    <section class="section cl-delta">
      <div class="section-title">
        <p class="eyebrow">${escapeHtml(t("historyEyebrow"))}</p>
        <h2>${escapeHtml(Number(summary.scoreDelta) > 0 ? t("historyUp", points) : Number(summary.scoreDelta) < 0 ? t("historyDown", points) : t("historySame"))}</h2>
      </div>
      <p>${escapeHtml(t("historyCompared"))}</p>
      ${tiles ? `<div class="meta-grid cl-history">${tiles}</div>` : ""}
      ${fixedIssues.length ? `<h3>${escapeHtml(t("historyFixedList"))}</h3>${issueList(fixedIssues)}` : ""}
      ${newIssues.length ? `<h3>${escapeHtml(t("historyNewList"))}</h3>${issueList(newIssues)}` : ""}
    </section>
  `;
}

/** @typedef {{ display?: string, displayValue?: string, category?: string, value?: unknown }} LabMetric */

/** @param {NonNullable<StoredReport["performance"]>} performance */
function performanceSection(performance) {
  /** @type {{ largestContentfulPaint?: LabMetric, totalBlockingTime?: LabMetric, cumulativeLayoutShift?: LabMetric, speedIndex?: LabMetric, [metric: string]: unknown }} */
  const metrics = performance.labMetrics || {};
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">Performance</p>
        <h2>${performance.status === "success" ? "Core Web Vitals" : "Page load"}</h2>
      </div>
      <div class="meta-grid">
        ${metric("Mobile score", performance.performanceScore ? `${performance.performanceScore}/100` : "Local")}
        ${metric("LCP", metricValue(metrics.largestContentfulPaint))}
        ${metric("TBT", metricValue(metrics.totalBlockingTime))}
        ${metric("CLS", metricValue(metrics.cumulativeLayoutShift))}
        ${metric("Speed Index", metricValue(metrics.speedIndex))}
      </div>
    </section>
  `;
}

/** @param {MaybeSection<Partial<ResourceWaterfall>>} [waterfall] */
function resourceWaterfallSection(waterfall = {}) {
  if (!waterfall || !["ready", "empty"].includes(String(waterfall.status))) return "";
  /** @type {Partial<ResourceWaterfall["summary"]>} */
  const summary = waterfall.summary || {};
  const repairs = (waterfall.repairOpportunities || []).slice(0, 4);
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">Resource waterfall</p>
        <h2>${waterfall.status === "ready" ? "Files the page loads" : "No file timing for this page"}</h2>
      </div>
      <p>${escapeHtml(resourceWaterfallSummaryCopy(waterfall))}</p>
      ${
        waterfall.status === "ready"
          ? `
        <div class="meta-grid">
          ${metric("Requests", summary.totalRequests || 0)}
          ${metric("Transfer", formatWaterfallBytes(summary.totalTransferBytes || 0))}
          ${metric("JavaScript", formatWaterfallBytes(summary.scriptBytes || 0))}
          ${metric("Images", formatWaterfallBytes(summary.imageBytes || 0))}
          ${metric("Blocking", summary.renderBlockingCandidates || 0)}
        </div>
        ${effortRepairs(repairs, "Resource repair", "30-90 min", "performance", "Fix this file, then rerun the audit.", "No slow or heavy files to fix.")}
      `
          : ""
      }
    </section>
  `;
}

/** @param {MaybeSection<StoredReport["competitorBenchmark"]>} [benchmark] */
function competitorBenchmarkSection(benchmark = {}) {
  if (benchmark?.status !== "ready" || !benchmark.competitors?.length) return "";
  const repairs = (benchmark.repairOpportunities || []).slice(0, 5);
  const summary = benchmark.summary || {};
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">Competitor benchmark</p>
        <h2>${summary.scoreGapToBest > 0 ? `${escapeHtml(summary.bestCompetitorHost)} is ${escapeHtml(String(summary.scoreGapToBest))} ${forCount(summary.scoreGapToBest, "point", "points")} ahead` : "Your score matches or beats every competitor checked"}</h2>
      </div>
      <p>${escapeHtml(competitorBenchmarkSummaryCopy(benchmark))}</p>
      <div class="meta-grid">
        ${metric("Your rank", `${summary.targetRank || 1}/${summary.totalSitesRanked || benchmark.competitors.length + 1}`)}
        ${metric("Your score", benchmark.target?.score || 0)}
        ${metric("Best rival", summary.bestCompetitorScore || 0)}
        ${metric("Avg rival", summary.competitorAverageScore || 0)}
        ${metric("Gap repairs", repairs.length)}
      </div>
      ${effortRepairs(repairs, "Competitor gap", "15-30 min", "review", "Close this gap, then rerun the audit.", "No gaps found against the competitors checked.", "repair-list benchmark-list")}
      <p class="muted">Based on each competitor's public homepage only. Not backlink, keyword volume, traffic or rank data.</p>
    </section>
  `;
}

/** @param {MaybeSection<StoredReport["backlinkAudit"]>} [audit] */
function backlinkAuditSection(audit = {}) {
  if (audit?.status !== "ready" || !audit.rows?.length) return "";
  /** @type {{ repairOpportunityCount?: number, imported?: number, live?: number, lost?: number, toxicRisk?: number, brokenTargets?: number }} */
  const summary = audit.summary || {};
  const repairs = (audit.repairOpportunities || []).slice(0, 5);
  const fromBing = audit.source === "bing-webmaster";
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">Backlink audit</p>
        <h2>${summary.repairOpportunityCount ? `${escapeHtml(String(summary.repairOpportunityCount))} link repair ${summary.repairOpportunityCount === 1 ? "action" : "actions"} found` : fromBing ? "No problems in your backlinks" : "No problems in your imported backlinks"}</h2>
      </div>
      <p>${fromBing ? "Backlinks from Bing Webmaster Tools, each checked by loading the linking page." : "Checks the backlinks you imported by loading each linking page. This is not a backlink database."}</p>
      <div class="meta-grid">
        ${metric(fromBing ? "From Bing" : "Imported", summary.imported || audit.rows.length)}
        ${metric("Live", summary.live || 0)}
        ${metric("Lost", summary.lost || 0)}
        ${metric("Risky", summary.toxicRisk || 0)}
        ${metric("Broken", summary.brokenTargets || 0)}
      </div>
      ${effortRepairs(repairs, "Backlink repair", "30-90 min", "review", "Fix this link, then rerun the audit.", "No problems found in the imported backlinks.")}
    </section>
  `;
}

/** @param {MaybeSection<StoredReport["localSeoAudit"]>} [audit] */
function localSeoAuditSection(audit = {}) {
  if (audit?.status !== "ready") return "";
  /** @type {{ enabled?: boolean, repairOpportunityCount?: number, napFieldsFoundOnSite?: number, napFieldsSupplied?: number, localSchemaFound?: boolean, googleBusinessProfileLinked?: boolean, citationRowsPassed?: number, citationRowsChecked?: number, localKeywordsCovered?: number, localKeywordsChecked?: number }} */
  const summary = audit.summary || {};
  const repairs = (audit.repairOpportunities || []).slice(0, 5);
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">Local SEO audit</p>
        <h2>${summary.repairOpportunityCount ? `${escapeHtml(String(summary.repairOpportunityCount))} local repair ${summary.repairOpportunityCount === 1 ? "action" : "actions"} found` : "No local SEO problems found"}</h2>
      </div>
      <p>Checks your business name, address and phone, listings, schema, profile links and local keywords.</p>
      <div class="meta-grid">
        ${metric("NAP found", `${summary.napFieldsFoundOnSite || 0}/${summary.napFieldsSupplied || 0}`)}
        ${metric("Schema", summary.localSchemaFound ? "Yes" : "No")}
        ${metric("GBP link", summary.googleBusinessProfileLinked ? "Yes" : "No")}
        ${metric("Citations", `${summary.citationRowsPassed || 0}/${summary.citationRowsChecked || 0}`)}
        ${metric("Keywords", `${summary.localKeywordsCovered || 0}/${summary.localKeywordsChecked || 0}`)}
      </div>
      ${effortRepairs(repairs, "Local SEO repair", "30-90 min", "review", "Fix this, then rerun the audit.", "No local SEO problems found in the details you entered.")}
    </section>
  `;
}

/** @param {unknown} value */
const signedPct = (value) =>
  value === null || value === undefined || !Number.isFinite(Number(value))
    ? ""
    : ` (${Number(value) > 0 ? "+" : ""}${Math.round(Number(value))}%)`;

/** @param {{ row: number, col: number, rank: number | null }[]} [cells] */
function gridHeatSvg(cells = []) {
  if (!cells.length) return "";
  const rows = Math.max(...cells.map((cell) => cell.row)) + 1;
  const cols = Math.max(...cells.map((cell) => cell.col)) + 1;
  const size = 18;
  /** @param {number | null} rank */
  const fill = (rank) =>
    Number(rank) > 0 && Number(rank) <= 3 ? "#1f8a4c" : Number(rank) > 0 && Number(rank) <= 10 ? "#d9a21b" : "#c8413b";
  const boxes = cells
    .map(
      (cell) =>
        `<rect x="${cell.col * size + 1}" y="${cell.row * size + 1}" width="${size - 2}" height="${size - 2}" rx="3" fill="${fill(cell.rank)}"><title>${Number(cell.rank) > 0 ? `#${cell.rank}` : "Not in top 20"}</title></rect>`
    )
    .join("");
  return `<svg role="img" aria-label="Map rank grid: green is top 3, amber is 4 to 10, red is lower" width="${cols * size}" height="${rows * size}" viewBox="0 0 ${cols * size} ${rows * size}">${boxes}</svg>`;
}

/** @param {number | null | undefined} value */
const sharePct = (value) => (value === null || value === undefined ? "No data" : `${value}%`);

/** @param {ReportReviewThemes | null} themes */
function reviewThemesBlock(themes) {
  if (!themes) return "";
  const rivals = themes.rivals > 0;
  /** @param {ReportReviewThemes["rows"][number]} row @param {"praiseQuote" | "complaintQuote"} field @param {string} label */
  const quote = (row, field, label) =>
    row.you[field]
      ? `<li><strong>${escapeHtml(label)}, ${escapeHtml(row.label.toLowerCase())}:</strong> "${escapeHtml(row.you[field])}"</li>`
      : "";
  const complaint = [...themes.rows].sort((a, b) => b.you.complaints - a.you.complaints)[0];
  const praise = [...themes.rows].sort((a, b) => b.you.praise - a.you.praise)[0];
  const quotes = [
    praise?.you.praise ? quote(praise, "praiseQuote", "Praise") : "",
    complaint?.you.complaints ? quote(complaint, "complaintQuote", "Complaint") : ""
  ].join("");
  return `<h3>What reviewers say</h3>
      <p class="muted">The topics in the last ${escapeHtml(String(themes.reviews))} Google ${forCount(themes.reviews, "review", "reviews")} with text${
        rivals
          ? `, compared with the average for ${escapeHtml(String(themes.rivals))} map-pack ${themes.rivals === 1 ? "rival" : "rivals"}`
          : ""
      }. Read on ${escapeHtml(dayLabel(themes.checkedAt))}.</p>
      <table>
        <thead><tr><th>Topic</th><th>Praise</th><th>Complaints</th>${rivals ? "<th>Rivals' praise</th><th>Rivals' complaints</th>" : ""}</tr></thead>
        <tbody>${themes.rows
          .map(
            (row) =>
              `<tr><td>${escapeHtml(row.label)}</td><td>${escapeHtml(sharePct(row.you.praise))}</td><td>${escapeHtml(sharePct(row.you.complaints))}</td>${
                rivals
                  ? `<td>${escapeHtml(sharePct(row.rivals.praise))}</td><td>${escapeHtml(sharePct(row.rivals.complaints))}</td>`
                  : ""
              }</tr>`
          )
          .join("")}</tbody>
      </table>
      ${quotes ? `<ul class="url-list">${quotes}</ul>` : ""}`;
}

/** @param {StoredReport} [report] @param {ReportReviewThemes | null} [themes] */
function localResultsSection(report = {}, themes = null) {
  const depth = report.localDepth?.status === "ready" ? report.localDepth : null;
  const pack = report.localSeoPack?.status === "ready" ? report.localSeoPack : null;
  const voice = depth?.voice || null;
  const performance = depth?.performance && !depth.performance.metricsMissing ? depth.performance : null;
  const reviews = pack?.reviews || null;
  const velocity = depth?.reviewTrend || null;
  if (!voice && !performance && !reviews && !velocity && !themes) return "";
  const compare = new Map((depth?.compare?.keywords || []).map((row) => [row.keyword, row]));
  const grid = voice
    ? `<h3>Google Maps rankings</h3>
      <p class="muted">We searched each keyword from points spread around the business and counted how often it shows in the top 3.</p>
      <table>
        <thead><tr><th>Keyword</th><th>Top 3 share</th><th>Since last check</th><th>Top rival</th></tr></thead>
        <tbody>${voice.keywords
          .map((row) => {
            const was = compare.get(row.keyword);
            const since = was ? `${was.shareBefore}% to ${was.shareNow}%` : "First check";
            const rival = row.topCompetitor ? `${row.topCompetitor.name} (${row.topCompetitor.share}%)` : "None";
            return `<tr><td>${escapeHtml(row.keyword)}</td><td>${escapeHtml(String(row.share))}%</td><td>${escapeHtml(since)}</td><td>${escapeHtml(rival)}</td></tr>`;
          })
          .join("")}</tbody>
      </table>
      ${voice.keywords[0]?.cells?.length ? `<p class="muted">${escapeHtml(voice.keywords[0].keyword)}</p>${gridHeatSvg(voice.keywords[0].cells)}` : ""}`
    : "";
  const profile = performance
    ? `<h3>Business Profile, last ${escapeHtml(String(performance.days))} ${forCount(performance.days, "day", "days")}</h3>
      <div class="meta-grid">
        ${metric(`Views${signedPct(performance.change?.views)}`, count(performance.current.views))}
        ${metric(`Calls${signedPct(performance.change?.calls)}`, count(performance.current.calls))}
        ${metric(`Website clicks${signedPct(performance.change?.websiteClicks)}`, count(performance.current.websiteClicks))}
        ${metric(`Directions${signedPct(performance.change?.directions)}`, count(performance.current.directions))}
        ${performance.current.messages ? metric(`Messages${signedPct(performance.change?.messages)}`, count(performance.current.messages)) : ""}
        ${performance.current.bookings ? metric(`Bookings${signedPct(performance.change?.bookings)}`, count(performance.current.bookings)) : ""}
      </div>
      ${
        performance.searchTerms?.length
          ? `<p class="muted">Top searches that showed the profile: ${escapeHtml(
              performance.searchTerms
                .slice(0, 8)
                .map((row) => row.term)
                .join(", ")
            )}.</p>`
          : ""
      }`
    : "";
  const reviewBlock =
    reviews || velocity
      ? `<h3>Reviews</h3>
      <div class="meta-grid">
        ${reviews?.yourRating !== null && reviews?.yourRating !== undefined ? metric("Rating", reviews.yourRating) : ""}
        ${reviews ? metric("Reviews", count(reviews.yours)) : ""}
        ${reviews ? metric("Most among top 3 rivals", count(reviews.leaderMost)) : ""}
        ${velocity?.yours?.perMonth !== null && velocity?.yours?.perMonth !== undefined ? metric("New reviews a month", velocity.yours.perMonth) : ""}
      </div>
      ${
        velocity?.rivals?.length
          ? `<table>
        <thead><tr><th>Rival</th><th>Reviews</th><th>New a month</th></tr></thead>
        <tbody>${velocity.rivals
          .slice(0, 5)
          .map(
            (row) =>
              `<tr><td>${escapeHtml(row.name)}</td><td>${escapeHtml(count(row.count))}</td><td>${escapeHtml(String(row.perMonth))}</td></tr>`
          )
          .join("")}</tbody>
      </table>`
          : ""
      }`
      : "";
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">Local results</p>
        <h2>${voice ? `In the Google Maps top 3 at ${escapeHtml(String(voice.share))}% of points checked` : "How the business shows on Google"}</h2>
      </div>
      ${grid}
      ${profile}
      ${reviewBlock}
      ${reviewThemesBlock(themes)}
    </section>
  `;
}

/** @param {MaybeSection<StoredReport["keywordRankAudit"]>} [audit] */
function keywordRankAuditSection(audit = {}) {
  if (audit?.status !== "ready") return "";
  const summary = audit.summary || {};
  const repairs = audit.repairOpportunities || [];
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">Keyword audit</p>
        <h2>${summary.repairOpportunityCount ? `${escapeHtml(String(summary.repairOpportunityCount))} keyword repair ${summary.repairOpportunityCount === 1 ? "action" : "actions"} found` : "No problems in your imported keywords"}</h2>
      </div>
      <p>${escapeHtml(keywordRankAuditSummaryCopy(audit))}</p>
      <div class="mini-grid">
        <div><strong>${escapeHtml(String(summary.imported || 0))}</strong><span>Rows</span></div>
        <div><strong>${escapeHtml(String(summary.queries || 0))}</strong><span>Queries</span></div>
        <div><strong>${escapeHtml(String(summary.pageTwoOpportunities || 0))}</strong><span>Page-two</span></div>
        <div><strong>${escapeHtml(String(summary.lowCtrOpportunities || 0))}</strong><span>Low CTR</span></div>
      </div>
      ${repairList(repairs, "No problems found in the imported keywords.", (item) => [
        `<strong>${escapeHtml(item.title || "Keyword repair")}</strong>`,
        `<p>${escapeHtml(item.proof || item.fix || "Fix this page, then import fresh Search Console data and rerun.")}</p>`,
        `<small>${escapeHtml(item.acceptance || "Fresh Search Console data shows the problem improved.")}</small>`
      ])}
    </section>
  `;
}

/** @param {unknown} value */
const percent = (value) => `${Math.round(Number(value || 0) * 1000) / 10}%`;
/** @param {unknown} value */
const position = (value) => (Number(value) > 0 ? String(Math.round(Number(value) * 10) / 10) : "n/a");
/** @param {unknown} value */
const count = (value) => Number(value || 0).toLocaleString("en-US");

const RANKING_ROWS = 15;

/** @param {{ position?: unknown } | undefined} row */
const rankCell = (row) => {
  if (!row) return "Waiting";
  return Number(row.position) > 0 ? `#${Math.round(Number(row.position))}` : "Not in top 10";
};

/** @param {number[]} values */
const averageOf = (values) =>
  values.length ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10 : null;

/** @typedef {{ keyword?: string, tags?: string[], position?: unknown, previousPosition?: unknown }} RankKeywordRow */

/** @param {RankKeywordRow[]} [keywords] */
export function rankGroupRows(keywords = []) {
  /** @type {Map<string, RankKeywordRow[]>} */
  const groups = new Map();
  for (const row of keywords) {
    for (const tag of Array.isArray(row?.tags) ? row.tags : []) {
      if (!groups.has(tag)) groups.set(tag, []);
      /** @description The line above created the tag's list. */
      /** @type {RankKeywordRow[]} */ (groups.get(tag)).push(row);
    }
  }
  return [...groups.entries()]
    .map(([tag, rows]) => {
      const now = rows.map((row) => Number(row.position) || 0).filter((value) => value > 0);
      const both = rows.filter((row) => Number(row.position) > 0 && Number(row.previousPosition) > 0);
      const before = averageOf(both.map((row) => Number(row.previousPosition)));
      const after = averageOf(both.map((row) => Number(row.position)));
      return {
        tag,
        keywords: rows.length,
        average: averageOf(now),
        top10: now.filter((value) => value <= 10).length,
        change: before === null || after === null ? null : Math.round((before - after) * 10) / 10
      };
    })
    .sort((a, b) => b.keywords - a.keywords || a.tag.localeCompare(b.tag))
    .slice(0, 12);
}

/** @param {RankKeywordRow[]} [keywords] */
function rankGroupsTable(keywords = []) {
  const groups = rankGroupRows(keywords);
  if (!groups.length) return "";
  /** @param {number | null} value */
  const change = (value) => (value === null || value === 0 ? "–" : `${value > 0 ? "▲" : "▼"} ${Math.abs(value)}`);
  return `
      <table>
        <thead><tr><th>Keyword group</th><th>Keywords</th><th>Average position</th><th>Top 10</th><th>Change</th></tr></thead>
        <tbody>${groups
          .map(
            (row) =>
              `<tr><td>${escapeHtml(row.tag)}</td><td>${escapeHtml(count(row.keywords))}</td><td>${escapeHtml(row.average === null ? "–" : `#${row.average}`)}</td><td>${escapeHtml(count(row.top10))}</td><td>${escapeHtml(change(row.change))}</td></tr>`
          )
          .join("")}</tbody>
      </table>`;
}

/** @param {RankKeywordRow[]} [keywords] */
function rankTrendSvg(keywords = []) {
  const points = rankTrend(
    /** @type {{ history?: import("./rank-history.js").HistoryPoint[] }[]} @description rows carry their daily history */ (
      keywords
    )
  ).slice(-90);
  if (points.length < 2) return "";
  const width = 560;
  const height = 120;
  const pad = 8;
  const top = Math.min(100, Math.max(10, Math.ceil(Math.max(...points.map((point) => point.visibility)) / 10) * 10));
  /** @param {number} index */
  const x = (index) => pad + (index * (width - pad * 2)) / (points.length - 1);
  /** @param {number} value */
  const y = (value) => pad + (height - pad * 2) * (1 - value / top);
  const line = points
    .map((point, index) => `${index ? "L" : "M"}${x(index).toFixed(1)},${y(point.visibility).toFixed(1)}`)
    .join("");
  const first = points[0];
  /** @description The trend has at least two points here. */
  const last = /** @type {typeof first} */ (points.at(-1));
  return `
      <svg class="ai-trend" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(`Visibility ${first.visibility}% on ${first.day}, ${last.visibility}% on ${last.day}`)}">
        <line x1="${pad}" x2="${width - pad}" y1="${y(0)}" y2="${y(0)}" stroke="var(--line)" />
        <path d="${line}" fill="none" stroke="var(--brand)" stroke-width="2.5" stroke-linejoin="round" />
      </svg>
      <p class="muted">${escapeHtml(`Visibility ${first.visibility}% on ${first.day}, ${last.visibility}% on ${last.day}. Average position ${first.average} to ${last.average}; top 10 ${first.top10} to ${last.top10}.`)}</p>`;
}

/** @param {MaybeSection<StoredReport["rankTracking"]>} [rank] */
export function rankingsSection(rank = {}) {
  if (rank?.status !== "ready") return "";
  const keywords = (rank.keywords || []).filter((row) => row?.keyword).slice(0, RANKING_ROWS);
  if (!keywords.length) return "";
  const columns = (rank.engines || [])
    .filter((block) => block?.label)
    .map((block) => ({
      label: block.label,
      rows: new Map((block.rows || []).map((row) => [String(row.keyword).toLowerCase(), row]))
    }));
  const summary = rank.summary || {};
  const top10 = Number(summary.top10 || 0);
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">Rankings</p>
        <h2>${escapeHtml(`${top10} of ${count(summary.tracked || keywords.length)} tracked ${forCount(summary.tracked || keywords.length, "keyword", "keywords")} in Google's top 10`)}</h2>
      </div>
      ${rankTrendSvg(rank.keywords || [])}
      ${rankGroupsTable(rank.keywords || [])}
      <table>
        <thead><tr><th>Keyword</th><th>Google</th>${columns.map((column) => `<th>${escapeHtml(column.label)}</th>`).join("")}</tr></thead>
        <tbody>${keywords
          .map(
            (row) =>
              `<tr><td>${escapeHtml(row.keyword)}</td><td>${escapeHtml(rankCell(row))}</td>${columns
                .map((column) => `<td>${escapeHtml(rankCell(column.rows.get(String(row.keyword).toLowerCase())))}</td>`)
                .join("")}</tr>`
          )
          .join("")}</tbody>
      </table>
    </section>
  `;
}

/** @param {MaybeSection<StoredReport["bingOrganic"]>} [bing] */
function bingOrganicSection(bing = {}) {
  if (bing?.status !== "ready") return "";
  const totals = bing.totals || {};
  const queries = (bing.queries || []).slice(0, 5);
  const issues = bing.issues;
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">Bing Webmaster Tools</p>
        <h2>${escapeHtml(`${count(totals.clicks)} ${forCount(totals.clicks, "click", "clicks")} from Bing in the last ${bing.windowDays || 28} ${forCount(bing.windowDays || 28, "day", "days")}`)}</h2>
      </div>
      <p>${escapeHtml(bing.range ? `${bing.range.startDate} to ${bing.range.endDate}, from ${bing.siteUrl}.` : `From ${bing.siteUrl}.`)}</p>
      <div class="mini-grid">
        <div><strong>${escapeHtml(count(totals.clicks))}</strong><span>Clicks</span></div>
        <div><strong>${escapeHtml(count(totals.impressions))}</strong><span>Impressions</span></div>
        <div><strong>${escapeHtml(percent(totals.ctr))}</strong><span>CTR</span></div>
        <div><strong>${escapeHtml(position(totals.position))}</strong><span>Average position</span></div>
      </div>
      ${
        queries.length
          ? `<table>
        <thead><tr><th>Top Bing searches</th><th>Clicks</th><th>Impressions</th><th>Position</th></tr></thead>
        <tbody>${queries
          .map(
            (row) =>
              `<tr><td>${escapeHtml(row.query)}</td><td>${escapeHtml(count(row.clicks))}</td><td>${escapeHtml(count(row.impressions))}</td><td>${escapeHtml(position(row.position))}</td></tr>`
          )
          .join("")}</tbody>
      </table>`
          : ""
      }
      ${
        issues?.total
          ? `<p>${escapeHtml(`Bing found crawl problems on ${count(issues.total)} ${issues.total === 1 ? "page" : "pages"}: ${issues.byType.map((item) => `${item.label} ${count(item.count)}`).join(", ")}.`)}</p>`
          : ""
      }
    </section>
  `;
}

/** @param {MaybeSection<StoredReport["platformSeoAudit"]>} [audit] */
function platformSeoAuditSection(audit = {}) {
  if (audit?.status !== "ready") return "";
  const summary = audit.summary || {};
  const repairs = (audit.repairOpportunities || []).slice(0, 5);
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">Platform SEO audit</p>
        <h2>${summary.repairOpportunityCount ? `${escapeHtml(String(summary.repairOpportunityCount))} platform repair ${summary.repairOpportunityCount === 1 ? "action" : "actions"} found` : "No platform-specific problems found"}</h2>
      </div>
      <p>${escapeHtml(platformSeoSummaryCopy(audit))}</p>
      <div class="meta-grid">
        ${metric("Platforms", summary.detectedPlatforms || 0)}
        ${metric("Products", summary.productLikePages || 0)}
        ${metric("Product schema", `${summary.productSchemaCoveragePercent || 0}%`)}
        ${metric("Faceted links", summary.facetedLinks || 0)}
        ${metric("WP plugins", summary.wordpressPlugins || 0)}
      </div>
      ${effortRepairs(repairs, "Platform SEO repair", "30-90 min", "technical", "Fix this, then rerun the audit.", "No platform-specific problems found.")}
    </section>
  `;
}

/** @param {MaybeSection<StoredReport["aiAnswerReadiness"]>} [audit] @param {boolean} [sampled] */
function aiAnswerReadinessSection(audit = {}, sampled = false) {
  if (audit?.status !== "ready") return "";
  const summary = audit.summary || {};
  const repairs = (audit.repairOpportunities || []).slice(0, 5);
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">AI Answer Readiness</p>
        <h2>${summary.repairOpportunityCount ? `${escapeHtml(String(summary.repairOpportunityCount))} readiness ${summary.repairOpportunityCount === 1 ? "repair" : "repairs"} found` : "No readiness problems found"}</h2>
      </div>
      <p>${escapeHtml(aiAnswerReadinessSummaryCopy(audit))}</p>
      <div class="meta-grid">
        ${metric("Readiness", `${summary.readinessScore || 0}/100`)}
        ${metric("Enough text", `${summary.pagesWithEnoughText || 0}/${summary.pagesChecked || 0}`)}
        ${metric("Schema pages", summary.pagesWithHelpfulSchema || 0)}
        ${metric("Question structure", summary.pagesWithQuestionStructure || 0)}
        ${metric("llms.txt", summary.llmsTxtStatus === "reachable" ? "Yes" : "No")}
        ${metric("Order", summary.trafficRanked ? "By traffic" : "As found")}
      </div>
      ${effortRepairs(repairs, "AI Answer Readiness repair", "30-90 min", "content", "Fix this, then rerun the audit.", "No AI Answer Readiness problems found.")}
      <p class="muted">${sampled ? "This section checks your own pages. What AI engines actually say about you is in the AI answers section below." : "This section checks your own pages only. It does not sample answer engines or monitor AI citations."}</p>
    </section>
  `;
}

/** @param {ClientAiVisibility["trend"]} [trend] */
function aiTrendSvg(trend = []) {
  if (trend.length < 2) return "";
  const width = 560;
  const height = 120;
  const pad = 8;
  const top = Math.max(10, ...trend.flatMap((row) => [row.mentionRate, row.citationRate]));
  /** @param {number} index */
  const x = (index) => pad + (index * (width - pad * 2)) / (trend.length - 1);
  /** @param {number} value */
  const y = (value) => pad + (height - pad * 2) * (1 - value / top);
  /** @param {"mentionRate" | "citationRate"} key */
  const line = (key) =>
    trend.map((row, index) => `${index ? "L" : "M"}${x(index).toFixed(1)},${y(row[key]).toFixed(1)}`).join("");
  return `
      <svg class="ai-trend" viewBox="0 0 ${width} ${height}" role="img" aria-label="Named and cited rate over ${trend.length} ${forCount(trend.length, "check", "checks")}">
        <line x1="${pad}" x2="${width - pad}" y1="${y(0)}" y2="${y(0)}" stroke="var(--line)" />
        <path d="${line("mentionRate")}" fill="none" stroke="var(--brand)" stroke-width="2.5" stroke-linejoin="round" />
        <path d="${line("citationRate")}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-dasharray="5 4" stroke-linejoin="round" />
      </svg>
      <p class="muted ai-trend-key"><span class="ai-key ai-key-named"></span>Named <span class="ai-key ai-key-cited"></span>Cited \u00b7 ${escapeHtml(String(trend.length))} ${forCount(trend.length, "check", "checks")}</p>`;
}

/** @param {unknown} value */
const cell = (value) => `<td>${escapeHtml(String(value))}</td>`;

/** @param {ClientAiVisibility} ai */
function aiToneSection(ai) {
  const sentiment = ai.sentiment;
  if (!sentiment) return "";
  const engines =
    sentiment.engines?.length > 1
      ? `<table>
        <thead><tr><th>Engine</th><th>Positive</th><th>Negative or mixed</th><th>Answers</th></tr></thead>
        <tbody>${sentiment.engines
          .map(
            (row) =>
              `<tr>${cell(row.label)}${cell(`${row.positiveRate}%`)}${cell(`${row.negativeRate}%`)}${cell(row.answers)}</tr>`
          )
          .join("")}</tbody>
      </table>`
      : "";
  const drivers = (ai.drivers || []).length
    ? `<table>
        <thead><tr><th>Topic</th><th>${escapeHtml(ai.brand)}</th><th>Best competitor</th><th>What answers say</th></tr></thead>
        <tbody>${ai.drivers
          .map(
            (row) =>
              `<tr>${cell(row.label)}${cell(`${row.negativeRate}% negative (${row.negative} of ${row.mentions})`)}${cell(
                row.rival ? `${row.rival}, ${row.rivalNegativeRate}% negative` : "None compared"
              )}${cell(row.example ? `\u201c${row.example}\u201d` : "")}</tr>`
          )
          .join("")}</tbody>
      </table>`
    : `<p class="muted">No topic drew a negative opinion of ${escapeHtml(ai.brand)} in this check.</p>`;
  return `
      <h3>How answers talk about ${escapeHtml(ai.brand)}</h3>
      <p>Of the ${escapeHtml(String(sentiment.answers))} ${forCount(sentiment.answers, "answer that names", "answers that name")} ${escapeHtml(ai.brand)}, ${escapeHtml(String(sentiment.positiveRate))}% are positive and ${escapeHtml(String(sentiment.negativeRate))}% are negative or mixed.</p>
      ${engines}
      <h3>What drives negative opinions</h3>
      ${drivers}`;
}

/** @param {ClientAiVisibility | null} ai */
function aiVisibilitySection(ai) {
  if (!ai) return "";
  /** @param {"mentionRate" | "citationRate" | "share"} key */
  const change = (key) =>
    ai.change ? ` (${signed(ai.change[key])}${ai.withinNoise?.[key] ? ", within normal variation" : ""})` : "";
  /** @param {number} value @param {import("./repair-types").RateRange | undefined} range */
  const ranged = (value, range) => `${value}%${range ? ` (${range.low}\u2013${range.high}%)` : ""}`;
  const engines = ai.engines.length
    ? `<table>
        <thead><tr><th>Engine</th><th>Named</th><th>Cited</th></tr></thead>
        <tbody>${ai.engines
          .map(
            (row) =>
              `<tr><td>${escapeHtml(row.label)}</td><td>${escapeHtml(ranged(row.mentionRate, row.mentionRange))}</td><td>${escapeHtml(ranged(row.citationRate, row.citationRange))}</td></tr>`
          )
          .join("")}</tbody>
      </table>`
    : "";
  /** @param {number | null | undefined} value */
  const pctText = (value) => (value === null || value === undefined ? "\u2014" : `${value}%`);
  const nonBranded = ai.segments?.find((row) => row.key === "nonbranded:all");
  const segments = nonBranded
    ? `<h3>Questions that don't name ${escapeHtml(ai.brand)}</h3>
      <p class="muted">Questions that name the brand almost always get it named back, so they are counted apart.</p>
      <table>
        <thead><tr><th>Questions</th><th>Asked</th><th>Named</th><th>Cited</th><th>Share of voice</th></tr></thead>
        <tbody>${ai.segments
          .map(
            (row) =>
              `<tr><td>${row.key === "nonbranded:all" ? `<strong>${escapeHtml(row.label)}</strong>` : escapeHtml(row.label)}</td><td>${escapeHtml(String(row.prompts))}</td><td>${escapeHtml(pctText(row.mentionRate))}</td><td>${escapeHtml(pctText(row.citationRate))}</td><td>${escapeHtml(pctText(row.share))}</td></tr>`
          )
          .join("")}</tbody>
      </table>`
    : "";
  const rivals = ai.rivals.length
    ? `<h3>Share of voice</h3>
      <table>
        <thead><tr><th>Brand</th><th>Share</th></tr></thead>
        <tbody>
          <tr><td><strong>${escapeHtml(ai.brand)}</strong></td><td><strong>${escapeHtml(String(ai.share))}%</strong></td></tr>
          ${ai.rivals.map((row) => `<tr><td>${escapeHtml(row.name)}</td><td>${escapeHtml(String(row.share))}%</td></tr>`).join("")}
        </tbody>
      </table>`
    : "";
  const tone = aiToneSection(ai);
  const steps = ai.nextSteps.length
    ? `<h3>Next steps</h3>
      <ol class="repair-list">${ai.nextSteps
        .map((step) => `<li><strong>${escapeHtml(step.title)}</strong><p>${escapeHtml(step.detail || "")}</p></li>`)
        .join("")}</ol>`
    : "";
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">AI answers</p>
        <h2>Named in ${escapeHtml(String(ai.mentionRate))}% of AI answers</h2>
      </div>
      <p>We asked AI engines the questions your customers ask and read ${escapeHtml(String(ai.answers))} ${forCount(ai.answers, "answer", "answers")}. This is how often they name ${escapeHtml(ai.brand)}, link to your site, and mention you instead of competitors.</p>
      <div class="meta-grid">
        ${nonBranded ? metric("Named, non-branded", pctText(nonBranded.mentionRate)) : ""}
        ${metric(`Named${change("mentionRate")}`, ranged(ai.mentionRate, ai.ranges?.mentionRate))}
        ${metric(`Cited${change("citationRate")}`, ranged(ai.citationRate, ai.ranges?.citationRate))}
        ${metric(`Share of voice${change("share")}`, ranged(ai.share, ai.ranges?.share))}
        ${metric("Answers read", ai.answers)}
        ${ai.lostCitations ? metric("Links lost", ai.lostCitations) : ""}
      </div>
      ${ai.ranges ? `<p class="muted">AI answers vary from one run to the next, so each rate shows the range it most likely sits in for the number of answers read (95% Wilson range). A change inside that range is normal variation, not a real gain or loss.</p>` : ""}
      ${aiTrendSvg(ai.trend)}
      ${segments}
      ${engines}
      ${rivals}
      ${tone}
      ${steps}
    </section>
  `;
}

/** @param {AiTraffic | null | undefined} traffic @param {ClientTranslator} [t] @param {{ tables?: boolean }} [options] */
export function aiTrafficBody(traffic, t = clientTranslator("en"), { tables = true } = {}) {
  const { referrals = null, crawlers = null, answers = null } = traffic || {};
  const crawls = (crawlers?.engines || []).reduce((total, row) => total + row.crawls, 0);
  /** @description Read only where crawls is above zero, which needs crawler rows. */
  const crawled = /** @type {NonNullable<typeof crawlers>} */ (crawlers);
  const metrics = [
    referrals ? metric(t("aiSessions"), count(referrals.sessions)) : "",
    referrals ? metric(t("aiKeyEvents"), count(referrals.keyEvents)) : "",
    crawls ? metric(t("aiCrawls"), count(crawls)) : "",
    answers?.google ? metric(t("aiOverviewImpressions"), count(answers.google.impressions)) : "",
    answers?.google?.clicks ? metric(t("aiOverviewClicks"), count(answers.google.clicks)) : "",
    answers?.google?.clicks && answers.google.impressions > 0
      ? metric(t("aiOverviewCtr"), percent(answers.google.clicks / answers.google.impressions))
      : "",
    answers?.bing ? metric(t("copilotCitations"), count(answers.bing.citations)) : ""
  ].join("");
  if (!metrics) return "";
  /** @param {string[]} heads @param {unknown[][]} rows */
  const table = (heads, rows) =>
    `<table><thead><tr>${heads.map((head) => `<th>${escapeHtml(head)}</th>`).join("")}</tr></thead><tbody>${rows
      .map((row) => `<tr>${row.map(cell).join("")}</tr>`)
      .join("")}</tbody></table>`;
  const sources = answers ? Object.values(answers) : [];
  /** @description Read only where sources is not empty, which needs answer totals. */
  const answered = /** @type {NonNullable<typeof answers>} */ (answers);
  return `
      <div class="meta-grid">${metrics}</div>
      ${
        tables && referrals?.engines.length
          ? table(
              [t("aiColAssistant"), t("aiSessions"), t("aiKeyEvents")],
              referrals.engines.map((row) => [row.engine, count(row.sessions), count(row.keyEvents)])
            )
          : ""
      }
      ${referrals ? sourceNote("Google Analytics 4", rangeLabel(referrals.range?.startDate, referrals.range?.endDate, t), t) : ""}
      ${
        tables && crawls
          ? `<h3>${escapeHtml(t("aiCrawlsTitle", { days: crawled.windowDays }))}</h3>${table(
              [t("aiColAssistant"), t("aiCrawls"), t("aiColVisits"), t("aiColRatio")],
              crawled.engines.map((row) => [row.engine, count(row.crawls), count(row.visits), row.ratio ?? "\u2013"])
            )}`
          : ""
      }
      ${crawls ? sourceNote(t("aiCrawlerSource"), rangeLabel(...crawlWindow(crawled.windowDays), t), t) : ""}
      ${
        sources.length
          ? sourceNote(
              [answered.google && "Google Search Console", answered.bing && "Bing Webmaster Tools"]
                .filter(Boolean)
                .join(", "),
              rangeLabel(
                sources.map((row) => row.from).sort()[0],
                sources
                  .map((row) => row.to)
                  .sort()
                  .at(-1),
                t
              ),
              t
            )
          : ""
      }
      ${sources.some((row) => row.estimated) ? `<p class="source-note">${escapeHtml(t("aiIncludesEstimates"))}</p>` : ""}`;
}

/** @param {number} days @param {number} [now] @returns {[Date, Date]} */
const crawlWindow = (days, now = Date.now()) => [new Date(now - (days - 1) * 86_400_000), new Date(now)];

/** @param {AiTraffic | null} traffic @param {ClientTranslator} t */
function aiTrafficSection(traffic, t) {
  const body = aiTrafficBody(traffic, t);
  if (!body || !traffic) return "";
  const sessions = traffic.referrals?.sessions;
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">${escapeHtml(t("aiTrafficEyebrow"))}</p>
        <h2>${escapeHtml(sessions ? t("aiTrafficTitle", { count: count(sessions) }) : t("aiTrafficTitleNoVisits"))}</h2>
      </div>
      ${body}
    </section>
  `;
}

/** @param {MaybeSection<StoredReport["growthOpportunities"]>} [growth] */
function growthOpportunitiesSection(growth = {}) {
  if (growth?.status !== "ready" || !growth.opportunities?.length) return "";
  const summary = growth.summary || {};
  const opportunities = (growth.opportunities || []).slice(0, 5);
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">Draft-only growth</p>
        <h2>${escapeHtml(String(summary.opportunityCount || opportunities.length))} proof-backed ${summary.opportunityCount === 1 ? "brief" : "briefs"}</h2>
      </div>
      <p>${escapeHtml(growthOpportunitiesSummaryCopy(growth))}</p>
      <div class="meta-grid">
        ${metric("Keyword", summary.keywordBacked || 0)}
        ${metric("Competitor", summary.competitorBacked || 0)}
        ${metric("AI-ready", summary.aiReadinessBacked || 0)}
        ${metric("Crawl", summary.crawlBacked || 0)}
        ${metric("Mode", "Draft")}
      </div>
      <ol class="repair-list">${opportunities
        .map(
          (item) => `
    <li>
      <strong>${escapeHtml(item.title || "Growth brief")}</strong>
      <span>${escapeHtml(item.estimatedEffort || "30-90 min")} | ${escapeHtml(item.type || "draft")}</span>
      <p>${escapeHtml(item.proof || "The data behind this brief is attached.")}</p>
      <p>${escapeHtml(item.draftBrief?.summary || item.suggestedAction || "Write a content brief from this data and review it before publishing.")}</p>
    </li>
  `
        )
        .join("")}</ol>
      <p class="muted">These are content briefs for you to review. They do not publish content or open pull requests, and they do not guarantee rankings, traffic, citations or revenue.</p>
    </section>
  `;
}

/** @param {string | undefined} severity @param {ClientTranslator} t */
function severityLabel(severity, t) {
  if (!severity) return t("sev_issue");
  const label = t(`sev_${severity}`);
  return label === `sev_${severity}` ? severity : label;
}

/** @param {StoredFinding} finding @param {ClientTranslator} [t] */
function findingItem(finding, t = clientTranslator("en")) {
  const proof = finding.proof || finding.evidence || finding.snippet || "";
  const page = finding.page || finding.url || finding.pageUrl || finding.pageLabel || "";
  const rawCheck = finding.acceptanceCheck || finding.acceptance || t(defaultFindingAcceptanceCheck(finding));
  const acceptanceCheck = proof
    ? rawCheck
    : String(rawCheck).replace(/\b(link|image) listed here/, "broken $1 the audit found");
  return `
    <article class="finding">
      <span class="badge${/^[a-z]+$/.test(finding.severity || "") ? ` badge-${finding.severity}` : ""}">${escapeHtml(severityLabel(finding.severity, t))}</span>
      <h3>${escapeHtml(finding.title || t("findingFallback"))}</h3>
      ${findingPagesMeta(finding, page, t)}
      ${proof ? `<p><strong>${escapeHtml(t("proof"))}</strong>${escapeHtml(proof)}</p>` : ""}
      ${finding.fix ? `<p><strong>${escapeHtml(t("fix"))}</strong>${escapeHtml(finding.fix)}</p>` : ""}
      ${acceptanceCheck ? `<p><strong>${escapeHtml(t("confirm"))}</strong>${escapeHtml(acceptanceCheck)}</p>` : ""}
    </article>
  `;
}

/** @param {StoredFinding} finding @param {string} page @param {ClientTranslator} t */
function findingPagesMeta(finding, page, t) {
  const listed = [finding.pages, finding.affectedPages, finding.urls].find(
    (list) => Array.isArray(list) && list.length
  );
  const urls = [
    ...new Set((listed || [page]).map((item) => (typeof item === "string" ? item : item?.url || "")).filter(Boolean))
  ];
  if (!urls.length) return "";
  const names =
    urls
      .slice(0, 3)
      .map((url) => pageName(url, t))
      .join(", ") + (urls.length > 3 ? ` +${urls.length - 3}` : "");
  const label = t(urls.length > 1 ? "onPages" : "onPage", { pages: names });
  return `<span class="finding-meta">${page ? `<span class="cl-old">${escapeHtml(page)}</span>` : ""}<span class="nl-only">${escapeHtml(label)}</span></span>`;
}

/** @param {string} url @param {ClientTranslator} t */
function pageName(url, t) {
  try {
    const parsed = new URL(url);
    const path = `${parsed.pathname}${parsed.search}`;
    return path === "/" ? t("homePage") : path;
  } catch {
    return url;
  }
}

/** @param {StoredFinding} [finding] */
function defaultFindingAcceptanceCheck(finding = {}) {
  const title = String(finding.title || "").toLowerCase();
  if (title.includes("title")) return "acc_title";
  if (title.includes("description")) return "acc_description";
  if (title.includes("h1")) return "acc_h1";
  if (title.includes("internal links")) return "acc_links";
  if (title.includes("broken") && title.includes("link")) return "acc_broken";
  if (title.includes("canonical")) return "acc_canonical";
  if (title.includes("sitemap")) return "acc_sitemap";
  if (title.includes("robots") || title.includes("noindex")) return "acc_robots";
  return "acc_rerun";
}

/** @param {ReportPageRow[]} pages @param {ClientTranslator} t */
function pagesSection(pages, t) {
  if (!pages.length) return "";
  return `<section class="section">
          <div class="section-title">
            <p class="eyebrow cl-old">${escapeHtml(t("coverage"))}</p>
            <h2>${escapeHtml(t("pagesChecked"))}</h2>
          </div>
          ${pagesTable(pages, t)}
        </section>`;
}

/** @typedef {{ url?: string, status?: unknown, score?: unknown, critical?: unknown, warnings?: unknown, notices?: unknown, title?: string | null, h1?: unknown, h1s?: unknown, rendered?: { title?: string | null, h1?: unknown, h1s?: unknown } | boolean | null }} ReportPageRow */
/** @typedef {[string, (page: ReportPageRow) => string]} PageColumn */

/** @description A crawled page keeps its rendered facts under rendered; a page summary has only a rendered flag there.
 * @param {ReportPageRow} page */
const renderedFacts = (page) => (page.rendered && typeof page.rendered === "object" ? page.rendered : null);

/** @param {ReportPageRow[]} pages @param {ClientTranslator} [t] */
function pagesTable(pages, t = clientTranslator("en")) {
  const columns = /** @type {PageColumn[]} */ ([
    ["colStatus", (page) => String(page.status ?? "")],
    ["colScore", (page) => String(page.score ?? "")],
    ["colProblems", (page) => String(pageProblemCount(page))],
    ["colTitle", (page) => renderedFacts(page)?.title || page.title || ""],
    ["H1", (page) => pageH1Text(page)]
  ]).filter(([, read]) => pages.some((page) => read(page) !== ""));
  /** @type {Record<string, string>} */
  const classes = {
    colStatus: "cl-num cl-phone-hide",
    colScore: "cl-num",
    colProblems: "cl-num cl-problems",
    colTitle: "cl-phone-hide",
    H1: "cl-phone-hide"
  };
  /** @param {string} tag @param {string} key @param {string} html */
  const cell = (tag, key, html) => `<${tag} class="${classes[key]}">${html}</${tag}>`;
  /** @param {ReportPageRow} page */
  const problems = (page) => {
    const count = pageProblemCount(page);
    return count === "" ? -1 : count;
  };
  const sorted = [...pages].sort((a, b) => problems(b) - problems(a));
  /** @param {string} key @param {string} value */
  const cellHtml = (key, value) =>
    value === "" && (key === "colTitle" || key === "H1")
      ? `<span class="cell-missing">${escapeHtml(t("cellMissing"))}</span>`
      : escapeHtml(value);
  const heads = columns.map(([key]) => cell("th", key, escapeHtml(key === "H1" ? key : t(key)))).join("");
  /** @param {ReportPageRow} page */
  const row = (page) => `
          <tr>
            <td>${pagePath(page.url || "", t)}</td>
            ${columns.map(([key, read]) => cell("td", key, cellHtml(key, read(page)))).join("")}
          </tr>`;
  const split = sorted.length > 4;
  /** @param {ReportPageRow[]} rows @param {string} attrs */
  const body = (rows, attrs) => (rows.length ? `<tbody${attrs}>${rows.map(row).join("")}</tbody>` : "");
  return `
    <table class="pages-table">
      <thead>
        <tr><th>${escapeHtml(t("colPage"))}</th>${heads}</tr>
      </thead>
      ${body(split ? sorted.slice(0, 2) : [], ' class="pages-lead"')}${body(split ? sorted.slice(2, -2) : [], "")}${body(split ? sorted.slice(-2) : sorted, ' class="pages-tail"')}
    </table>
  `;
}

/** @param {string} url @param {ClientTranslator} [t] */
function pagePath(url, t = clientTranslator("en")) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return escapeHtml(url === "/" ? t("homePage") : url);
  }
  const path = `${parsed.pathname}${parsed.search}` || "/";
  if (path === url) return escapeHtml(url);
  const shown = path === "/" ? t("homePage") : path;
  return `<span class="cl-old">${escapeHtml(url)}</span><span class="nl-only">${escapeHtml(shown)}</span>`;
}

/** @param {ReportPageRow} [page] */
function pageProblemCount(page = {}) {
  if (page.critical === undefined && page.warnings === undefined) return "";
  return Number(page.critical || 0) + Number(page.warnings || 0) + Number(page.notices || 0);
}

/** @param {ReportPageRow} [page] */
function pageH1Text(page = {}) {
  const rendered = renderedFacts(page);
  const value = rendered?.h1s || rendered?.h1 || page.h1s || page.h1 || "";
  return Array.isArray(value) ? value.join(", ") : String(value || "");
}

/** @param {LabMetric | null | undefined} metric */
function metricValue(metric) {
  if (!metric) return "n/a";
  return metric.display || metric.displayValue || metric.category || "n/a";
}

/** @param {unknown} name */
function initials(name) {
  const words = String(name || "SEO")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return (
    words
      .slice(0, 2)
      .map((word) => word[0]?.toUpperCase() || "")
      .join("") || "S"
  );
}

/** @param {unknown} value */
function cleanColor(value) {
  const text = String(value || "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(text) ? text.toLowerCase() : "";
}

/** @param {unknown} value */
function cleanDomain(value) {
  const text = cleanText(value, 120)
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "");
  if (!text) return "";
  return /^[a-z0-9.-]+(?::\d+)?$/i.test(text) ? text.toLowerCase() : "";
}

/** @param {unknown} value */
function cleanPublicAssetUrl(value) {
  const text = cleanText(value, 500);
  if (!text) return "";
  if (text.startsWith("/") && !text.startsWith("//")) return text;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:") return "";
    const status = publicUrlStatus(url.toString());
    return status.ok ? status.url : "";
  } catch {
    return "";
  }
}

/** @type {Intl.DateTimeFormatOptions} */
const DAY_FORMAT = { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" };

/** @typedef {string | number | Date | null | undefined} DateInput */

/** @param {DateInput} value */
function validDate(value) {
  if (!value) return null;
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? `${value}T00:00:00Z` : value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** @param {DateInput} value */
function dayLabel(value) {
  const date = validDate(value);
  return date ? date.toLocaleDateString("en-GB", DAY_FORMAT) : "";
}

/** @param {DateInput} start @param {DateInput} end @param {ClientTranslator | null} [t] */
function rangeLabel(start, end, t = null) {
  const from = validDate(start);
  const to = validDate(end);
  if (t && t.language !== "en") {
    const format = new Intl.DateTimeFormat(t.language, DAY_FORMAT);
    if (!from || !to) {
      const either = from || to;
      return either ? format.format(either) : "";
    }
    return from.toISOString().slice(0, 10) === to.toISOString().slice(0, 10)
      ? format.format(to)
      : format.formatRange(from, to);
  }
  if (!from || !to) return dayLabel(start || end);
  if (from.toISOString().slice(0, 10) === to.toISOString().slice(0, 10)) return dayLabel(to);
  const sameYear = from.getUTCFullYear() === to.getUTCFullYear();
  const sameMonth = sameYear && from.getUTCMonth() === to.getUTCMonth();
  if (sameMonth) return `${from.getUTCDate()}\u2013${dayLabel(to)}`;
  const head = from.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return sameYear ? `${head} \u2013 ${dayLabel(to)}` : `${dayLabel(from)} \u2013 ${dayLabel(to)}`;
}

/** @param {string} source @param {string} [when] @param {ClientTranslator} [t] */
function sourceNote(source, when = "", t = clientTranslator("en")) {
  if (!source) return "";
  return `<p class="source-note">${escapeHtml(t("sourceLine", { source }))}${when ? ` \u00b7 ${escapeHtml(when)}` : ""}</p>`;
}

/** @param {string} html @param {string} source @param {string} [when] @param {ClientTranslator} [t] */
function withSource(html, source, when = "", t = clientTranslator("en")) {
  if (!html || !html.trim()) return html || "";
  const at = html.lastIndexOf("</section>");
  return at === -1 ? html : `${html.slice(0, at)}${sourceNote(source, when, t)}\n${html.slice(at)}`;
}

/** @param {StoredReport} [report] @param {ClientTranslator} [t] @param {(value: string | undefined) => string} [day] */
function deltaDates(report = {}, t = clientTranslator("en"), day = dayLabel) {
  const before = report.reportDelta?.previous?.scannedAt;
  const now = report.scannedAt || report.createdAt;
  return before ? t("datesCompared", { before: day(before), now: day(now) }) : day(now);
}

/** @param {{ status?: string, analysisTimestamp?: string }} performance */
const pageSpeedTimestamp = (performance) => performance.analysisTimestamp;

/** @param {NonNullable<StoredReport["performance"]>} performance @param {string} crawlDay */
function performanceWithSource(performance, crawlDay) {
  const fromPageSpeed = performance.status === "success";
  return withSource(
    performanceSection(performance),
    fromPageSpeed ? "Google PageSpeed Insights (mobile lab test)" : "Site crawl (lab timing)",
    fromPageSpeed ? dayLabel(pageSpeedTimestamp(performance)) || crawlDay : crawlDay
  );
}

/** @param {ImplementationRate | null} implementation @param {ClientTranslator} [t] */
function implementationLine(implementation, t = clientTranslator("en")) {
  if (!implementation || implementation.rate === null || implementation.rate === undefined) return "";
  const rate = `<strong>${escapeHtml(String(implementation.rate))}%</strong>`;
  const range = rangeLabel(implementation.from, implementation.to, t);
  return `<p class="impl-line">${escapeHtml(t("implLine", { rate: "\u0001" })).replace("\u0001", rate)}</p>
      ${sourceNote(t("source_audits"), t("implSource", { audits: implementation.audits, range }), t)}`;
}

/** @param {PeerBenchmark | null} peer @param {unknown} score @param {ClientTranslator} [t] */
function peerBenchmarkSection(peer, score, t = clientTranslator("en")) {
  if (!peer || peer.scorePercentile === null || peer.scorePercentile === undefined) return "";
  const label = peer.label || "sites";
  const issues =
    peer.issuesPercentile === null || peer.issuesPercentile === undefined
      ? ""
      : ` ${t("peerIssues", { pct: peer.issuesPercentile })}`;
  const day = rangeLabel(peer.day, peer.day, t) || t("today");
  return `
      <h3>${escapeHtml(t("peerTitle", { pct: peer.scorePercentile, label }))}</h3>
      <p>${escapeHtml(t("peerLine", { score: Number(score) || 0, median: peer.medianScore ?? "n/a", sites: peer.sites, label }))}${escapeHtml(issues)}</p>
      ${sourceNote(t("peerSource"), t("peerWhen", { days: peer.windowDays || 90, day }), t)}`;
}

/** @param {ImplementationRate | null} implementation @param {PeerBenchmark | null} peer @param {StoredReport} [report] @param {ClientTranslator} [t] */
function progressSection(implementation, peer, report = {}, t = clientTranslator("en")) {
  const impl = implementationLine(implementation, t);
  const bench = peerBenchmarkSection(peer, report.score, t);
  if (!impl && !bench) return "";
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">${escapeHtml(t("progressEyebrow"))}</p>
        <h2>${escapeHtml(t("progressTitle"))}</h2>
      </div>
      ${impl}
      ${bench}
    </section>
  `;
}

/** @param {StoredReport["searchPerformance"] | null} search */
function searchPerformanceSection(search) {
  if (search?.status !== "ready") return "";
  const totals = search.totals || {};
  const analytics = Boolean(search.sources?.analytics);
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">Search traffic</p>
        <h2>${escapeHtml(Number(totals.clicks || 0).toLocaleString("en"))} ${forCount(totals.clicks, "click", "clicks")} from Google</h2>
      </div>
      <div class="meta-grid">
        ${metric("Clicks", Number(totals.clicks || 0).toLocaleString("en"))}
        ${metric("Impressions", Number(totals.impressions || 0).toLocaleString("en"))}
        ${metric("Clicks before", totals.previousClicks === null || totals.previousClicks === undefined ? "n/a" : Number(totals.previousClicks).toLocaleString("en"))}
        ${analytics ? metric("Sessions", Number(totals.sessions || 0).toLocaleString("en")) : ""}
        ${analytics ? metric("Key events", Number(totals.keyEvents || 0).toLocaleString("en")) : ""}
      </div>
      ${sourceNote(analytics ? "Google Search Console and Google Analytics 4" : "Google Search Console", rangeLabel(search.range?.startDate, search.range?.endDate))}
    </section>
  `;
}

/** @param {StoredReport["cruxHistory"] | null} history */
function cruxSection(history) {
  if (history?.status !== "ready") return "";
  const site = (history.sites || []).find((row) => row.own);
  if (!site) return "";
  const trend = site.trend || {};
  /** @param {number | null | undefined} value */
  const seconds = (value) => (value === null || value === undefined ? "n/a" : `${(Number(value) / 1000).toFixed(2)} s`);
  const cls = trend.cls?.latest;
  return `
    <section class="section">
      <div class="section-title">
        <p class="eyebrow">Real visitors</p>
        <h2>Speed for real Chrome users on phones</h2>
      </div>
      <div class="meta-grid">
        ${metric("LCP", seconds(trend.lcp?.latest))}
        ${metric("INP", trend.inp?.latest === null || trend.inp?.latest === undefined ? "n/a" : `${Math.round(trend.inp.latest)} ms`)}
        ${metric("CLS", cls === null || cls === undefined ? "n/a" : Number(cls).toFixed(2))}
      </div>
      ${sourceNote("Chrome UX Report", `weekly, data through ${dayLabel(history.updatedThrough) || dayLabel(history.checkedAt)}`)}
    </section>
  `;
}
