/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./search-data.js").SearchConsoleRow} SearchConsoleRow */
/** @typedef {import("./search-data.js").DateRange} DateRange */
/** @typedef {SearchConsoleRow & { url?: string }} GscPageRow */
/** @typedef {{ path?: string, sessions?: number }} Ga4PageRow */
/** @typedef {{ date?: string, activeUsers?: number, eventCount?: number }} DailyUsers */
/** @typedef {{ range?: DateRange | null, gscClicks?: number, organicGoogleSessions?: number, gscPages?: GscPageRow[] | null, ga4Pages?: Ga4PageRow[] | null, daily?: DailyUsers[] }} ConsentGapData */
/** @typedef {ReturnType<typeof consentCrawlSignals>} CrawlSignals */

import { adTagsOf } from "./paid-ads.js";
import { hostKey, pageKey } from "./search-data.js";
import { pathOnly as pathOf } from "./url.js";
import { forCount } from "./for-count.js";

export const CONSENT_GAP_LIMITS = {
  gapRatio: 0.6,
  enforcedRatio: 0.95,
  minClicks: 100,
  pageClicks: 20,
  missingShare: 0.25,
  modellingUsers: 1000,
  modellingDeniedEvents: 1000,
  modellingDays: 7,
  windowDays: 28
};

const MODELLING_SOURCE = "https://support.google.com/analytics/answer/11161109";
const CONSENT_SETTINGS_SOURCE = "https://support.google.com/analytics/answer/14275483";
const CONSENT_GUIDE = "https://developers.google.com/tag-platform/security/guides/consent";

/** @param {unknown} value */
const num = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
};
/** @param {number} ratio */
const percent = (ratio) => `${Math.round(ratio * 100)}%`;
/** @param {number} value */
const formatCount = (value) => Math.round(value).toLocaleString("en-US");
/** @param {string} url */
const hostOfUrl = (url) => {
  try {
    return hostKey(new URL(url).hostname);
  } catch {
    return "";
  }
};

/** @param {AuditPage[]} [pages] */
export function consentCrawlSignals(pages = []) {
  const live = (Array.isArray(pages) ? pages : []).filter(
    (page) => page && page.isHtml !== false && !(Number(page.status) >= 400)
  );
  const tags = live.map((page) => ({ url: page.finalUrl || page.url || "", ...adTagsOf(page) }));
  return {
    checked: tags.length,
    withTag: tags.filter((tag) => tag.googleTag).length,
    withoutTag: tags.filter((tag) => !tag.googleTag).map((tag) => tag.url),
    consentMode: tags.some((tag) => tag.consentMode),
    consentV2: tags.some((tag) => tag.consentV2),
    consentTool: tags.find((tag) => tag.consentTool)?.consentTool || ""
  };
}

/** @param {{ host?: string, gscPages?: GscPageRow[] | null, ga4Pages?: Ga4PageRow[] | null }} [sources] */
export function untrackedPages({ host = "", gscPages = [], ga4Pages = [] } = {}) {
  const wanted = hostKey(host);
  /** @type {Map<string, number>} */
  const sessions = new Map();
  for (const row of ga4Pages || []) {
    const key = pageKey(`https://${wanted}${String(row?.path || "")}`);
    if (key) sessions.set(key, (sessions.get(key) || 0) + num(row?.sessions));
  }
  /** @type {Map<string, { url: string, clicks: number }>} */
  const clicks = new Map();
  for (const row of gscPages || []) {
    const url = String(row?.keys?.[0] || row?.url || "");
    const key = pageKey(url);
    if (!key || hostOfUrl(url) !== wanted) continue;
    const entry = clicks.get(key) || { url, clicks: 0 };
    entry.clicks += num(row?.clicks);
    clicks.set(key, entry);
  }
  const total = [...clicks.values()].reduce((sum, row) => sum + row.clicks, 0);
  const missing = [...clicks]
    .filter(([key, row]) => row.clicks >= CONSENT_GAP_LIMITS.pageClicks && !sessions.get(key))
    .map(([, row]) => row)
    .sort((a, b) => b.clicks - a.clicks);
  return { totalClicks: total, pages: missing, missingClicks: missing.reduce((sum, row) => sum + row.clicks, 0) };
}

/** @param {DailyUsers[]} [daily] */
export function modellingReadiness(daily = []) {
  const days = (Array.isArray(daily) ? daily : []).filter((day) =>
    /^\d{8}$|^\d{4}-\d{2}-\d{2}$/.test(String(day?.date))
  );
  const users = days.map((day) => num(day.activeUsers));
  const daysOver = users.filter((value) => value >= CONSENT_GAP_LIMITS.modellingUsers).length;
  return {
    days: days.length,
    daysOver,
    peakUsers: users.length ? Math.max(...users) : 0,
    medianUsers: users.length ? [...users].sort((a, b) => a - b)[Math.floor(users.length / 2)] : 0,
    eligibleByUsers: daysOver >= CONSENT_GAP_LIMITS.modellingDays
  };
}

