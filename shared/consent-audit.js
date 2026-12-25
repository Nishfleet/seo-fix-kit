/** @typedef {import("./audit/types").AuditBrowser} AuditBrowser */
/** @typedef {import("./audit/types").BrowserTab} BrowserTab */
/** @typedef {import("./audit/types").BrowserRequest} BrowserRequest */
/** @typedef {import("./audit/types").FetchedText} FetchedText */
/** @typedef {import("./audit/consent-snapshot.browser.js").ConsentButton} ConsentButton */
/** @typedef {import("./audit/consent-snapshot.browser.js").ConsentSnapshot} ConsentSnapshot */
/** @typedef {import("./audit/consent-snapshot.browser.js").SnapshotArgs} SnapshotArgs */
/** @typedef {BrowserTab & { on(event: "request", listener: (request: BrowserRequest) => void): void, setExtraHTTPHeaders?(headers: Record<string, string>): Promise<void>, evaluateOnNewDocument?(fn: () => void): Promise<unknown> }} ConsentTab */
/** @typedef {AuditBrowser & { createBrowserContext?(): Promise<{ newPage(): Promise<BrowserTab>, close(): Promise<void> }> }} ConsentBrowser */
/** @typedef {ReturnType<typeof vendor>} TrackerVendor */
/** @typedef {{ name: string, category: string, hosts: string[], cookies: string[] }} SeenVendor */
/** @typedef {{ url: string, phase: string }} ProbeRequest */
/** @typedef {{ before: ConsentSnapshot, after?: ConsentSnapshot | null, requests: ProbeRequest[], rejected: boolean }} ProbeRun */
/** @typedef {ReturnType<typeof gpcFileStatus>} GpcFile */
/** @typedef {ReturnType<typeof summarizeConsentProbe>} ConsentProbe */

import { clickStoredReject, snapshotPage } from "./audit/consent-snapshot.browser.js";

const SETTLE_MS = 3000;
const NAVIGATION_TIMEOUT_MS = 20_000;
const PROBE_TIMEOUT_MS = 50_000;
const TCF_TIMEOUT_MS = 2000;

/** @param {string} name @param {string} category @param {string[]} hosts @param {RegExp | null} [cookies] @param {string} [consentParam] */
const vendor = (name, category, hosts, cookies = null, consentParam = "") => ({
  name,
  category,
  hosts,
  cookies,
  consentParam
});

