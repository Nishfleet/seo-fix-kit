/** @typedef {{ code: string, title: string, message: string, nextStep: string, retryable: boolean, siteFault: boolean, vendor?: string, httpStatus?: number }} CheckFailure */

/** @type {Record<string, string>} */
const FIREWALL_HELP = {
  Cloudflare:
    "In Cloudflare, open Security > Bots and turn on Allow verified bots, or add a WAF skip rule for verified bots, then check again.",
  Akamai: "In Akamai Bot Manager, allow verified search and AI bots, then check again.",
  DataDome: "In your DataDome dashboard, allow verified search and AI bots, then check again.",
  "HUMAN (PerimeterX)": "In HUMAN (PerimeterX) Bot Defender, allow verified search and AI bots, then check again.",
  Imperva: "In Imperva (Incapsula), allow good bots in the Bot Protection settings, then check again.",
  Sucuri: "In the Sucuri firewall, allow verified bots under Access Control, then check again.",
  Vercel: "In Vercel, open Firewall and make sure Bot Protection allows verified bots, then check again.",
  "AWS WAF":
    "In AWS WAF, add a rule that allows the verified bot category before your challenge rule, then check again.",
  SiteGround:
    "In SiteGround Site Tools, turn off the bot captcha for this site or allow verified bots, then check again.",
  Anubis: "In your Anubis policy, allow verified search and AI bots, then check again."
};

/** @type {Record<string, string>} */
const VENDOR_LABEL = { HUMAN: "HUMAN (PerimeterX)" };

export const vendorLabel = (vendor = "") => VENDOR_LABEL[vendor] || vendor;

const CHECKS_KEPT = "This didn’t use up any of your checks.";

/** @param {string} code @param {Partial<CheckFailure>} [extra] @returns {CheckFailure} */
function failure(code, extra = {}) {
  return { code, ...COPY[code], ...extra };
}

