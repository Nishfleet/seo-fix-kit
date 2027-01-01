/** @typedef {import("./audit/types").AuditFetcher} AuditFetcher */
/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").EmailDns} EmailDns */
/** @typedef {{ status?: number | null, body?: string }} SecurityProbe */
/** @typedef {{ name: string, fixed: string | null, advisory: string, alsoBad?: RegExp }} LibraryRule */

import { forCount } from "./for-count.js";

const DAY_MS = 86_400_000;
const CERT_WARN_DAYS = 21;
const DOH = "https://cloudflare-dns.com/dns-query";

// upstream: https://github.com/advisories — first fixed version of the most-cited advisory per library.
/** @type {LibraryRule[]} */
const VULNERABLE_LIBRARIES = [
  { name: "jQuery", fixed: "3.5.0", advisory: "CVE-2020-11022 / CVE-2020-11023 (XSS in htmlPrefilter)" },
  { name: "jQuery UI", fixed: "1.13.0", advisory: "CVE-2021-41182 / CVE-2021-41184 (XSS in options)" },
  {
    name: "Bootstrap",
    fixed: "3.4.1",
    advisory: "CVE-2019-8331 (XSS in tooltip/popover)",
    alsoBad: /^4\.[0-2]\.|^4\.3\.0$/
  },
  { name: "AngularJS", fixed: null, advisory: "end of life since January 2022, with open XSS advisories" },
  { name: "Lodash", fixed: "4.17.21", advisory: "CVE-2021-23337 (command injection in template)" },
  { name: "Underscore", fixed: "1.13.0", advisory: "CVE-2021-23358 (code injection in template)" },
  { name: "Moment.js", fixed: "2.29.4", advisory: "CVE-2022-31129 (ReDoS in date parsing)" }
];

export const SECURITY_PROBE_PATHS = ["/.git/HEAD", "/.env", "/.well-known/security.txt"];

/** @param {string} [a] @param {string} [b] */
export function compareVersions(a = "", b = "") {
  const pa = String(a)
    .split(/[.-]/)
    .map((part) => parseInt(part, 10) || 0);
  const pb = String(b)
    .split(/[.-]/)
    .map((part) => parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i += 1) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0) ? -1 : 1;
  }
  return 0;
}

/** @param {{ name: string, version?: string }[]} [libraries] */
export function vulnerableLibraries(libraries = []) {
  return libraries.flatMap(({ name, version }) => {
    const rule = VULNERABLE_LIBRARIES.find((item) => item.name === name);
    if (!rule || !version) return [];
    const old = rule.fixed === null || compareVersions(version, rule.fixed) < 0 || rule.alsoBad?.test(version);
    return old ? [{ name, version, fixed: rule.fixed, advisory: rule.advisory }] : [];
  });
}

/** @param {string} [hostname] */
export function registrableHost(hostname = "") {
  return String(hostname)
    .toLowerCase()
    .replace(/^www\./, "");
}

/** @param {AuditFetcher} fetchImpl @param {string} hostname */
export async function lookupEmailDns(fetchImpl, hostname) {
  const domain = registrableHost(hostname);
  /** @param {string} name @returns {Promise<string[]>} */
  const txt = async (name) => {
    const response = await fetchImpl(`${DOH}?name=${encodeURIComponent(name)}&type=TXT`, {
      headers: { accept: "application/dns-json" },
      signal: AbortSignal.timeout(5_000)
    });
    if (!response.ok) throw new Error(`DNS ${response.status}`);
    /** @type {{ Answer?: { data?: string }[] }} */
    const data = await response.json();
    return (data.Answer || []).map((answer) =>
      String(answer.data || "")
        .replace(/^"|"$/g, "")
        .replace(/"\s*"/g, "")
    );
  };
  try {
    const [apex, dmarc, bimi] = await Promise.all([
      txt(domain),
      txt(`_dmarc.${domain}`),
      txt(`default._bimi.${domain}`).catch(() => [])
    ]);
    return {
      ok: /** @type {const} */ (true),
      domain,
      spf: apex.filter((record) => /^v=spf1\b/i.test(record)),
      dmarc: dmarc.find((record) => /^v=DMARC1\b/i.test(record)) || "",
      bimi: bimi.find((record) => /^v=BIMI1\b/i.test(record)) || "",
      pinterest: apex.some((record) => /^pinterest-site-verification=/i.test(record))
    };
  } catch (error) {
    return {
      ok: /** @type {const} */ (false),
      domain,
      error: String(
        /** @type {{ message?: string } | null | undefined} a thrown non-Error reads undefined here and prints itself */ (
          error
        )?.message || error
      )
    };
  }
}

/** @param {SecurityProbe | undefined} probe @param {(body: string) => boolean} test */
const exposedFile = (probe, test) => probe?.status === 200 && test(String(probe.body || "").slice(0, 2000));