export const TRACKER_VENDORS = [
  vendor(
    "Google Analytics",
    "analytics",
    ["google-analytics.com", "analytics.google.com"],
    /^(_ga|_ga_[a-z0-9]+|_gid|_gat.*)$/i,
    "analytics"
  ),
  vendor(
    "Google Ads",
    "ads",
    ["googleadservices.com", "googleads.g.doubleclick.net", "doubleclick.net", "googlesyndication.com"],
    /^(_gcl_.+|IDE|test_cookie)$/,
    "ads"
  ),
  vendor("Meta Pixel", "ads", ["connect.facebook.net", "facebook.com"], /^_fb[pc]$/),
  vendor("TikTok Pixel", "ads", ["analytics.tiktok.com"], /^(_ttp|_tt_enable_cookie)$/),
  vendor("LinkedIn Insight", "ads", ["snap.licdn.com", "px.ads.linkedin.com"], /^(li_fat_id|_li_dcdm_c|li_sugr)$/),
  vendor("Pinterest Tag", "ads", ["ct.pinterest.com", "s.pinimg.com"], /^(_pin_unauth|_pinterest_ct_ua)$/),
  vendor(
    "X (Twitter) Pixel",
    "ads",
    ["static.ads-twitter.com", "ads-api.twitter.com", "analytics.twitter.com"],
    /^(_twclid|muc_ads)$/
  ),
  vendor("Snap Pixel", "ads", ["sc-static.net", "tr.snapchat.com"], /^_scid/),
  vendor("Reddit Pixel", "ads", ["redditstatic.com", "alb.reddit.com"], /^_rdt_uuid$/),
  vendor("Microsoft Advertising", "ads", ["bat.bing.com"], /^_uet(sid|vid)$/),
  vendor("Amazon Ads", "ads", ["amazon-adsystem.com"]),
  vendor("Criteo", "ads", ["criteo.com", "criteo.net"], /^cto_/),
  vendor("Taboola", "ads", ["taboola.com"], /^t_gid$/),
  vendor("Outbrain", "ads", ["outbrain.com"]),
  vendor("Quantcast", "ads", ["quantserve.com", "quantcount.com"], /^__qca$/),
  vendor("Adobe Analytics", "analytics", ["omtrdc.net", "demdex.net", "2o7.net"], /^(s_cc|s_sq|AMCV_.+|demdex)$/),
  vendor(
    "HubSpot",
    "analytics",
    ["js.hs-scripts.com", "js.hs-analytics.net", "track.hubspot.com"],
    /^(hubspotutk|__hstc|__hssc)$/
  ),
  vendor("Segment", "analytics", ["cdn.segment.com", "api.segment.io"], /^ajs_anonymous_id$/),
  vendor("Mixpanel", "analytics", ["mixpanel.com", "mxpnl.com"], /^mp_.+_mixpanel$/),
  vendor("Amplitude", "analytics", ["amplitude.com"], /^AMP_/),
  vendor("Heap", "analytics", ["heapanalytics.com", "heap-api.com"], /^_hp2_/),
  vendor("Yandex Metrica", "replay", ["mc.yandex.ru", "mc.yandex.com"], /^_ym/),
  vendor("Microsoft Clarity", "replay", ["clarity.ms"], /^(_clck|_clsk|CLID)$/),
  vendor("Hotjar", "replay", ["hotjar.com", "hotjar.io"], /^_hj/),
  vendor("FullStory", "replay", ["fullstory.com"], /^fs_uid$/),
  vendor("LogRocket", "replay", ["logrocket.com", "lr-ingest.io", "lr-ingest.com", "lr-in-prod.com"]),
  vendor("Mouseflow", "replay", ["mouseflow.com"], /^mf_/),
  vendor("Smartlook", "replay", ["smartlook.com", "smartlook.cloud"]),
  vendor("Lucky Orange", "replay", ["luckyorange.com", "luckyorange.net"], /^_lo_/),
  vendor("Crazy Egg", "replay", ["crazyegg.com"], /^_ce\./),
  vendor("Intercom", "chat", ["widget.intercom.io", "js.intercomcdn.com", "api-iam.intercom.io"], /^intercom-/),
  vendor("Drift", "chat", ["js.driftt.com", "drift.com"], /^drift/),
  vendor("Zendesk Chat", "chat", ["static.zdassets.com", "zopim.com"], /^__zlcmid$/),
  vendor("Tidio", "chat", ["code.tidio.co", "tidio.co"]),
  vendor("LiveChat", "chat", ["cdn.livechatinc.com", "livechatinc.com"], /^__lc_/),
  vendor("Crisp", "chat", ["client.crisp.chat"], /^crisp-client/),
  vendor("Tawk.to", "chat", ["embed.tawk.to", "tawk.to"], /^(Tawk|TawkConnectionTime)/)
];

/** @type {Record<string, string>} */
export const CATEGORY_LABELS = {
  ads: "ad pixel",
  analytics: "analytics",
  replay: "session replay",
  chat: "chat widget"
};

export const ACCEPT_WORDS = {
  en: [
    "accept all",
    "accept all cookies",
    "accept cookies",
    "accept",
    "allow all",
    "allow cookies",
    "allow",
    "agree",
    "i agree",
    "i accept",
    "ok",
    "okay",
    "got it"
  ],
  es: ["aceptar todo", "aceptar todas", "aceptar", "permitir todas", "de acuerdo", "acepto"],
  de: ["alle akzeptieren", "akzeptieren", "alle zulassen", "alle annehmen", "zustimmen", "einverstanden", "annehmen"],
  fr: ["tout accepter", "accepter tout", "accepter", "j'accepte", "autoriser", "tout autoriser", "d'accord"],
  pt: ["aceitar todos", "aceitar tudo", "aceitar", "concordo", "permitir todos", "aceito"],
  it: ["accetta tutti", "accetta tutto", "accetta", "accetto", "consenti tutti", "acconsento"],
  nl: ["alles accepteren", "alle cookies accepteren", "accepteren", "alle toestaan", "alles toestaan", "akkoord"],
  ja: ["すべて同意", "すべてに同意", "同意する", "同意", "すべて許可", "許可する", "承諾"],
  hi: ["सभी स्वीकार करें", "स्वीकार करें", "स्वीकार", "सहमत"],
  pl: ["zaakceptuj wszystkie", "akceptuj wszystkie", "akceptuję", "akceptuj", "zgadzam się", "zezwól na wszystkie"],
  sv: ["acceptera alla", "godkänn alla", "acceptera", "godkänn", "tillåt alla"],
  tr: ["tümünü kabul et", "hepsini kabul et", "kabul et", "kabul ediyorum", "tamam"],
  id: ["terima semua", "terima", "setuju", "izinkan semua"],
  ko: ["모두 동의", "모두 허용", "모두 수락", "동의", "수락", "허용"],
  zh: ["全部接受", "接受全部", "接受", "同意", "允许全部", "全部允许"],
  ar: ["قبول الكل", "قبول الجميع", "قبول", "موافق", "أوافق", "السماح للجميع"]
};