/** @type {Record<string, Omit<CheckFailure, "code">>} */
const COPY = {
  DOMAIN_NOT_FOUND: {
    title: "That domain doesn’t exist",
    message: "That domain does not resolve to a website: it has no DNS record, so there is nothing to check.",
    nextStep: "Check the spelling of the address. If the domain is new, its DNS can take a few hours to appear.",
    retryable: true,
    siteFault: true
  },
  TIMEOUT: {
    title: "The site took too long to answer",
    message: "The page didn’t finish loading within our time limit, so we couldn’t check it.",
    nextStep: "Make sure the page opens in a normal browser, then try again. A page this slow also loses visitors.",
    retryable: true,
    siteFault: false
  },
  CONNECTION_REFUSED: {
    title: "The site refused the connection",
    message: "The server at that address refused or dropped our connection, so no page came back.",
    nextStep: "Make sure the site is up and its web server is running, then try again.",
    retryable: true,
    siteFault: true
  },
  TLS_ERROR: {
    title: "The site’s security certificate is broken",
    message:
      "The HTTPS certificate is expired, self-signed or issued for another name, so browsers warn visitors and we couldn’t open the page securely.",
    nextStep: "Renew or reissue the certificate for this exact domain, then try again.",
    retryable: true,
    siteFault: true
  },
  REDIRECT_LOOP: {
    title: "The address redirects in a loop",
    message: "The page kept redirecting and never arrived at a page, so browsers and search engines can’t open it.",
    nextStep:
      "Check the redirect rules in your host, CDN and CMS (often an HTTP-to-HTTPS rule fighting another one), then try again.",
    retryable: true,
    siteFault: true
  },
  BLOCKED: {
    title: "A firewall blocked the check",
    message:
      "We got a bot check, not your page. Your firewall asked our browser to prove it is human, so search engines and AI tools may be stopped too.",
    nextStep: "Allow verified bots in your firewall settings, then try again.",
    retryable: true,
    siteFault: true
  },
  CDN_ERROR: {
    title: "The CDN showed an error page",
    message: "We got your CDN’s error page instead of your site, so there is nothing to grade yet.",
    nextStep: "Fix the error in your CDN and DNS settings, then try again.",
    retryable: true,
    siteFault: true
  },
  HTTP_4XX: {
    title: "The page wasn’t found",
    message: "That address answered with an error instead of a page, so there is nothing to check.",
    nextStep: "Check the URL, or check your homepage instead.",
    retryable: true,
    siteFault: true
  },
  HTTP_5XX: {
    title: "The site has a server error",
    message: "The site answered with a server error, so we got an error page, not your site.",
    nextStep: "Try again once the site is back up. If it keeps happening, check your server logs.",
    retryable: true,
    siteFault: true
  },
  PARKED: {
    title: "That domain is parked",
    message:
      "We got a parked domain page, not a website. The domain doesn’t point at a site yet, or its registration has lapsed.",
    nextStep: "Point the domain at your site (or renew it), then try again.",
    retryable: true,
    siteFault: true
  },
  SERVER_DEFAULT: {
    title: "The server shows its default page",
    message: "The server is up but isn’t serving your site at this address yet.",
    nextStep: "Check your hosting setup for this domain, then try again.",
    retryable: true,
    siteFault: true
  },
  NOT_HTML: {
    title: "That address isn’t a web page",
    message:
      "That address didn’t return a web page (it may be a file, an image or an API), so there is nothing to check.",
    nextStep: "Enter the address of a page, such as your homepage.",
    retryable: true,
    siteFault: true
  },
  PRIVATE_ADDRESS: {
    title: "That address is private",
    message: "This URL points at a private or internal address and cannot be checked.",
    nextStep: "Enter a public website address.",
    retryable: false,
    siteFault: true
  },
  BROWSER_BUSY: {
    title: "Every check browser is busy",
    message: "Lots of people are checking pages right now.",
    nextStep: `Try again in a few seconds. ${CHECKS_KEPT}`,
    retryable: true,
    siteFault: false
  },
  CHECKS_PAUSED: {
    title: "Free checks are paused for now",
    message: "So many pages are being checked that free checks are paused for a while.",
    nextStep: "Try again later. This didn’t use up any of your checks.",
    retryable: false,
    siteFault: false
  },
  CHECK_FAILED: {
    title: "The check failed on our side",
    message: "Something went wrong on our side while checking the page.",
    nextStep: `Try again in a moment. ${CHECKS_KEPT}`,
    retryable: true,
    siteFault: false
  }
};

/** @param {string} message */
export const ourSideFailure = (message) => failure("CHECK_FAILED", { message, nextStep: CHECKS_KEPT });

export const CHECK_FAILURE_CODES = Object.freeze(Object.keys(COPY));

export const checkFailureFor = failure;

/** @param {unknown} error */
const errorText = (error) => {
  if (!error) return "";
  if (typeof error === "string") return error;
  /** @description Any other truthy thrown value: a missing property reads as undefined, which the filter drops. */
  const thrown =
    /** @type {{ message?: unknown, code?: unknown, cause?: { code?: unknown, message?: unknown } | null }} */ (error);
  const parts = [thrown.message, thrown.code, thrown.cause?.code, thrown.cause?.message];
  return parts.filter(Boolean).map(String).join(" ");
};

