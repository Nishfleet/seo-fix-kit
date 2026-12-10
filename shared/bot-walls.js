const INTERSTITIAL_MARKUP =
  /cf-chl-|challenge-platform\/h\/|px-captcha|captcha-delivery\.com|\/\.well-known\/sgcaptcha|anubis_challenge|within\.website\/x\/cmd\/anubis/i;
const PAGE_WIDE_MARKUP = /_incapsula_|awswaf/i;
const CHALLENGE_TEXT =
  /just a moment\.\.\.|attention required|access denied|pardon our interruption|incapsula incident|client challenge|are you a robot|verify you are human|vercel security checkpoint|you have been blocked|making sure you(?:'|’|&#39;|&rsquo;)re not a bot/i;

export const BOT_CHALLENGE = new RegExp(
  `${INTERSTITIAL_MARKUP.source}|${PAGE_WIDE_MARKUP.source}|${CHALLENGE_TEXT.source}`,
  "i"
);

const lowerHeaders = (headers = {}) =>
  Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), String(value || "")]));

const bodySample = (result) => String(result?.body || "").slice(0, 20_000);

export const visibleText = (html = "") =>
  String(html)
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->|<[^>]+>/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

const S3_ERROR = /<Error>\s*<Code>(?:AccessDenied|NoSuchKey)<\/Code>/i;

export function isStorageError(check = {}) {
  const headers = lowerHeaders(check.headers);
  return /^AmazonS3$/i.test(headers.server || "") || S3_ERROR.test(bodySample(check));
}

export function looksLikeChallenge(body = "", { pageWide = true } = {}) {
  const sample = String(body).slice(0, 20_000);
  if (S3_ERROR.test(sample)) return false;
  return (
    INTERSTITIAL_MARKUP.test(sample) ||
    (pageWide && PAGE_WIDE_MARKUP.test(sample)) ||
    CHALLENGE_TEXT.test(visibleText(sample))
  );
}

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
  const words = visibleText(body).split(" ").filter(Boolean).length;
  return words < 80 && looksLikeChallenge(body, { pageWide: false });
}
