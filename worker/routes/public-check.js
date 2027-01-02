import { VERSION, normalizeUrl, publicAuditUrlStatus } from "../../shared/audit-basics.js";
import { teaserReportsOn } from "../lib/plan-access.js";
import { teaserSummary } from "../../shared/report-teaser.js";
import { reportFixPrompt } from "../../shared/ai-fix-prompt.js";
import { projectedScore } from "../../shared/audit-engine.js";
import { distinctFixes, problemPoints } from "../../shared/fix-patterns.js";
import { severityRank } from "../../shared/text.js";
import { servedErrorPage } from "../../shared/error-pages.js";
import { lookupHost, webPortError } from "../../shared/url-safety.js";
import {
  checkFailureFor,
  classifyCheckFailure,
  failureBody,
  ourSideFailure,
  servedPageFailure
} from "../../shared/check-failures.js";
import { BROWSER_LAUNCH_MESSAGE } from "../../shared/failure-modes.js";
import { jsonNoStore } from "../lib/http.js";
import { newReference } from "../lib/error-pages.js";
import { logServerError } from "../lib/server-errors.js";
import { opsTokenValid } from "../lib/reliability.js";
import { isInProcessProbe } from "../lib/in-process-probe.js";
import { checkQuotaSet, releaseQuotaSet, quotaTargetKey, requestNetworkHash } from "../lib/security.js";
import { quotaRules } from "../lib/quota-rules.js";
import { freeCheckCapacity, freeCheckCaps } from "../lib/free-check-capacity.js";
import { alertFreeChecksPausedOnce } from "../lib/spend-budget.js";
import { runWithin } from "../../shared/deadline.js";
import { body, parseJsonBody, z } from "../lib/validation.js";
import { selfHosts } from "../lib/self-fetch.js";
import { recordToolOutcome } from "../lib/tool-outcomes.js";
import { escapeHtml } from "../../shared/html.js";
import { PRIVATE_URL_MESSAGE, PUBLIC_URL_MAX_LENGTH, urlTooLongMessage } from "../../shared/public-check/url.js";
import { ogCardUrl } from "./og-cards.js";
import {
  checkExampleHtml,
  faqList,
  publicAssetHead,
  siteCtaBand,
  nextStepLinks,
  siteFooter,
  siteHeader,
  socialImageMeta
} from "./pages.js";

/** @typedef {import("../../shared/audit/types").AuditFinding} AuditFinding */
/** @typedef {import("../../shared/audit/types").AuditPage} AuditPage */
/** @typedef {import("../../shared/audit/types").RepairPlanItem} RepairPlanItem */
/** @typedef {{ search?: CrawlerBot[], ai?: CrawlerBot[] }} CrawlerAccess */
/** @typedef {{ agent?: string, product?: string, purpose?: string, allowed?: boolean }} CrawlerBot */
/** @typedef {{ url?: string, score?: number, scannedAt?: string, durationMs?: number, projectedScore?: unknown, crawlerAccess?: CrawlerAccess, pages?: AuditPage[], findings?: AuditFinding[], repairPlan?: RepairPlanItem[], summary?: { critical?: number, warnings?: number, notices?: number, guardedFalsePositives?: number } }} CheckReport The one-page audit report these answers are built from */
/** @typedef {{ bucket: string, windowStart: string, resetAt: Date, error: string, limit: number, pause?: "hour" | "day", perSite?: boolean }} CheckQuota */
/** @typedef {{ teaser?: boolean, quotaChecks?: (hostname: string) => Promise<CheckQuota[]>, audit?: typeof engineAudit, capacity?: typeof freeCheckCapacity, deadlineMs?: number }} PageCheckOptions */

const PublicCheckBody = body({ url: z.string().nullish() });

export const PUBLIC_CHECK_LIMITS = { ipHour: 6, ipDay: 15, ipTargetDay: 5, targetHour: 20, targetDay: 60 };

export const PUBLIC_CHECK_DEADLINE_MS = 60_000;
export const FREE_CHECK_PAGESPEED_WAIT_MS = 8_000;

const PAUSED_COPY = {
  hour: "So many pages are being checked right now that free checks are paused until the top of the hour.",
  day: "Free checks have reached today’s overall limit, so they are paused until midnight UTC.",
  spend: "Free checks have used today’s share of our check browsers, so they are paused until midnight UTC."
};

const PAUSED_NEXT_STEP = {
  hour: "Try again in an hour. This didn’t use up any of your checks.",
  day: "Try again tomorrow. This didn’t use up any of your checks.",
  spend: "Try again tomorrow. This didn’t use up any of your checks."
};

export const PAID_API_CHECK_LIMITS = { keyHour: 60, keyDay: 500, keyTargetHour: 20 };

const NEXT_STEP_COPY =
  "To fix what this check found, create a free account: verify your site to audit up to 1,000 pages, save reports, and work through a repair checklist with one rerun to confirm the fixes. No ranking promise is made.";
const TEASER_NEXT_STEP_COPY =
  "Create a free account to audit up to 1,000 pages and save every report. Unlock a report to see each problem, its proof and the fix, then rerun to confirm it. No ranking promise is made.";
const BOUNDARY_COPY =
  "This check measured one public page at scan time. It is not a full site audit, and no report or URL is stored: only short-lived rate-limit counters are kept, under pseudonymous keys (a keyed hash of your network and a hash of the checked site), and they expire automatically. It does not guarantee rankings, traffic, indexing, revenue, AI citations, or live answer-engine visibility.";

const DEFAULT_CHECK_ERROR = "The check failed. Try another public URL.";