/** @type {[string, RegExp][]} */
const PATTERNS = [
  ["PRIVATE_ADDRESS", /private or internal address/i],
  [
    "DOMAIN_NOT_FOUND",
    /ERR_NAME_NOT_RESOLVED|ENOTFOUND|EAI_NONAME|DNS_PROBE_FINISHED_NXDOMAIN|DNS_PROBE|NXDOMAIN|ERR_NAME_RESOLUTION_FAILED/i
  ],
  ["REDIRECT_LOOP", /ERR_TOO_MANY_REDIRECTS|redirect loop|too many redirects|redirect count exceeded/i],
  [
    "TLS_ERROR",
    /ERR_CERT_|ERR_SSL_|ERR_BAD_SSL|CERT_HAS_EXPIRED|CERT_NOT_YET_VALID|UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT|SELF_SIGNED_CERT|DEPTH_ZERO_SELF_SIGNED|ERR_TLS_CERT_ALTNAME_INVALID|ERR_TLS|SSL routines|certificate has expired|self[- ]signed certificate|Hostname\/IP does not match/i
  ],
  [
    "CONNECTION_REFUSED",
    /ERR_CONNECTION_REFUSED|ECONNREFUSED|ERR_CONNECTION_RESET|ECONNRESET|ERR_CONNECTION_CLOSED|ERR_EMPTY_RESPONSE|ERR_ADDRESS_UNREACHABLE|EHOSTUNREACH|ENETUNREACH|socket hang up|UND_ERR_SOCKET|other side closed/i
  ],
  [
    "TIMEOUT",
    /ERR_TIMED_OUT|ERR_CONNECTION_TIMED_OUT|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|EAI_AGAIN|timed? ?out|timeout/i
  ],
  ["NOT_HTML", /didn['’]t return a web page/i]
];

/** @param {unknown} error */
export function classifyCheckFailure(error) {
  const code = /** @type {{ code?: string }} */ (error)?.code;
  if (code === "BROWSER_BUSY") return failure("BROWSER_BUSY");
  if (code === "BROWSER_LAUNCH_FAILED") return failure("CHECK_FAILED");
  const text = errorText(error);
  for (const [code, pattern] of PATTERNS) if (pattern.test(text)) return failure(code);
  return failure("CHECK_FAILED");
}

/** @param {{ kind?: string, status?: number | null, vendor?: string, label?: string, message?: string }} served */
export function servedPageFailure(served) {
  const status = Number(served.status) || 0;
  const vendor = vendorLabel(served.vendor || "");
  const base = { httpStatus: status || undefined, ...(vendor ? { vendor } : {}) };
  if (served.kind === "challenge")
    return failure("BLOCKED", {
      ...base,
      title: vendor ? `${vendor} blocked the check` : COPY.BLOCKED.title,
      message: served.message || COPY.BLOCKED.message,
      nextStep: FIREWALL_HELP[vendor] || COPY.BLOCKED.nextStep
    });
  if (served.kind === "cdn-error")
    return failure("CDN_ERROR", {
      ...base,
      title: `${served.label || "A CDN error page"} came back`,
      message: served.message || COPY.CDN_ERROR.message
    });
  if (served.kind === "parked") return failure("PARKED", { ...base, message: served.message || COPY.PARKED.message });
  if (served.kind === "server-default")
    return failure("SERVER_DEFAULT", { ...base, message: served.message || COPY.SERVER_DEFAULT.message });
  if (status >= 500)
    return failure("HTTP_5XX", {
      ...base,
      title: `The site answered HTTP ${status}`,
      message: served.message || COPY.HTTP_5XX.message
    });
  return failure("HTTP_4XX", {
    ...base,
    title: status === 404 || status === 410 ? "That page doesn't exist" : `The site answered HTTP ${status}`,
    message: served.message || COPY.HTTP_4XX.message,
    nextStep:
      status === 401 || status === 403 || status === 429
        ? "If a firewall or login blocks checkers, allow verified bots or check a public page, then try again."
        : COPY.HTTP_4XX.nextStep
  });
}

/** @param {CheckFailure} result @param {Record<string, unknown>} [extra] */
export function failureBody(result, extra = {}) {
  return {
    ok: false,
    code: result.code,
    title: result.title,
    error: result.message,
    nextStep: result.nextStep,
    retryable: result.retryable,
    ...(result.vendor ? { vendor: result.vendor } : {}),
    ...(result.httpStatus ? { httpStatus: result.httpStatus } : {}),
    ...extra
  };
}