export const REJECT_WORDS = {
  en: [
    "reject all",
    "reject",
    "decline all",
    "decline",
    "deny all",
    "deny",
    "refuse all",
    "refuse",
    "necessary only",
    "only necessary",
    "essential only",
    "only essential",
    "necessary cookies only",
    "continue without accepting",
    "reject non-essential",
    "do not accept",
    "disagree"
  ],
  es: [
    "rechazar todo",
    "rechazar todas",
    "rechazar",
    "denegar",
    "solo necesarias",
    "continuar sin aceptar",
    "no acepto"
  ],
  de: [
    "alle ablehnen",
    "ablehnen",
    "nur notwendige",
    "nur erforderliche",
    "nur essenzielle",
    "weiter ohne einwilligung",
    "nicht zustimmen"
  ],
  fr: ["tout refuser", "refuser tout", "refuser", "continuer sans accepter", "uniquement les nécessaires", "je refuse"],
  pt: ["rejeitar todos", "rejeitar tudo", "rejeitar", "recusar todos", "recusar", "apenas necessários", "não aceito"],
  it: ["rifiuta tutti", "rifiuta tutto", "rifiuta", "continua senza accettare", "solo necessari", "nega"],
  nl: ["alles weigeren", "alles afwijzen", "weigeren", "afwijzen", "alleen noodzakelijke", "alleen noodzakelijk"],
  ja: ["すべて拒否", "拒否する", "拒否", "必要なもののみ", "同意しない"],
  hi: ["सभी अस्वीकार करें", "अस्वीकार करें", "अस्वीकार", "केवल आवश्यक"],
  pl: ["odrzuć wszystkie", "odrzuć", "tylko niezbędne", "nie zgadzam się", "nie akceptuję"],
  sv: ["avvisa alla", "neka alla", "avvisa", "neka", "endast nödvändiga", "avböj"],
  tr: ["tümünü reddet", "hepsini reddet", "reddet", "yalnızca gerekli", "sadece gerekli"],
  id: ["tolak semua", "tolak", "hanya yang diperlukan", "hanya yang penting"],
  ko: ["모두 거부", "거부", "필수만 허용", "동의하지 않음", "거절"],
  zh: ["全部拒绝", "拒绝全部", "拒绝", "仅必要", "仅限必要", "不同意"],
  ar: ["رفض الكل", "رفض الجميع", "رفض", "الضرورية فقط", "لا أوافق"]
};

export const SETTINGS_WORDS = [
  "settings",
  "preferences",
  "customize",
  "customise",
  "manage",
  "options",
  "more options",
  "learn more",
  "details",
  "configurar",
  "preferencias",
  "personalizar",
  "einstellungen",
  "anpassen",
  "verwalten",
  "paramètres",
  "personnaliser",
  "préférences",
  "gérir",
  "gérer",
  "definições",
  "preferências",
  "impostazioni",
  "personalizza",
  "gestisci",
  "instellingen",
  "aanpassen",
  "beheren",
  "設定",
  "詳細",
  "सेटिंग",
  "ustawienia",
  "dostosuj",
  "inställningar",
  "anpassa",
  "ayarlar",
  "özelleştir",
  "pengaturan",
  "kelola",
  "설정",
  "관리",
  "设置",
  "管理",
  "自定义",
  "الإعدادات",
  "تخصيص",
  "إدارة"
];

const GPC_CONFIRMATION =
  /opt[- ]out (request|preference signal)s? (has been |was |is )?(honou?red|received|processed|respected)|global privacy control (signal )?(is |was |has been )?(detected|honou?red|respected|received)|gpc (signal )?(is |was |has been )?(detected|honou?red|respected|received)/i;
const OPT_OUT_LINK =
  /do not sell|do not share|don't sell|your privacy choices|your california privacy|opt[- ]out of (the )?(sale|sharing)|limit the use of my sensitive/i;
const PUBLISHER_AD_HOSTS = [
  "pagead2.googlesyndication.com",
  "securepubads.g.doubleclick.net",
  "googletagservices.com",
  "adservice.google.com"
];
const PUBLISHER_AD_PATH = /adsbygoogle|\/gpt\.js|\/gampad\//;

