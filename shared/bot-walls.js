export const BOT_CHALLENGE =
  /cf-chl-|challenge-platform\/h\/|just a moment\.\.\.|attention required|access denied|pardon our interruption|_incapsula_|incapsula incident|px-captcha|client challenge|are you a robot|verify you are human|awswaf|captcha-delivery\.com|vercel security checkpoint|you have been blocked/i;

const lowerHeaders = (headers = {}) =>
  Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), String(value || "")]));

const bodySample = (result) => String(result?.body || "").slice(0, 20_000);

export function isChallenged(check) {
  if (!check?.status || ![202, 403, 405, 429, 503].includes(check.status)) return false;
  const headers = lowerHeaders(check.headers);
  if (/^(?:challenge|captcha)$/i.test(headers["x-amzn-waf-action"] || "")) return true;
  if (check.status === 202 || check.status === 405) return false;
  if (
    /challenge/i.test(headers["cf-mitigated"] || "") ||
    /challenge|deny/i.test(headers["x-vercel-mitigated"] || "") ||
    headers["x-datadome"] ||
    headers["x-sucuri-block"] ||
    /^AkamaiGHost/i.test(headers.server || "")
  )
    return true;
  return Boolean(check.challengeBody) || BOT_CHALLENGE.test(bodySample(check));
}

export function isBotWall(result) {
  if (!result?.status) return false;
  if (isChallenged(result)) return true;
  const body = bodySample(result);
  const words = body
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/gi, " ")
    .split(/\s+/)
    .filter(Boolean).length;
  return words < 80 && BOT_CHALLENGE.test(body);
}