const NOT_MEASURABLE = [
  "The GA4 Data API has no consent dimension, so it can't show how many events or key events were sent with analytics_storage granted or denied. Check the share in GA4 under Admin, Data collection and modification, Consent settings.",
  "Denied-consent pings and modelled users aren't reported separately by the API, so the 1,000 denied events a day that modelling needs can't be measured from the API."
];

/** @param {{ ratio: number, gscClicks: number, ga4Sessions: number, missing: ReturnType<typeof untrackedPages>, crawl: CrawlSignals }} facts */
function gapFinding({ ratio, gscClicks, ga4Sessions, missing, crawl }) {
  const missingShare = missing.totalClicks ? missing.missingClicks / missing.totalClicks : 0;
  const evidence = [
    `${formatCount(gscClicks)} Google ${forCount(gscClicks, "click", "clicks")} in Search Console, but only ${formatCount(ga4Sessions)} GA4 organic sessions from google (${percent(ratio)}).`
  ];
  const crawlShare = crawl.checked ? crawl.withoutTag.length / crawl.checked : 0;
  const blockedUntilConsent = Boolean(crawl.consentTool && crawl.checked && !crawl.withTag);
  const tagMissing =
    !blockedUntilConsent &&
    (missingShare >= CONSENT_GAP_LIMITS.missingShare || crawlShare >= CONSENT_GAP_LIMITS.missingShare);
  if (missing.pages.length)
    evidence.push(
      `${missing.pages.length} page${missing.pages.length === 1 ? "" : "s"} with Search Console clicks show no GA4 organic sessions at all: ${missing.pages
        .slice(0, 5)
        .map((page) =>
          forCount(
            page.clicks,
            `${pathOf(page.url)} (1 click)`,
            `${pathOf(page.url)} (${formatCount(page.clicks)} clicks)`
          )
        )
        .join(", ")}.`
    );
  if (crawl.checked && crawl.withoutTag.length && !blockedUntilConsent)
    evidence.push(
      `The crawl found no Google tag on ${crawl.withoutTag.length} of ${crawl.checked} ${forCount(crawl.checked, "page", "pages")}, like ${crawl.withoutTag
        .slice(0, 3)
        .map(pathOf)
        .join(", ")}.`
    );
  if (tagMissing) {
    return {
      id: "consent-gap-tag-missing",
      severity: "warning",
      title: "GA4 misses search visits because its tag is missing on some pages",
      cause: "tag-missing",
      evidence,
      steps: [
        "Add the Google tag (or your Google Tag Manager container) to the template behind the pages listed, so it loads on every page.",
        "Open one of those pages with Google Tag Assistant and check a page_view reaches your GA4 property.",
        "Rerun this audit in a week and check the share of clicks GA4 sees has risen."
      ]
    };
  }
  if (crawl.consentMode || crawl.consentTool) {
    evidence.push(
      blockedUntilConsent
        ? `${crawl.consentTool} holds the Google tag back until a visitor accepts (basic consent mode), so everyone who refuses or ignores the banner is never counted.`
        : crawl.consentMode
          ? `The crawl found consent mode${crawl.consentV2 ? " v2" : ""}${crawl.consentTool ? ` with ${crawl.consentTool}` : ""}, so visitors who refuse cookies aren't counted as sessions.`
          : `${crawl.consentTool} is installed, so visitors who refuse cookies are likely not counted.`
    );
    return {
      id: "consent-gap-consent",
      severity: "warning",
      title: "GA4 sees far fewer search visits than Google sends, most likely from refused consent",
      cause: "consent",
      evidence,
      steps: [
        "Use advanced consent mode: load the Google tag on every page with analytics_storage set to denied by default, so it still sends cookieless pings when people refuse.",
        "Update consent from your banner the moment a visitor chooses, with gtag('consent', 'update', ...) or your consent tool's Google consent mode setting.",
        "In GA4, set Admin, Reporting identity to Blended, so modelled visitors appear once the property qualifies.",
        "Judge search traffic by Search Console clicks, and use GA4 for what happens after the click."
      ]
    };
  }
  evidence.push("The crawl found the Google tag on every page it checked and no consent banner.");
  return {
    id: "consent-gap-unexplained",
    severity: "notice",
    title: "GA4 sees far fewer search visits than Google sends",
    cause: "unknown",
    evidence,
    steps: [
      "Check that GA4 filters, such as internal traffic or unwanted referrals, aren't dropping google visits.",
      "Check the Google tag loads early in the page, before any slow scripts, so quick visitors are counted.",
      "Expect some gap from ad blockers and browsers that block analytics; a gap above 40% usually has a fixable cause."
    ]
  };
}