/** @param {string} url */
const hostOf = (url) => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
};

/** @param {string} host */
const siteOf = (host) => host.split(".").slice(-2).join(".");
/** @param {string} host @param {string} suffix */
const hostMatches = (host, suffix) => host === suffix || host.endsWith(`.${suffix}`);

/** @param {string} url @param {string} param */
function consentDenied(url, param) {
  if (!param) return false;
  let gcs;
  try {
    gcs = new URL(url).searchParams.get("gcs") || "";
  } catch {
    return false;
  }
  const match = /^G1([01-])([01-])$/.exec(gcs);
  if (!match) return false;
  return (param === "ads" ? match[1] : match[2]) === "0";
}

/** @param {string} url @param {string} [pageUrl] */
export function vendorForRequest(url, pageUrl = "") {
  const host = hostOf(url);
  if (!host || (pageUrl && siteOf(host) === siteOf(hostOf(pageUrl)))) return null;
  const found = TRACKER_VENDORS.find((item) => item.hosts.some((suffix) => hostMatches(host, suffix)));
  if (!found) return null;
  if (
    found.name === "Meta Pixel" &&
    hostMatches(host, "facebook.com") &&
    !/\/tr\/?(\?|$)/.test(new URL(url).pathname + "?")
  )
    return null;
  if (consentDenied(url, found.consentParam)) return null;
  return found;
}

/** @param {string} [name] */
export function vendorForStorageKey(name = "") {
  return TRACKER_VENDORS.find((item) => item.cookies?.test(name)) || null;
}

