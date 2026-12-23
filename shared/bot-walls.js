import { lowerAscii } from "./html-scan.js";

const INTERSTITIAL_MARKUP =
  /cf-chl-|challenge-platform\/h\/|px-captcha|captcha-delivery\.com|\/\.well-known\/sgcaptcha|anubis_challenge|within\.website\/x\/cmd\/anubis|sucuri_cloudproxy_js/i;
const PAGE_WIDE_MARKUP = /_incapsula_|awswaf/i;
const CHALLENGE_TEXT =
  /just a moment\.\.\.|attention required|access denied|access to this page has been denied|press (?:&|&amp;|and) hold to confirm|pardon our interruption|incapsula incident|client challenge|are you a robot|verify you are human|vercel security checkpoint|you have been blocked|making sure you(?:'|’|&#39;|&rsquo;)re not a bot/i;

export const BOT_CHALLENGE = new RegExp(
  `${INTERSTITIAL_MARKUP.source}|${PAGE_WIDE_MARKUP.source}|${CHALLENGE_TEXT.source}`,
  "i"
);

const lowerHeaders = (headers = {}) =>
  Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), String(value || "")]));

const bodySample = (result) => String(result?.body || "").slice(0, 20_000);

const SKIPPED_BLOCKS = [
  ["<script", "</script>"],
  ["<style", "</style>"],
  ["<!--", "-->"]
];

function withoutMarkup(html) {
  const lower = lowerAscii(html);
  const unclosed = new Set();
  let out = "";
  let from = 0;
  let at = lower.indexOf("<");
  while (at !== -1) {
    const block = SKIPPED_BLOCKS.find(([open]) => !unclosed.has(open) && lower.startsWith(open, at));
    const blockClose = block ? lower.indexOf(block[1], at + block[0].length) : -1;
    if (block && blockClose === -1) unclosed.add(block[0]);
    const tagClose = lower.indexOf(">", at + 1);
    const end = blockClose !== -1 ? blockClose + block[1].length : tagClose > at + 1 ? tagClose + 1 : -1;
    if (tagClose === -1) break;
    if (end !== -1) {
      out += `${html.slice(from, at)} `;
      from = end;
    }
    at = lower.indexOf("<", end === -1 ? at + 1 : from);
  }
  return out + html.slice(from);
}

export const visibleText = (html = "") => withoutMarkup(String(html)).replace(/\s+/g, " ").trim();

const S3_ERROR = /<Error>\s*<Code>(?:AccessDenied|NoSuchKey)<\/Code>|<li>\s*Code: (?:AccessDenied|NoSuchKey)\s*<\/li>/i;
const ROBOTS_NOINDEX = /<meta[^>]+name=["']?robots["']?[^>]+noindex/i;

const wordCount = (text) => text.split(" ").filter(Boolean).length;

export function isStorageError(check = {}) {
  const headers = lowerHeaders(check.headers);
  return /^AmazonS3$/i.test(headers.server || "") || S3_ERROR.test(bodySample(check));
}

export function looksLikeChallenge(body = "") {
  const sample = String(body).slice(0, 20_000);
  if (S3_ERROR.test(sample)) return false;
  if (INTERSTITIAL_MARKUP.test(sample)) return true;
  const text = visibleText(sample);
  if (CHALLENGE_TEXT.test(text)) return true;
  return PAGE_WIDE_MARKUP.test(sample) && !wordCount(text) && ROBOTS_NOINDEX.test(sample);
}

const VENDORS = [
  ["SiteGround", (h) => h["sg-captcha"], (b) => /sgcaptcha/i.test(b)],
  ["AWS WAF", (h) => h["x-amzn-waf-action"], (b) => /awswaf/i.test(b)],
  ["Cloudflare", (h) => h["cf-mitigated"], (b) => /cf-chl-|challenge-platform\/h\/|<title>[^<]*cloudflare/i.test(b)],
  ["Sucuri", (h) => h["x-sucuri-block"], (b) => /sucuri_cloudproxy|sucuri website firewall/i.test(b)],
  ["DataDome", (h) => h["x-datadome"], (b) => /captcha-delivery\.com/i.test(b)],
  ["Vercel", (h) => h["x-vercel-mitigated"], (b) => /vercel security checkpoint/i.test(b)],
  [
    "Akamai",
    (h) => /^AkamaiGHost/i.test(h.server || ""),
    (b) => /\bReference #\d+\.[0-9a-f]+\.\d+\.[0-9a-f]+\b/i.test(b)
  ],
  ["Anubis", () => false, (b) => /anubis_challenge|within\.website\/x\/cmd\/anubis/i.test(b)],
  [
    "Imperva",
    (h) => h["x-iinfo"] || /imperva|incapsula/i.test(h["x-cdn"] || ""),
    (b) => /_incapsula_|incapsula incident/i.test(b)
  ],
  ["HUMAN", () => false, (b) => /px-captcha|perimeterx\.net|px-cdn\.net|px-cloud\.net/i.test(b)]
];

export function wallVendor(result = {}) {
  const headers = lowerHeaders(result.headers);
  const body = bodySample(result);
  return (
    VENDORS.find(([, byHeader]) => byHeader(headers))?.[0] || VENDORS.find(([, , byBody]) => byBody(body))?.[0] || ""
  );
}

const WALL_ANCHORS = { Cloudflare: "cloudflare", Vercel: "vercel", SiteGround: "siteground", Anubis: "anubis" };

export const wallHelpAnchor = (vendor = "") => WALL_ANCHORS[vendor] || "firewalls";

function titleStart(html) {
  const lower = lowerAscii(html);
  const at = lower.indexOf("<title");
  const open = at === -1 ? -1 : lower.indexOf(">", at + 6);
  if (open === -1) return "";
  const end = lower.indexOf("<", open + 1);
  return html.slice(open + 1, end === -1 ? undefined : end);
}

export function wallFingerprint(result = {}) {
  const headers = lowerHeaders(result.headers);
  const title = titleStart(bodySample(result)).trim().toLowerCase().slice(0, 80);
  return [result.status ?? "", wallVendor(result), headers["cf-mitigated"] || "", title].join("|");
}

export const aBotCheck = (result = {}) => {
  const vendor = wallVendor(result);
  return vendor ? `${/^[AEIOU]/.test(vendor) ? "an" : "a"} ${vendor} bot check` : "a bot check";
};

export function isChallenged(check) {
  if (!check?.status || ![202, 403, 405, 429, 503].includes(check.status)) return false;
  const headers = lowerHeaders(check.headers);
  if (/^(?:challenge|captcha)$/i.test(headers["x-amzn-waf-action"] || "")) return true;
  if (/challenge|captcha/i.test(headers["sg-captcha"] || "")) return true;
  if (check.status === 202) return INTERSTITIAL_MARKUP.test(bodySample(check));
  if (check.status === 405) return false;
  if (
    /challenge/i.test(headers["cf-mitigated"] || "") ||
    /challenge|deny/i.test(headers["x-vercel-mitigated"] || "") ||
    headers["x-datadome"] ||
    headers["x-sucuri-block"] ||
    /^AkamaiGHost/i.test(headers.server || "")
  )
    return true;
  if (isStorageError(check)) return false;
  return Boolean(check.challengeBody) || looksLikeChallenge(bodySample(check));
}

export function isBotWall(result) {
  if (!result?.status) return false;
  if (isChallenged(result)) return true;
  const body = bodySample(result);
  return wordCount(visibleText(body)) < 80 && looksLikeChallenge(body);
}