/** @param {{ host?: string, data?: ConsentGapData | null, crawl?: CrawlSignals | null }} [inputs] */
export function buildConsentGap({ host = "", data = null, crawl = null } = {}) {
  const signals = crawl || {
    checked: 0,
    withTag: 0,
    withoutTag: [],
    consentMode: false,
    consentV2: false,
    consentTool: ""
  };
  if (!data) {
    if (!signals.withTag) return null;
    return {
      status: "needs-google",
      message:
        "Connect Google with Search Console and GA4 on the Sites page to check how many search visits GA4 loses to consent or missing tags."
    };
  }
  const gscClicks = num(data.gscClicks);
  const ga4Sessions = num(data.organicGoogleSessions);
  const ratio = gscClicks ? ga4Sessions / gscClicks : 0;
  const missing = untrackedPages({ host, gscPages: data.gscPages, ga4Pages: data.ga4Pages });
  const modelling = modellingReadiness(data.daily);
  const findings = [];
  if (gscClicks >= CONSENT_GAP_LIMITS.minClicks && ratio < CONSENT_GAP_LIMITS.gapRatio)
    findings.push(gapFinding({ ratio, gscClicks, ga4Sessions, missing, crawl: signals }));
  if (gscClicks >= CONSENT_GAP_LIMITS.minClicks && ratio >= CONSENT_GAP_LIMITS.enforcedRatio && signals.consentTool) {
    findings.push({
      id: "consent-gap-not-enforced",
      severity: signals.consentMode ? "notice" : "warning",
      title: "Your cookie banner may not be stopping GA4",
      cause: "consent-not-enforced",
      evidence: [
        `GA4 counts ${percent(ratio)} of Search Console's google clicks as organic sessions, although ${signals.consentTool} is installed. Where some visitors refuse cookies, GA4 normally sees noticeably fewer.`,
        signals.consentMode
          ? "Consent mode is set, so check that its default is denied until the visitor chooses."
          : "The crawl found no consent mode call, so the Google tag likely runs before anyone chooses."
      ],
      steps: [
        "Set gtag('consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' }) before the Google tag loads, for visitors who must opt in.",
        `Turn on ${signals.consentTool}'s Google consent mode setting so a choice sends gtag('consent', 'update', ...).`,
        "In GA4, open Admin, Data collection and modification, Consent settings, and check it shows both granted and denied signals."
      ]
    });
  }
  if (
    modelling.days &&
    !modelling.eligibleByUsers &&
    (signals.consentMode || findings.some((item) => item.cause === "consent"))
  ) {
    findings.push({
      id: "consent-gap-modelling",
      severity: "notice",
      title: "Too few daily users for GA4 to model visitors who refuse consent",
      cause: "modelling-threshold",
      evidence: [
        `${modelling.daysOver} of the last ${modelling.days} ${forCount(modelling.days, "day", "days")} reached ${formatCount(CONSENT_GAP_LIMITS.modellingUsers)} users (busiest day ${formatCount(modelling.peakUsers)}). Google needs ${formatCount(CONSENT_GAP_LIMITS.modellingUsers)} users a day with analytics granted on at least ${CONSENT_GAP_LIMITS.modellingDays} of the last ${CONSENT_GAP_LIMITS.windowDays} days, and ${formatCount(CONSENT_GAP_LIMITS.modellingDeniedEvents)} denied events a day for 7 days.`
      ],
      steps: [
        "Expect GA4 to under-count search visits until traffic grows; modelling can't fill the gap yet.",
        "Use Search Console clicks as the source of truth for search traffic in reports.",
        "Keep advanced consent mode on, so modelling starts as soon as the property qualifies."
      ]
    });
  }
  return {
    status: "ready",
    range: data.range || null,
    gscClicks,
    ga4Sessions,
    ratio: Math.round(ratio * 1000) / 1000,
    modelling,
    crawl: {
      checked: signals.checked,
      withoutTag: signals.withoutTag.length,
      consentMode: signals.consentMode,
      consentV2: signals.consentV2,
      consentTool: signals.consentTool
    },
    findings,
    notMeasurable: NOT_MEASURABLE,
    sources: [
      { label: "Google's modelling requirements", url: MODELLING_SOURCE },
      { label: "GA4 consent settings", url: CONSENT_SETTINGS_SOURCE },
      { label: "Consent mode guide", url: CONSENT_GUIDE }
    ]
  };
}