/** @param {string} [text] */
function normalizeLabel(text = "") {
  return String(text)
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^\p{L}\p{M}\p{N}' -]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const ALL_REJECT = Object.values(REJECT_WORDS).flat();
const ALL_ACCEPT = Object.values(ACCEPT_WORDS).flat();
const SHORT_EXACT = new Set(["ok", "okay", "tamam", "allow", "agree", "accept", "deny", "refuse", "reject", "decline"]);

/** @param {string} label @param {string} phrase */
const phraseIn = (label, phrase) =>
  SHORT_EXACT.has(phrase) ? label === phrase || label.startsWith(`${phrase} `) : label.includes(phrase);

/** @param {string} [text] */
export function classifyButton(text = "") {
  const label = normalizeLabel(text);
  if (!label || label.length > 48) return "";
  if (ALL_REJECT.some((phrase) => phraseIn(label, phrase))) return "reject";
  if (SETTINGS_WORDS.some((phrase) => label.includes(phrase))) return "settings";
  if (ALL_ACCEPT.some((phrase) => phraseIn(label, phrase))) return "accept";
  return "";
}

/** @param {{ found?: boolean, buttons?: ConsentButton[] } | null} [banner] */
export function refusalParity(banner) {
  if (!banner?.found) return null;
  const buttons = banner.buttons || [];
  /** @param {string} kind */
  const pick = (kind) =>
    buttons.filter((button) => button.kind === kind).sort((a, b) => b.width * b.height - a.width * a.height)[0] || null;
  const accept = pick("accept");
  const reject = pick("reject");
  if (!accept) return { status: /** @type {const} */ ("no-accept"), accept, reject };
  if (!reject) return { status: /** @type {const} */ ("missing"), accept, reject };
  /** @type {string[]} */
  const problems = [];
  const acceptArea = accept.width * accept.height;
  const rejectArea = reject.width * reject.height;
  if (acceptArea > 0 && rejectArea < acceptArea * 0.5)
    problems.push(
      `"${reject.text}" is ${Math.round((rejectArea / acceptArea) * 100)}% of the size of "${accept.text}"`
    );
  if (accept.fillContrast >= 1.5 && reject.fillContrast < 1.2 && !reject.outlined)
    problems.push(`"${accept.text}" is a filled button and "${reject.text}" is plain text`);
  if (accept.textContrast >= 4.5 && reject.textContrast < 3)
    problems.push(
      `"${reject.text}" text contrast is ${reject.textContrast.toFixed(1)}:1 against ${accept.textContrast.toFixed(1)}:1`
    );
  return {
    status: problems.length ? /** @type {const} */ ("demoted") : /** @type {const} */ ("equal"),
    accept,
    reject,
    problems
  };
}

/** @param {BrowserTab} page @param {number} ms */
const pause = (page, ms) =>
  page
    .evaluate(
      /** @param {number} wait */
      (wait) => new Promise((resolve) => setTimeout(resolve, wait)),
      ms
    )
    .catch(() => {});

/** @param {ConsentBrowser} browser */
async function isolatedPage(browser) {
  const context =
    typeof browser.createBrowserContext === "function" ? await browser.createBrowserContext().catch(() => null) : null;
  if (context) {
    /** @description Playwright and Puppeteer tabs both have on; setExtraHTTPHeaders and evaluateOnNewDocument are optional-chained where used. */
    const page = /** @type {ConsentTab} */ (await context.newPage());
    return { page, close: () => context.close().catch(() => {}) };
  }
  /** @description As above: every supported tab has on. */
  const page = /** @type {ConsentTab} */ (await browser.newPage());
  return { page, close: () => Promise.resolve(page.close()).catch(() => {}) };
}

/** @param {number} tcfTimeoutMs @returns {SnapshotArgs} */
const snapshotArgs = (tcfTimeoutMs) => ({
  accept: ALL_ACCEPT,
  reject: ALL_REJECT,
  settings: SETTINGS_WORDS,
  shortExact: [...SHORT_EXACT],
  tcfTimeoutMs,
  gpcPattern: GPC_CONFIRMATION.source,
  optOutPattern: OPT_OUT_LINK.source,
  adPath: PUBLISHER_AD_PATH.source
});

/** @param {ConsentBrowser} browser @param {string} url @param {{ prepare?: ((page: BrowserTab) => unknown) | undefined, gpc?: boolean, rejectAfter?: boolean, settleMs: number, tcfTimeoutMs: number }} options @returns {Promise<ProbeRun>} */
async function renderOnce(browser, url, { prepare, gpc = false, rejectAfter = false, settleMs, tcfTimeoutMs }) {
  const { page, close } = await isolatedPage(browser);
  /** @type {ProbeRequest[]} */
  const requests = [];
  let phase = "load";
  try {
    page.on("request", (request) => {
      try {
        if (requests.length < 800) requests.push({ url: request.url(), phase });
      } catch {
        return;
      }
    });
    if (gpc) {
      await page.setExtraHTTPHeaders?.({ "Sec-GPC": "1" });
      await page.evaluateOnNewDocument?.(() => {
        Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true, configurable: true });
      });
    }
    await prepare?.(page);
    await page.goto(url, { waitUntil: "load", timeout: NAVIGATION_TIMEOUT_MS }).catch(async (error) => {
      if (!/timeout/i.test(String(error?.message || ""))) throw error;
    });
    await pause(page, settleMs);
    /** @type {ConsentSnapshot} */
    const before = await page.evaluate(snapshotPage, snapshotArgs(tcfTimeoutMs));
    if (!rejectAfter || !before.banner.buttons.some((button) => button.kind === "reject")) {
      return { before, requests, rejected: false };
    }
    phase = "after-reject";
    const clicked = await page.evaluate(clickStoredReject);
    await pause(page, settleMs);
    /** @type {ConsentSnapshot | null} */
    let after = null;
    try {
      after = await page.evaluate(snapshotPage, snapshotArgs(0));
    } catch {
      await pause(page, settleMs);
      after = await page.evaluate(snapshotPage, snapshotArgs(0)).catch(() => null);
    }
    return { before, after, requests, rejected: Boolean(clicked) };
  } finally {
    await close();
  }
}

/** @param {ProbeRequest[]} requests @param {string} phaseName @param {string[]} keys @param {string} pageUrl */
function vendorsSeen(requests, phaseName, keys, pageUrl) {
  /** @type {Map<string, SeenVendor>} */
  const seen = new Map();
  /** @param {TrackerVendor | null} found @param {{ host?: string, cookie?: string }} detail */
  const add = (found, detail) => {
    if (!found) return;
    const entry = seen.get(found.name) || { name: found.name, category: found.category, hosts: [], cookies: [] };
    if (detail.host && !entry.hosts.includes(detail.host)) entry.hosts.push(detail.host);
    if (detail.cookie && !entry.cookies.includes(detail.cookie)) entry.cookies.push(detail.cookie);
    seen.set(found.name, entry);
  };
  for (const request of requests) {
    if (phaseName && request.phase !== phaseName) continue;
    add(vendorForRequest(request.url, pageUrl), { host: hostOf(request.url) });
  }
  for (const key of keys) add(vendorForStorageKey(key), { cookie: key });
  return [...seen.values()];
}