/** @param {string} [setCookie] */
function cookieProblems(setCookie = "") {
  return String(setCookie)
    .split("\n")
    .filter(Boolean)
    .map((cookie) => {
      const name = cookie.split("=")[0].trim();
      const missing = [
        !/;\s*secure\b/i.test(cookie) && "Secure",
        !/;\s*httponly\b/i.test(cookie) && "HttpOnly",
        !/;\s*samesite=/i.test(cookie) && "SameSite"
      ].filter(Boolean);
      return { name, missing };
    })
    .filter((item) => item.name && item.missing.length);
}

/** @param {string} severity @param {string} title @param {string} why @param {string} evidence @param {string} fix @param {Record<string, unknown>} [extra] */
const finding = (severity, title, why, evidence, fix, extra = {}) => ({
  type: "issue",
  severity,
  title,
  why,
  evidence,
  fix,
  workType: "technical",
  effort: "15-30 min",
  ...extra
});

/** @param {{ home?: AuditPage | null, probes?: Record<string, SecurityProbe | undefined>, emailDns?: EmailDns | null, now?: number }} [context] */
export function securityFindings({ home = null, probes = {}, emailDns = null, now = Date.now() } = {}) {
  const findings = [];
  const homeUrl = home?.finalUrl || home?.url || "";
  const https = homeUrl.startsWith("https:");
  const tls = home?.rendered?.tls;

  if (https && tls?.validTo) {
    const daysLeft = Math.floor((tls.validTo * 1000 - now) / DAY_MS);
    if (daysLeft < CERT_WARN_DAYS)
      findings.push(
        finding(
          daysLeft < 0 ? "critical" : "warning",
          daysLeft < 0 ? "SSL certificate has expired" : "SSL certificate expires soon",
          "When the certificate lapses, browsers show a full-page security warning and almost every visitor and crawler turns back.",
          `The certificate${tls.issuer ? ` from ${tls.issuer}` : ""} is valid until ${new Date(tls.validTo * 1000).toISOString().slice(0, 10)} (${daysLeft < 0 ? `${-daysLeft} ${forCount(-daysLeft, "day", "days")} ago` : `${daysLeft} ${forCount(daysLeft, "day", "days")} left`}).`,
          "Renew the certificate now, and turn on automatic renewal at your host or CDN (Let's Encrypt and Cloudflare renew on their own).",
          { acceptance: "The certificate is valid for more than 30 days.", effort: "5-15 min" }
        )
      );
  }
  if (https && tls?.protocol && /^(TLS 1\.[01]|SSL)/i.test(tls.protocol))
    findings.push(
      finding(
        "warning",
        "Old TLS version in use",
        "TLS 1.0 and 1.1 are retired; modern browsers refuse or warn on them.",
        `The page was served over ${tls.protocol}.`,
        "Set the minimum TLS version to 1.2 at your host or CDN, and enable TLS 1.3."
      )
    );

  if (emailDns?.ok) {
    const { domain, spf, dmarc } =
      /** @type {Extract<Awaited<ReturnType<typeof lookupEmailDns>>, { ok: true }>} lookupEmailDns sets every field when ok is true */ (
        emailDns
      );
    if (!spf.length || spf.length > 1)
      findings.push(
        finding(
          "warning",
          spf.length > 1 ? "Domain has more than one SPF record" : "Domain has no SPF record",
          "Without exactly one SPF record, anyone can send email that claims to come from your domain, and your own email is more likely to land in spam.",
          spf.length > 1
            ? `${domain} has ${spf.length} TXT records starting v=spf1; receivers treat that as an error.`
            : `No TXT record starting v=spf1 was found on ${domain}.`,
          "Publish one TXT record listing every service that sends mail for you, ending in -all or ~all. Your email provider's setup page gives the exact include.",
          {
            snippet: `${domain}. TXT "v=spf1 include:_spf.google.com ~all"`,
            acceptance: `${domain} has exactly one v=spf1 TXT record.`
          }
        )
      );
    const policy = (dmarc.match(/;\s*p=(\w+)/i) || [])[1]?.toLowerCase() || "";
    if (!dmarc || policy === "none")
      findings.push(
        finding(
          dmarc ? "notice" : "warning",
          dmarc ? "DMARC policy only monitors spoofed email" : "Domain has no DMARC record",
          "DMARC tells Gmail, Outlook and Yahoo what to do with mail that fakes your domain. Gmail and Yahoo require it from bulk senders, and without an enforcing policy phishing can use your name.",
          dmarc
            ? `_dmarc.${domain} says p=none, so spoofed mail is still delivered.`
            : `No DMARC record at _dmarc.${domain}.`,
          dmarc
            ? "Once your reports show your real senders pass, change p=none to p=quarantine, then p=reject."
            : "Publish a DMARC record. Start with p=none and a report address, then tighten to quarantine.",
          {
            snippet: `_dmarc.${domain}. TXT "v=DMARC1; p=${dmarc ? "quarantine" : "none"}; rua=mailto:dmarc@${domain}"`,
            acceptance: `_dmarc.${domain} has a v=DMARC1 record with p=quarantine or p=reject.`
          }
        )
      );
  }

  const exposed = [
    exposedFile(probes["/.git/HEAD"], (body) => /^ref:\s*refs\/|^[0-9a-f]{40}\s*$/m.test(body)) && "/.git/HEAD",
    exposedFile(probes["/.env"], (body) => /^[A-Z][A-Z0-9_]{2,}\s*=/m.test(body) && !/<html|<!doctype/i.test(body)) &&
      "/.env"
  ].filter(Boolean);
  if (exposed.length)
    findings.push(
      finding(
        "critical",
        "Private files are publicly downloadable",
        "A public .git folder lets anyone download your source code and history; a public .env file usually holds passwords and API keys.",
        `These URLs returned the file's contents: ${exposed.join(", ")}.`,
        "Block these paths at your server or CDN right away (return 404), then rotate every password and key the files contain.",
        {
          snippet: "location ~ /\\.(git|env) { deny all; return 404; }",
          acceptance: "Both URLs return 404 or 403.",
          effort: "15-60 min"
        }
      )
    );

  const headers = home?.headers || {};
  const capturedHeaders = Object.keys(headers).length > 0;
  if (capturedHeaders && https) {
    const csp = String(headers["content-security-policy"] || "");
    if (!csp || !/(default-src|script-src)/i.test(csp))
      findings.push(
        finding(
          "notice",
          "No Content-Security-Policy",
          "A Content-Security-Policy limits which scripts can run on your pages, so one injected script can't steal logins or card details.",
          csp
            ? `The policy sets no default-src or script-src: "${csp.slice(0, 120)}".`
            : "The homepage response has no Content-Security-Policy header.",
          "Start with a report-only policy listing the domains your scripts come from, check the reports, then enforce it.",
          {
            snippet:
              "Content-Security-Policy-Report-Only: default-src 'self'; script-src 'self' https:; object-src 'none'; base-uri 'self'",
            confidence: "needs-review",
            effort: "1-3 hours"
          }
        )
      );
    const cookies = cookieProblems(headers["set-cookie"]);
    if (cookies.length)
      findings.push(
        finding(
          "notice",
          "Cookies are missing security flags",
          "Cookies without Secure can leak over plain HTTP, without HttpOnly scripts can read them, and without SameSite other sites can send them along with forged requests.",
          `${cookies
            .slice(0, 5)
            .map((item) => `${item.name} (no ${item.missing.join(", ")})`)
            .join("; ")}.`,
          "Set Secure, HttpOnly (unless a script must read it) and SameSite=Lax on every cookie your server sets.",
          { confidence: "needs-review" }
        )
      );
    const securityTxt = probes["/.well-known/security.txt"];
    if (securityTxt && !(securityTxt.status === 200 && /^contact:/im.test(String(securityTxt.body || ""))))
      findings.push(
        finding(
          "notice",
          "No security.txt",
          "security.txt tells researchers who found a hole how to reach you, instead of posting it publicly.",
          `${new URL("/.well-known/security.txt", homeUrl).href} returned ${securityTxt.status || "no response"} without a Contact: line.`,
          "Publish /.well-known/security.txt with a Contact and an Expires date under a year away.",
          {
            snippet: `Contact: mailto:security@${registrableHost(new URL(homeUrl).hostname)}\nExpires: ${new Date(now + 180 * DAY_MS).toISOString().slice(0, 10)}T00:00:00Z`,
            effort: "5-15 min"
          }
        )
      );
    const expires = Date.parse((String(securityTxt?.body || "").match(/^expires:\s*(\S+)/im) || [])[1] || "");
    if (securityTxt?.status === 200 && Number.isFinite(expires) && expires < now)
      findings.push(
        finding(
          "notice",
          "security.txt has expired",
          "An expired security.txt tells researchers the contact may be stale.",
          `Its Expires date ${new Date(expires).toISOString().slice(0, 10)} has passed.`,
          "Update the Expires line to a date under a year away, or generate the file on each request.",
          { effort: "5 min" }
        )
      );
  }

  const outdated = vulnerableLibraries(home?.rendered?.libraries || []);
  if (outdated.length)
    findings.push(
      finding(
        "warning",
        "Front-end libraries with known vulnerabilities",
        "Attackers scan for old library versions with published exploits; these are the easiest way into a site.",
        outdated.map((item) => `${item.name} ${item.version}: ${item.advisory}`).join("; ") + ".",
        `Upgrade ${outdated
          .map((item) =>
            item.fixed ? `${item.name} to ${item.fixed} or later` : `${item.name} to a supported framework`
          )
          .join(", ")}, then retest the pages that use them.`,
        { effort: "1-4 hours" }
      )
    );
  return findings;
}
