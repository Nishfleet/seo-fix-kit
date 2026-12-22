import { cleanReportDomain } from "./text.js";

/** @param {Record<string, any>} env @returns {boolean} */
export const reportDomainsOn = (env = {}) =>
  Boolean(cleanReportDomain(String(env.SEOFIXKIT_REPORT_DOMAIN_CNAME_TARGET || "")));

const WITHOUT_DOMAINS = [
  [/, on up to \d+ report domains\./g, "."],
  [
    "Branded client reports, custom report domains and the lead-capture audit widget",
    "Branded client reports and the lead-capture audit widget"
  ],
  ["your logo and domain on client reports", "your logo on client reports"],
  ["logo, colours and domain", "logo and colours"],
  [", report domains,", ","],
  [", report domains and", " and"],
  [" and report domains.", "."],
  [" on your report domain", ""],
  [/<tr>(?:(?!<\/tr>)[\s\S])*?>Custom report domains<(?:(?!<\/tr>)[\s\S])*<\/tr>/g, ""],
  [/<li>Custom report domains: \d+<\/li>/g, ""],
  [/^[|-] ?Custom report domains.*\n/gm, ""]
];

/** @param {string} text @param {Record<string, any>} env */
export function withLiveReportDomainClaims(text, env = {}) {
  if (reportDomainsOn(env)) return text;
  let out = text;
  for (const [from, to] of WITHOUT_DOMAINS) out = out.replaceAll(from, to);
  return out;
}