/** @param {{ url: string, first?: ProbeRun | null, gpcRun?: ProbeRun | null, gpcFile?: GpcFile }} run */
export function summarizeConsentProbe({ url, first, gpcRun, gpcFile = null }) {
  if (!first?.before) return null;
  const before = first.before;
  const loadKeys = [...before.cookies, ...before.storage];
  const beforeVendors = vendorsSeen(first.requests, "load", loadKeys, url);
  let afterReject = null;
  if (first.rejected) {
    const known = new Set(loadKeys);
    const afterKeys = first.after
      ? [...first.after.cookies, ...first.after.storage].filter((key) => !known.has(key))
      : [];
    afterReject = vendorsSeen(first.requests, "after-reject", afterKeys, url).filter(
      (item) => item.category !== "chat"
    );
  }
  const publisherAds =
    before.adTags ||
    first.requests.some(
      (request) =>
        PUBLISHER_AD_HOSTS.some((suffix) => hostMatches(hostOf(request.url), suffix)) &&
        PUBLISHER_AD_PATH.test(request.url)
    );
  let gpc = null;
  if (gpcRun?.before) {
    const gpcVendors = vendorsSeen(gpcRun.requests, "load", [...gpcRun.before.cookies, ...gpcRun.before.storage], url);
    const adsNormal = beforeVendors.filter((item) => item.category === "ads");
    const adsWithGpc = gpcVendors.filter((item) => item.category === "ads");
    gpc = {
      adsWithout: adsNormal.map((item) => item.name),
      adsWith: adsWithGpc.map((item) => item.name),
      status: !adsNormal.length && !adsWithGpc.length ? "no-ads" : adsWithGpc.length ? "ignored" : "honored",
      confirmation: gpcRun.before.gpcConfirmation || "",
      wellKnown: gpcFile
    };
  }
  return {
    url,
    banner: before.banner,
    parity: refusalParity(before.banner),
    beforeChoice: beforeVendors,
    rejected: first.rejected,
    afterReject,
    optOutLink: before.optOutLink || "",
    gpc,
    publisherAds,
    tcf: before.tcf || { present: false }
  };
}

/** @param {ConsentBrowser} browser @param {string} url @param {{ settleMs?: number, tcfTimeoutMs?: number, timeoutMs?: number, prepare?: (page: BrowserTab) => unknown, gpcFile?: GpcFile | Promise<GpcFile> }} [options] @returns {Promise<ConsentProbe>} */
export async function probeConsent(browser, url, options = {}) {
  const settleMs = Number.isFinite(options.settleMs) ? /** @type {number} */ (options.settleMs) : SETTLE_MS;
  const tcfTimeoutMs = Number.isFinite(options.tcfTimeoutMs)
    ? /** @type {number} */ (options.tcfTimeoutMs)
    : TCF_TIMEOUT_MS;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const work = (async () => {
    const first = await renderOnce(browser, url, {
      prepare: options.prepare,
      rejectAfter: true,
      settleMs,
      tcfTimeoutMs
    });
    const gpcRun = await renderOnce(browser, url, {
      prepare: options.prepare,
      gpc: true,
      settleMs,
      tcfTimeoutMs: 0
    }).catch(() => null);
    return summarizeConsentProbe({ url, first, gpcRun, gpcFile: await options.gpcFile });
  })();
  work.catch(() => {});
  try {
    return await Promise.race([
      work,
      new Promise(
        /** @param {(value: null) => void} resolve */
        (resolve) => {
          timer = setTimeout(() => resolve(null), options.timeoutMs || PROBE_TIMEOUT_MS);
        }
      )
    ]);
  } catch {
    return null;
  } finally {
    /** @description The race's executor above sets timer synchronously, before anything is awaited. */
    clearTimeout(/** @type {ReturnType<typeof setTimeout>} */ (timer));
  }
}

/** @param {FetchedText | null} [fetched] */
export function gpcFileStatus(fetched) {
  if (!fetched) return null;
  if (!fetched.ok) return { found: false };
  try {
    const parsed = JSON.parse(fetched.body || "");
    return { found: true, gpc: parsed?.gpc === true, lastUpdate: String(parsed?.lastUpdate || "").slice(0, 40) };
  } catch {
    return { found: false };
  }
}

/** @param {SeenVendor[]} items */
const describe = (items) =>
  items
    .map((item) => {
      const where = [...item.hosts.slice(0, 2), ...item.cookies.slice(0, 3).map((cookie) => `cookie ${cookie}`)].join(
        ", "
      );
      return `${item.name} (${CATEGORY_LABELS[item.category]}${where ? `: ${where}` : ""})`;
    })
    .join("; ");