/** @description Messages written for customers that may be shown exactly as thrown. Anything else is replaced with a reference. */
const SAFE_CHECK_MESSAGES = new Set([
  DEFAULT_CHECK_ERROR,
  "The audit failed. Try another URL.",
  BROWSER_LAUNCH_MESSAGE,
  "Audit capacity is busy right now. Your audit stays queued and retries automatically.",
  "The audit browser stopped responding, so the crawl stopped early.",
  "That address didn't return a web page. Check the URL and try again.",
  "This URL points at a private or internal address and cannot be audited.",
  "Enter a valid public website URL.",
  "Only public http and https URLs can be audited.",
  "Use a public website URL, not a private or local address.",
  PRIVATE_URL_MESSAGE,
  "URLs with embedded credentials are not supported.",
  "Redirect target must be a public website URL.",
  "Too many redirects before reaching a public URL."
]);

const SAFE_CHECK_PATTERNS = [/^Unsupported URL scheme "[a-z][a-z0-9+.-]{0,30}"\.$/i];

/** @description The wording a customer sees when a check fails for a reason not written for them. */
export const unexpectedCheckErrorMessage = (/** @type {string} */ reference) =>
  `The check stopped because of a problem on our side. Try again in a minute. If it keeps happening, quote reference ${reference}.`;

/** @description Turns a failed check into text that is safe to show a customer. Known messages pass through; anything
 * else is logged with a reference and the customer sees only that reference.
 * @param {unknown} raw the thrown error or its message
 * @param {{ env?: any, where?: string, fallback?: string }} [options]
 * @returns {Promise<string>}
 */
export async function friendlyCheckError(raw, { env = null, where = "check", fallback = DEFAULT_CHECK_ERROR } = {}) {
  const thrown = raw && typeof raw === "object" ? /** @type {{ message?: unknown }} */ (raw).message : raw;
  const message = String(thrown || fallback).slice(0, 260);
  const failure = classifyCheckFailure(message);
  if (failure.code !== "CHECK_FAILED") return `${failure.message} ${failure.nextStep}`;
  if (/ERR_ABORTED/i.test(message)) return "The page did not finish loading. Try again in a moment.";
  if (/net::ERR/i.test(message)) return "The page could not be loaded from that address. Check the URL and try again.";
  if (SAFE_CHECK_MESSAGES.has(message) || SAFE_CHECK_PATTERNS.some((pattern) => pattern.test(message))) return message;
  const reference = newReference();
  await logServerError(env, `${where} (ref ${reference})`, raw || message);
  return unexpectedCheckErrorMessage(reference);
}

/** @param {string} input
 * @returns {{ ok: true, url: string, error?: undefined } | { ok: false, error: string | undefined, url?: undefined }} */
export function validatePublicCheckUrl(input) {
  if (String(input ?? "").trim().length > PUBLIC_URL_MAX_LENGTH) return { ok: false, error: urlTooLongMessage() };
  let url;
  try {
    url = normalizeUrl(input);
  } catch {
    return { ok: false, error: "Enter a valid public website URL." };
  }
  const check = publicAuditUrlStatus(url);
  if (!check.ok) return { ok: false, error: check.error };
  const portError = webPortError(new URL(url).port);
  if (portError) return { ok: false, error: portError };
  return { ok: true, url };
}

export async function publicCheckQuotaChecks(
  /** @type {string} */ ipHash,
  /** @type {string} */ targetHost,
  now = new Date()
) {
  const targetKey = await quotaTargetKey(targetHost);
  return quotaRules(
    "check",
    [
      {
        name: "ip-hour",
        per: "hour",
        key: ipHash,
        limit: PUBLIC_CHECK_LIMITS.ipHour,
        error: (when) => `You’ve reached this hour’s page check limit for your network. Try again ${when}.`
      },
      {
        name: "ip-day",
        per: "day",
        key: ipHash,
        limit: PUBLIC_CHECK_LIMITS.ipDay,
        error: (when) => `Daily one-page check limit reached for your network. Try again ${when}.`
      },
      {
        name: "ip-target-day",
        per: "day",
        key: [ipHash, targetKey],
        perSite: true,
        limit: PUBLIC_CHECK_LIMITS.ipTargetDay,
        error: (when) => `You’ve checked that site several times today. Try again ${when}, or check another site.`
      },
      {
        name: "target-hour",
        per: "hour",
        key: targetKey,
        perSite: true,
        limit: PUBLIC_CHECK_LIMITS.targetHour,
        error: (when) => `That site has already been checked many times this hour. Try again ${when}.`
      },
      {
        name: "target-day",
        per: "day",
        key: targetKey,
        perSite: true,
        limit: PUBLIC_CHECK_LIMITS.targetDay,
        error: (when) => `That site has reached its daily check limit. Try again ${when}.`
      }
    ],
    now
  );
}

export function freeCheckOverallChecks(/** @type {Env} */ env, now = new Date()) {
  const caps = freeCheckCaps(env);
  return quotaRules(
    "check",
    [
      { name: "all-hour", per: "hour", limit: caps.hourly, pause: "hour", error: PAUSED_COPY.hour },
      { name: "all-day", per: "day", limit: caps.daily, pause: "day", error: PAUSED_COPY.day }
    ],
    now
  );
}

