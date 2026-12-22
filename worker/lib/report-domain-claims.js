/** @param {Record<string, any>} env @returns {boolean} */
export const reportDomainsOn = (env = {}) =>
  /^(?=.{4,253}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(
    String(env.SEOFIXKIT_REPORT_DOMAIN_CNAME_TARGET || "")
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/[/:?#].*$/, "")
      .replace(/\.$/, "")
  );

const TEXT_SWAPS = [
  {
    from: "Branded client reports, custom report domains and the lead-capture audit widget",
    to: "Branded client reports and the lead-capture audit widget"
  },
  { from: "your logo and domain on client reports", to: "your logo on client reports" },
  { from: "logo, colours and domain", to: "logo and colours" },
  { from: ", report domains,", to: "," },
  { from: ", report domains and", to: " and" },
  { from: " and report domains.", to: "." },
  { from: " on your report domain", to: "" }
];

const PATTERN_SWAPS = [
  { from: /, on up to \d+ report domains\./g, to: "." },
  { from: /<tr>(?:(?!<\/tr>)[\s\S])*?>Custom report domains<(?:(?!<\/tr>)[\s\S])*<\/tr>/g, to: "" },
  { from: /<li>Custom report domains: \d+<\/li>/g, to: "" },
  { from: /^[|-] ?Custom report domains.*\n/gm, to: "" }
];

/** @param {string} text @param {Record<string, any>} env */
export function withLiveReportDomainClaims(text, env = {}) {
  if (reportDomainsOn(env)) return text;
  let out = text;
  for (const { from, to } of PATTERN_SWAPS) out = out.replace(from, to);
  for (const { from, to } of TEXT_SWAPS) out = out.replaceAll(from, to);
  return out;
}
