import { headerValue } from "../page-helpers.js";

/** @type {{ label: string; present: (headers: Record<string, string>) => boolean; snippet: string }[]} */
const BASIC_SECURITY_HEADERS = [
  {
    label: "X-Content-Type-Options",
    present: (headers) => /nosniff/i.test(headerValue(headers, "x-content-type-options")),
    snippet: "X-Content-Type-Options: nosniff"
  },
  {
    label: "X-Frame-Options or CSP frame-ancestors",
    present: (headers) =>
      Boolean(headerValue(headers, "x-frame-options")) ||
      /frame-ancestors/i.test(headerValue(headers, "content-security-policy")),
    snippet: "Content-Security-Policy: frame-ancestors 'self'"
  },
  {
    label: "Referrer-Policy",
    present: (headers) => Boolean(headerValue(headers, "referrer-policy")),
    snippet: "Referrer-Policy: strict-origin-when-cross-origin"
  }
];

/** @description One page's security header findings: missing basic security headers and a missing HSTS header on HTTPS. They are the last findings for each page.
 * @param {any} context */
export function pageSecurityFindings({ add, finalUrlObject, issue, page, pages, siteHome }) {
  const capturedHeaderCount = Object.keys(page.headers).length;
  const headerSource = page === pages[0] ? siteHome || page : null;
  const missingSecurityHeaders =
    headerSource && Object.keys(headerSource.headers || {}).length
      ? BASIC_SECURITY_HEADERS.filter((item) => !item.present(headerSource.headers))
      : [];
  if (missingSecurityHeaders.length)
    add({
      type: "issue",
      severity: "notice",
      title: "Basic security headers missing",
      why: "These headers stop other sites from framing your pages and stop browsers from guessing file types. Google counts a safe site as part of page experience, and visitors trust it more.",
      evidence: `The HTML response did not include: ${missingSecurityHeaders.map((item) => item.label).join(", ")}.`,
      fix: "Add these headers in your host or CDN settings (for example Cloudflare Transform Rules, Netlify _headers, or Vercel headers). They apply to every page at once.",
      snippet: missingSecurityHeaders.map((item) => item.snippet).join("\n"),
      confidence: "needs-review",
      acceptance:
        "The homepage response includes X-Content-Type-Options, a frame-ancestors or X-Frame-Options rule, and a Referrer-Policy."
    });
  if (
    capturedHeaderCount > 0 &&
    finalUrlObject.protocol === "https:" &&
    !headerValue(page.headers, "strict-transport-security")
  )
    issue(
      "notice",
      "HSTS security header missing",
      "This header tells browsers to always use HTTPS for your site, even if someone types http://.",
      "The initial HTML response did not include a strict-transport-security header.",
      "First confirm every page on the domain works over HTTPS. Then add a Strict-Transport-Security header.",
      { confidence: "needs-review" }
    );
}