export async function paidApiCheckQuotaChecks(
  /** @type {string} */ tokenId,
  /** @type {string} */ targetHost,
  now = new Date()
) {
  const targetKey = await quotaTargetKey(targetHost);
  return quotaRules(
    "check",
    [
      {
        name: "key-hour",
        per: "hour",
        key: tokenId,
        limit: PAID_API_CHECK_LIMITS.keyHour,
        error: "This API key has reached this hour's page check limit. Try again in an hour."
      },
      {
        name: "key-day",
        per: "day",
        key: tokenId,
        limit: PAID_API_CHECK_LIMITS.keyDay,
        error: "This API key has reached today's page check limit. Try again tomorrow."
      },
      {
        name: "key-target-hour",
        per: "hour",
        key: [tokenId, targetKey],
        perSite: true,
        limit: PAID_API_CHECK_LIMITS.keyTargetHour,
        error: "That site has already been checked many times this hour with this key. Try again in an hour."
      }
    ],
    now
  );
}

function crawlerSummary(/** @type {CrawlerAccess | undefined} */ access) {
  if (!access) return null;
  return [...(access.search || []), ...(access.ai || [])].map((bot) => ({
    agent: bot.agent,
    product: bot.product,
    purpose: bot.purpose || "search",
    allowed: bot.allowed
  }));
}

export function errorPageResponse(
  /** @type {CheckReport | undefined} */ report,
  /** @type {{ kind: string; status: number; vendor: string; code: string; label: string; message: string; }} */ served
) {
  return failureBody(servedPageFailure(served), {
    served: { kind: served.kind, status: served.status, vendor: served.vendor, label: served.label },
    checkedUrl: report?.url || ""
  });
}

export function shownProjection(
  /** @type {CheckReport} */ report = {},
  /** @type {Parameters<typeof distinctFixes>[0]} */ shown = []
) {
  if (!shown.length || typeof report.score !== "number") return null;
  const top = distinctFixes(shown, 3);
  return projectedScore(top, report.findings || [], report.score, top.length);
}

/** @template {{ severity?: string, scoreGain?: number }} Finding @param {Finding[]} [findings] */
export function worstFirst(findings = []) {
  return [...findings].sort(
    (a, b) => severityRank(a.severity) - severityRank(b.severity) || (b.scoreGain || 0) - (a.scoreGain || 0)
  );
}

export function buildPublicCheckResponse(/** @type {CheckReport | undefined} */ report, { teaser = false } = {}) {
  const page = report?.pages?.[0];
  const points = problemPoints(report);
  const guards = (report?.findings || [])
    .filter((finding) => finding?.severity === "good")
    .slice(0, 3)
    .map((finding) => ({
      severity: finding.severity,
      title: finding.title,
      why: finding.why,
      evidence: finding.evidence,
      fix: finding.fix
    }));
  const findings = worstFirst(
    (report?.findings || [])
      .filter((finding) => finding?.severity && finding.severity !== "good")
      .map((finding) => ({
        severity: finding.severity,
        title: finding.title,
        why: finding.why,
        evidence: finding.evidence,
        fix: finding.fix,
        proposedMarkup: finding.snippet || "",
        scoreGain: points(finding)
      }))
  ).slice(0, 5);
  return {
    ok: true,
    mode: "one-page-check",
    checkedUrl: report?.url || "",
    finalUrl: page?.rendered?.finalUrl || page?.finalUrl || report?.url || "",
    scannedAt: report?.scannedAt || "",
    durationMs: report?.durationMs || 0,
    engineVersion: VERSION,
    score: typeof report?.score === "number" ? report.score : null,
    projectedScore: report?.projectedScore ? shownProjection(report, findings) : null,
    fixPrompt: report && !teaser ? reportFixPrompt(checkFixPromptReport(report)) : "",
    crawlers: crawlerSummary(report?.crawlerAccess),
    measured: {
      staticWordCount: page?.rawUnavailable ? null : (page?.static?.wordCount ?? null),
      rawUnavailable: page?.rawUnavailable || "",
      renderedWordCount: page?.rendered?.wordCount ?? null,
      renderedH1: page?.rendered?.h1s?.[0] || null,
      renderedTitle: page?.rendered?.title || null,
      renderedInternalLinkCount: page?.rendered?.internalLinks?.length ?? null
    },
    issues: {
      critical: report?.summary?.critical ?? 0,
      warnings: report?.summary?.warnings ?? 0,
      notices: report?.summary?.notices ?? 0,
      guardedFalsePositives: report?.summary?.guardedFalsePositives ?? 0
    },
    guards,
    findings: teaser
      ? teaserSummary(/** @type {Parameters<typeof teaserSummary>[0]} */ (report || {}))
          .locked.slice(0, 5)
          .map(({ severity, area, scoreGain }) => ({ severity, area, scoreGain, locked: true }))
      : findings,
    teaser,
    nextStep: teaser ? TEASER_NEXT_STEP_COPY : NEXT_STEP_COPY,
    boundary: BOUNDARY_COPY
  };
}

const BUSY_SERVER_WAITS_MS = [3000, 6000];
const BUSY_CLIENT_RETRY_SECONDS = 15;
const DNS_RETRY_SECONDS = 30;
const OUR_SIDE_RETRY_SECONDS = 60;

/** @template T @param {() => Promise<T>} run @param {number[]} [waits] @returns {Promise<T>} */
export async function auditWhenBrowserFrees(run, waits = BUSY_SERVER_WAITS_MS) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      if (/** @type {{ code?: string }} */ (error)?.code !== "BROWSER_BUSY" || attempt >= waits.length) throw error;
      await new Promise((resolve) => setTimeout(resolve, waits[attempt]));
    }
  }
}

export function checkFixPromptReport(/** @type {CheckReport} */ report = {}) {
  const titles = new Set((report.findings || []).map((finding) => finding.title));
  return { ...report, repairPlan: (report.repairPlan || []).filter((plan) => titles.has(plan.title)) };
}

export function teaserFor(
  /** @type {Env} */ env,
  /** @type {string} */ hostname,
  /** @type {boolean | undefined} */ teaser
) {
  return Boolean(teaser) && !selfHosts(env).has(hostname);
}