/** @param {string} severity @param {string} title @param {string} why @param {string} evidence @param {string} fix @param {{ pageUrl?: string, [field: string]: unknown }} [extra] */
const finding = (severity, title, why, evidence, fix, extra = {}) => ({
  type: "issue",
  severity,
  title,
  why,
  evidence,
  fix,
  workType: "technical",
  effort: "30-60 min",
  pageUrl: extra.pageUrl,
  ...extra
});

/** @param {ConsentProbe} [probe] */
export function consentFindings(probe) {
  if (!probe) return [];
  const findings = [];
  const pageUrl = probe.url;
  const tracking = probe.beforeChoice.filter((item) => item.category !== "chat");
  const chat = probe.beforeChoice.filter((item) => item.category === "chat");
  if (probe.banner.found && probe.beforeChoice.length) {
    const why =
      "EU and UK law (GDPR and ePrivacy) needs consent before non-essential cookies, pixels, session replay or chat tools run. The CNIL fined SHEIN €150M and Vanity Fair €750k for exactly this.";
    const evidence = `Before any choice on ${pageUrl}, our browser saw: ${describe([...tracking, ...chat])}.`;
    const fix =
      "Tag each of these in your consent tool so it loads only after the visitor accepts its category. For Google tags, set Consent Mode defaults to denied so only cookieless pings run before consent.";
    const extra = {
      pageUrl,
      acceptance:
        "A fresh visit that makes no choice sets no tracking cookies and calls no ad, analytics or replay hosts.",
      vendors: probe.beforeChoice.map((item) => item.name)
    };
    findings.push(
      tracking.length
        ? finding("warning", "Trackers load before the visitor answers the cookie banner", why, evidence, fix, extra)
        : finding("notice", "Chat widget loads before the visitor answers the cookie banner", why, evidence, fix, extra)
    );
  } else if (!probe.banner.found && tracking.length) {
    findings.push(
      finding(
        "notice",
        "Trackers run and no cookie banner was shown",
        "Visitors from the EU, UK and Switzerland must be asked before ad pixels, analytics cookies or session replay run. Our browser was not shown a banner, so either there is none or it only appears in some countries.",
        `On ${pageUrl}, with no banner on screen, our browser saw: ${describe(tracking)}.`,
        "If you have visitors in Europe, add a consent tool (a Google-certified CMP if you run ads) and load these tags only after consent. If your banner is limited to some countries, check it from an EU address.",
        { pageUrl, vendors: tracking.map((item) => item.name) }
      )
    );
  }
  if (probe.afterReject?.length) {
    findings.push(
      finding(
        "critical",
        "Trackers still run after the visitor clicks Reject all",
        "Placing cookies or calling ad and replay tools after a refusal is the clearest consent breach regulators fine for. In the US, session replay and chat recording after an opt-out also draw wiretap (CIPA) claims.",
        `After clicking "${probe.parity?.reject?.text || "Reject"}" on ${pageUrl}, our browser saw: ${describe(probe.afterReject)}.`,
        "Make sure the reject choice blocks every non-essential tag, including ones added outside your consent tool (hard-coded pixels, tag manager triggers on page view), and that the page does not reload them.",
        {
          pageUrl,
          acceptance:
            'After "Reject all", no new tracking cookies are set and no ad, analytics or replay hosts are called.',
          vendors: probe.afterReject.map((item) => item.name)
        }
      )
    );
  }
  const parity = probe.parity;
  if (parity?.status === "missing") {
    findings.push(
      finding(
        "warning",
        "Cookie banner has no Reject all button on its first screen",
        "Regulators in the EU and UK expect refusing to be as easy as accepting. A first screen with only Accept and Settings is the pattern the CNIL fined Google, Facebook and American Express for.",
        `The banner on ${pageUrl} offers "${parity.accept.text}" but no reject or "continue without accepting" choice on its first screen.`,
        'Add a "Reject all" button next to "Accept all", with the same size, colour and position. Most consent tools have a setting for it.',
        { pageUrl, acceptance: "The first screen of the banner shows a reject choice as prominent as accept." }
      )
    );
  } else if (parity?.status === "demoted") {
    findings.push(
      finding(
        "warning",
        "Reject button is less prominent than Accept on the cookie banner",
        "The EDPB's guidance on deceptive design and CNIL decisions treat a smaller, fainter or text-only refusal as a nudge that makes consent invalid.",
        `On ${pageUrl}: ${parity.problems.join("; ")}.`,
        `Style "${parity.reject.text}" like "${parity.accept.text}": same size, same kind of button and readable contrast.`,
        { pageUrl, acceptance: "Accept and reject buttons have the same size, style and contrast." }
      )
    );
  }
  const gpc = probe.gpc;
  if (gpc?.status === "ignored") {
    findings.push(
      finding(
        "warning",
        "Ad trackers ignore Global Privacy Control",
        "California and about a dozen other US states treat the Global Privacy Control signal as a legal opt-out of sale and sharing. Tractor Supply paid $1.35M for ignoring it.",
        `With Sec-GPC: 1 sent, ${gpc.adsWith.join(", ")} still loaded on ${pageUrl}.${gpcFileLine(gpc.wellKnown)}`,
        "Have your consent tool read navigator.globalPrivacyControl and treat it as an opt-out of sale and sharing, so ad pixels stay off, then show the visitor that their opt-out was honored.",
        {
          pageUrl,
          acceptance: "With Global Privacy Control on, no ad pixels load and the page says the opt-out was honored."
        }
      )
    );
  } else if (gpc?.status === "honored" && !gpc.confirmation) {
    findings.push(
      finding(
        "notice",
        "No confirmation shown when Global Privacy Control is honored",
        'Since 1 January 2026 the CCPA rules require a site that honors the signal to show it, for example "Opt-Out Request Honored".',
        `With Sec-GPC: 1 sent, the ad trackers stayed off (${gpc.adsWithout.join(", ")}), but no confirmation text appeared on ${pageUrl}.${gpcFileLine(gpc.wellKnown)}`,
        'Show a short line such as "Opt-Out Request Honored" in your privacy choices panel or footer when navigator.globalPrivacyControl is true.',
        { pageUrl, effort: "15-30 min" }
      )
    );
  }
  if (gpc && gpc.status !== "no-ads" && !probe.optOutLink) {
    findings.push(
      finding(
        "notice",
        "No Do Not Sell or Share link for US visitors",
        'If the CCPA or similar state laws apply to you, ad pixels count as sharing personal data, and you need a "Do Not Sell or Share My Personal Information" or "Your Privacy Choices" link on every page.',
        `${pageUrl} loads ad trackers (${gpc.adsWithout.join(", ") || gpc.adsWith.join(", ")}) and no such link was found.`,
        'Add a "Your Privacy Choices" link to the footer that opens your opt-out controls.',
        { pageUrl, effort: "15-30 min" }
      )
    );
  }
  if (probe.publisherAds) {
    const tcf = probe.tcf || {};
    if (!tcf.present) {
      findings.push(
        finding(
          "warning",
          "Publisher ads run without a certified consent tool",
          "Google requires AdSense, Ad Manager and AdMob publishers to use a Google-certified consent tool that supports IAB TCF. Without one, Google serves only limited ads in the EEA, UK and Switzerland, which cuts revenue there.",
          `${pageUrl} loads Google publisher ad tags, and window.__tcfapi did not exist.`,
          "Switch on a Google-certified CMP that supports TCF v2.2. Google's own Privacy & messaging tool is free inside AdSense and Ad Manager.",
          { pageUrl, acceptance: "__tcfapi('ping', 2, …) answers on every page that shows ads." }
        )
      );
    } else if (!tcf.responded) {
      findings.push(
        finding(
          "warning",
          "Consent tool did not answer TCF requests",
          "Google's ad tags ask __tcfapi for consent before serving personalised ads. A tool that never answers leaves EEA and UK visitors with limited ads.",
          `__tcfapi exists on ${pageUrl} but gave no answer to a ping within 2 seconds.`,
          "Check that your consent tool's TCF stub loads before the ad tags and that the full tool finishes loading.",
          { pageUrl }
        )
      );
    } else if (tcf.tcfPolicyVersion && tcf.tcfPolicyVersion < 4) {
      findings.push(
        finding(
          "warning",
          "Consent tool uses an outdated TCF version",
          "Google has required TCF v2.2 (policy version 4 or later) since 2023. Older strings are treated as no consent, so ads in Europe are limited.",
          `__tcfapi on ${pageUrl} reports TCF policy version ${tcf.tcfPolicyVersion}${tcf.cmpId ? ` (CMP ID ${tcf.cmpId})` : ""}.`,
          "Update your consent tool to its TCF v2.2 release, or switch to a current Google-certified CMP.",
          { pageUrl }
        )
      );
    }
  }
  return findings;
}

/** @param {GpcFile} [file] */
function gpcFileLine(file) {
  if (!file) return "";
  if (!file.found) return " There is no /.well-known/gpc.json file.";
  if (!file.gpc) return ' /.well-known/gpc.json does not say "gpc": true.';
  return ' /.well-known/gpc.json says "gpc": true.';
}