export function runPublicCheck(/** @type {Request} */ request, /** @type {Env} */ env) {
  const synthetic = opsTokenValid(request, env) || isInProcessProbe(request);
  return runPageCheck(request, env, {
    teaser: teaserReportsOn(env),
    ...(synthetic ? { quotaChecks: async () => [] } : {})
  });
}

const engineAudit = (
  /** @type {string} */ url,
  /** @type {Env} */ env,
  /** @type {Record<string, unknown>} */ options
) => import("./audits/engine.js").then(({ auditUrl }) => auditUrl(url, env, options));

function busyResponse() {
  const response = jsonNoStore(
    failureBody(checkFailureFor("BROWSER_BUSY"), {
      error: "Lots of people are checking pages right now. We’ll keep trying for you.",
      retryAfterSeconds: BUSY_CLIENT_RETRY_SECONDS
    }),
    503
  );
  response.headers.set("retry-after", String(BUSY_CLIENT_RETRY_SECONDS));
  return response;
}

function pausedResponse(/** @type {"hour" | "day" | "spend"} */ reason, resetAt = "") {
  return jsonNoStore(
    failureBody(
      checkFailureFor("CHECKS_PAUSED", { message: PAUSED_COPY[reason], nextStep: PAUSED_NEXT_STEP[reason] }),
      {
        ...(resetAt ? { resetAt } : {})
      }
    ),
    503
  );
}

export async function runPageCheck(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {PageCheckOptions} */ options
) {
  const started = Date.now();
  const { response, outcome, host = "", detail = "" } = await pageCheck(request, env, options);
  await recordToolOutcome(env, { tool: "page-check", outcome, ms: Date.now() - started, host, detail });
  return response;
}

async function pageCheck(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {PageCheckOptions} */ {
    teaser,
    quotaChecks,
    audit = engineAudit,
    capacity = freeCheckCapacity,
    deadlineMs = PUBLIC_CHECK_DEADLINE_MS
  }
) {
  const parsed = await parseJsonBody(request, PublicCheckBody);
  if (parsed.error) return { response: jsonNoStore(parsed.error, 400), outcome: "invalid" };
  const validated = validatePublicCheckUrl(parsed.data.url || "");
  if (!validated.ok) return { response: jsonNoStore({ error: validated.error }, 400), outcome: "invalid" };

  const hostname = new URL(validated.url).hostname;
  const dns = await lookupHost(hostname);
  if (dns.lookupFailed) {
    const response = jsonNoStore(
      failureBody(classifyCheckFailure("CHECK_FAILED"), {
        error: "We couldn’t look up that address just now, so the check didn’t run.",
        retryAfterSeconds: DNS_RETRY_SECONDS,
        checkedUrl: validated.url
      }),
      503
    );
    response.headers.set("retry-after", String(DNS_RETRY_SECONDS));
    return { response, outcome: "failed", host: hostname, detail: "dns-lookup" };
  }
  if (dns.private) {
    return {
      response: jsonNoStore({ error: "This URL points at a private or internal address and cannot be checked." }, 400),
      outcome: "private",
      host: hostname
    };
  }

  if (dns.missing)
    return {
      response: jsonNoStore(
        failureBody(classifyCheckFailure("ERR_NAME_NOT_RESOLVED"), { checkedUrl: validated.url }),
        422
      ),
      outcome: "site",
      host: hostname
    };

  const free = !quotaChecks;

  const checks = /** @type {CheckQuota[]} */ (
    quotaChecks
      ? await quotaChecks(hostname)
      : [
          ...(await publicCheckQuotaChecks(await requestNetworkHash(request, env), hostname)),
          ...freeCheckOverallChecks(env)
        ]
  );
  const quota = await checkQuotaSet(
    env,
    /** @type {Parameters<typeof checkQuotaSet>[1]} security.js types resetAt as Date; the windows carry it as text */ (
      /** @type {unknown} */ (checks)
    )
  );
  if (!quota.ok) {
    const overall = checks.find((check) => check.pause && check.bucket === quota.bucket);
    if (!overall)
      return {
        response: jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429),
        outcome: "quota",
        host: hostname
      };
    await alertFreeChecksPausedOnce(env, /** @type {"hour" | "day"} */ (overall.pause), { limit: overall.limit });
    return {
      response: pausedResponse(/** @type {"hour" | "day"} */ (overall.pause), quota.resetAt),
      outcome: "paused",
      host: hostname,
      detail: overall.pause
    };
  }
  const giveBack = (given = checks) =>
    releaseQuotaSet(env, given).catch((releaseError) => console.error("check quota release failed", releaseError));

  if (free) {
    const room = await capacity(env);
    if (!room.ok) {
      await giveBack();
      return room.reason === "spend"
        ? { response: pausedResponse("spend"), outcome: "paused", host: hostname, detail: "spend" }
        : { response: busyResponse(), outcome: "busy", host: hostname, detail: room.reason || "capacity" };
    }
  }

  try {
    const run = await runWithin(
      (/** @type {AbortSignal} */ signal) =>
        auditWhenBrowserFrees(() =>
          audit(validated.url, env, {
            maxPages: 1,
            appOrigin: new URL(request.url).origin,
            pageSpeedWaitMs: FREE_CHECK_PAGESPEED_WAIT_MS,
            signal
          })
        ),
      deadlineMs
    );
    if (run.stopped) {
      await giveBack();
      return {
        response: jsonNoStore(failureBody(checkFailureFor("TIMEOUT"), { checkedUrl: validated.url }), 504),
        outcome: "timeout",
        host: hostname,
        detail: `deadline ${deadlineMs}ms`
      };
    }
    const report = /** @type {CheckReport | undefined} */ (run.value);
    const served = servedErrorPage(report?.pages?.[0]);
    if (served) {
      await giveBack(checks.filter((check) => check.perSite));
      return { response: jsonNoStore(errorPageResponse(report, served), 422), outcome: "site", host: hostname };
    }
    return {
      response: jsonNoStore(buildPublicCheckResponse(report, { teaser: teaserFor(env, hostname, teaser) })),
      outcome: "ok",
      host: hostname
    };
  } catch (error) {
    const failure = classifyCheckFailure(error);
    const detail = `${failure.code}: ${String(/** @type {{ message?: string }} */ (error)?.message || "").slice(0, 160)}`;
    if (!failure.siteFault || failure.code === "DOMAIN_NOT_FOUND") await giveBack();
    if (failure.code === "BROWSER_BUSY") return { response: busyResponse(), outcome: "busy", host: hostname, detail };
    const outcome = failure.siteFault ? "site" : "failed";
    if (failure.code === "CHECK_FAILED") {
      const response = jsonNoStore(
        failureBody(ourSideFailure(await friendlyCheckError(error, { env, where: "public-check" }))),
        503
      );
      response.headers.set("retry-after", String(OUR_SIDE_RETRY_SECONDS));
      return { response, outcome, host: hostname, detail };
    }
    return {
      response: jsonNoStore(failureBody(failure, { checkedUrl: validated.url }), 422),
      outcome,
      host: hostname,
      detail
    };
  }
}

const CHECK_NOTE =
  "One page per check. Rate-limited per network and per site to protect the service and the pages it checks. Check public pages only, and never use it to load-test a site.";
const CHECK_NOTE_SHORT = "Public pages only, one at a time.";
const CHECK_LIMITS_FAQ = { q: "Are there limits on how often I can check?", a: CHECK_NOTE };
const URL_FIELD_ERROR = `<p class="field-error" id="url-field-error" role="alert" hidden></p>`;
const URL_INPUT = `<input class="field" id="url-input" name="url" type="text" inputmode="url" autocomplete="off" placeholder="https://example.com/about" required />`;

const checkFaq = (/** @type {boolean} */ teaser) => [
  {
    q: "What does the one-page check measure?",
    a: `It opens one public page in a real browser and compares the raw HTML with the rendered page: static vs rendered word count, rendered H1, rendered title, and internal links. It also shows which common warnings the real page rules out, and ${teaser ? "how many real problems it finds, by severity and area. Each problem’s evidence and fix come with a Fix Pack or a plan" : "any real problems it finds, each with a fix"}. No account, no email, and no stored report.`
  },
  {
    q: "Is anything about my check stored?",
    a: "No report or URL from your check is stored. The only records are short-lived rate-limit counters under pseudonymous keys: a keyed hash of your network and a hash of the checked site, which expire automatically."
  },
  {
    q: "Is this a full site audit?",
    a: "No. This is one public page at one moment, not a full multi-page audit. Audits of up to 1,000 pages and saved reports come with a free account."
  },
  {
    q: "Does this check promise rankings or traffic?",
    a: "No. The one-page check does not guarantee rankings, traffic, indexing, revenue, AI citations, or live answer-engine visibility, and it does not replace a private multi-page report."
  }
];

const checkDescription = (/** @type {boolean} */ teaser) =>
  teaser
    ? "Check any public page in a real browser. See your score, where the real SEO problems are, and the false alarms ruled out. No account needed, and no ranking promises."
    : "Check any public page in a real browser. See real SEO problems with fixes, plus the false alarms ruled out. No account needed, and no ranking promises.";

const socialDescription = (/** @type {boolean} */ teaser) =>
  `Paste a public URL and see what a real browser finds: ${teaser ? "your score, where the real SEO problems are" : "real SEO problems with fixes"}, and the false alarms ruled out. No account needed.`;

export function checkJsonLd(/** @type {string} */ origin, { teaser = false } = {}) {
  const url = `${origin}/check`;
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${url}#webpage`,
        name: "Free SEO page check - SEO Fix Kit",
        description: checkDescription(teaser),
        url,
        isPartOf: { "@type": "WebSite", name: "SEO Fix Kit", url: origin },
        publisher: { "@type": "Organization", name: "SEO Fix Kit", url: origin },
        mainEntity: { "@id": `${url}#faq` }
      },
      {
        "@type": "FAQPage",
        "@id": `${url}#faq`,
        mainEntity: checkFaq(teaser).map(({ q, a }) => ({
          "@type": "Question",
          name: q,
          acceptedAnswer: { "@type": "Answer", text: a }
        }))
      }
    ]
  }).replace(/</g, "\\u003c");
  return `<script type="application/ld+json">${jsonLd}</script>`;
}

const CHECK_TITLE = "Free SEO page check - SEO Fix Kit";

export function checkHtml(/** @type {string} */ origin, { teaser = false, newLook = false, url = "" } = {}) {
  const filled = url
    ? URL_INPUT.replace(' name="url"', () => ` name="url" value="${escapeHtml(url.slice(0, PUBLIC_URL_MAX_LENGTH))}"`)
    : URL_INPUT;
  const image = escapeHtml(ogCardUrl(origin, "/check", CHECK_TITLE, socialDescription(teaser)));
  return `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Free SEO page check - SEO Fix Kit</title>
    <meta name="description" content="${checkDescription(teaser)}" />
    <link rel="canonical" href="${origin}/check" />${publicAssetHead(origin)}
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="SEO Fix Kit" />
    <meta property="og:title" content="Free SEO page check - SEO Fix Kit" />
    <meta property="og:description" content="${socialDescription(teaser)}" />
    <meta property="og:url" content="${origin}/check" />
    <meta property="og:image" content="${image}" />${socialImageMeta(CHECK_TITLE)}
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="Free SEO page check - SEO Fix Kit" />
    <meta name="twitter:description" content="${socialDescription(teaser)}" />
    <meta name="twitter:image" content="${image}" />
    ${checkJsonLd(origin, { teaser })}
    <style>
      * { box-sizing: border-box; }
      body { margin: 0; }
      main { margin: 0 auto; max-width: 1120px; padding: clamp(40px, 6vw, 72px) 22px 72px; }
      h1 { font-size: var(--text-display); line-height: var(--leading-display); margin: 0 0 20px; max-width: 820px; overflow-wrap: break-word; }
      h2 { font-size: clamp(22px, 3vw, 28px); line-height: 1.2; margin: 0 0 12px; }
      h3 { font-size: 17px; line-height: 1.4; margin: 24px 0 6px; }
      .site-foot a { overflow-wrap: anywhere; }
      p, li { color: var(--ink-soft); font-size: 17px; line-height: 1.62; }
      .lead { font-size: clamp(18px, 2.2vw, 22px); line-height: 1.55; max-width: 760px; }
      .check-form { background: var(--surface); border: 1px solid var(--line-accent); border-radius: 12px; display: flex; flex-direction: column; gap: 12px; margin: 32px 0 8px; padding: 20px; }
      .check-form label { color: var(--ink); font-size: 14px; font-weight: 600; }
      .check-form .row { display: flex; gap: 10px; }
      .check-form input { flex: 1; }
      .check-form button { min-height: 48px; padding: 0 20px; }
      .check-form button:is(:disabled, [aria-disabled="true"]) { cursor: wait; opacity: .6; }
      :root:not(.js) #check-button { display: none !important; }
      .check-form button[data-ready] { box-shadow: 0 0 0 3px var(--surface, #fff), 0 0 0 6px color-mix(in srgb, var(--accent) 45%, transparent); }
      .form-note { color: var(--ink-muted); font-size: 14px; line-height: 1.5; margin: 0; }
      .grid { display: grid; gap: 16px; grid-template-columns: repeat(2, minmax(0, 1fr)); margin: 32px 0; }
      .panel { display: grid; gap: 8px; }
      .panel p { margin: 0; }
      .panel strong { color: var(--accent); display: block; font-size: 12px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; }
      .proof { border-color: var(--line-accent); }
      .band { border-top: 1px solid var(--line); padding: 40px 0; }
      .result { display: none; margin: 32px 0 0; overflow-wrap: anywhere; }
      .result.show { display: block; }
      .error-box { background: var(--error-surface); border: 1px solid var(--error-line); border-radius: var(--radius-lg); color: var(--error); padding: 14px 16px; }
      .error-box[tabindex="-1"]:focus { outline: none; }
      .error-box .error-title { display: block; font-size: 16px; }
      .error-box p { margin: 6px 0 0; }
      .error-box .error-next { color: var(--ink); }
      .error-box .error-retry { margin-top: 12px; min-height: 44px; padding: 0 18px; }
      .result-card { background: var(--card-bg); border: 1px solid var(--line); border-radius: 16px; box-shadow: var(--shadow-md); overflow: hidden; }
      .result-head { align-items: flex-start; border-bottom: 1px solid var(--line); display: flex; flex-wrap: wrap; gap: 16px; justify-content: space-between; padding: 22px 24px; }
      .result-head h2 { font-size: clamp(22px, 3vw, 28px); margin: 0; overflow-wrap: break-word; }
      .result-meta { color: var(--ink-muted); font-size: 14px; margin: 4px 0 0; overflow-wrap: anywhere; }
      .result-tally { display: flex; flex-wrap: wrap; gap: 8px; }
      .tally { border: 1px solid var(--line); border-radius: 999px; font-size: 13px; font-weight: 600; padding: 6px 12px; white-space: nowrap; }
      .tally.bad { background: var(--error-surface); border-color: var(--error-line); color: var(--error); }
      .tally.good { background: var(--success-surface); border-color: var(--line-accent); color: var(--success); }
      .tally.notice { background: var(--info-surface); color: var(--info); }
      .result-body { display: grid; gap: 28px; grid-template-columns: minmax(0, 1fr); padding: 24px; }
      .result-body > section, .finding, .snippet-wrap { min-width: 0; }
      .result-body h3 { color: var(--ink-muted); font-size: 12px; font-weight: 600; letter-spacing: .08em; margin: 0 0 12px; text-transform: uppercase; }
      .crawler-list { display: flex; flex-wrap: wrap; gap: 8px; list-style: none; margin: 0; padding: 0; }
      .crawler-list li { border: 1px solid var(--line); border-radius: 999px; font-size: 13px; padding: 5px 11px; }
      .crawler-list li.allowed { background: var(--success-surface); border-color: var(--line-accent); color: var(--success); }
      .crawler-list li.blocked { background: var(--error-surface); border-color: var(--error-line); color: var(--error); font-weight: 600; }
      .crawler-note { color: var(--ink-muted); font-size: 14px; margin: 10px 0 0; }
      .crawler-summary { color: var(--ink); font-size: 15px; font-weight: 600; margin: 0 0 10px; }
      .result-head h2:focus { outline: none; }
      .result-head h2:not([tabindex="-1"]):focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; }
      .compare-form { display: grid; gap: 8px; grid-template-columns: minmax(0, 1fr); }
      .compare-form label { color: var(--ink); font-size: 14px; font-weight: 600; }
      .compare-form .row { display: flex; gap: 10px; }
      .compare-form input { flex: 1; min-width: 0; }
      .compare-form button { min-height: 44px; padding: 0 18px; }
      .compare-form button:is(:disabled, [aria-disabled="true"]) { cursor: wait; opacity: .6; }
      .compare-out { margin-top: 14px; }
      .compare-out:empty { display: none; }
      .compare-wait { color: var(--ink-muted); font-size: 14px; margin: 0; }
      .compare-verdict { color: var(--ink); font-size: 16px; font-weight: 600; margin: 0 0 12px; }
      .compare-scroll { border: 1px solid var(--line); border-radius: var(--radius-lg); overflow-x: auto; }
      .compare-table { border-collapse: collapse; font-size: 14px; table-layout: fixed; width: 100%; }
      .compare-table col.measure-col { width: 38%; }
      .compare-table th, .compare-table td { border-bottom: 1px solid var(--line); overflow-wrap: anywhere; padding: 10px 14px; text-align: left; vertical-align: top; }
      .compare-table tr:last-child th, .compare-table tr:last-child td { border-bottom: 0; }
      .compare-table thead th { background: var(--surface-sunken); color: var(--ink); font-weight: 600; overflow-wrap: anywhere; }
      .compare-table tbody th { color: var(--ink-muted); font-weight: 500; }
      .compare-table td { color: var(--ink); font-variant-numeric: tabular-nums; }
      .compare-table td.ahead { color: var(--success); font-weight: 700; }
      .measure-grid { display: grid; gap: 1px; background: var(--line); border: 1px solid var(--line); border-radius: var(--radius-lg); grid-template-columns: repeat(4, minmax(0, 1fr)); overflow: hidden; }
      .measure { background: var(--card-bg); min-width: 0; padding: 14px 16px; }
      .measure .label { color: var(--ink-muted); font-size: 13px; }
      .measure .value { font-size: 16px; font-weight: 600; margin-top: 4px; overflow-wrap: anywhere; }
      .measure .value.big { font-size: 22px; font-variant-numeric: tabular-nums; }
      .measure .value .from { color: var(--ink-muted); font-weight: 500; }
      .finding { border: 1px solid var(--line); border-radius: var(--radius-lg); display: grid; gap: 8px; grid-template-columns: minmax(0, 1fr); margin: 0 0 10px; padding: 16px; }
      .finding-top { align-items: center; display: flex; flex-wrap: wrap; gap: 10px; }
      .finding h4 { font-size: 16px; line-height: 1.35; margin: 0; }
      .finding p { font-size: 15px; margin: 0; }
      .finding .fix { color: var(--ink); }
      .sev { border-radius: 999px; font-size: 11px; font-weight: 700; letter-spacing: .04em; padding: 4px 9px; text-transform: uppercase; }
      .sev.critical { background: var(--error-surface); color: var(--error); }
      .sev.warning { background: var(--warning-surface); color: var(--warning); }
      .sev.notice { background: var(--info-surface); color: var(--info); }
      .sev.guard { background: var(--success-surface); color: var(--success); }
      .finding.guard { background: var(--success-surface); border-color: var(--line-accent); }
      .snippet-wrap { display: flex; flex-direction: column; }
      .snippet { background: var(--surface-sunken); border: 1px solid var(--line); border-radius: var(--radius-lg); color: var(--ink); display: block; font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: 13px; margin: 6px 0 0; overflow-x: auto; padding: 12px; white-space: pre-wrap; }
      .copy { background: var(--card-bg); border: 1px solid var(--line-strong); border-radius: 8px; color: var(--ink); font-size: 12px; font-weight: 600; padding: 5px 10px; align-self: flex-end; margin-top: 6px; order: -1; }
      .copy:hover { background: var(--surface-hover); }
      .finding .snippet-label { color: var(--ink-muted); font-size: 12px; font-weight: 600; letter-spacing: .04em; margin: 6px 0 0; text-transform: uppercase; }
      .empty-note { background: var(--success-surface); border: 1px solid var(--line-accent); border-radius: var(--radius-lg); color: var(--success); font-size: 15px; margin: 0; padding: 14px 16px; }
      .result-next { align-items: center; background: var(--surface-sunken); border-bottom: 1px solid var(--line); display: flex; flex-wrap: wrap; gap: 12px 16px; justify-content: space-between; padding: 16px 24px; }
      .result-next p { color: var(--ink); font-size: 16px; font-weight: 600; margin: 0; }
      .result-next > * { min-width: 0; overflow-wrap: anywhere; }
      .result-foot { align-items: center; background: var(--accent-surface); border-top: 1px solid var(--line-accent); display: flex; flex-wrap: wrap; gap: 16px; justify-content: space-between; padding: 20px 24px; }
      .result-foot p { margin: 0; }
      .result-foot strong { color: var(--ink); display: block; font-size: 17px; }
      .result-foot span { color: var(--ink-muted); font-size: 14px; }
      .loading-card { align-items: center; background: var(--card-bg); border: 1px solid var(--line); border-radius: 16px; box-shadow: var(--shadow-sm); display: flex; gap: 16px; padding: 22px 24px; }
      .loading-card p { margin: 0; }
      .loading-card > div, .result-foot > * { min-width: 0; }
      .loading-card .step { color: var(--ink); font-weight: 600; }
      .loading-card .sub { color: var(--ink-muted); font-size: 14px; }
      .spinner { animation: check-spin 0.9s linear infinite; border: 2px solid var(--line); border-radius: 50%; border-top-color: var(--accent); flex: none; height: 22px; width: 22px; }
      @keyframes check-spin { to { transform: rotate(360deg); } }
      @media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 2.4s; } }
      .box-min { min-width: 0; }
      .result-head { align-items: center; }
      .result-title { flex: 1 1 240px; min-width: 0; }
      .score { align-items: baseline; border: 1px solid var(--line); border-radius: 14px; display: inline-flex; flex: none; gap: 2px; padding: 10px 14px; }
      .score strong { font-size: 34px; font-variant-numeric: tabular-nums; letter-spacing: -0.03em; line-height: 1; }
      .score span { color: var(--ink-muted); font-size: 14px; font-weight: 600; }
      .score.good { background: var(--success-surface); border-color: var(--line-accent); color: var(--success); }
      .score.ok { background: var(--warning-surface); color: var(--warning); }
      .score.bad { background: var(--error-surface); border-color: var(--error-line); color: var(--error); }
      .gain { background: var(--accent-surface); border: 1px solid var(--line-accent); border-radius: 999px; color: var(--accent-strong, var(--accent)); font-size: 12px; font-weight: 700; margin-left: auto; padding: 3px 9px; white-space: nowrap; }
      .fix-next { border-top: 1px dashed var(--line); display: grid; gap: 12px; margin-top: 16px; padding-top: 16px; }
      .projected { color: var(--ink); font-size: 16px; margin: 0; }
      .projected strong { color: var(--accent); }
      .prompt-row { align-items: center; display: flex; flex-wrap: wrap; gap: 10px 14px; }
      .prompt-note { color: var(--ink-muted); font-size: 14px; }
      @media (max-width: 760px) { .grid { grid-template-columns: 1fr; } .measure-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .result-head, .result-next, .result-body, .result-foot { padding-left: 16px; padding-right: 16px; } .check-form .row, .compare-form .row { flex-direction: column; } .compare-table th, .compare-table td { padding: 9px 10px; } .snippet { padding-right: 12px; } .copy { margin-top: 8px; position: static; } main { padding-top: 32px; } }
    </style>
  </head>
  <body data-site-header>
    ${siteHeader(origin, "/check")}
    <main class="hero-light" id="main">
      <section class="box-min enter">
        <p class="kicker">Free page check · No account needed</p>
        <h1 class="box-min">Check any page the way a browser sees it.</h1>
        <p class="lead">Paste a public URL. We load it in a real browser, compare it with the raw HTML that simple crawlers read, and show ${teaser ? "your score and where the real problems are" : "what is actually wrong"}, plus the warnings that don’t apply. No account, no email, no stored report.</p>
      </section>
      <form class="check-form" id="check-form" aria-label="One-page URL check"${newLook ? ' data-inline="1" novalidate' : ""}>
        <label for="url-input">Public page URL</label>
        <div class="row">
          ${newLook ? `<div class="check-field">${filled}${URL_FIELD_ERROR}</div>` : filled}
          <button class="btn btn-primary" id="check-button" type="submit">Check this page</button>
        </div>
        ${newLook ? `<p class="form-note" data-short="true">${CHECK_NOTE_SHORT}</p>` : `<p class="form-note">${CHECK_NOTE}</p>`}
        <noscript><p class="form-note no-script-note">The check runs on our servers, but this form needs JavaScript to start it and show the result. Turn JavaScript on, then press Check this page.</p></noscript>
      </form>
      <p class="sr-only" id="check-live" role="status" aria-live="polite"></p>
      <section class="result" id="result"></section>
      ${newLook ? checkExampleHtml() : ""}<section class="grid${newLook ? " check-facts" : ""}" aria-label="What the check returns">
        <article class="panel proof">
          <strong>What the browser sees</strong>
          <p>Measured facts from the loaded page: word count before and after JavaScript, the main heading, the title, and internal links.</p>
        </article>
        <article class="panel proof">
          <strong>False alarms ruled out</strong>
          <p>Basic scanners flag problems on pages that load content with JavaScript. We show which of those warnings the real page proves wrong.</p>
        </article>
        <article class="panel proof">
          <strong>Real problems only</strong>
          <p>${teaser ? "Only issues backed by evidence are counted, by severity and area. Unlock the report to see each one’s evidence, its fix and the proposed markup change." : "Only issues backed by evidence are reported, each with a concrete fix and a proposed markup change when we can generate one."}</p>
        </article>
        <article class="panel proof">
          <strong>Audit your whole site</strong>
          <p>Create a free account to audit up to 1,000 pages, save reports, and track every fix.</p>
        </article>
      </section>
      <section class="band">
        <h2>What this check does not claim</h2>
        <p>The check does not claim to be a full site audit: it covers one public page at one moment. No report or URL is stored: only short-lived rate-limit counters are kept, under pseudonymous keys (a keyed hash of your network and a hash of the checked site), and they expire automatically. It does not guarantee rankings, traffic, indexing, revenue, AI citations, or live answer-engine visibility. It does not replace a private multi-page report.</p>
      </section>
      <section class="band" aria-label="Frequently asked questions">
        <h2>Frequently asked questions</h2>
        <p>Questions people frequently ask about the free page check, each with a short answer.</p>
        ${faqList(newLook ? [...checkFaq(teaser), CHECK_LIMITS_FAQ] : checkFaq(teaser))}
      </section>
      ${nextStepLinks(origin, "/check")}
      ${siteCtaBand(origin, {
        title: "After the check",
        text: "Create a free account to audit up to 1,000 pages and keep each report for 30 days. After you fix something, rerun the audit to confirm it worked.",
        primary: { href: "/#get-started", label: "Create a free account" },
        secondary: null
      })}
    </main>
    ${siteFooter(origin)}
    <script type="module" src="${origin}/check.js"></script>
  </body>
</html>`;
}
